const relativeTime = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'always' });
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

export function formatUpdatedAgo(timestamp: string, now: number): string {
  const difference = Date.parse(timestamp) - now;
  const elapsed = Math.abs(difference);
  if (!Number.isFinite(elapsed)) return '';
  if (elapsed < minute) return 'agora';
  if (elapsed < hour) return relativeTime.format(Math.trunc(difference / minute), 'minute');
  if (elapsed < day) return relativeTime.format(Math.trunc(difference / hour), 'hour');
  return relativeTime.format(Math.trunc(difference / day), 'day');
}
