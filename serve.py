#!/usr/bin/env python3
"""Local development runner. NOT a sandbox. Never expose it to a network."""
import json
import re
import shlex
import subprocess
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = 8765
ORIGIN = f'http://127.0.0.1:{PORT}'


def run(spec):
    repo = spec['repo']
    sha = spec['sha']
    if not re.fullmatch(r'[\w.-]+/[\w.-]+', repo) or not re.fullmatch(r'[0-9a-f]{40}', sha):
        raise ValueError('Invalid GitHub repository or pinned commit')
    report = {'repo': repo, 'revision': sha, 'target': spec['target']}
    with tempfile.TemporaryDirectory(prefix='github-stub-source-') as d:
        root = Path(d)
        def git(args):
            return subprocess.run(['git', *args], cwd=root, capture_output=True, text=True, timeout=60, check=True)
        try:
            git(['init','-q'])
            git(['fetch','--depth=1','--no-tags',f'https://github.com/{repo}.git',sha])
            git(['checkout','--detach','-q','FETCH_HEAD'])
        except (OSError, subprocess.SubprocessError) as e:
            return dict(report, status='blocked', barrier={'stage':'source acquisition','diagnostic':getattr(e,'stderr',None) or str(e)})
        def source(path):
            p = (root / path).resolve()
            if not p.is_relative_to(root) or not p.is_file():
                raise ValueError(f'Source not found inside checkout: {path}')
            return str(p)
        try:
            targets=[source(spec['target']),*[source(p) for p in spec.get('extra',[])]]
        except ValueError as e:
            return dict(report,status='blocked',barrier={'stage':'source selection','diagnostic':str(e)})
        cpp=any(Path(p).suffix!='.c' for p in targets)
        with tempfile.TemporaryDirectory(prefix='github-stub-driver-') as td:
            suffix='.cpp' if cpp else '.c'
            driver=Path(td)/('driver'+suffix)
            driver.write_text(spec['driver'])
            cmd=[sys.executable,str(ROOT/'probe.py'),'--cc','c++' if cpp else 'cc','--driver',str(driver)]
            for p in targets:
                cmd+=['--source',p]
            if spec.get('stub','').strip():
                stub=Path(td)/('replacement'+suffix);stub.write_text(spec['stub']);cmd+=['--stub',str(stub)]
            for flag in ['-I.',*shlex.split(spec.get('cflags',''))]:
                cmd+=['--cflag='+flag]
            for flag in shlex.split(spec.get('ldflags','')):
                cmd+=['--ldflag='+flag]
            try:
                r=subprocess.run(cmd,cwd=root,capture_output=True,text=True,timeout=180)
                result=json.loads(r.stdout)
            except (OSError, subprocess.SubprocessError, ValueError) as e:
                return dict(report,status='blocked',barrier={'stage':'probe','diagnostic':str(e)})
            return dict(result,**report)


class Handler(BaseHTTPRequestHandler):
    def respond(self, status, data, content_type='application/json'):
        raw=json.dumps(data).encode() if content_type=='application/json' else data
        self.send_response(status)
        self.send_header('Content-Type',content_type)
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Length',str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def valid_host(self):
        return self.headers.get('Host')==f'127.0.0.1:{PORT}'

    def do_GET(self):
        if not self.valid_host():
            return self.respond(403,{'error':'Use 127.0.0.1'})
        if self.path in ('/','/index.html'):
            return self.respond(200,(ROOT/'index.html').read_bytes(),'text/html; charset=utf-8')
        if self.path=='/investigation.json':
            return self.respond(200,(ROOT/'investigation.json').read_bytes(),'application/json; charset=utf-8')
        if self.path=='/api/health':
            return self.respond(200,{'runner':'github-stub'})
        return self.respond(404,{'error':'Not found'})

    def do_POST(self):
        if self.path!='/api/run' or not self.valid_host() or self.headers.get('Origin')!=ORIGIN or self.headers.get('Content-Type')!='application/json':
            return self.respond(403,{'error':'Same-origin local JSON requests only'})
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=1000000: raise ValueError('Request too large or empty')
            spec=json.loads(self.rfile.read(n))
            if not isinstance(spec,dict): raise ValueError('Expected object')
            result=run(spec)
            self.respond(200,result)
        except (ValueError,KeyError,TypeError) as e:
            self.respond(400,{'status':'blocked','barrier':{'stage':'request','diagnostic':str(e)}})


if __name__=='__main__':
    print(f'{ORIGIN} — reviewed code only; use an isolated Linux environment.')
    ThreadingHTTPServer(('127.0.0.1',PORT),Handler).serve_forever()
