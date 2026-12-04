# Licenses of code compiled into the app

The app's two WebAssembly files, HiGHS's (from the [highs](https://www.npmjs.com/package/highs) package) and the barcode reader's (from [zxing-wasm](https://www.npmjs.com/package/zxing-wasm)), contain code whose licenses those packages don't include. This folder has verbatim copies of them. The build (`scripts/licensesPlugin.ts`) adds them to the app's "Open-source licenses" page, `licenses.html`, after the licenses of the packages themselves, which it takes from `node_modules`.

| File | Code | Copied from |
|---|---|---|
| `zxing-wasm-cpp.txt` | [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp) and zxing-wasm's C++ bindings, compiled into the barcode reader (Apache License 2.0) | [zxing-wasm's src/cpp/LICENSE](https://github.com/Sec-ant/zxing-wasm/blob/main/src/cpp/LICENSE) |
| `emscripten.txt` | [Emscripten](https://emscripten.org)'s runtime, in both WebAssembly files and the JavaScript that loads them (MIT) | [Emscripten's LICENSE](https://github.com/emscripten-core/emscripten/blob/main/LICENSE) |
| `musl.txt` | The [musl](https://musl.libc.org) C library, which Emscripten compiles into both files (MIT) | [Emscripten's copy of musl's COPYRIGHT](https://github.com/emscripten-core/emscripten/blob/main/system/lib/libc/musl/COPYRIGHT) |

The LLVM libraries Emscripten also compiles in (libc++, libc++abi, compiler-rt) are under the Apache License 2.0 with LLVM exceptions, which don't ask for notices when they're compiled into a program. zxing-wasm's barcode *writer*, which includes zint (BSD license), isn't part of the app.
