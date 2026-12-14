---
title: Privacy and licence
description: Where your data is stored, who can see it, and which licence remio is released under.
sidebar:
  order: 3
---

## Where your data lives

remio runs on your own server. Your account, tasks, notes, attachments and comments are stored only on the remio server you sign in to. That server is run by you or by someone you chose (a family member, a company, a club), and its operator is responsible for the data on it. Every server publishes its own privacy page at `/privacy`.

The apps also keep a copy of your data on the device, so they work offline and reminders ring without a connection. Sign-in details are stored encrypted on the device.

## What the app publisher sees

None of your content. The apps talk only to your server, and only over encrypted HTTPS. They have no ads, no analytics and no tracking.

The one exception is notifications (push). If your server uses the [push relay](../../config/push-relay/), it sends only an anonymous "sync now" signal or a generic notice without the task's name. The relay doesn't see your tasks, notes or names. Apple or Google then deliver the notification to the device, as with any other app.

## Privacy policy

The apps' privacy policy is published on GitHub: [PRIVACY.md](https://github.com/lufigo/remio/blob/main/PRIVACY.md). It describes what data the apps process, which permissions they need, and how to delete your account.

## Licence

remio is open source under the **GNU AGPL v3** ([LICENSE](https://github.com/lufigo/remio/blob/main/LICENSE)). In practice:

- You can use, modify and share remio for free, including at work.
- If you make a modified server or app available to other people, you must also give them the modified source code.
- The software comes without warranty.

The licence comes with an [exception](https://github.com/lufigo/remio/blob/main/LICENSE-EXCEPTION.md) that allows remio to be combined with Google's Firebase and Google Play services libraries and with Apple's system libraries.

## Apps in the stores

The apps on the App Store and Google Play are published by **BMSL KV, s.r.o.** They are free, with no ads and no in-app purchases. They have no terms of use of their own: the licence above applies, plus Apple's standard licence agreement on the App Store.

## Source code

All the source code for the server, web app and apps is on GitHub: [github.com/lufigo/remio](https://github.com/lufigo/remio).
