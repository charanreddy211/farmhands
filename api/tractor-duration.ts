export function formatTractorDuration(hours: number | null | undefined): string {
  if (hours == null || !Number.isFinite(hours) || hours <= 0) return '—';
  const minutes = Math.round(hours * 60);
  const wholeHours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [wholeHours ? `${wholeHours} ${wholeHours === 1 ? 'hour' : 'hours'}` : '',
    remainder ? `${remainder} min` : ''].filter(Boolean).join(' ');
}
