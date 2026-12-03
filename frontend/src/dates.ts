// Archive dates are calendar days. Local noon avoids UTC and DST shifts.
export function localDate(isoDate: string) {
  return new Date(isoDate + "T12:00:00");
}

export function toISODate(day: Date) {
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, "0"),
    String(day.getDate()).padStart(2, "0"),
  ].join("-");
}

export function addDays(isoDate: string, days: number) {
  const day = localDate(isoDate);
  day.setDate(day.getDate() + days);
  return toISODate(day);
}

const monthDay = { month: "short", day: "numeric" } as const;

export function formatMonthDay(isoDate: string) {
  return localDate(isoDate).toLocaleDateString("en-US", monthDay);
}

export function formatWeekday(isoDate: string) {
  return localDate(isoDate).toLocaleDateString("en-US", { weekday: "short" });
}

export function formatDate(isoDate: string) {
  return localDate(isoDate).toLocaleDateString("en-US", {
    ...monthDay,
    year: "numeric",
  });
}

export function formatDateRange(start: string, end: string) {
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const from = sameYear ? formatMonthDay(start) : formatDate(start);
  const to = sameMonth
    ? `${localDate(end).getDate()}, ${end.slice(0, 4)}`
    : formatDate(end);
  return `${from} – ${to}`;
}
