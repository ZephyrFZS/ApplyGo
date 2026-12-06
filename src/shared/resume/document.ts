import {resumeBlocks,type ResumeBlock} from './structure';
import { hasLargeRaster, shouldOcrPage, textNeedsScanCheck } from './pdf-ocr-policy';
import { LocalOcr, makeOcrCanvas, checkOcrImage } from './ocr';
import { joinReadingOrderPages, orderDocxDocumentXml, orderPdfPageGlyphs, type PdfGlyph } from './reading-order';
import { BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
import { MAX_DOCUMENT_TEXT } from './limits';
export interface ExtractedDocument { format: 'pdf' | 'docx' | 'image'; text: string; warnings: string[];blocks?:ResumeBlock[] }
export function checkDocumentFile(name: string, size: number): 'pdf' | 'docx' | 'image' {
  if (!size) throw new Error('文件为空，请重新选择。');
  if (size > MAX_DOCUMENT_BYTES) throw new Error('文件超过 10 MiB，请先压缩或拆分。');
  const extension = name.split('.').pop()?.toLowerCase();
  if (extension === 'doc') throw new Error('旧版 DOC 暂不支持，请用 Word 另存为 DOCX 后导入。');
  if (['png', 'jpg', 'jpeg'].includes(extension ?? '')) return 'image';
  if (extension !== 'pdf' && extension !== 'docx') throw new Error('目前仅支持 PDF、DOCX 和 PNG／JPEG 图片。');
  return extension;
}
function check(signal: AbortSignal): void { signal.throwIfAborted(); }
async function extractDocx(file: File, signal: AbortSignal): Promise<ExtractedDocument> {
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false, useCompressionStream: true, strictness: 'strict' });
  const selected: FileEntry[] = [];
  let entries = 0; let declared = 0;
  const names = new Set<string>();
  try {
    for await (const entry of zip.getEntriesGenerator()) {
      check(signal);
      if (++entries > 1000) throw new Error('DOCX 内部文件过多，已停止解析。');
      if (names.has(entry.filename)) throw new Error('DOCX 存在重复文件，无法可靠读取。');
      names.add(entry.filename);
      if (entry.encrypted) throw new Error('不支持加密 DOCX，请先在 Word 中解除保护后另存。');
      if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 0) throw new Error('DOCX 内部大小无效。');
      declared += entry.uncompressedSize;
      if (declared > 50 * 1024 * 1024 || /vbaProject\.bin$/i.test(entry.filename)) throw new Error('DOCX 展开内容过大或包含宏，已停止解析。');
      if (!entry.directory && entry.filename === 'word/document.xml') selected.push(entry);
    }
    if (!names.has('[Content_Types].xml') || !names.has('word/document.xml')) throw new Error('文件不是完整 DOCX，或文件扩展名与内容不符。');
    selected.sort((a, b) => a.filename === 'word/document.xml' ? -1 : b.filename === 'word/document.xml' ? 1 : a.filename.localeCompare(b.filename));
    const orderedParts: Array<ReturnType<typeof orderDocxDocumentXml>> = []; let total = 0;
    for (const entry of selected) {
      if (entry.uncompressedSize > 2 * 1024 * 1024) throw new Error('DOCX 单个正文片段过大。');
      const chunks: Uint8Array[] = []; let size = 0;
      await entry.getData(new WritableStream<Uint8Array>({ write(chunk) {
        check(signal); size += chunk.byteLength; total += chunk.byteLength;
        if (size > 2 * 1024 * 1024 || total > 6 * 1024 * 1024) throw new Error('DOCX 正文展开超过安全大小，已停止解析。');
        chunks.push(chunk.slice());
      } }), { signal, checkCrc32: true, checkOverlappingEntry: true });
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      check(signal);
      const ordered = orderDocxDocumentXml(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      orderedParts.push(ordered);
      if (orderedParts.reduce((sum, part) => sum + part.text.length, 0) > MAX_DOCUMENT_TEXT) throw new Error('提取文本超过 20 万字符，请拆分文件。');
    }
    const joined = joinReadingOrderPages(orderedParts);
    const text = joined.text.trim();
    if (!text) throw new Error('DOCX 未提取到正文；图片型 Word 请另存为 PDF 或 PNG／JPEG 后进行 OCR。');
    const warnings = [
      '当前提取 DOCX 正文及表格文字。页眉页脚、批注、图片和附件不解析；请核对文本框与修订内容的顺序，链接只提取显示文字。',
      ...joined.warnings,
    ];
    return { format: 'docx', text, warnings, blocks: joined.blocks };
  } finally { await zip.close(); }
}
async function extractPdf(file: File, signal: AbortSignal, options: ImportOptions): Promise<ExtractedDocument> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  check(signal);
  pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdf.worker.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useWasm: false, maxImageSize: 20_000_000, canvasMaxAreaInBytes: 40_000_000, enableXfa: false, stopAtErrors: true, disableFontFace: true,
    cMapUrl: chrome.runtime.getURL('vendor/cmaps/'), cMapPacked: true, standardFontDataUrl: chrome.runtime.getURL('vendor/standard_fonts/'), verbosity: 0 });
  const cancel = () => { void task.destroy().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  const warnings = ['PDF 的多栏、表格和换行可能改变阅读顺序，请对照原简历核对。'];
  let ocr: LocalOcr | null = null; let ocrPages = 0;
  try {
    check(signal);
    const doc = await task.promise;
    if (doc.numPages > 50) throw new Error('PDF 超过 50 页，请拆分后导入。');
    const pageOrders: Array<ReturnType<typeof orderPdfPageGlyphs>> = []; let characters = 0;
    for (let number = 1; number <= doc.numPages; number++) {
      check(signal);
      const page = await doc.getPage(number);
      const reader = page.streamTextContent({ includeMarkedContent: false }).getReader();
      const glyphs: PdfGlyph[] = []; const unitViewport = page.getViewport({ scale: 1 }); let textInBody = false;
      try {
        while (true) {
          const chunk = await reader.read(); check(signal);
          if (chunk.done) break;
          for (const item of chunk.value.items) if ('str' in item) {
            characters += item.str.length + 1;
            if (characters > MAX_DOCUMENT_TEXT) throw new Error('提取文本超过 20 万字符，请拆分文件。');
            if (!item.str) continue;
            const point = unitViewport.convertToViewportPoint(item.transform[4], item.transform[5]);
            if (item.str.trim()) {
              const fraction = point[1]! / unitViewport.height;
              if (fraction > .18 && fraction < .82) textInBody = true;
            }
            glyphs.push({
              str: item.str,
              x: point[0]!,
              y: unitViewport.height - point[1]!,
              width: typeof item.width === 'number' ? item.width : undefined,
            });
          }
        }
      } finally { await reader.cancel().catch(() => undefined); }
      let ordered = orderPdfPageGlyphs(glyphs, unitViewport.width, number);
      let text = ordered.text.trim();
      let largeRaster = false;
      if (!options.forceOcr && text.replace(/\s/g, '').length >= 20 && textNeedsScanCheck(text, textInBody)) {
        const operators = await page.getOperatorList(); check(signal);
        largeRaster = hasLargeRaster(operators, pdfjs.OPS, Math.abs((page.view[2]! - page.view[0]!) * (page.view[3]! - page.view[1]!)));
      }
      if (shouldOcrPage(text, Boolean(options.forceOcr), textInBody, largeRaster)) {
        if (++ocrPages > 10) throw new Error('单次 OCR 最多 10 页，请拆分扫描 PDF。');
        options.progress?.(`正在识别第 ${number} 页（本地 OCR）…`);
        ocr ??= new LocalOcr(signal, options.progress);
        const viewport = page.getViewport({ scale: 2 }); const canvas = makeOcrCanvas(viewport.width, viewport.height);
        const scale = canvas.width / viewport.width; const render = page.render({ canvas, viewport: page.getViewport({ scale: 2 * scale }), background: 'rgb(255,255,255)' });
        const cancelRender = () => render.cancel(); signal.addEventListener('abort', cancelRender, { once: true });
        try {
          await render.promise; check(signal);
          const recognized = await ocr.recognize(canvas);
          if (recognized.text.trim()) {
            text = recognized.text.trim();
            ordered = {
              text,
              blocks: resumeBlocks(text, 'pdf').map((block) => ({ ...block, source: { ...block.source, page: number } })),
              reordered: false,
              warnings: [],
            };
            warnings.push(`第 ${number} 页使用 OCR，置信度约 ${Math.round(recognized.confidence)}%，按单栏逐行识别，请核对姓名、数字、日期及多栏阅读顺序。`);
          }
          else warnings.push(`第 ${number} 页 OCR 未识别到文字，请人工检查。`);
        } finally { signal.removeEventListener('abort', cancelRender); canvas.width = 0; canvas.height = 0; }
      }
      pageOrders.push(ordered);
      warnings.push(...ordered.warnings);
      page.cleanup();
      if (pageOrders.reduce((sum, value) => sum + value.text.length, 0) > MAX_DOCUMENT_TEXT) throw new Error('提取文本超过 20 万字符，请拆分文件。');
    }
    const joined = joinReadingOrderPages(pageOrders);
    const text = joined.text.trim();
    if (!text) throw new Error('OCR 未识别到可用文字，请提供更清晰的扫描件或文字型简历。');
    return { format: 'pdf', text, warnings, blocks: joined.blocks };
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    if (['InvalidPDFException', 'FormatError', 'UnknownErrorException'].includes((error as Error).name)) throw new Error('PDF 结构损坏或不受支持，请重新导出后导入。');
    if ((error as Error).name === 'PasswordException') throw new Error('不支持加密 PDF，请先解除密码保护后导入。');
    throw error;
  } finally { ocr?.close(); signal.removeEventListener('abort', cancel); await task.destroy().catch(() => undefined); }
}
export interface ImportOptions { forceOcr?: boolean; progress?: (text: string) => void }
async function extractImage(file: File, signal: AbortSignal, options: ImportOptions): Promise<ExtractedDocument> {
  const bytes = new Uint8Array(await file.arrayBuffer()); checkOcrImage(bytes); check(signal);
  const bitmap = await createImageBitmap(file); let canvas: HTMLCanvasElement | null = null; let ocr: LocalOcr | null = null;
  try {
    check(signal); canvas = makeOcrCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d'); if (!context) throw new Error('浏览器不支持图片渲染。');
    context.fillStyle = 'white'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    ocr = new LocalOcr(signal, options.progress); const result = await ocr.recognize(canvas);
    if (!result.text.trim()) throw new Error('OCR 未识别到可用文字，请提供更清晰的图片。');
    if (result.text.length > MAX_DOCUMENT_TEXT) throw new Error('OCR 文字超过 20 万字符。');
    return { format: 'image', text: result.text.trim(), warnings: [`本地 OCR 置信度约 ${Math.round(result.confidence)}%，按单栏逐行识别，请核对姓名、数字、日期及多栏阅读顺序。`] };
  } finally { ocr?.close(); bitmap.close(); if (canvas) { canvas.width = 0; canvas.height = 0; } }
}
export async function extractResumeDocument(file: File, outer: AbortSignal, options: ImportOptions = {}): Promise<ExtractedDocument> {
  const format = checkDocumentFile(file.name, file.size);
  const controller = new AbortController();
  const abort = () => controller.abort(new Error('解析已取消。'));
  outer.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error('解析超过 120 秒，请拆分文件后重试。')), 120_000);
  let rejectAbort!: (reason: unknown) => void;
  const cancelled = new Promise<never>((_, reject) => { rejectAbort = reject; });
  void cancelled.catch(() => undefined);
  const onAbort = () => rejectAbort(controller.signal.reason);
  controller.signal.addEventListener('abort', onAbort, { once: true });
  try {
    if (outer.aborted) abort(); check(controller.signal);
    const header = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
    if (format === 'pdf' ? !new TextDecoder().decode(header).includes('%PDF-') : format === 'docx' ? header[0] !== 0x50 || header[1] !== 0x4b : false) throw new Error('文件内容与扩展名不符，或文件已损坏。');
    const result=await Promise.race([format === 'pdf' ? extractPdf(file, controller.signal, options) : format === 'image' ? extractImage(file, controller.signal, options) : extractDocx(file, controller.signal), cancelled]);
    return { ...result, blocks: result.blocks?.length ? result.blocks : resumeBlocks(result.text, result.format) };
  } finally { clearTimeout(timer); outer.removeEventListener('abort', abort); controller.signal.removeEventListener('abort', onAbort); }
}
