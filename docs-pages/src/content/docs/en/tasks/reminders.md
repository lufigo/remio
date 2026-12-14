---
title: Reminders
description: When and how remio reminds you, urgent alarms, notification actions and tips for reliable reminders.
sidebar:
  order: 4
---

Every task with a date gets a reminder. Your device schedules it itself, so it rings even with no internet and no connection to the server.

## When a reminder arrives

- **Task with a date and time** – the reminder comes at exactly that time.
- **Task with a date only** (all-day) – the reminder comes at your all-day reminder time, 9:00 by default. Change it in the settings under **All-day reminder time**.
- **Early reminder** – in the task details you can add one more alert ahead of time: 5, 10, 15 or 30 minutes, 1 or 2 hours, or 1 day before.

So a task has at most two alerts: the early one and the main one.

## The time doesn't shift when you travel

Reminder times are "floating". They always follow the local time wherever you are. A task set for 9:00 rings at 9:00 in Prague and at 9:00 in New York, it is not converted between time zones. That suits everyday things like medication or a morning routine.

## Who gets the reminder

In a shared list, only the person the task is assigned to gets the reminder. An unassigned task reminds the person who created it. Other members are not alerted.

## Urgent tasks

Turn on **Urgent** in the task details and the reminder rings like an alarm clock, even when the phone is muted:

- **Android** – a full-screen alarm, even on a locked phone. It repeats every 2 minutes until you confirm it. The app needs a permission for this, see below.
- **iPhone and iPad with iOS 26.1 or later** – a real system alarm (if you allow it).
- **Older iOS** – a prominent notification that repeats five times, 2 minutes apart, until you complete or snooze the task.
- **Mac** – the notification repeats five times, 2 minutes apart. While the app is running it also shows a window with sound.

The **Urgent** smart list shows all open urgent tasks.

## Notification actions

You can deal with a task straight from the notification, without opening the app:

- **Complete** – the task is completed.
- **Snooze** (Android) or **Snooze 10 min** (iPhone and iPad) – the task's time moves 10 minutes later and the reminder comes again.

The urgent reminder window on the Mac offers snoozing for 5, 10 or 30 minutes, an hour, or until tomorrow morning.

The web does not show reminders. For reminders you need the app on your phone, tablet or computer.

## Making reminders reliable

- **Android** – in the app, open **Reminders and permissions** and allow everything listed there: notifications, exact alarms and urgent on the full screen. Use **Send a test reminder in 10 s** to check that it all works. Some phones put background apps to sleep to save battery, see [Android](../../apps/android/).
- **iPhone and iPad** – allow notifications. iOS lets an app schedule only a limited number of notifications at a time, so remio schedules just the nearest ones. Open the app now and then so it can top up the schedule. More in [iPhone and iPad](../../apps/iphone-ipad/).
- **Changes from other devices** – when you edit a task on the web, your phone learns about it fastest through notifications from the server. If the server doesn't have them set up, the phone picks up the change when you open the app or at the next periodic sync. See [Notifications (push)](../../config/push/).
