// El worker de pdf.js (build legacy) con su polyfill ANTES: los imports se evalúan en este orden.
import './polyfillPdf.js'
import 'pdfjs-dist/legacy/build/pdf.worker.min.mjs'
