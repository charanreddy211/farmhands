import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { fetchFarmerSprayBookings, type SprayBooking } from '../api/spray';
import { userFacingError } from '../api/http';

export type SprayBookingBucket = 'upcoming' | 'pending' | 'past';

export function groupSprayBookings(bookings: SprayBooking[], now = Date.now()) {
  const upcoming = bookings.filter((item) => item.status === 'confirmed' && Date.parse(item.endAt) > now)
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  const pending = bookings.filter((item) => item.status === 'pending');
  const active = new Set([...upcoming, ...pending].map((item) => item.id));
  const past = bookings.filter((item) => !active.has(item.id))
    .sort((a, b) => Date.parse(b.startAt) - Date.parse(a.startAt));
  return { upcoming, pending, past };
}

export function useFarmerSprayBookings() {
  const [bookings, setBookings] = useState<SprayBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const load = () => fetchFarmerSprayBookings(controller.signal).then((result) => {
      if (!controller.signal.aborted) { setBookings(result.bookings); setError(''); }
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(userFacingError(err, 'Could not load spray bookings.'));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    void load();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(); }, 15000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void load(); });
    return () => { controller.abort(); clearInterval(timer); subscription.remove(); };
  }, [revision]);
  return { groups: groupSprayBookings(bookings), loading, error, refresh: () => setRevision((n) => n + 1) };
}
