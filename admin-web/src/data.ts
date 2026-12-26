export type Page = 'overview' | 'users' | 'bookings' | 'support' | 'reports' | 'notifications' | 'analytics' | 'staff' | 'audit';
export type Period = '7 days' | '30 days' | '90 days';
export type Booking = {
  id: string;
  farmer: string;
  provider: string;
  service: 'Farm work' | 'Tractor';
  date: string;
  status: string;
  amount: number | null;
};
export type RecordItem = {
  id: string;
  name: string;
  detail: string;
  category: string;
  status: string;
  date: string;
};
export const rupees = (amount: number) => '₹' + amount.toLocaleString('en-IN');
