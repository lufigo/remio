---
title: Smart entry
description: Type a task as one sentence and remio picks out the date, time, repeat, tags and priority.
sidebar:
  order: 3
---

When you type a new task, you don't have to set the date and time in the details. Write them straight into the line, in English or Czech. remio takes them out of the text, and only what it doesn't understand stays in the task title.

Smart entry works in the new task field on the web, on Android, on iPhone and iPad, and in Quick Entry on the Mac. The iPhone and iPad apps show a preview of what they recognised under the field.

## Examples

The dates in the table assume today is Thursday, 26 November.

| You type | Task title | What gets set |
|---|---|---|
| `Call dentist tomorrow at 5pm every 2 weeks` | Call dentist | tomorrow (27 Nov) at 17:00, every 2 weeks |
| `meeting on friday` | meeting | Friday 27 Nov |
| `report in 3 days` | report | 29 Nov |
| `pay rent monthly` | pay rent | today, then every month on the 26th |
| `water plants daily at 8:00` | water plants | today at 8:00, then every day |
| `Buy milk !!` | Buy milk | medium priority |
| `Dobít O2 zítra v 12 každý rok #live` | Dobít O2 | tomorrow at 12:00, every year, tag live |
| `schůzka v sobotu` | schůzka | Saturday 28 Nov |
| `faktura 5. 12.` | faktura | 5 December this year |
| `daně 1.3.` | daně | 1 March next year (this year's has passed) |
| `úkol za 2 týdny` | úkol | 10 Dec |
| `zavolat 9:30` | zavolat | today at 9:30 |
| `code at 99` | code at 99 | nothing, 99 is not a valid time |

## What remio recognises

**Day**
- `today`, `tomorrow`, `day after tomorrow` – in Czech `dnes`, `dneska`, `zítra`, `pozítří`.
- Weekdays: `monday` to `sunday`, short forms `mon` to `sun`, optionally with `on` or `next`. In Czech `pondělí` to `neděle`, also with `v` or `ve`. It is always the next such day **after** today, so "friday" typed on a Friday means next week.
- In a number of days: `in 3 days`, `in 2 weeks`, in Czech `za 3 dny`, `za 2 týdny`.
- A specific date: `2027-01-15`, or the Czech day-first style `5. 12.`, `5.12.`, `5. 12. 2027`. A date without a year that has already passed this year moves to next year. A date that doesn't exist, such as `31. 2.`, stays in the title.

**Time**
- `at 5pm`, `at 12am`, `@ 9`, or just `9:30`. In Czech `v 12`, `ve 12:30`.
- A time with no day gives the task today's date.

**Repeat**
- `daily`, `weekly`, `monthly`, `yearly` or `annually` – in Czech `denně`, `týdně`, `měsíčně`, `ročně`.
- `every day`, `every week`, `every month`, `every year`, or with a number: `every 2 weeks`, `every 3 months`. In Czech `každý týden`, `každé 2 týdny`.
- A monthly repeat always falls on the same day of the month as the first date.
- A repeat with no date starts today.

**Tags**
- `#name` adds a tag. Names can contain letters, digits, `-` and `_`. You can add several, and `#Work` and `#work` count as one.

**Priority**
- `!` low, `!!` medium, `!!!` high. The exclamation marks must stand on their own, separated by spaces.

## Good to know

- Letter case doesn't matter.
- If you type only `tomorrow` and nothing else, the task is called "tomorrow", because a task can't be created without a title.
- Smart entry doesn't choose a list. The task goes to the list you have open, or the one you pick next to the field.
- Whatever remio doesn't recognise stays in the title. You can then fix the date or time in the [task details](../tasks/).
