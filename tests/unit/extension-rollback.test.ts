import { expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
// @ts-expect-error Node-only recovery script has no declaration file.
import { archiveExtension, restoreExtension, verifyArchive } from '../../scripts/extension-rollback.mjs';

it('归档恢复精确移除新包文件，篡改归档在修改生产目录前被拒绝', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'applygo-rollback-'));
  const production = path.join(root, 'production'); await mkdir(production);
  await writeFile(path.join(production, 'manifest.json'), JSON.stringify({version:'0.16.52',permissions:['storage']}));
  await writeFile(path.join(production, 'content.js'), 'old');
  const archive = await archiveExtension(production, path.join(root, 'archives'));
  await writeFile(path.join(production, 'content.js'), 'new');
  await writeFile(path.join(production, 'new-file.js'), 'new');
  const restored = await restoreExtension(archive, production);
  expect(restored.version).toBe('0.16.52');
  expect(await readFile(path.join(production, 'content.js'), 'utf8')).toBe('old');
  await expect(readFile(path.join(production, 'new-file.js'))).rejects.toThrow();
  expect(await readFile(path.join(restored.previous, 'content.js'), 'utf8')).toBe('new');
  await chmod(path.join(archive, 'extension/content.js'), 0o644);
  await writeFile(path.join(archive, 'extension/content.js'), 'tampered');
  await expect(verifyArchive(archive)).rejects.toThrow('哈希');
  await expect(restoreExtension(archive, production)).rejects.toThrow('哈希');
  expect(await readFile(path.join(production, 'content.js'), 'utf8')).toBe('old');
});
