---
title: Your calendar in other apps
description: Connecting Apple Calendar, Thunderbird, DAVx⁵ and other apps over CalDAV with an app password.
sidebar:
  order: 4
---

remio is also a CalDAV server. Apple Calendar and Reminders, Thunderbird, DAVx⁵ (Android) and other apps connect to it and see your calendars and task lists. What you change there changes in remio, and the other way round.

## App passwords

Apps do not sign in with your password but with an **app password**. Every app has its own, and you can revoke it at any time. This works the same for accounts with a password and for accounts that sign in with OIDC.

1. Open **Calendar apps**: on the web in Settings, on Android and iPhone under **Account**, on the Mac as a tab in Settings.
2. Name the app (for example "Calendar on my Mac") and choose **Create password**.
3. You see the password only now. Enter it in the app instead of your account password, together with the **Server** and **User name** from **Connection details**.

**Connected apps** shows when each app last connected, and **Revoke** removes its password. Signing out all devices and blocking the account revoke the passwords too. An account can have at most 20.

## Profile for Apple

On iPhone, iPad and Mac the **Profile for Apple** is easier. It sets up Calendar and Reminders, password included. On the web choose **Profile for Apple** and open the link on the Apple device (it is valid for 10 minutes), in the remio app on the device choose **Install Profile**. Then install the downloaded profile in the device's Settings.

## Thunderbird and DAVx⁵

Enter the server's address (for example `https://remio.example.com`), the user name and the app password. The apps find the calendars on their own through `/.well-known/caldav`. If that does not work, use `https://remio.example.com/dav/`.

## What works and what does not

- Calendars and task lists are created only in remio. Another app cannot create a new one.
- remio does not take over colors and order of calendars from other apps.
- Sharing roles apply: with Can view you change only your own alerts in another app.
- Events you were invited to show up only in remio for now.
- Tasks carry their title, notes, date, priority, completion, repetition and alert. Assignees and attachments do not reach other apps.

The admin can turn the CalDAV server off for the whole server.
