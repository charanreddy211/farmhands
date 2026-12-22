import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from './http';
import { getNetworkStatus } from './network';

export type PendingMutationStatus = 'pending' | 'failed';

export type PendingMutation = {
  id: string;
  operation: string;
  payload: unknown;
  idempotencyKey: string;
  ownerId?: string;
  createdAt: number;
  attempts: number;
  status: PendingMutationStatus;
  lastError?: string;
};

type MutationHandler = (payload: unknown, idempotencyKey: string) => Promise<unknown>;

const STORAGE_KEY = 'farmhands.pending-mutations.v1';
const handlers = new Map<string, MutationHandler>();
const listeners = new Set<(items: PendingMutation[]) => void>();
let cachedItems: PendingMutation[] | null = null;
let loadPromise: Promise<PendingMutation[]> | null = null;
const flushPromises = new Map<string, Promise<FlushResult>>();
const flushingMutationIds = new Set<string>();
let storageLock: Promise<void> = Promise.resolve();

export type FlushResult = {
  attempted: number;
  completed: number;
  pending: number;
  failed: number;
};

export class PendingMutationError extends Error {
  readonly mutationId: string;

  constructor(item: PendingMutation) {
    super('Saved on this phone. It will retry when your connection returns.');
    this.name = 'PendingMutationError';
    this.mutationId = item.id;
  }
}

function isQueueableError(error: unknown): boolean {
  return error instanceof ApiError
    && (error.kind === 'offline' || error.kind === 'timeout' || error.kind === 'server')
    && error.retryable;
}

function isPendingMutation(value: unknown): value is PendingMutation {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<PendingMutation>;
  return typeof item.id === 'string'
    && typeof item.operation === 'string'
    && typeof item.idempotencyKey === 'string'
    && typeof item.createdAt === 'number'
    && typeof item.attempts === 'number'
    && (item.status === 'pending' || item.status === 'failed');
}

async function readItems(): Promise<PendingMutation[]> {
  if (cachedItems) return cachedItems;
  if (!loadPromise) {
    loadPromise = AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return [];
        try {
          const parsed: unknown = JSON.parse(raw);
          return Array.isArray(parsed) ? parsed.filter(isPendingMutation) : [];
        } catch {
          return [];
        }
      })
      .catch(() => [])
      .then((items) => {
        cachedItems = items;
        return items;
      });
  }
  return loadPromise;
}

async function writeItems(items: PendingMutation[]): Promise<void> {
  cachedItems = items;
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  listeners.forEach((listener) => listener(items));
}

async function withStorageLock<T>(operation: () => Promise<T>): Promise<T> {
  const previous = storageLock;
  let release!: () => void;
  storageLock = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}

export function registerOfflineMutationHandler(operation: string, handler: MutationHandler): void {
  handlers.set(operation, handler);
}

export function subscribePendingMutations(listener: (items: PendingMutation[]) => void): () => void {
  listeners.add(listener);
  void readItems().then(listener);
  return () => listeners.delete(listener);
}

export async function getPendingMutations(): Promise<PendingMutation[]> {
  return [...await readItems()];
}

export async function enqueueMutation(input: Omit<PendingMutation, 'id' | 'createdAt' | 'attempts' | 'status'>): Promise<PendingMutation> {
  return withStorageLock(async () => {
    const items = await readItems();
    const existing = items.find((item) => item.operation === input.operation && item.idempotencyKey === input.idempotencyKey);
    if (existing) return existing;
    const item: PendingMutation = {
      ...input,
      id: `${input.operation}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      createdAt: Date.now(),
      attempts: 0,
      status: 'pending',
    };
    await writeItems([...items, item]);
    return item;
  });
}

export async function runMutationWithQueue<T>(input: {
  operation: string;
  payload: unknown;
  idempotencyKey: string;
  ownerId?: string;
  action: (idempotencyKey: string) => Promise<T>;
  queueOnFailure?: boolean;
}): Promise<T> {
  try {
    return await input.action(input.idempotencyKey);
  } catch (error) {
    if (input.queueOnFailure === false || !isQueueableError(error)) throw error;
    const item = await enqueueMutation({
      operation: input.operation,
      payload: input.payload,
      idempotencyKey: input.idempotencyKey,
      ...(input.ownerId ? { ownerId: input.ownerId } : {}),
    });
    throw new PendingMutationError(item);
  }
}

async function flush(includeFailed: boolean, ownerId?: string): Promise<FlushResult> {
  if (!getNetworkStatus().isOnline) {
    const items = await readItems();
    const scoped = ownerId ? items.filter((item) => item.ownerId === ownerId) : items;
    return { attempted: 0, completed: 0, pending: scoped.filter((item) => item.status === 'pending').length, failed: scoped.filter((item) => item.status === 'failed').length };
  }
  const items = await readItems();
  const candidates = items.filter((item) => (!ownerId || item.ownerId === ownerId)
    && (item.status === 'pending' || (includeFailed && item.status === 'failed')));
  let completed = 0;
  for (const item of candidates) {
    const handler = handlers.get(item.operation);
    if (!handler) continue;
    let claimed = false;
    await withStorageLock(async () => {
      const current = await readItems();
      const stored = current.find((candidate) => candidate.id === item.id);
      if (stored && !flushingMutationIds.has(item.id)) {
        stored.attempts += 1;
        await writeItems(current);
        flushingMutationIds.add(item.id);
        claimed = true;
      }
    });
    if (!claimed) continue;
    try {
      await handler(item.payload, item.idempotencyKey);
      await withStorageLock(async () => {
        const current = await readItems();
        await writeItems(current.filter((candidate) => candidate.id !== item.id));
      });
      completed += 1;
    } catch (error) {
      await withStorageLock(async () => {
        const current = await readItems();
        const stored = current.find((candidate) => candidate.id === item.id);
        if (!stored) return;
        stored.status = isQueueableError(error) ? 'pending' : 'failed';
        stored.lastError = error instanceof Error ? error.message : 'Could not retry this action.';
        await writeItems(current);
      });
    } finally {
      flushingMutationIds.delete(item.id);
    }
  }
  const remaining = await readItems();
  const scopedRemaining = ownerId ? remaining.filter((item) => item.ownerId === ownerId) : remaining;
  return {
    attempted: candidates.length,
    completed,
    pending: scopedRemaining.filter((item) => item.status === 'pending').length,
    failed: scopedRemaining.filter((item) => item.status === 'failed').length,
  };
}

export async function flushPendingMutations(options: { includeFailed?: boolean; ownerId?: string } = {}): Promise<FlushResult> {
  // Keep concurrent flushes deduplicated for the same account, while allowing
  // two signed-in profiles to recover independently after reconnecting.
  const key = `${options.ownerId ?? '*'}:${options.includeFailed === true ? 'include-failed' : 'pending-only'}`;
  const existing = flushPromises.get(key);
  if (existing) return existing;
  const promise = flush(options.includeFailed === true, options.ownerId).finally(() => {
    flushPromises.delete(key);
  });
  flushPromises.set(key, promise);
  return promise;
}
