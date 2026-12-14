---
title: Push notifications
description: What push notifications are for and your options for turning them on.
sidebar:
  order: 4
---

Push notifications tell an app that something changed on the server. The app then syncs right away, even when it is not running. That is how you learn, for example, that someone assigned you a task.

## Without push

Push is optional. remio keeps working without it:

- **Reminders always fire.** The device schedules them itself, push is not involved.
- An open app or the web app gets changes right away.
- An app in the background learns about changes the next time it is opened or during its regular sync.

## Options

The server picks a route separately for Apple and for Google: your own keys if you have them, otherwise the push relay if you have a relay token. Android also supports UnifiedPush.

### Push relay (for apps from the App Store and Google Play)

Apps from the App Store and Google Play can receive notifications only through the app publisher's keys. Your server does not have them, so it sends notifications through the **push relay**. Get a token and put it into `.env`:

```bash
PUSH_RELAY_TOKEN=rr_...
```

How to get it, the plans and what the relay can see are on the [Push relay](../push-relay/) page.

### Your own APNs and FCM keys (only for your own app builds)

If you build the app yourself under your own identifier, you can send notifications directly through Apple (APNs) and Google (FCM). This does not work with the store apps; they need the relay.

Put the key files into the `secrets` folder next to `docker-compose.yml` and add to `.env`:

```bash
# Apple: all four or none
APNS_KEY_ID=ABC123DEFG
APNS_TEAM_ID=TEAM123456
APNS_KEY_FILE=/secrets/AuthKey.p8
APNS_BUNDLE_ID=com.example.remio
# only for a build run from Xcode
#APNS_SANDBOX=true

# Google
FCM_SERVICE_ACCOUNT_FILE=/secrets/fcm.json
```

Your own keys take precedence over the relay. You can combine them, for example your own key for Android and the relay for Apple.

### UnifiedPush on Android (without Google)

Android phones without Google services (such as GrapheneOS or /e/OS) can receive notifications through **UnifiedPush**. They need an app that delivers them, such as [ntfy](https://ntfy.sh). The remio app uses it automatically when Google services are missing. On phones with Google services, you can choose UnifiedPush in the app's settings.

Nothing needs to be set up on the server. It sends notifications directly to the address the phone picks, without the relay. The messages are encrypted.

For security, the server only sends to public HTTPS addresses. If you run ntfy in your own network on a private address, allow it in `.env`:

```bash
UNIFIEDPUSH_ALLOW_HOSTS=ntfy.lan
```

Separate multiple hosts with commas. Such an ntfy must still be reachable over HTTPS.

## After a change

After editing `.env`, restart the server:

```bash
docker compose up -d --force-recreate server
```

The **Overview** in the administration shows the push status under Push APNs, Push FCM and Push relay.
