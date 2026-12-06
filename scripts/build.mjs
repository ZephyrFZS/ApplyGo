import { archiveExtension } from './extension-rollback.mjs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT, cleanDir, bundle, copyPublic, verifyManifestReferences, dirSize } from './build-lib.mjs';
import { syncExtensionDeliverables } from './sync-extension.mjs';

const watch = process.argv.includes('--watch');
const outdir = path.join(ROOT, 'dist');

// Snapshot the currently installed package before a production build can replace it.
const installed = path.join(ROOT, 'outputs/ApplyGo-extension');
if (existsSync(path.join(installed, 'manifest.json'))) {
  console.log(`[rollback] 已归档旧生产包 ${await archiveExtension(installed, path.join(ROOT, 'work/rollback'))}`);
}
await cleanDir(outdir);
const manifest = await copyPublic(outdir);
await bundle({ outdir, watch, sourcemap: watch, minify: !watch });

if (watch) {
  // watch 首包也同步交付目录，避免开发时 Chrome 仍指着过期 outputs。
  const synced = await syncExtensionDeliverables(outdir);
  console.log(`[build] watching src/ ... dist/ 与 ${synced.synced.length} 个交付目录已是 ${synced.version}；改代码后需在 chrome://extensions 重新加载`);
} else {
  await verifyManifestReferences(outdir, manifest);
  const forbidden = ['tabs', 'history', 'cookies', 'debugger', 'downloads', '<all_urls>'];
  const declared = [...(manifest.permissions ?? []), ...(manifest.host_permissions ?? [])];
  const leaked = declared.filter((p) => forbidden.includes(p));
  if (leaked.length > 0) throw new Error(`生产 manifest 不应包含权限: ${leaked.join(', ')}`);
  if (manifest.host_permissions) throw new Error('生产 manifest 不应声明 host_permissions');
  const synced = await syncExtensionDeliverables(outdir);
  console.log(`[build] dist/ 完成，${(await dirSize(outdir) / 1024).toFixed(1)} KiB，权限: ${declared.join(', ')}`);
  console.log(`[build] 唯一交付目录 → ${synced.version}`);
  for (const dest of synced.synced) console.log(`  ✓ ${dest}`);
}
