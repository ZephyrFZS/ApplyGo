import { z } from 'zod';

const ITERATIONS = 600_000;
const MAX_PLAINTEXT_BYTES = 7 * 1024 * 1024;
const MAX_CIPHERTEXT_CHARS = Math.ceil((MAX_PLAINTEXT_BYTES + 64 * 1024 + 16) / 3) * 4;
export const vaultEnvelopeSchema = z.object({
  kind: z.enum(['applygo-vault', 'applyflow-vault']),
  version: z.literal(1),
  purpose: z.enum(['local', 'backup', 'profile', 'drafts']),
  kdf: z.literal('PBKDF2-SHA256'),
  iterations: z.literal(ITERATIONS),
  salt: z.string().length(24),
  iv: z.string().length(16),
  ciphertext: z.string().min(24).max(MAX_CIPHERTEXT_CHARS),
}).strict();
export function isEncryptedVault(value: unknown): boolean { const kind = value && typeof value === 'object' ? (value as { kind?: unknown }).kind : null; return kind === 'applygo-vault' || kind === 'applyflow-vault'; }
export type VaultEnvelope = z.infer<typeof vaultEnvelopeSchema>;
export type VaultPurpose = VaultEnvelope['purpose'];
const encoder = new TextEncoder();

function encode(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 4096) binary += String.fromCharCode(...bytes.subarray(index, index + 4096));
  return btoa(binary);
}
function decode(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) throw new Error('加密文件格式无效');
  const bytes = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  if (encode(bytes) !== text) throw new Error('加密文件格式无效');
  return bytes;
}
function aad(envelope: Omit<VaultEnvelope, 'iv' | 'ciphertext'>): Uint8Array<ArrayBuffer> {
  return encoder.encode(JSON.stringify([envelope.kind, envelope.version, envelope.purpose, envelope.kdf, envelope.iterations, envelope.salt]));
}
async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (Array.from(passphrase).length < 12 || encoder.encode(passphrase).length > 1024) throw new Error('口令需为 12 至 1024 字节范围内的字符，且至少 12 个字符');
  const bytes = encoder.encode(passphrase);
  try {
    const material = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  } finally { bytes.fill(0); }
}

type VaultHeader = Omit<VaultEnvelope, 'iv' | 'ciphertext'>;
export interface VaultSession {
  readonly key: CryptoKey;
  readonly header: Readonly<VaultHeader>;
}

/** Background memory only: retain the non-extractable key, never retain the passphrase. */
export async function createVaultSession(passphrase: string, purpose: VaultPurpose): Promise<VaultSession> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await derive(passphrase, salt);
  const header: VaultHeader = { kind: 'applygo-vault', version: 1, purpose, kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: encode(salt) };
  return Object.freeze({ key, header: Object.freeze(header) });
}

/** Reuse an unlocked key for local writes; each encryption MUST have a fresh IV. No persistence here. */
export async function encryptWithSession(plaintext: string, session: VaultSession): Promise<VaultEnvelope> {
  const bytes = encoder.encode(plaintext);
  if (bytes.length > MAX_PLAINTEXT_BYTES + (session.header.purpose === 'backup' ? 64 * 1024 : 0)) throw new Error('资料超过加密大小上限');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  try {
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(session.header), tagLength: 128 }, session.key, bytes);
    return { ...session.header, iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext)) };
  } finally { bytes.fill(0); }
}

/** New container/backup: independent salt and key. For subsequent local writes use encryptWithSession. */
export async function encryptVault(plaintext: string, passphrase: string, purpose: VaultPurpose): Promise<VaultEnvelope> {
  if (encoder.encode(plaintext).length > MAX_PLAINTEXT_BYTES + (purpose === 'backup' ? 64 * 1024 : 0)) throw new Error('资料超过加密大小上限');
  return encryptWithSession(plaintext, await createVaultSession(passphrase, purpose));
}

export async function unlockVault(input: unknown, passphrase: string, purpose: VaultPurpose): Promise<{ plaintext: string; session: VaultSession }> {
  const parsed = vaultEnvelopeSchema.safeParse(input);
  if (!parsed.success || parsed.data.purpose !== purpose) throw new Error('加密文件格式或用途不符');
  const envelope = parsed.data;
  const salt = decode(envelope.salt);
  const iv = decode(envelope.iv);
  const ciphertext = decode(envelope.ciphertext);
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 16 || ciphertext.length > MAX_PLAINTEXT_BYTES + 16 + (purpose === 'backup' ? 64 * 1024 : 0)) throw new Error('加密文件长度无效');
  const key = await derive(passphrase, salt);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad(envelope), tagLength: 128 }, key, ciphertext));
  } catch { throw new Error('口令错误或加密文件已损坏，原数据未改变'); }
  try {
    // Authenticate the ORIGINAL header above; only future writes use the new brand.
    const { iv: _iv, ciphertext: _ciphertext, ...originalHeader } = envelope;
    const header = { ...originalHeader, kind: 'applygo-vault' as const };
    return { plaintext: new TextDecoder('utf-8', { fatal: true }).decode(bytes), session: Object.freeze({ key, header: Object.freeze(header) }) };
  } finally { bytes.fill(0); }
}

export async function decryptVault(input: unknown, passphrase: string, purpose: VaultPurpose): Promise<string> {
  return (await unlockVault(input, passphrase, purpose)).plaintext;
}

/** Decrypt a local sidecar with the already-unlocked vault key. Never derives or persists a new key. */
export async function decryptWithSession(input:unknown,session:VaultSession):Promise<string>{
 const envelope=vaultEnvelopeSchema.parse(input);
 if(envelope.purpose!==session.header.purpose||envelope.salt!==session.header.salt)throw new Error('密钥配置与当前资料保护不匹配');
 const iv=decode(envelope.iv),ciphertext=decode(envelope.ciphertext);
 if(iv.length!==12)throw new Error('加密文件长度无效');
 let bytes:Uint8Array<ArrayBuffer>;
 try{bytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(envelope),tagLength:128},session.key,ciphertext));}catch{throw new Error('已保存密钥无法解密，请重新配置');}
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}finally{bytes.fill(0);}
}
