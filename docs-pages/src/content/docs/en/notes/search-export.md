---
title: Search, export and import
description: Searching notes and tasks at once, and moving notes in and out as Markdown.
sidebar:
  order: 5
---

## Search

One search covers both tasks and notes, including notes other people share with you.

- **Web:** press ⌘K (Ctrl+K), or click the search field in the sidebar. Press Tab to switch the scope: **Everywhere**, or **In this collection** (**In this list** for tasks).
- **Android:** the **Search** field looks through tasks, notes and tags.
- **iPhone, iPad and Mac:** search finds tasks, notes, lists and folders. On the Mac you can also open it with ⌘K.

Search matches the start of words and ignores accents, so "pozn" also finds "Poznámky".

On iPhone, iPad and Mac, note titles can be searched offline. Searching the full text of notes needs a connection to the server.

## Export as Markdown

You can download your notes as Markdown files at any time, to open in Obsidian or any text editor.

- **A note:** **Export as Markdown** in the note's menu. You get an `.md` file, or a ZIP if the note contains files.
- **A folder or collection:** the same option in their menu (under **More** on the web). You get a ZIP with the same folders as in remio and attachments in their own subfolder.

Note properties go into the file's header (YAML), and links between notes become `[[title]]`.

## Import

You can import an `.md` file, or a ZIP of `.md` files such as a whole Obsidian vault, into a collection or folder.

1. In the menu of the collection or folder, choose **Import Markdown or ZIP** (**Import Markdown…** on iPhone, iPad and Mac).
2. Pick the file.

remio keeps folders, links between notes, images and attachments. Properties from the header are matched by name, and missing ones are created. Only people who can edit the collection can import.

Limits for one import: up to 2,000 notes, 200 MB unpacked and 2 MB per note. Hidden folders (starting with a dot) are skipped.

Export and import need a connection to the server.

## Backing up everything

Markdown export is meant for moving notes around. A complete export of your data is in **Settings** (**Export my data**), see [Trash and export](../../operations/trash-export/). Backing up the whole server is the administrator's job ([Backups](../../operations/backups/)).
