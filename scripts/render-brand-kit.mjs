import { chromium } from '@playwright/test';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.APPLYGO_BRAND_DIR;
if (!output) throw Error('APPLYGO_BRAND_DIR required');
await mkdir(output, { recursive: true });
const mark = await readFile(path.join(root, 'assets/branding/applygo-mark.svg'), 'utf8');
const nested = mark.replace('<svg ', '<svg x="8" y="16" width="128" height="128" ');
const wordmark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 160">${nested}<g fill="#192a30" font-family="PingFang SC, Noto Sans CJK SC, sans-serif"><text x="164" y="84" font-size="62" font-weight="650">简投</text><text x="316" y="82" font-size="48" font-weight="600" letter-spacing="-1">ApplyGo</text><text x="166" y="122" font-size="20" fill="#6b756e">让投递更简单</text></g></svg>`;
await writeFile(path.join(root, 'assets/branding/applygo-wordmark.svg'), wordmark + '\n');
await writeFile(path.join(output, 'ApplyGo-logo.svg'), mark);
await writeFile(path.join(output, 'ApplyGo-wordmark.svg'), wordmark);
for (const size of [16, 32, 48, 128]) await copyFile(path.join(root, `public/icons/icon-${size}.png`), path.join(output, `ApplyGo-icon-${size}.png`));
const data = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const browser = await chromium.launch({ channel: 'chromium' });
try {
 const page = await browser.newPage({ deviceScaleFactor: 1 });
 for (const [name, svg, width, height] of [['ApplyGo-logo-1024.png', mark, 1024, 1024], ['ApplyGo-wordmark.png', wordmark, 1280, 320]]) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  await page.screenshot({ path: path.join(output, name), omitBackground: true });
 }
 await page.setViewportSize({ width: 1200, height: 760 });
 await page.setContent(`<style>*{box-sizing:border-box}body{margin:0;background:#fbf6ef;color:#192a30;font-family:'PingFang SC',sans-serif;padding:56px 68px}.eyebrow{font-size:13px;letter-spacing:3px;color:#a25438}.hero{display:flex;align-items:center;gap:62px;margin:50px 0 55px}.symbol{width:230px;height:230px}.word{width:650px;height:auto}.rule{border-top:1px solid #ddd6cc}.bottom{display:grid;grid-template-columns:1fr 1fr 1fr;gap:36px;margin-top:34px}h3{font-size:18px;margin:0 0 12px}p{font-size:14px;line-height:1.8;color:#6b756e;margin:0}.mini{display:flex;align-items:center;gap:18px;margin-top:20px}.swatch{display:inline-block;width:30px;height:30px;border-radius:8px;margin:16px 8px 0 0}.footer{position:absolute;bottom:40px;color:#92897c;font-size:12px}</style><div class="eyebrow">简投 · APPLYGO / 品牌标识</div><div class="hero"><img class="symbol" src="${data(mark)}"><img class="word" src="${data(wordmark.replace(nested, ''))}"></div><div class="rule"></div><div class="bottom"><section><h3>起飞勾</h3><p>把核对完成的勾，连接为向右上方出发的箭头。<br>从“准备好了”到“出发吧”，一个符号完成。</p></section><section><h3>暖橙 × 深墨</h3><p>暖橙传达行动，深墨保持清晰与可信。</p><span class="swatch" style="background:#ed653f"></span><span class="swatch" style="background:#192a30"></span><span class="swatch" style="background:#fffdf5;border:1px solid #ddd6cc"></span></section><section><h3>小，也能一眼认出</h3><p>简洁轮廓，在浏览器工具栏保持辨识度。</p><div class="mini">${[16,32,48].map((size)=>`<img src="${data(mark)}" width="${size}" height="${size}">`).join('')}</div></section></div><div class="footer">简投 ApplyGo · 让投递更简单 · SVG 可编辑 / 本地素材</div>`);
 await page.screenshot({ path: path.join(output, 'ApplyGo-brand-preview.png') });
 console.log('PASS: editable SVG, transparent PNG, toolbar sizes and brand preview exported.');
} finally { await browser.close(); }
