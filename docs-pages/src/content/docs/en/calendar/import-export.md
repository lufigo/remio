---
title: Import, export and subscriptions
description: .ics files, an ICS link for other apps, subscribing to a calendar address, holidays and a CalDAV account.
sidebar:
  order: 3
---

## Importing a .ics file

Import a `.ics` file from another calendar (Google, Outlook, Apple) with **Import a .ics file…** (`⇧⌘I` on the Mac), on the web, iPad and Mac also by dropping the file on the calendar.

Before anything is saved you see a preview: how many events are new, changed or unchanged, and any warnings. Events are matched by UID, so importing the same file again duplicates nothing and only applies the changes. Right after the import, **Undo** removes everything it added. The admin sets the largest file size (20 MB by default).

## An ICS link for other apps

The owner of a calendar can create an **ICS link** in **Sharing and settings**. Other apps (Google Calendar, Outlook, Apple Calendar) subscribe to the calendar through it and only read it.

- You see the address only when it is created, the server does not keep it. Copy it right away.
- **Detail** chooses between whole events and **Busy times only**. Private events are always only busy in the link.
- **Replace link** voids the old one (for example when it got somewhere it should not). **Turn link off** removes it.

Whoever has the link sees the calendar without signing in. The admin can turn ICS links off for the whole server.

## Adding a calendar from outside

In the calendar panel choose **Add calendar**:

- **Subscribe to an address…**: the address of a calendar in `.ics` format (Google, iCloud, Outlook, timetables). The server downloads it itself, every hour by default.
- **Holidays…**: public holidays of a country (Czechia, Slovakia, Poland, Germany, Austria, United Kingdom, USA). Later years are added on their own.
- **Connect a CalDAV account…**: calendars from Nextcloud, iCloud, Fastmail, Radicale and others. Enter the server address, the user name and an app password (not the account's main password) and choose the calendars.

Subscriptions and holidays are read-only. Copy an event into your own calendar with **Copy to**. You can still change such a calendar's alerts, name and color.

You edit CalDAV calendars in remio like your own, offline too. The server writes the changes back. When the same event changes on both sides in the meantime, the newer change of each field wins.

The calendar's settings have a **Source** section: the last sync, any error, the refresh interval, **Refresh now** or **Sync now**, and for CalDAV **New app password** and **Disconnect account**. An icon next to the calendar shows when a sync failed. Its events then stay as they were.

:::note
The server stores subscription addresses and CalDAV passwords encrypted and shows them to nobody. It downloads only public `https` addresses, never addresses on the local network.
:::
