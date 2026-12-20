---
title: Sharing and invitations
description: Sharing a calendar with roles, private events, change notifications, attendees from remio and invitations by email.
sidebar:
  order: 2
---

## Sharing a calendar

In the calendar's menu choose **Sharing and settings**. The owner adds people who have an account on the same server and gives each a role:

| Role | What the member can do |
| --- | --- |
| **Can edit** | add, change and delete events |
| **Can view** | see events with all details |
| **Busy** (Sees busy times only) | see only the times, without titles or other details |

The invited person confirms nothing and sees the calendar right away. A member can leave at any time (**Leave calendar**) and gets back in only when the owner invites them again.

In the same panel every member sets their own things too: default alerts and **Notify me about changes**. With notifications on, you get a push when someone else adds, changes or deletes an event. The notification carries no event title, only how many changes there were.

## Private events

Other members see an event with **Private** turned on as busy, without its title, location or notes. Only its author or the calendar's owner can change a private event.

## Attendees from remio

In an event's detail, the **Attendees** section invites people from remio (find them by name). They do not have to be members of the calendar:

- they see the invitation in the calendar panel under **Invitations** and get a push,
- in the detail they answer **Accept**, **Maybe** or **Decline**,
- in **Show in** they choose which of their own calendars shows the event (for its color and hiding),
- they set their own alerts.

Only the organizer and members who can edit change the event. Attendees can change it only when the organizer turns on **Attendees can edit the event**.

## Invitations by email

You can type an email address into the same field as people from remio. The guest gets an email with a calendar invitation and **Accept**, **Maybe** and **Decline** links. You see the answer in the attendee list. When you change the time, the location or the repetition, or cancel the event, the guest gets a new email and their calendar updates.

- Invitations go only from remio's own calendars, at most 50 guests per event.
- The server needs [SMTP](../../config/smtp/) and the admin must not turn invitations off.
- One person sends at most 100 emails in 24 hours, one address receives at most 10.
- The sender is the server's address with your name, replies go to your email (verified addresses only).
