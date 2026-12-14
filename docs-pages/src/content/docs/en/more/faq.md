---
title: FAQ
description: Short answers to the most common questions from users and server admins.
sidebar:
  order: 2
---

## For admins

### Do I need my own domain?

In practice, yes. The apps only connect to the server over encrypted HTTPS, and a valid certificate is easiest to get for a domain. A subdomain such as `remio.yourdomain.com` is enough. See [HTTPS](../../install/https/) and [Requirements](../../install/requirements/).

### Can several people use one server?

Yes. Everyone has their own account and their own data, and shares only what they choose to share (task lists, collections and notes). Accounts are created by invitation, open sign-up, or signing in with OIDC, see [Accounts and sign-up](../../config/accounts/).

### Do I have to use the push relay?

No. remio works without it; apps in the background just learn about other people's changes later, when you open them or when they sync on their own. Reminders always ring, because the device schedules them itself. Details in [Push relay](../../config/push-relay/).

### How do I move to a new server?

Make a backup on the old server, install remio on the new one and restore the backup there ([Backups](../../operations/backups/)). If the server keeps the same address, the apps won't notice. If the address changes, sign out of the apps and sign in to the new address. Let the apps sync before signing out so no unsent changes are lost.

### Is remio free?

Yes. The server is open source, and the apps on the App Store and Google Play are free, with no ads and no in-app purchases. The push relay has a free plan that is usually enough for a household or a small team. More in [Privacy and licence](../privacy-license/).

## For users

### Does remio work without internet?

The Android, iPhone, iPad and Mac apps do. You can add and edit tasks offline, reminders ring without a connection, and changes are sent once you're back online. You can write in notes offline, but you can't create new notes or folders. The web app needs a connection to the server.

### What happens when the server is down?

The same as being offline: the apps keep working with their copy of your data and hold on to your changes. Once the server is back, everything catches up. The web app shows a message that it can't reach the server and doesn't save changes in the meantime.

### Why do notifications arrive late?

The usual reasons:

- **The server has no push** (neither the relay nor its own keys). Apps in the background then hear about changes only when you open them.
- **Android saves battery** by putting the app to sleep. Allow remio unrestricted battery use and exact alarms.
- **iPhone and iPad** keep only a limited number of scheduled notifications at a time, so remio schedules the nearest ones. Open the app now and then so it can schedule more.

More tips in [Reminders](../../tasks/reminders/) and [Troubleshooting](../../operations/troubleshooting/).

### Where is my data?

Only on the server you sign in to, plus a copy on your devices. The publisher of the apps has no access to it. More in [Privacy and licence](../privacy-license/).

### How do I delete my account?

In the app or on the web, go to your account settings and choose **Delete account**. Your account and data are deleted at once. Shared lists and collections you own pass to another member.
