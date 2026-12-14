---
title: First sign-in
description: Creating the administrator account and what the administration offers.
sidebar:
  order: 4
---

## The administrator account

Open the server address in your browser. As long as the server has no accounts, the web app goes straight to **Create account** and notes that the first account becomes the administrator.

1. Enter your name, email and a password (at least 10 characters).
2. Click **Create account**. You are signed in as the administrator.

:::caution
While the server has no accounts, anyone who knows the address can create one and become the administrator. Create your account right after starting the server.
:::

If you have set up [OIDC](../../config/oidc/), you can sign in through your identity provider instead. Whoever signs in first, with a password or through OIDC, becomes the administrator.

After the first account, sign-up is closed to everyone else. Invite other people or open sign-up in the administration, see [Accounts and sign-up](../../config/accounts/).

## The administration

Open the administration from the web app's menu with **Administration**. Only administrators see it. It has these sections:

| Section | What it is for |
| --- | --- |
| **Overview** | number of users, tasks and attachments, disk space, service status (database, sign-in, push), last backup and a manual cleanup run |
| **Users** | accounts, making someone an administrator, blocking, password links |
| **Sign-in** | local accounts, sign-up, email verification and invitations |
| **Devices** | signed-in devices and signing them out |
| **Public links** | public links to notes, and revoking them |
| **Backups and export** | exporting data of all users or of one user |

The server must always keep at least one active administrator. Add more in **Users**.

Blocking a user or signing out a device takes effect immediately. More in [Administration](../../operations/admin/).
