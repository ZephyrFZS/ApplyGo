import { cp, mkdir, readFile, readdir, rename, writeFile, lstat, chmod } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './build-lib.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function inventory(root, prefix = '') {
  const result = {};
  for (const entry of await readdir(path.join(root, prefix), { withFileTypes: true })) {
    const relative = path.posix.join(prefix, entry.name);
    if (entry.isSymbolicLink()) throw new Error('恢复资产不能包含软链接');
    if (entry.isDirectory()) Object.assign(result, await inventory(root, relative));
    else if (entry.isFile()) result[relative] = digest(await readFile(path.join(root, relative)));
    else throw new Error('恢复资产含非常规文件');
  }
  return result;
}
async function makeReadonly(root) {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) await makeReadonly(file);
    else await chmod(file, 0o444);
  }
  await chmod(root, 0o555);
}
async function makeWritable(root) {
  await chmod(root, 0o755);
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) await makeWritable(file);
    else await chmod(file, 0o644);
  }
}
export async function archiveExtension(source, base) {
  const manifest = JSON.parse(await readFile(path.join(source, 'manifest.json'), 'utf8'));
  const files = await inventory(source);
  await mkdir(base, { recursive: true });
  const archive = path.join(base, `${manifest.version}-${randomUUID()}`);
  await mkdir(archive);
  await cp(source, path.join(archive, 'extension'), { recursive: true });
  await writeFile(path.join(archive, 'inventory.json'), JSON.stringify({ version: manifest.version, permissions: manifest.permissions ?? [], files }, null, 2));
  await verifyArchive(archive);
  await makeReadonly(archive);
  return archive;
}
export async function verifyArchive(archive) {
  if ((await lstat(archive)).isSymbolicLink() || (await lstat(path.join(archive, 'extension'))).isSymbolicLink()) throw new Error('恢复路径不能为软链接');
  const expected = JSON.parse(await readFile(path.join(archive, 'inventory.json'), 'utf8'));
  const actual = await inventory(path.join(archive, 'extension'));
  const keys = Object.keys(expected.files).sort();
  if (JSON.stringify(keys) !== JSON.stringify(Object.keys(actual).sort()) || keys.some(key => actual[key] !== expected.files[key])) throw new Error('归档哈希校验失败');
  const manifest = JSON.parse(await readFile(path.join(archive, 'extension/manifest.json'), 'utf8'));
  if (manifest.version !== expected.version || JSON.stringify(manifest.permissions ?? []) !== JSON.stringify(expected.permissions)) throw new Error('归档版本或权限校验失败');
  return expected;
}
export async function restoreExtension(archive, destination) {
  const expected = await verifyArchive(archive);
  const status = await lstat(destination);
  if (!status.isDirectory() || status.isSymbolicLink()) throw new Error('生产目录必须是实体目录');
  const parent = path.dirname(destination);
  const stage = path.join(parent, `.applygo-restore-${randomUUID()}`);
  const previous = path.join(path.dirname(archive), `replaced-${randomUUID()}`);
  await cp(path.join(archive, 'extension'), stage, { recursive: true });
  await makeWritable(stage);
  const staged = await inventory(stage);
  if (Object.keys(expected.files).some(key => staged[key] !== expected.files[key]) || Object.keys(staged).length !== Object.keys(expected.files).length) throw new Error('恢复副本校验失败');
  await rename(destination, previous);
  try {
    await rename(stage, destination);
    const restored = await inventory(destination);
    if (Object.keys(restored).length !== Object.keys(expected.files).length || Object.keys(restored).some(key => restored[key] !== expected.files[key])) throw new Error('恢复后校验失败');
  } catch (error) {
    // Keep the last installed directory available even if installation or post-check failed.
    try { await rename(destination, stage); } catch (moveError) { if (moveError.code !== 'ENOENT') throw moveError; }
    await rename(previous, destination);
    throw error;
  }
  // Keep the replaced package for recovery too. It is never a Chrome load directory.
  return { version: expected.version, previous };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [command, supplied] = process.argv.slice(2);
  const production = path.join(ROOT, 'outputs/ApplyGo-extension');
  const base = path.join(ROOT, 'work/rollback');
  if (command === 'archive') console.log(await archiveExtension(production, base));
  else if (command === 'check' || command === 'restore') {
    const archive = path.resolve(supplied ?? '');
    if (!archive.startsWith(base + path.sep)) throw new Error('只接受 work/rollback 下的恢复归档');
    console.log(command === 'check' ? await verifyArchive(archive).then(value => ({ version: value.version, files: Object.keys(value.files).length })) : await restoreExtension(archive, production));
    if (command === 'restore') console.log('请在 Chrome 重新加载扩展，再刷新招聘页；网页已保存内容仍需核对。');
  } else throw new Error('用法: node scripts/extension-rollback.mjs archive | check <归档目录> | restore <归档目录>');
}
