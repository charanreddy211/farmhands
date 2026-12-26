import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { USE_LOCAL_SERVICES } from '../environment';

// Local setup is limited to the development console and loopback connections.
export function localSetupAllowed(req: Pick<Request, 'socket' | 'headers'>, local = USE_LOCAL_SERVICES, production = process.env.NODE_ENV === 'production') {
  const address = req.socket.remoteAddress;
  const loopback = address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
  const origin = req.headers.origin ?? '';
  return local && !production && loopback && /^http:\/\/(localhost|127\.0\.0\.1):(5173|5174)$/.test(origin);
}

export function matchesSetupKey(provided: string | undefined, configured: string | undefined) {
  if (!configured || configured.length < 32 || !provided) return false;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(provided), digest(configured));
}

export function setupAccess(req: Request, key?: string): 'local' | 'key' | 'unavailable' {
  const configured = process.env.ADMIN_SETUP_KEY;
  if (configured) return matchesSetupKey(key, configured) ? 'key' : 'unavailable';
  return localSetupAllowed(req) ? 'local' : 'unavailable';
}

export function setupAvailable(req: Request) {
  const configured = process.env.ADMIN_SETUP_KEY;
  return configured ? { enabled: configured.length >= 32, keyRequired: true }
    : { enabled: localSetupAllowed(req), keyRequired: false };
}
