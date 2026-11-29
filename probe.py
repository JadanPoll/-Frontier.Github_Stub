#!/usr/bin/env python3
"""Native C/C++ extraction probe. Run only reviewed code in an isolated environment."""
import argparse
import json
import re
import subprocess
import tempfile
from pathlib import Path


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source', action='append', required=True, help='Target translation unit (repeatable)')
    p.add_argument('--driver', required=True, help='Driver with behavior oracle; nonzero on mismatch')
    p.add_argument('--stub', action='append', default=[], help='Explicit replacement translation unit')
    p.add_argument('--cc', default='cc', help='Compiler driver; use c++ for C++')
    p.add_argument('--cflag', action='append', default=[])
    p.add_argument('--ldflag', action='append', default=[])
    p.add_argument('--timeout', type=float, default=30)
    a = p.parse_args()
    report = {'target': a.source, 'driver': a.driver, 'replacements': a.stub, 'stages': []}

    def step(stage, command):
        entry = {'stage': stage, 'command': command}
        try:
            r = subprocess.run(command, capture_output=True, text=True, errors='replace', timeout=a.timeout)
            entry.update(exit=r.returncode, stdout=r.stdout, stderr=r.stderr)
            entry['status'] = 'passed' if r.returncode == 0 else 'failed'
        except (OSError, subprocess.TimeoutExpired) as e:
            entry.update(status='blocked', error=str(e))
        report['stages'].append(entry)
        return entry

    def finish(status, barrier=None):
        report.update(status=status, barrier=barrier)
        print(json.dumps(report, indent=2))
        return 0 if status == 'driver_passed' else 1

    with tempfile.TemporaryDirectory(prefix='github-stub-') as d:
        objects = []
        for i, source in enumerate([*a.source, a.driver, *a.stub]):
            obj = str(Path(d) / f'{i}.o')
            r = step('compile', [a.cc, '-ffunction-sections', '-fdata-sections', *a.cflag, '-c', source, '-o', obj])
            if r['status'] != 'passed':
                return finish('blocked', {'stage': 'compile', 'source': source, 'diagnostic': r.get('stderr') or r.get('error')})
            objects.append(obj)
        exe = str(Path(d) / 'probe')
        r = step('link', [a.cc, '-Wl,--gc-sections', *objects, *a.ldflag, '-o', exe])
        if r['status'] != 'passed':
            diagnostic = r.get('stderr') or r.get('error') or ''
            symbols = sorted(set(re.findall(r"undefined reference to [\x60']([^']+)'", diagnostic)))
            return finish('blocked', {'stage': 'link', 'unresolved_symbols': symbols, 'diagnostic': diagnostic})
        r = step('run', [exe])
        if r['status'] != 'passed':
            return finish('driver_failed' if r.get('exit', 0) > 0 else 'blocked', {'stage': 'run', 'diagnostic': r.get('stderr') or r.get('error') or r.get('stdout'), 'exit': r.get('exit')})
        return finish('driver_passed')


if __name__ == '__main__':
    raise SystemExit(main())
