import { isKnownOffline } from './network';

type ErrorPayload = { message?: string | string[]; error?: string };

export type ApiErrorKind = 'offline' | 'timeout' | 'cancelled' | 'unauthorized' | 'server' | 'http' | 'invalid-response';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly retryable: boolean;
  readonly requestId?: string;

  constructor(message: string, kind: ApiErrorKind, status?: number, retryable = false, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.retryable = retryable;
    this.requestId = requestId;
  }
}

let apiAuthToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setApiAuthToken(token: string | null): void {
  apiAuthToken = token;
}

export function clearApiAuthToken(): void {
  apiAuthToken = null;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function createRequestId(): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  return `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function isReadRequest(init: RequestInit): boolean {
  const method = (init.method ?? 'GET').toUpperCase();
  return method === 'GET' || method === 'HEAD';
}

function shouldRetryReadResponse(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

async function waitBeforeReadRetry(delayMs: number, signal?: AbortSignal | null): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      signal?.removeEventListener('abort', abort);
      resolve();
    }, delayMs);
    const abort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(new ApiError('Request cancelled.', 'cancelled', undefined, false));
    };
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
  });
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 15000,
): Promise<Response> {
  const externalSignal = init.signal;
  const requestId = createRequestId();
  const maxAttempts = isReadRequest(init) ? 3 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController();
    let timedOut = false;
    let abortedByCaller = false;
    const abortFromCaller = () => {
      abortedByCaller = true;
      controller.abort();
    };
    const abortTimer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    if (externalSignal) {
      if (externalSignal.aborted) abortFromCaller();
      else externalSignal.addEventListener('abort', abortFromCaller, { once: true });
    }

    try {
      const headers = new Headers(init.headers);
      headers.set('X-Request-ID', requestId);
      if (apiAuthToken) headers.set('Authorization', `Bearer ${apiAuthToken}`);
      const response = await fetch(input, { ...init, headers, signal: controller.signal });
      if (response.status === 401 && apiAuthToken) unauthorizedHandler?.();
      if (isReadRequest(init) && shouldRetryReadResponse(response.status) && attempt < maxAttempts - 1) {
        await response.body?.cancel();
        await waitBeforeReadRetry(300 * (2 ** attempt), externalSignal);
        continue;
      }
      return response;
    } catch (error: unknown) {
      if (error instanceof ApiError && error.kind === 'cancelled') throw error;
      if (abortedByCaller) {
        throw new ApiError('Request cancelled.', 'cancelled', undefined, false, requestId);
      }
      const message = error instanceof Error ? error.message : String(error);
      const networkFailure = isKnownOffline() || /failed to fetch|network request failed|network error|connection refused|load failed/i.test(message);
      if (isReadRequest(init) && attempt < maxAttempts - 1 && (timedOut || networkFailure)) {
        await waitBeforeReadRetry(300 * (2 ** attempt), externalSignal);
        continue;
      }
      if (timedOut || controller.signal.aborted) {
        throw new ApiError('The server took too long to respond.', 'timeout', undefined, true, requestId);
      }
      throw new ApiError(message || 'Network request failed.', networkFailure ? 'offline' : 'http', undefined, networkFailure, requestId);
    } finally {
      clearTimeout(abortTimer);
      externalSignal?.removeEventListener('abort', abortFromCaller);
    }
  }
  throw new ApiError('The server took too long to respond.', 'timeout', undefined, true, requestId);
}

function extractServerMessage(body: string): string | null {
  if (!body.trim()) return null;
  try {
    const payload = JSON.parse(body) as ErrorPayload;
    if (Array.isArray(payload.message)) return payload.message.join(' ');
    if (typeof payload.message === 'string' && payload.message.trim()) return payload.message;
    if (typeof payload.error === 'string' && payload.error.trim()) return payload.error;
  } catch {
    // Non-JSON responses are common for gateway and proxy failures.
  }
  return body.trim().replace(/\s+/g, ' ').slice(0, 240) || null;
}

function isTechnicalMessage(message: string): boolean {
  return /bad gateway|gateway timeout|invalid route|routes returned|google places request failed|google places is not configured|api[_ ]key|invalid json|unexpected end|syntaxerror|failed to execute|internal server error|stack trace|exception|fetch failed|network request failed/i.test(message);
}

export function userFacingError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.kind === 'offline') return 'You’re offline. Check your connection and try again.';
    if (error.kind === 'timeout') return 'The server took too long to respond. Please try again.';
    if (error.kind === 'unauthorized') return 'Your sign-in session expired. Please sign in again.';
  }
  const message = error instanceof Error ? error.message : '';
  if (!message || isTechnicalMessage(message)) return fallback;
  if (/^request failed \(\d+\)$/i.test(message)) return fallback;
  return message;
}

export async function readResponse<T>(response: Response, fallback = 'Something went wrong. Please try again.'): Promise<T> {
  const body = await response.text();
  const serverMessage = extractServerMessage(body);
  const requestId = response.headers.get('x-request-id') ?? undefined;

  if (!response.ok) {
    if (process.env.NODE_ENV !== 'production') console.error('[Farmhands] API request failed', { status: response.status, requestId, serverMessage, body });
    const kind: ApiErrorKind = response.status === 401
      ? 'unauthorized'
      : response.status >= 500
        ? 'server'
        : 'http';
    const message = response.status === 401
      ? 'Your sign-in session expired. Please sign in again.'
      : serverMessage === 'User profile not found'
      ? serverMessage
      : userFacingError(new Error(serverMessage ?? ''), fallback);
    throw new ApiError(message, kind, response.status, response.status === 408 || response.status === 429 || response.status >= 500, requestId);
  }

  // DELETE/PUT endpoints may intentionally return 204 with no body. Treat
  // that as a successful response instead of turning it into a false error.
  if (!body.trim()) return undefined as T;

  try {
    return JSON.parse(body) as T;
  } catch (error) {
    if (process.env.NODE_ENV !== 'production') console.error('[Farmhands] API returned invalid JSON', { status: response.status, requestId, body, error });
    throw new ApiError(fallback, 'invalid-response', response.status, true, requestId);
  }
}
