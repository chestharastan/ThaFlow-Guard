/* ThaFlow embed hook for ThaOCR.
   Loaded by public/thaocr/index.html after the OCR modules and before app.js boots (scripts/sync-thaocr.mjs adds
   the tag). It keeps the copied OCR site unchanged and adjusts it from outside, in two ways:

   1. Libraries come from the app, not from a CDN. onnxruntime-web, pdf.js, pdf-lib, docx and harfbuzzjs are npm
      packages pinned in package.json and copied to thaocr/vendor/ at build time (angular.json). No remote script
      runs inside the desktop app; only the ONNX model files are fetched (once) from Hugging Face.
   2. Inside ThaFlow's window the OCR's own sidebar and top bar are hidden (embed.css): ThaFlow's sidebar, theme
      button, save dialogs and drag and drop take their place (src/app/features/ocr/ocr-host.service.ts). */
(function () {
  "use strict";
  var abs = function (path) { return new URL(path, location.href).href; };
  var T = window.ThaOCR;

  if (T && T.config) {
    T.config.ortBase = "vendor/ort/";
    T.config.pdfBase = "vendor/pdfjs/";
  }
  if (window.ThaExport && ThaExport.config) {
    ThaExport.config.docx = "vendor/docx/index.iife.js";
    ThaExport.config.harfbuzz = abs("vendor/harfbuzzjs/index.mjs");  // import() needs a full URL, not a bare name
  }
  if (window.ThaPdfTools && ThaPdfTools.config) ThaPdfTools.config.pdfLib = "vendor/pdf-lib/pdf-lib.min.js";

  // The reading engine ships with the app, so it is never part of "what is still to download".
  if (T && T.RUNTIME_BYTES) T.RUNTIME_BYTES = {wasm: 0, webgpu: 0};
  if (T && typeof T.isCached === "function") {
    var isCached = T.isCached;
    T.isCached = function (url) { return /^vendor\//.test(String(url)) ? Promise.resolve(true) : isCached(url); };
  }

  var framed = false;
  try { framed = window.parent !== window && !!window.parent.document; } catch (e) { framed = false; }
  if (framed) document.documentElement.classList.add("embed");
})();
