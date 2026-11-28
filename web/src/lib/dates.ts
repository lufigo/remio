const pad = (n: number) => String(n).padStart(2, "0");
/** Local calendar date as YYYY-MM-DD. Reminder dates are floating (D-009): plain local dates, no time zone. */
export const dateStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (s: string, n: number) => {
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  return dateStr(new Date(y, m - 1, d + n));
};
