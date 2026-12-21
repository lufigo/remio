---
title: Android
description: Install the remio app on Android and set it up for reliable reminders.
sidebar:
  order: 2
---

## Requirements

Android 12 or newer.

## Installing

The Google Play listing is coming soon. Until then, install the app from an APK file:

1. On your phone, open the [latest release on GitHub](https://github.com/lufigo/remio-android/releases/latest).
2. Under **Assets**, download `remio-<version>.apk`.
3. Open the downloaded file. Android asks whether your browser may install apps from unknown sources. Tap **Settings**, turn on **Allow from this source** and go back.
4. Tap **Install**.

The exact wording can differ a little between phone makers.

Then open the app and connect it to your server, see [Connecting an app](../connect/).

### Updates

An app installed from an APK does not update itself. Install a new version the same way: download the new APK from GitHub and open it. It replaces the old version and keeps your data and sign-in.

## Reliable reminders

Reminders are scheduled on the phone itself, so they ring even without an internet connection. Android, however, likes to put background apps to sleep. For reminders to arrive on time, remio needs a few permissions. You can check them in the app under **Settings → Reminders → Reminder diagnostics**. When everything is fine, it says **Everything needed is allowed**. Each missing permission has a button that takes you to the right place in the system settings.

- **Notifications**: without them, reminders do not show at all.
- **Exact alarms**: a reminder rings at the exact minute, even when the phone saves energy.
- **Urgent on the full screen**: an urgent task shows on a locked phone and breaks through silent mode.
- **Battery saver**: let remio run in the background (unrestricted). Otherwise the system puts it to sleep and reminders can be late.

An urgent reminder rings like an alarm, even in silent mode, and repeats every 2 minutes until you confirm it.

:::tip
Some phone makers (for example Xiaomi, Huawei, OnePlus or Samsung) add their own aggressive battery saving on top of Android's. If reminders arrive late, find remio in your phone's settings and allow it to auto-start and run in the background.
:::

## Instant sync (push)

With push, changes from other devices, such as a newly assigned task, show up right away. Without push, the app syncs in the background about every 15 minutes. Reminders work either way.

Choose how push works in **Settings → Synchronization → Push**:

- **Automatic** (default): uses Google (FCM) on phones with Google services, otherwise UnifiedPush if you have a distributor installed.
- **FCM (Google)**: Google services only.
- **UnifiedPush**: through a distributor of your choice.

### Phones without Google services

On phones without Google services (for example GrapheneOS or /e/OS), push works through [UnifiedPush](https://unifiedpush.org/):

1. Install a distributor, for example the [ntfy](https://ntfy.sh/) app from F-Droid.
2. In remio, open **Settings → Synchronization → Push** and keep **Automatic**, or choose **UnifiedPush**.
3. If you have more than one distributor, pick the right one in the **Distributor** row.

The distributor has to be reachable at a public HTTPS address (ntfy.sh or your own ntfy server).

For push through Google to work, the server has to be set up for it too. See [Push notifications](../../config/push/).
