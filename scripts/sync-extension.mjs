/**
 * 把 dist/ 同步到唯一交付目录：outputs/ApplyGo-extension
 *
 * 历史上曾复制到 work/outputs、会话根 outputs、以及 ApplyFlow-import-auth-extension
 * 旧名，导致 Chrome 加载到过期副本。现在只维护仓库内这一份。
 */
import { access, copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, cleanDir } from './build-lib.mjs';

/** 唯一 Chrome「加载已解压的扩展」交付目录（相对仓库根）。 */
export const CANONICAL_EXTENSION_DIR = path.join(ROOT, 'outputs', 'ApplyGo-extension');

async function pathExists(target) {
  try {
    await access(target, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function copyDir(from, to) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) await copyDir(src, dest);
    else await copyFile(src, dest);
  }
}

async function readManifestVersion(dir) {
  const raw = await readFile(path.join(dir, 'manifest.json'), 'utf8');
  return JSON.parse(raw).version;
}

/**
 * @param {string} [outdir]
 * @returns {Promise<{ version: string; synced: string[]; skipped: string[] }>}
 */
export async function syncExtensionDeliverables(outdir = path.join(ROOT, 'dist')) {
  if (!(await pathExists(path.join(outdir, 'manifest.json')))) {
    throw new Error(`缺少 ${outdir}/manifest.json，请先 npm run build`);
  }
  const version = await readManifestVersion(outdir);
  const dest = CANONICAL_EXTENSION_DIR;
  await mkdir(path.dirname(dest), { recursive: true });
  await cleanDir(dest);
  await copyDir(outdir, dest);
  const got = await readManifestVersion(dest);
  if (got !== version) {
    throw new Error(`同步后版本不一致: ${dest} 期望 ${version} 实际 ${got}`);
  }
  await writeFile(
    path.join(ROOT, 'outputs', 'APPLYGO-LOAD-THIS.txt'),
    [
      `简投 ApplyGo 唯一交付包版本：${version}`,
      `生成时间：${new Date().toISOString()}`,
      '',
      'Chrome 开发者模式请只加载这一目录：',
      `  ${dest}`,
      '',
      '（开发调试也可直接加载 dist/，内容与上者相同。）',
      `  ${outdir}`,
      '',
      '不要再复制到 work/outputs 或会话根实体目录。',
      '若 Chrome 仍显示旧路径 ApplyFlow-import-auth-extension，应为指向本目录的软链，可继续「重新加载」。',
      '新安装请直接选上面的 ApplyGo-extension。',
      '更新后务必在 chrome://extensions 点「重新加载」，再硬刷新招聘页。',
      '',
    ].join('\n'),
    'utf8',
  );
  return { version, synced: [dest], skipped: [] };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const result = await syncExtensionDeliverables();
  console.log(`[sync-extension] 唯一交付目录 → ${result.version}`);
  for (const dest of result.synced) console.log(`  ✓ ${dest}`);
}
