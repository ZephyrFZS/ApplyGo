/** Tesseract.js 7.0.0 worker protocol, pinned with its bundled core/language assets.
 * Owning the worker directly permits immediate cancellation even during language initialization. */
export class LocalOcr {
  private readonly worker = new Worker(chrome.runtime.getURL('vendor/ocr/worker.min.js'));
  private next = 0;
  private readonly waiting = new Map<string, { resolve: (value: unknown) => void; reject: (reason: unknown) => void }>();
  private initialized = false;
  private stopped = false;
  private readonly abort = () => this.close(this.signal.reason ?? new Error('OCR 已取消。'));
  constructor(private readonly signal: AbortSignal, private readonly progress: (text: string) => void = () => undefined) {
    this.worker.onmessage = ({ data }: MessageEvent<{ jobId: string; status: string; data: { status?: string; progress?: number } }>) => {
      const pending = this.waiting.get(data.jobId); if (!pending) return;
      if (data.status === 'progress') { if (data.data.status === 'recognizing text') this.progress(`本地 OCR 识别中 ${Math.round((data.data.progress ?? 0) * 100)}%`); return; }
      this.waiting.delete(data.jobId);
      if (data.status === 'resolve') pending.resolve(data.data); else pending.reject(new Error('本地 OCR 执行失败，请检查图片质量后重试。'));
    };
    this.worker.onerror = (event) => { event.preventDefault(); this.close(new Error('本地 OCR 引擎加载失败，请重新加载扩展。')); };
    signal.addEventListener('abort', this.abort, { once: true });
    if (signal.aborted) this.abort();
  }
  private call(action: string, payload: unknown): Promise<unknown> {
    this.signal.throwIfAborted();
    if (this.stopped) return Promise.reject(new Error('OCR 已停止。'));
    const jobId = `ocr-${++this.next}`;
    return new Promise((resolve, reject) => { this.waiting.set(jobId, { resolve, reject }); this.worker.postMessage({ workerId: 'applygo-local', jobId, action, payload }); });
  }
  async recognize(canvas: HTMLCanvasElement): Promise<{ text: string; confidence: number }> {
    if (!this.initialized) {
      this.progress('正在加载本地中英文 OCR 模型…');
      await this.call('load', { options: { lstmOnly: true, corePath: chrome.runtime.getURL('vendor/ocr/core'), logging: false } });
      await this.call('loadLanguage', { langs: 'chi_sim+eng', options: { langPath: chrome.runtime.getURL('vendor/ocr/lang'), cacheMethod: 'none', gzip: true, lstmOnly: true } });
      await this.call('initialize', { langs: 'chi_sim+eng', oem: 1, config: { preserve_interword_spaces: '1' } });
      this.initialized = true;
    }
    this.signal.throwIfAborted();
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('图片转换失败。')), 'image/png'));
    const image = new Uint8Array(await blob.arrayBuffer());
    return await this.call('recognize', { image, options: { tessedit_pageseg_mode: '6' }, output: { text: true } }) as { text: string; confidence: number };
  }
  close(reason: unknown = new Error('OCR 已结束。')): void {
    if (this.stopped) return; this.stopped = true; this.signal.removeEventListener('abort', this.abort); this.worker.terminate();
    for (const pending of this.waiting.values()) pending.reject(reason); this.waiting.clear();
  }
}
export function makeOcrCanvas(width: number, height: number): HTMLCanvasElement {
  if (!Number.isFinite(width * height) || width <= 0 || height <= 0) throw new Error('图片尺寸无效。');
  const scale = Math.min(1, 3200 / Math.max(width, height), Math.sqrt(10_000_000 / (width * height)));
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale)); return canvas;
}
/** Check compressed image dimensions before allocating the decoded bitmap. */
export function checkOcrImage(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let width = 0; let height = 0;
  if (bytes.length >= 24 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) { width = view.getUint32(16); height = view.getUint32(20); }
  else if (bytes[0] === 255 && bytes[1] === 216) {
    for (let index = 2; index + 8 < bytes.length;) {
      if (bytes[index] !== 255) break;
      const marker = bytes[index + 1]!;
      if (marker === 255) { index++; continue; }
      if (marker === 217 || marker === 218) break;
      const length = view.getUint16(index + 2);
      if (length < 2 || index + 2 + length > bytes.length) break;
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) { height = view.getUint16(index + 5); width = view.getUint16(index + 7); break; }
      index += length + 2;
    }
  }
  if (!width || !height) throw new Error('图片不是支持的 PNG／JPEG，或文件已损坏。');
  if (width * height > 20_000_000 || width > 16000 || height > 16000) throw new Error('图片超过 2000 万像素，请缩小后进行 OCR。');
}
