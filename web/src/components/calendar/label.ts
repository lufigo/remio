import { addDays, localDate, type Occ } from "../../lib/calendar";
import { fmtDayLong, fmtRange } from "../../lib/calfmt";
import { t } from "../../lib/i18n.svelte";

/** What a screen reader hears for an event (D-103: the calendar is named, colour never carries it alone). */
export function evLabel(o: Occ): string {
  const title = o.ev.busy ? t("calBusy") : o.ev.title || t("untitled");
  const when = o.allDay
    ? (addDays(o.end, -1) > o.start ? `${fmtDayLong(o.start)} – ${fmtDayLong(addDays(o.end, -1))}` : `${fmtDayLong(o.start)}, ${t("calAllDay")}`)
    : `${fmtDayLong(localDate(o.startMs))} ${fmtRange(o.startMs, o.endMs)}`;
  return [title, o.cal.name, when, o.recurring ? t("calRepeats") : "", o.ev.status === "tentative" ? t("calTentative") : ""].filter(Boolean).join(", ");
}
