import type { TractorBookingProgress } from './booking.entity';

// Keep the previous working step valid for older driver clients.
const nextProgress: Record<TractorBookingProgress, readonly TractorBookingProgress[]> = {
  accepted: ['on_the_way'],
  on_the_way: ['arrived'],
  arrived: ['done', 'working'],
  working: ['done'],
  done: [],
};

export function canAdvanceTractorProgress(current: TractorBookingProgress | null, next: TractorBookingProgress): boolean {
  return nextProgress[current ?? 'accepted'].includes(next);
}
