type ErrorPayload = { message?: string | string[]; error?: string };

let apiAuthToken: string | null = null;

export function setApiAuthToken(token: string | null): void {
  apiAuthToken = token;
}

export function clearApiAuthToken(): void {
  apiAuthToken = null;
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 15000,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const externalSignal = init.signal;
  const abortFromCaller = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', abortFromCaller, { once: true });
  }

  try {
    const headers = new Headers(init.headers);
    if (apiAuthToken) headers.set('Authorization', `Bearer ${apiAuthToken}`);
    return await fetch(input, { ...init, headers, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', abortFromCaller);
  }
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
  const message = error instanceof Error ? error.message : '';
  if (!message || isTechnicalMessage(message)) return fallback;
  if (/^request failed \(\d+\)$/i.test(message)) return fallback;
  return message;
}

export async function readResponse<T>(response: Response, fallback = 'Something went wrong. Please try again.'): Promise<T> {
  const body = await response.text();
  const serverMessage = extractServerMessage(body);

  if (!response.ok) {
    if (process.env.NODE_ENV !== 'production') console.error('[Farmhands] API request failed', { status: response.status, serverMessage, body });
    if (serverMessage === 'User profile not found') throw new Error(serverMessage);
    throw new Error(userFacingError(new Error(serverMessage ?? ''), fallback));
  }

  // DELETE/PUT endpoints may intentionally return 204 with no body. Treat
  // that as a successful response instead of turning it into a false error.
  if (!body.trim()) return undefined as T;

  try {
    return JSON.parse(body) as T;
  } catch (error) {
    if (process.env.NODE_ENV !== 'production') console.error('[Farmhands] API returned invalid JSON', { status: response.status, body, error });
    throw new Error(fallback);
  }
}
