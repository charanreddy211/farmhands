/** Labour invitations close within 24 hours, by 6 AM India time on the first work day. */
export function labourRequestExpiresAt(startDate: string, createdAt: Date): Date {
  const cutoff = new Date(`${startDate.slice(0, 10)}T06:00:00+05:30`).getTime();
  return new Date(Math.min(createdAt.getTime() + 24 * 60 * 60 * 1000, cutoff));
}
