---
title: Trash and data export
description: What happens to deleted items and how to download your data.
sidebar:
  order: 4
---

## Trash

A deleted task, list, collection, folder or note does not disappear right away. It moves to the trash and the app offers **Undo**. You can restore it from the trash for 30 days (see [Trash](../../tasks/trash/)).

After 30 days the server deletes it for good, together with its attachments. A deleted list takes all its tasks and attachments with it.

For server admins:

- Cleanup runs on its own every 6 hours. You can start it right away with **Run cleanup** on the **Backups and export** page of the administration. Even then it only removes items older than 30 days.
- The **Overview** page (the **Maintenance** section) shows how many items are waiting for cleanup and when the next one runs.
- The trash deliberately cannot be emptied early. Anyone who deletes something by mistake always has 30 days to get it back.
- The server also removes files that nothing in the database points to (for example after an interrupted upload) once they are more than a day old.

A device that has not synced for more than 30 days downloads all its data again when it reconnects. You do not need to do anything; it just takes a moment.

:::note
Deleting an account skips the trash. The account's data is gone at once and for good. See [Connecting an app](../../apps/connect/).
:::

## Export for users

In the web app, open **Settings → General** and click **Export my data**. You get a ZIP with your lists, tasks and attachments.

Notes are exported separately as Markdown: choose **Export as Markdown** in the menu of a collection, folder or note. This works on the web and in the apps. More in [Search and export](../../notes/search-export/).

## Export for admins

On the **Backups and export** page of the administration:

- **Full export** downloads the data of all users as a ZIP.
- **Export a user's data** downloads the data of one user you pick, for example when they ask for it and cannot sign in themselves.

The ZIP contains a `data.json` file and the attachments. It does not contain sign-in tokens or identities from the sign-in provider (OIDC).

:::caution
An export is for moving data elsewhere, **not a backup**. You cannot restore a server from it. For backups use `./ops/backup.sh`, see [Backups and restore](../backups/).
:::
