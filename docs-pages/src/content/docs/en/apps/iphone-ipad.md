---
title: iPhone and iPad
description: The remio app for iPhone and iPad, notifications and urgent reminders.
sidebar:
  order: 3
---

## Requirements and installing

remio needs iOS or iPadOS 18 or newer. The App Store listing is coming soon. One app will work on both iPhone and iPad.

After installing, open the app and connect it to your server, see [Connecting an app](../connect/).

## Notifications

Reminders are scheduled on the iPhone or iPad itself, so they arrive even without internet. For them to show, remio needs permission to send notifications. The app asks the first time it needs it.

If you turned notifications off by mistake, turn them back on in **Settings → Notifications → remio**. Keep **Time Sensitive Notifications** on there too, so urgent reminders get through an active Focus.

## Urgent reminders

A task marked as urgent reminds you more firmly. How exactly depends on your system version:

- **iOS 26.1 and newer**: an urgent reminder rings like an alarm, even in silent mode, until you confirm it. With your first urgent task, the app asks whether it may set alarms. Allow it.
- **Older iOS versions**: an urgent reminder arrives as a time-sensitive notification and repeats five times, 2 minutes apart, until you complete or snooze the task. It does not break through silent mode, though.

Reminder notifications have **Complete** and **Snooze 10 min** buttons.

## The 64-reminder limit

iOS lets each app schedule at most 64 notifications ahead of time. remio therefore schedules only the nearest ones and tops up the rest as you go, whenever you open the app or it syncs in the background. On older iOS, an urgent reminder takes up more slots because it repeats.

For most people this changes nothing. If you have a great many reminders coming up in the next few days, open the app now and then so it can refresh its schedule.

## Instant sync

While the app is open, changes from other devices arrive right away. In the background, a push from the server wakes it up. If the server has no push set up, the app learns about changes the next time you open it. Reminders do not depend on this. Push setup for admins is described in [Push relay](../../config/push-relay/).

## iPad

On iPad, remio shows three columns (lists, tasks, details). With a hardware keyboard you can use keyboard shortcuts, see [Keyboard shortcuts](../../more/shortcuts/). You can move tasks by dragging and add attachments by dropping a file.
