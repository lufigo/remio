---
title: Push notifications through the relay
description: How to get a push relay token, the plans, and how it works.
sidebar:
  order: 5
---

## What the relay is for

remio apps from the App Store and Google Play can receive push notifications only through the app publisher's keys. Your server does not have those keys, so it sends notifications through the **push relay**, a service run by the publisher at [push.remio.bitori.cz](https://push.remio.bitori.cz). The relay hands the notification to Apple or Google, who deliver it to the device.

Thanks to push, the app syncs as soon as something changes on the server, for example when someone assigns you a task or edits a shared list. You find out even when the app is not running.

## If you don't use the relay

The server works without the relay, it just delivers changes more slowly:

- **Reminders always fire.** The device schedules them itself and does not need the relay.
- An open app and the web app get changes right away, even without the relay.
- An app in the background learns about changes the next time it is opened or during its regular sync.

You don't need the relay if you have your own Apple or Google keys (for your own build of the app, for example). They always take precedence. Android phones without Google services receive notifications through UnifiedPush (an app such as ntfy) directly from your server, also without the relay.

## What the relay sees

The relay never sees your tasks, notes or user names. Your server sends it only a "sync now" signal or a generic "you have been assigned a task" notice without the task title. The app then downloads the data directly from your server.

The relay keeps only your account's email, your servers and the anonymous device addresses it delivers to.

## How to get a token

1. Open [push.remio.bitori.cz](https://push.remio.bitori.cz) and sign in with your email. No password needed: we send you a sign-in link. Your account is created on first sign-in.
2. Under **Account**, click **New instance** and give it a name (such as your server's domain). An instance is one of your remio servers.
3. Copy the token shown. It starts with `rr_` and is shown only once.
4. Put it into your server's `.env` as `PUSH_RELAY_TOKEN=rr_…` and restart the server.

The server then registers users' devices on its own, there is nothing else to set up. You can see the relay status in the server's administration, in the service overview under **Push relay**.

If you lose the token or it leaks, delete the instance on the relay and create a new one.

## Plans

Limits apply to each server (instance) separately. One account can have up to 10 servers.

| | Free | Supporter |
| --- | --- | --- |
| Devices per server | 15 | 500 |
| Notifications per day per server | 1,000 | 20,000 |
| Price | free | yearly subscription, you choose the amount |

For a household or a small team, the free plan is usually enough. When the daily limit runs out, no notifications are sent until midnight (UTC). Reminders keep firing and the apps sync as they would without the relay. The server's administration shows the exhausted limit under Push relay.

### How to become a supporter

1. On your relay account page, click **Become a supporter**. The subscription is paid through Gumroad and you choose the yearly amount.
2. Gumroad emails you a license key.
3. On the relay, under **Account**, paste the key into the **License key** field and click **Verify**.

The plan changes right away and applies to all servers on your account. You don't need to change anything on the servers.

The subscription renews once a year and you get an email 14 days ahead. If you cancel, the Supporter plan stays active until the end of the paid year, then the account returns to free. Within 14 days of any payment, we refund the full amount on request.

## Inactive accounts

An account through which no notification has passed for 12 months is deleted. You get an email a month before. For supporters, the period starts at the end of the subscription. You can delete your account yourself at any time in its settings.

## Contact

Send questions about the relay to [remio@bitori.cz](mailto:remio@bitori.cz). The relay's terms and privacy policy are at [push.remio.bitori.cz](https://push.remio.bitori.cz).
