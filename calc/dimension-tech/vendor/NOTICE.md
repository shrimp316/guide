# Brotli support

Vendored `brotli-wasm` 3.0.1 by HTTP Toolkit, Apache-2.0.

- Source and API documentation: https://github.com/httptoolkit/brotli-wasm
- Package: https://www.npmjs.com/package/brotli-wasm/v/3.0.1
- Original license: [package/LICENSE](package/LICENSE)
- The `pkg.web` ES-module loader and WebAssembly are unmodified.
- The decoder runs locally in the browser; no preset is sent to a server.

The studio exporter uses a valid Brotli stored meta-block for its fixed 15-byte
bitmap. It may produce different compressed bytes from the game's compressor,
but the decompressed node bitmap is identical. Tests independently decode every
single-node export with Node's Brotli implementation and the vendored WASM.
