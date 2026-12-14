---
title: Accounts and sign-up
description: Local accounts, sign-up, invitations, turning off local accounts and password resets.
sidebar:
  order: 1
---

Everything on this page is set in the web administration, in the **Sign-in** section.

## Local accounts

A local account is an email and password stored in remio itself. It is the default way to sign in and needs no extra setup. Passwords must have at least 10 characters.

After several wrong passwords in a row, the server blocks sign-in from that address for a while. The sign-in page never reveals whether an account with that email exists.

## Sign-up

Sign-up is **off** by default: only the very first user creates an account on their own (and becomes the administrator). You invite everyone else.

The **Open sign-up** switch lets anyone who knows the server address create an account. Use it only when the server is not reachable from the internet, or turn it on just for a short while.

If [SMTP](../smtp/) is set up, you can also turn on **Verify email**. New users then get a link by email and can sign in only after opening it.

## Invitations

Under **Invite a user**, enter an email (and optionally a name) and click **Create invitation**.

- **With SMTP**, the invitation goes out by email.
- **Without SMTP**, the link is shown only once. Copy it and send it to the person yourself, for example in a message.

The link is valid for 7 days and works only once. The invited person sets a password through it and is signed in right away. Unused invitations are listed under **Pending invitations**, where you can cancel them.

## Forgotten password

- **With SMTP**, the user clicks **Forgot password?** on the sign-in page and gets a link to set a new password.
- **Without SMTP**, the administrator creates the link: in **Users**, with the **Password link** button next to the account, and hands it over.

The link is valid for 24 hours. After setting a new password, the user is signed out on all devices.

## Turning off local accounts

If everyone signs in through [OIDC](../oidc/), you can turn off local accounts. Nobody can then sign in with a password or create a local account.

Two safeguards keep anyone from being locked out:

- local accounts can be turned off only when OIDC is set up,
- and only when you yourself are signed in to the administration through OIDC.

:::note
Devices already signed in with a local account stay signed in after you turn local accounts off. If you do not want that, sign them out in **Devices**.
:::

## Blocking and administrators

In **Users** you can block an account (its sign-in stops working immediately) or make it an administrator. At least one active administrator must always remain.
