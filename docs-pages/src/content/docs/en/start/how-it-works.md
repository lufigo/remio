---
title: How remio works
description: The server, the apps, working offline, sync and privacy.
sidebar:
  order: 2
---

remio has two parts: a **server** that you run, and **apps** that connect to it.

## The server

The server stores accounts, tasks, notes and attachments. It runs in Docker together with a PostgreSQL database. The same address also serves the web app and the administration.

One server can serve a whole household or a small team. Everyone has their own account and sees only their own data and what others share with them.

## The apps work offline

The Android, iPhone, iPad and Mac apps keep a copy of your data on the device, so they work without internet:

- you can add, edit and complete tasks offline,
- changes are saved on the device and sent to the server once you are back online,
- some note actions (such as creating or moving a note) need a connection.

The web app does not store data in the browser, so it needs a connection to the server.

When the same thing is changed on two devices, the server merges the changes. For tasks, the newer edit wins field by field, so one change does not overwrite the whole task. Notes merge character by character, so several people can write in them at once.

## Live sync

An open app or web page stays connected to the server, and changes from others show up right away, without reloading. Notes are edited live and you see other people's cursors.

An app running in the background learns about changes through push notifications. Without them it syncs the next time you open it. See [Push notifications](../../config/push/).

## Reminders are scheduled on the device

Reminders are scheduled by the phone or computer itself. They fire without internet, whether or not the server is running and whether or not push notifications are set up.

## Privacy

- All data lives on your server: tasks, notes, attachments and accounts.
- The connection between the apps and the server is always encrypted (HTTPS).
- If you use the [push relay](../../config/push-relay/), it never sees the content of your tasks or notes. It only receives a "sync now" signal or a generic notice without the task title.
