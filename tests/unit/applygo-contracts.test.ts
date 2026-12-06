import { beforeAll, describe, expect, it } from 'vitest';
import { authorizeFill, domainAllowed, normalizeDomain, type FieldAuthorization } from '../../src/shared/applygo/authorization';
import { ConfirmationGrants, type ConfirmationContext } from '../../src/background/confirmations';
import { decryptVault, encryptVault, encryptWithSession, unlockVault, type VaultEnvelope } from '../../src/shared/applygo/vault-format';

const metadata: FieldAuthorization = { fillPolicy: 'auto', confirmedAt: '2026-11-18T00:00:00.000Z', sensitive: false, decisionField: false, applicableDomains: ['jobs.example.com'] };
const decision = (over: Partial<FieldAuthorization> = {}, value: unknown = '答案', extra = {}) => authorizeFill({ metadata: { ...metadata, ...over }, value, origin: 'https://jobs.example.com', blockedTarget: false, ...extra });

describe('标准字段和自定义字段共用的授权合同', () => {
  it.each([false, 0, '否'])('已确认且授权的值 %s 可以填写', (value) => expect(decision({}, value)).toEqual({ kind: 'allow' }));
  it.each([null, undefined, '', '  ', [], NaN, Infinity])('缺失或无效值 %s 不生成动作', (value) => expect(authorizeFill({ metadata, value, origin: 'https://jobs.example.com', blockedTarget: false })).toMatchObject({ kind: 'deny', reason: 'SOURCE_MISSING' }));
  it('保存答案和配置 auto 不能替代事实确认', () => expect(decision({ confirmedAt: null })).toMatchObject({ kind: 'deny', reason: 'UNCONFIRMED' }));
  it.each([{ sensitive: true }, { decisionField: true }, { fillPolicy: 'confirm' as const }])('敏感或需决策的项必须本次确认 %j', (over) => expect(decision(over)).toMatchObject({ kind: 'confirm' }));
  it('manual 不能通过手动重试或许可降低策略', () => expect(decision({ fillPolicy: 'manual', sensitive: true })).toMatchObject({ kind: 'deny', reason: 'MANUAL_ONLY' }));
  it('声明和提交等被禁止的目标不能靠已确认答案放行', () => expect(decision({}, '是', { blockedTarget: true })).toMatchObject({ kind: 'deny', reason: 'BLOCKED_TARGET' }));
  it('域名不适用时先拒绝，不弹出可以覆盖作用域的确认', () => expect(decision({ fillPolicy: 'confirm', applicableDomains: ['other.example.com'] })).toMatchObject({ kind: 'deny', reason: 'DOMAIN_MISMATCH' }));
  it('精确域名，大小写规范化，不隐含子域权限', () => {
    expect(domainAllowed('https://jobs.example.com', ['JOBS.EXAMPLE.COM'])).toBe(true);
    expect(domainAllowed('https://evil-jobs.example.com', ['jobs.example.com'])).toBe(false);
    expect(domainAllowed('https://child.jobs.example.com', ['jobs.example.com'])).toBe(false);
    expect(domainAllowed('https://jobs.example.com', ['jobs.example.com', '*.example.com'])).toBe(false);
    expect(domainAllowed('https://jobs.example.com/path', [])).toBe(false);
  });
  it.each(['https://example.com', '*.example.com', 'example.com:443', 'a@b.com', 'a/b', 'example.com?x', ' example.com', '-a.com', 'a..com'])('拒绝非 hostname %s', (domain) => expect(normalizeDomain(domain)).toBeNull());
});

const context: ConfirmationContext = { runId: 'r1', tabId: 1, documentId: 'doc1', origin: 'https://jobs.example.com', routeKey: '/apply', planRevision: 1, profileVersionId: 'p1', sourceKey: 'education:record2:school', fieldId: 'school2', fingerprint: 'fp1', valueDigest: 'a'.repeat(64) };
describe('本次确认与长期策略分离', () => {
  it('同一 token 只允许一次消费', () => {
    const grants = new ConfirmationGrants();
    const token = grants.issue(context);
    expect(grants.consume(token, context)).toBe(true);
    expect(grants.consume(token, context)).toBe(false);
  });
  it.each(Object.keys(context) as Array<keyof ConfirmationContext>)('上下文 %s 变化拒绝并销毁许可', (key) => {
    const grants = new ConfirmationGrants();
    const token = grants.issue(context);
    const altered = { ...context, [key]: typeof context[key] === 'number' ? Number(context[key]) + 1 : `${context[key]}-changed` };
    expect(grants.consume(token, altered)).toBe(false);
    expect(grants.consume(token, context)).toBe(false);
  });
  it('60 秒到期边界拒绝，不能无限期留在页面', () => {
    let now = 0;
    const grants = new ConfirmationGrants(() => now);
    const token = grants.issue(context);
    now = 60_000;
    expect(grants.consume(token, context)).toBe(false);
  });
  it('清理或重新创建实例不保留许可，签发时复制上下文', () => {
    const grants = new ConfirmationGrants();
    const input = { ...context };
    const token = grants.issue(input);
    input.tabId = 2;
    expect(grants.consume(token, context)).toBe(true);
    const another = grants.issue(context);
    grants.clear();
    expect(grants.consume(another, context)).toBe(false);
    expect(new ConfirmationGrants().consume(another, context)).toBe(false);
  });
});

describe('加密容器（不代表已有持久化接入）', () => {
  const passphrase = ' local-test-passphrase ';
  let envelope: VaultEnvelope;
  beforeAll(async () => { envelope = await encryptVault(JSON.stringify({ name: '虚构用户', answer: false, value: 0 }), passphrase, 'backup'); });
  it('中文资料、false、0 可往返；密文不携带原文', async () => {
    const source = JSON.stringify({ name: '虚构用户', answer: false, value: 0 });
    expect(await decryptVault(envelope, passphrase, 'backup')).toBe(source);
    expect(JSON.stringify(envelope)).not.toContain('虚构用户');
    const another = await encryptVault(source, passphrase, 'backup');
    expect(another.iv).not.toBe(envelope.iv);
    expect(another.salt).not.toBe(envelope.salt);
    expect(another.ciphertext).not.toBe(envelope.ciphertext);
  });
  it('错误口令及口令空格差异拒绝，输入文件不改变', async () => {
    const before = structuredClone(envelope);
    await expect(decryptVault(envelope, 'wrong-test-passphrase', 'backup')).rejects.toThrow(/口令错误/);
    await expect(decryptVault(envelope, passphrase.trim(), 'backup')).rejects.toThrow(/口令错误/);
    expect(envelope).toEqual(before);
  });
  it('密文或认证头被更改时拒绝', async () => {
    const changed = { ...envelope, ciphertext: (envelope.ciphertext[0] === 'A' ? 'B' : 'A') + envelope.ciphertext.slice(1) };
    await expect(decryptVault(changed, passphrase, 'backup')).rejects.toThrow();
    await expect(decryptVault({ ...envelope, purpose: 'local' }, passphrase, 'local')).rejects.toThrow(/口令错误/);
  });
  it('用途、未知版本、任意 KDF 工作量和非规范 base64 在解密前拒绝', async () => {
    await expect(decryptVault(envelope, passphrase, 'local')).rejects.toThrow(/用途/);
    await expect(decryptVault({ ...envelope, version: 99 }, passphrase, 'backup')).rejects.toThrow(/格式/);
    await expect(decryptVault({ ...envelope, iterations: 2 ** 31 }, passphrase, 'backup')).rejects.toThrow(/格式/);
    await expect(decryptVault({ ...envelope, iv: '!'.repeat(16) }, passphrase, 'backup')).rejects.toThrow(/格式/);
  });
  it('解锁后无需保留口令即可保存多次，密钥不可导出，每次 IV 更新', async () => {
    const { session } = await unlockVault(envelope, passphrase, 'backup');
    expect(session.key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', session.key)).rejects.toThrow();
    const next = await encryptWithSession('new fictional profile', session);
    expect(next.salt).toBe(envelope.salt);
    expect(next.iv).not.toBe(envelope.iv);
    expect(await decryptVault(next, passphrase, 'backup')).toBe('new fictional profile');
  });
  it('弱口令和超大输入在写入前拒绝', async () => {
    await expect(encryptVault('{}', 'short', 'local')).rejects.toThrow(/口令/);
    await expect(encryptVault('x'.repeat(7 * 1024 * 1024 + 1), passphrase, 'local')).rejects.toThrow(/大小/);
  });
});
