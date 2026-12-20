import { createHmac, timingSafeEqual } from 'node:crypto';

const TOKEN_PREFIX = 'dev';
const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

function secret(): string {
  const configured = process.env.AUTH_TOKEN_SECRET?.trim();
  if (process.env.NODE_ENV === 'production' && !configured) {
    throw new Error('AUTH_TOKEN_SECRET must be set in production.');
  }
  return configured || 'farmhands-development-only-token-secret';
}

function encode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function decode(value: string): string | null {
  try {
    return Buffer.from(value, 'base64url').toString('utf8');
  } catch {
    return null;
  }
}

function signature(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function createSessionToken(userId: string): string {
  const payload = encode(JSON.stringify({
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  }));
  return `${TOKEN_PREFIX}.${payload}.${signature(payload)}`;
}

export function readSessionToken(token: string): string | null {
  const [prefix, payload, suppliedSignature] = token.split('.');
  if (prefix !== TOKEN_PREFIX || !payload || !suppliedSignature) return null;
  const expectedSignature = signature(payload);
  const supplied = Buffer.from(suppliedSignature);
  const expected = Buffer.from(expectedSignature);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  const decoded = decode(payload);
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as { sub?: unknown; exp?: unknown };
    if (typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number' || parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed.sub;
  } catch {
    return null;
  }
}
