---
title: Connecting an app
description: Connect the web app or a native app to your server, sign in, sign out and delete your account.
sidebar:
  order: 5
---

remio runs on your own server (or on a server someone runs for you). Every app connects to it the same way.

## Server address

Whoever runs the server gives you its address, for example `https://remio.example.com`.

- **Web**: open the address in your browser.
- **Apps** (Android, iPhone, iPad, Mac): on first launch, enter the address in the **Server address** field. On Android you can check it with **Check server**.

The connection is always encrypted. The apps refuse an address without `https://`.

## Signing in

What you see depends on how the server is set up:

- **Email and password**: fill them in and tap **Sign in**.
- **Sign in with …**: a button named after the sign-in provider (OIDC), if the admin has set one up. The provider's sign-in page opens, and after signing in you return to the app.
- **No account? Create account**: only if the admin has turned on sign-up. If the server verifies emails, you get a link and can sign in only after opening it.
- **Invitation**: if the admin invited you, open the link from the invitation and create your account there.

The first account on a new server becomes the administrator.

**Forgot password?** If the server sends email, you get a link to set a new password, valid for 24 hours. If it does not, ask the admin for a link. They create it in the [administration](../../operations/admin/).

Sign-in settings for admins are described in [Accounts and sign-up](../../config/accounts/).

## Signing out

| Where | How |
|---|---|
| Web | click your name at the bottom of the sidebar → **Sign out** |
| Android | **Settings** → your name at the top → **Sign out** |
| iPhone and iPad | the **Account** button (person icon) → **Sign out** |
| Mac | **Settings** (⌘,) → **Account** → **Sign Out…** |

Signing out removes the data stored on the device. Changes not yet sent to the server can be lost, so wait for the app to finish syncing before you sign out.

## Deleting your account

| Where | How |
|---|---|
| Web | **Settings → Account** → **Delete account…** |
| Android | **Settings** → your name at the top → **Delete account** |
| iPhone and iPad | the **Account** button → **Delete Account** |
| Mac | **Settings** (⌘,) → **Account** → **Delete Account…** |

If your account has a password, you confirm with it. What happens:

- Your account and everything that is only yours (unshared lists with their tasks and attachments, your note collections) is deleted from the server **at once and for good**. It does not go to the trash and cannot be undone.
- Shared lists and collections you own pass to another member. Tasks assigned to you become unassigned.
- All your devices are signed out.

:::tip
You can download your data before deleting. On the web, the dialog has an **Export the data first** button; see also [Trash and data export](../../operations/trash-export/).
:::

If you are the server's only administrator, you cannot delete your account. Make someone else an administrator in the administration first.
