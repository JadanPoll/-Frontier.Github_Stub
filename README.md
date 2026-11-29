Point to any repo and run its critical or sections you are most interested in and 
stubbing its call graph or providing your own implementations of things the critical section you are interested in.
If it fails it should at the very least output the hard barrier to completing it is.

## Investigation and first runnable probe

- [investigation.json](investigation.json): RSM question tree, inherited evidence, competing mechanisms, first C certificate and next experiments. Compatible with the ordinary RSM viewer node shape.
- [probe.py](probe.py): native Linux/GNU-style C/C++ compile/link/run probe with explicit replacement sources and exact stage diagnostics. It does not automatically infer stubs, fetch repositories, or certify arbitrary behavior. Run reviewed code in a sandbox; the subprocess runner is not a security sandbox.
- [experiments/zlib-boundary.sh](experiments/zlib-boundary.sh): reproduce the missing dependency vs false-success stub vs real dependency comparison. Requires GCC, Python, Git and zlib development headers/library, plus reviewed zlib v1.3.1 source. `bash experiments/zlib-boundary.sh /path/to/zlib ./reports`.

The first experiment's function bodies were run from a local transcription; the reproduction script checks the original upstream blob. The script against a full checkout has not yet been executed in this environment.

Example: `python3 probe.py --source target.c --driver driver.c --stub replacement.c --cflag=-Iinclude --ldflag=-lm`. The driver defines the behavior oracle; a zero exit means only that the supplied driver passed.

## Minimal repository-first interface

`python3 serve.py` then open `http://127.0.0.1:8765`. Open a public GitHub repository, pick a C/C++ translation unit, provide a driver, and Run. Replacement source and build options are under one disclosure. GitHub discovery pins the default branch commit before execution. The zlib default offers a sample driver and links to the installed libz; remove `-lz` to expose the link barrier. Repository source is fetched by the runner, not executed in browser JavaScript. Static hosting supports discovery only.

**Security:** The native runner executes selected source and compiler options with your process's permissions. It is loopback-only, not an execution sandbox. Use a disposable isolated Linux environment and reviewed sources. Do not deploy it as a public service. Private repos, non-default refs, generated headers, build-system reconstruction and automatic stub generation are not yet implemented. The UI is not yet browser-tested.
