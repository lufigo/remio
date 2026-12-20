---
title: Email (SMTP)
description: Sending email for invitations, password resets and address verification.
sidebar:
  order: 3
---

remio can send email through your SMTP server. This is optional. Everything works without SMTP; the administrator just hands out invitation and password links manually.

## Which emails remio sends

| Email | When | Link valid for |
| --- | --- | --- |
| Invitation | an administrator invites a new user | 7 days |
| New password | a user clicks **Forgot password?** | 24 hours |
| Email verification | after sign-up, if **Verify email** is on | 24 hours |

The calendar sends a few more:

| Email | When |
| --- | --- |
| Event invitation | someone invites a guest by email, changes the time or place, or cancels the event (see [Sharing and invitations](../../calendar/sharing/)) |
| Booking confirmation | a guest books a meeting on a booking page, and when they reschedule or cancel it (see [Free time and bookings](../../calendar/bookings/)) |
| Meeting request | the host gets a request to approve and the guest the answer |

Without SMTP, email invitations and booking pages do not work. Account emails are plain text in Czech and English together, and calendar emails also carry a `.ics` attachment. remio sends no other email (no task notifications, for example).

## Setup

Add to `.env`:

```bash
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=remio@example.com
SMTP_PASSWORD=mailbox-password
SMTP_FROM=remio <remio@example.com>
```

| Variable | Meaning |
| --- | --- |
| `SMTP_HOST` | the SMTP server; setting it turns email on |
| `SMTP_PORT` | the port, 587 by default |
| `SMTP_USER`, `SMTP_PASSWORD` | SMTP login; set both or neither |
| `SMTP_FROM` | the sender, required together with `SMTP_HOST` |

Then restart the server:

```bash
docker compose up -d --force-recreate server
```

## Port 465 or 587

remio sends email only over an encrypted connection:

- **Port 465** – encrypted from the start (implicit TLS).
- **Any other port** (usually 587) – the server must support **STARTTLS**. If it does not offer it, the email is not sent.

Plain port 25 without STARTTLS therefore does not work.

## Check

The **Sign-in** section of the administration shows that SMTP is set up. The easiest test is to invite yourself at another address, or to use **Forgot password?**.

If no email arrives, check the log:

```bash
docker compose logs server | grep "mail not sent"
```
