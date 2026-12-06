# Third-Party Notices

The built ApplyGo extension includes the following third-party software.

## ApplyKit (upstream foundation)

ApplyGo is derived from ApplyKit: <https://github.com/DeepestWind/ApplyKit>.
Copyright (c) 2026 ApplyKit contributors. Licensed under the MIT License;
the complete upstream license is retained in LICENSE.
ApplyKit supplied the initial Chrome extension framework, profile and application
record management, field scanning/planning/execution/readback pipeline, and the
initial Moka, Beisen and Feishu adapters. We thank DeepestWind and the ApplyKit
contributors for this foundation.

ApplyGo continues development of this foundation with substantial feature and
interaction changes, including resume document import and local OCR, optional
user-configured AI, draft and fact-review workflows, local data protection, and
further workbench, control-handling and verification improvements. These later
changes are maintained in ApplyGo; current capabilities and validation limits
are documented by this project. Upstream authorship and license notices remain
preserved.

## Zod 4.6.7

Project: <https://github.com/colinhacks/zod>

MIT License

Copyright (c) 2025 Colin McDonnell

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Mozilla PDF.js 6.5.438

Project: https://github.com/mozilla/pdf.js
Copyright 2024 Mozilla Foundation. Bundled/minified for this extension; no remote loader or renderer is used.

License: Apache-2.0. Full license is distributed as vendor/PDFJS-LICENSE.txt.
PDF.js worker and CMaps are bundled locally. Standard font and CMap license files are retained in their bundled directories.

## zip.js 2.25.0

Project: https://github.com/gildas-lormeau/zip.js
License: BSD-3-Clause. Full copyright, conditions and disclaimer are distributed as vendor/ZIPJS-LICENSE.txt.

## Tesseract.js / tesseract.js-core 7.0.0

Projects: https://github.com/naptha/tesseract.js and https://github.com/naptha/tesseract.js-core
License: Apache-2.0. Unmodified local worker, LSTM core variants and WASM binaries are distributed under vendor/ocr. Full licenses are TESSERACT-LICENSE.txt, CORE-LICENSE.txt and WORKER-LICENSES.txt. ApplyGo uses the pinned worker message protocol to support cancellation during initialization; upstream worker/core files are not modified.

## Chinese Simplified and English OCR language data

Packages: @tesseract.js-data/chi_sim 1.0.0 and @tesseract.js-data/eng 1.0.0, using 4.0.0_best_int traineddata.
Repository: https://github.com/naptha/tessdata ; traineddata upstream https://github.com/tesseract-ocr/tessdata_best .
Language data is Apache-2.0 (see the upstream repository LICENSE and bundled CORE-LICENSE.txt for the full Apache-2.0 terms). NPM package metadata declares MIT for the package wrappers; author and package metadata are preserved in vendor/ocr/lang/*-package.json with the package README. No user images or documents are part of these model assets.
