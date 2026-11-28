const D = {
  cs: {
    smart_today: "Dnes", smart_scheduled: "Naplánované", smart_all: "Vše", smart_urgent: "Naléhavé", smart_done: "Vyřízené",
    myLists: "Moje seznamy", newList: "Nový seznam", listName: "Název seznamu", create: "Vytvořit", cancel: "Zrušit",
    admin: "Administrace", logout: "Odhlásit", syncOk: "Synchronizováno", syncing: "Synchronizace…", syncErr: "Chyba synchronizace",
    addTask: "Přidat úkol", chooseList: "Seznam", showDone: "Zobrazit vyřízené", empty: "Žádné úkoly", today: "Dnes", tomorrow: "Zítra",
    noLists: "Nejdřív vytvoř seznam.", deleteList: "Smazat seznam", confirmDeleteList: (n: string) => `Smazat seznam „${n}“ i s úkoly?`,
    renameList: "Název seznamu", title: "Název", notes: "Poznámky", date: "Datum", time: "Čas", urgent: "Naléhavé",
    flagged: "Vlajka", priority: "Priorita", prio_0: "Žádná", prio_1: "Nízká", prio_2: "Střední", prio_3: "Vysoká",
    completed: "Vyřízeno", delete: "Smazat úkol", close: "Zavřít", list: "Seznam", sidebar: "Seznamy", detail: "Detail úkolu",
    confirmDeleteTask: (n: string) => `Smazat úkol „${n}“?`,
    errRecurring: "Opakující se úkoly zatím web neumí splnit.",
    errClock: "Hodiny zařízení jsou posunuté, změna nebyla uložena. Zkontroluj čas.",
    errForbidden: "Na to nemáš oprávnění.", errGeneric: "Změna se nepodařila uložit.", errOffline: "Nelze se spojit se serverem.",
    you: "ty", share: "Sdílení", sharedWith: "Sdíleno", members: "Členové", owner: "Vlastník", leave: "Opustit seznam", remove: "Odebrat", confirmLeave: (n: string) => `Opustit seznam „${n}“?`,
    findUsers: "Najít uživatele podle jména", noUsers: "Nikdo nenalezen", add: "Přidat", assignee: "Řešitel", unassigned: "Nikdo",
    attachments: "Přílohy", addFile: "Přidat soubor", uploading: "Nahrává se…", download: "Stáhnout", removeFile: "Odebrat přílohu",
    errTooLarge: "Soubor je příliš velký (limit 25 MB).", errStorage: "Úložiště serveru je plné.", errFileEmpty: "Prázdný soubor nejde nahrát.",
    tags: "Značky", tagPh: "Přidat značku", removeTag: "Odebrat značku", subtasks: "Podúkoly", addSubtask: "Přidat podúkol", parentTask: "Nadřazený úkol",
    search: "Hledání", searchPh: "Hledat", noResults: "Nic nenalezeno", settings: "Nastavení", language: "Jazyk", theme: "Vzhled",
    theme_auto: "Podle systému", theme_light: "Světlý", theme_dark: "Tmavý", allDay: "Čas celodenních připomínek", notifyAssigned: "Upozornit na přiřazené úkoly",
    loginHint: "Pro přístup k úkolům se přihlas.", login: "Přihlásit se přes PocketID", loading: "Načítání…",
  },
  en: {
    smart_today: "Today", smart_scheduled: "Scheduled", smart_all: "All", smart_urgent: "Urgent", smart_done: "Completed",
    myLists: "My lists", newList: "New list", listName: "List name", create: "Create", cancel: "Cancel",
    admin: "Administration", logout: "Sign out", syncOk: "Synced", syncing: "Syncing…", syncErr: "Sync error",
    addTask: "Add task", chooseList: "List", showDone: "Show completed", empty: "No tasks", today: "Today", tomorrow: "Tomorrow",
    noLists: "Create a list first.", deleteList: "Delete list", confirmDeleteList: (n: string) => `Delete the list “${n}” and its tasks?`,
    renameList: "List name", title: "Title", notes: "Notes", date: "Date", time: "Time", urgent: "Urgent",
    flagged: "Flag", priority: "Priority", prio_0: "None", prio_1: "Low", prio_2: "Medium", prio_3: "High",
    completed: "Completed", delete: "Delete task", close: "Close", list: "List", sidebar: "Lists", detail: "Task details",
    confirmDeleteTask: (n: string) => `Delete the task “${n}”?`,
    errRecurring: "The web client cannot complete recurring tasks yet.",
    errClock: "Your device clock is off, the change was not saved. Check the time.",
    errForbidden: "You are not allowed to do that.", errGeneric: "The change could not be saved.", errOffline: "Cannot reach the server.",
    you: "you", share: "Sharing", sharedWith: "Shared", members: "Members", owner: "Owner", leave: "Leave list", remove: "Remove", confirmLeave: (n: string) => `Leave the list “${n}”?`,
    findUsers: "Find users by name", noUsers: "No one found", add: "Add", assignee: "Assignee", unassigned: "No one",
    attachments: "Attachments", addFile: "Add file", uploading: "Uploading…", download: "Download", removeFile: "Remove attachment",
    errTooLarge: "The file is too large (25 MB limit).", errStorage: "Server storage is full.", errFileEmpty: "An empty file cannot be uploaded.",
    tags: "Tags", tagPh: "Add tag", removeTag: "Remove tag", subtasks: "Subtasks", addSubtask: "Add subtask", parentTask: "Parent task",
    search: "Search", searchPh: "Search", noResults: "Nothing found", settings: "Settings", language: "Language", theme: "Appearance",
    theme_auto: "Match system", theme_light: "Light", theme_dark: "Dark", allDay: "All-day reminder time", notifyAssigned: "Notify me about assigned tasks",
    loginHint: "Sign in to see your tasks.", login: "Sign in with PocketID", loading: "Loading…",
  },
};
export type Lang = keyof typeof D;
type Key = keyof typeof D.cs;

export const i18n = $state<{ lang: Lang }>({ lang: (navigator.language || "cs").toLowerCase().startsWith("cs") ? "cs" : "en" });

export function t(key: Key, ...args: string[]): string {
  const v = D[i18n.lang][key] as string | ((...a: string[]) => string);
  return typeof v === "function" ? v(...args) : v;
}
