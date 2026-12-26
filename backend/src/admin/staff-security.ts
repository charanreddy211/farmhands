import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
const options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const derive = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, salt, 64, options, (error, key) => error ? reject(error) : resolve(key));
});

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 14 || password.length > 128) throw new Error('Password must be 14 to 128 characters.');
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt);
  return `scrypt-v1:${salt}:${key.toString('hex')}`;
}

export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  if (password.length > 128) return false;
  const match = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(hash ?? '');
  // Perform the same expensive derivation for unknown accounts.
  const salt = match?.[1] ?? '00000000000000000000000000000000';
  const expected = Buffer.from(match?.[2] ?? '00'.repeat(64), 'hex');
  const actual = await derive(password, salt);
  return timingSafeEqual(actual, expected) && !!match;
}

export const newStaffToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
