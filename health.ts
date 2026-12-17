export const day = 86400000;
export function health(last: number, days: number, now: number) {
  const cadence = days * day;
  const deadline = last + cadence;
  const missed = Math.max(0, Math.floor((now - last) / cadence));
  const stage = Math.min(3, missed);
  return { stage, missed, deadline };
}
