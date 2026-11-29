Point at any repository and run the critical sections you care about, replacing irrelevant or unavailable dependencies. When blocked, expose the precise observed barrier.

## Browser C — v0.3

Open [index.html](index.html) from any static HTTPS host (GitHub Pages, raw.githack, or a local **static** web server). No native compiler or execution service. The default public zlib repository opens automatically; the browser pins its commit, selects `adler32.c`, discovers functions via Clang AST, and prepares an independent Adler-32 witness (`Wikipedia` -> `0x11e60398`). Press Run. The compiler is downloaded on first use from a pinned YoWASP CDN package.

- Choose a C file, then a discovered function. References distinguish retained local functions, external declarations, global state and indirect calls.
- The driver includes the original translation unit to reach static functions. For non-main targets the original `main` is renamed. LLD removes unused sections; report actual missing symbols.
- Dependencies are actionable rows beside the experiment. After link failure, a bounded search checks up to 24 likely C files for candidate definitions. Select Keep to compile the original file or Replace to edit a typed trap where supported. Candidates are lexical hints, not verified definitions. Eligible unresolved functions can receive editable trap replacements; these intentionally do not implement behavior. A passing driver means only that the supplied witness returned zero.
- Compilation and execution happen in a cancellable Web Worker. The WASI host provides stdio, clocks and random bytes, not files or networking. Private repositories, generated headers, complex build systems, C++, and whole-repository semantic indexing are not implemented yet. Header discovery follows literal includes in the pinned repository; compiler diagnostics remain authoritative.

[Investigation tree](investigation.json) · [Compiler analysis](analysis.mjs) · [Browser worker](compiler-worker.mjs)

Toolchain: YoWASP Clang 21.1.4-3 (Apache-2.0 with LLVM exceptions). WASI host: Devtoolry, MIT, vendored with license. The earlier native runner is historical and is not used by the browser. The v0.2 browser integration passed Chromium CI. v0.3 is an exploratory UI iteration; no tests run for it. CI is manual-only. Safari remains unverified.
