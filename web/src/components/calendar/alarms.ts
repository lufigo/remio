import { t } from "../../lib/i18n.svelte";

/** "15 minutes before", "1 day before at 9:00" (all-day offsets count from midnight, so -900 is 9:00 the day before). */
export function alarmText(offset: number, allDay: boolean): string {
  if (allDay) {
    const daysBefore = Math.ceil(-offset / 1440), minuteOfDay = ((offset % 1440) + 1440) % 1440;
    const time = `${Math.floor(minuteOfDay / 60)}:${String(minuteOfDay % 60).padStart(2, "0")}`;
    return daysBefore <= 0 ? t("alarmSameDay", time) : t("alarmDaysBefore", String(daysBefore), time);
  }
  if (offset === 0) return t("alarmAtStart");
  const m = Math.abs(offset), after = offset > 0;
  const n = m % 1440 === 0 ? t("alarmDays", String(m / 1440)) : m % 60 === 0 ? t("alarmHours", String(m / 60)) : t("alarmMinutes", String(m));
  return after ? t("alarmAfter", n) : t("alarmBefore", n);
}
/** The choices of the alarm picker. */
export const TIMED_CHOICES = [0, -5, -10, -15, -30, -60, -120, -1440, -2880, -10080];
export const ALLDAY_CHOICES = [540, -900, -2340, -9540];
