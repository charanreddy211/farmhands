import type { SprayBooking } from '../api/spray';
import BookingContact from './BookingContact';

export default function SprayBookingContact({ booking, viewer }: {
  booking: SprayBooking;
  viewer: 'farmer' | 'operator';
}) {
  if (booking.status !== 'confirmed') return null;
  return <BookingContact person={viewer === 'farmer' ? 'spray operator' : 'farmer'}
    phone={viewer === 'farmer' ? booking.operatorPhone : booking.farmerPhone} />;
}
