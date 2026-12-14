---
title: Properties, templates and history
description: Note properties and tags, the Information panel, templates and restoring an older version.
sidebar:
  order: 4
---

## Properties

Properties are fields with details about a note, such as a status, a due date, the person in charge, or tags. They appear under the note's title:

- **Web:** the **Properties** panel under the title, which you can collapse.
- **Android:** the **Properties** section under the title.
- **iPhone, iPad and Mac:** tags sit right under the title, other properties are in the **Information** panel.

Add a property with **Add property**: pick an existing one or create a new one (name and type). Clear a value with the cross; take the whole property off the note with **Remove from note**.

### Property types

| Type | Use it for |
| --- | --- |
| Text | any text |
| Number | a number |
| Date | a date |
| Checkbox | yes or no |
| Select | one value from a list |
| Tags | several values from a list, optionally coloured |
| Link | a web address |
| User (Person on Android) | someone you share the collection with |
| Note | a link to another note |

### Managing properties

You manage properties in one place:

- **Web:** **Settings** → **Notes** → **Note properties**.
- **Android:** the **Properties** tab in the Notes module.

On the web you choose whether a property **applies to** **All my collections** or only **Chosen collections**, set the values for select and tags (with colours), and set a **Default value** for new notes (such as today's date or the note's author). Select values can't be set up on iPhone, iPad or Mac; use the web or Android.

Good to know:

- Renaming a select value rewrites it in every note.
- A type can only change to a compatible one, and existing values are converted.
- Deleting a property deletes its values in every note, so remio asks first.
- Only the person who created a property can edit or delete it. A collection can have at most 50 properties.

## Note information

Besides your own properties, remio shows details you can't change: when the note was **Created** and **Changed**, who **Created** it, where it lives (**Location**), the number of **Words**, and **Backlinks**. On the web they are in the **Properties** panel, on iPhone, iPad and Mac in the **Information** panel, and on Android in a line under the title.

## Templates

Turn any note into a template with **Use as template** in its menu (under **More** on the web).

Then create a new note from the template in the menu of a collection or folder (**New from template**). The copy takes over the text, properties and attached files. If the template contains `{{datum}}` or `{{název}}`, they are replaced with today's date and the new note's title.

## Version history

remio keeps earlier versions of each note. Open them with **History** (**Show History** on the Mac, ⌥⌘Y).

- Versions are saved automatically while you write, at most once every 10 minutes. **Save version** saves one by hand (up to 50 manual versions).
- All versions from the last 24 hours are kept, then one per day for 30 days, then one per week for a year.
- **Restore this version** brings the note back to that state for everyone. The current text is saved as another version first, so nothing is lost.

Only the collection's owner and people who can edit it see the history. People who can only read the note can't open it.
