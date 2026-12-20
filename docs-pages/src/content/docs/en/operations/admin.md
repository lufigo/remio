---
title: Administration
description: Manage users, devices and the health of your server in the web app.
sidebar:
  order: 1
---

The administration area is part of the web app. Only users with the administrator role can see it. The first account on the server becomes an administrator automatically.

Open it with the **Administration** button at the bottom of the web app's sidebar, or go straight to `https://your-server/#/admin`. **Back to the app** takes you back to your tasks.

## Overview

The **Overview** page shows the state of your instance at a glance:

- **Users**: how many there are, and how many are active or blocked.
- **Tasks**: the total and how many are done.
- **Attachments**: how much space they take and what share of the disk that is.
- **Last sync**: when, from which device and by which user.
- **Services**: API and sync, the database, the sign-in provider (OIDC) and push (APNs, FCM, push relay). Each shows **Running**, **Warning** or **Unavailable**.
- **Maintenance**: deleted items waiting for cleanup, the next cleanup, the last cleanup, **Last backup** and the server version.

If **Last backup** says "never" or shows an old time, your backups are not running. See [Backups and restore](../backups/).

## Users

The **Users** table lists each account with its email, sign-in method (password, OIDC), role, number of lists and devices, last activity and status. Each row has buttons:

- **Make admin** and **Remove admin**. At least one active administrator must always remain.
- **Block** and **Unblock**. Blocking takes effect immediately: the user is signed out on every device, open connections close, and they cannot sign in again until you unblock them. Their data is kept.
- **Password link** (accounts with a password only). Creates a one-time link to set a new password, valid for 24 hours. Useful when your server does not send email. You pass the link on yourself.

**Invite a user** takes you to the **Sign-in** page.

## Sign-in

This is where you decide how people sign in: local accounts (email and password), open sign-up, email verification and invitations. Details in [Accounts and sign-up](../../config/accounts/).

## Devices

All signed-in devices of all users, with app version, push method and last sync. **Sign out** signs a device out; it has to sign in again on next launch. Handy when a phone is lost.

## Public links

Links to notes and folders that anyone can open without signing in. You can revoke single links or turn public links off for the whole server.

## Calendar

Switches and limits of the Calendar module for the whole server:

- **ICS links**: whether calendar owners may create links for other apps, and the **Largest import** of a .ics file (20 MB by default).
- **Calendars from outside**: subscriptions to addresses and CalDAV accounts, how many one user may have (20 by default) and how often they may refresh at most (every 15 minutes by default).
- **CalDAV server**: connecting Apple Calendar, Thunderbird and other apps with app passwords.
- **Invitations by email**: emails to guests outside remio, they need [SMTP](../../config/smtp/).
- **Find a time**: whether people may see each other's busy times.
- **Booking pages**: public pages for booking meetings, they need SMTP.

Turning a feature off deletes nothing. Links and pages just stop working until you turn it back on.

## Backups and export

- **Full export**: all users' data as a ZIP file.
- **Export a user's data**: the data of one user you pick.
- **Run cleanup**: removes items that have been in the trash for more than 30 days right away. Otherwise cleanup runs on its own every 6 hours.

Backups themselves are not started from here; they run on the server with a script. See [Backups and restore](../backups/) and [Trash and data export](../trash-export/).
