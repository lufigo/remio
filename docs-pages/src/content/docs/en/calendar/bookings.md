---
title: Free time and bookings
description: Sharing your free time, Find a time for a meeting, and booking pages where people book a meeting with you.
sidebar:
  order: 5
---

Free time, Find a time and Bookings are in the calendar panel under **Scheduling**.

## Free time

In **Free time** you set when you are available:

- **Share free time** and **Count busy time from**: which calendars count as busy. Only the times of events are used, never titles or places.
- **Who sees when you are free**: **Nobody** (the default), or **People on this server**. Others see busy blocks only, without titles.
- **Working hours** per day and **Time zone**. Booking pages offer only times within working hours.

## Find a time

In the detail of an event with attendees choose **Find a time**. You see everyone's busy times side by side and three suggestions in the week ahead when everyone is free. **Use** moves the event to the chosen time. People who do not share their free time show **availability unknown**.

## Booking pages

A booking page is a link where anyone, without a remio account too, books a meeting in your free time. Email it or put it on your website.

1. In **Bookings** choose **New meeting type**.
2. Fill in the title, **Duration**, the place (call link, phone or address) and **Description for the guest**.
3. Optionally add **Questions for the guest**. Name and email are always asked.
4. Under **Availability** set **When** (from Free time, or own hours), **Buffer between meetings**, **Earliest** (how far ahead of time), **Latest** (how far into the future) and **At most a day**.
5. Under **Confirmation** choose whether a booking is confirmed at once or **I approve each**, and whether the **Guest can reschedule or cancel** (and until how many hours before).
6. Save and copy the **Link**.

On the page the guest picks a day and a time (in their own time zone), enters their name and email and books. The event appears in your calendar at once, and the guest gets an email with a calendar invitation and a link to reschedule or cancel.

### Approving

With **I approve each** the time is held until you decide, and the request waits in **Pending requests** (Bookings shows how many). The request shows the guest's answers, and you choose **Approve**, **Suggest another time…** (the guest gets a link to pick a new one) or **Decline…**.

### More hosts

**Hosts** adds other people from remio. They agree first and choose the calendar their bookings go to. Until then the link cannot be used. A meeting type has three modes:

- **Just me**,
- **Everyone**: offers only times when all hosts are free,
- **Rotate**: bookings rotate between hosts, the free one with the fewest bookings gets it.

### The link and replacing it

**Replace link** voids the old one, for example when it got somewhere it should not. Bookings already made stay. The **Page on** switch turns the page off for a while.

### Limits

- One address can have at most 3 upcoming bookings of one meeting type.
- One page takes at most 50 bookings in 24 hours, and at most 20 requests can wait for approval.
- A guest moves one booking at most three times, after that they can only cancel it.

:::note
Booking pages need [SMTP](../../config/smtp/) on the server, because every booking sends email. The admin can turn them off. The app then shows a notice and the links work for nobody.
:::
