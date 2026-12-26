# remio – Privacy Policy

[Česká verze níže](#remio--zásady-ochrany-osobních-údajů)

**Effective date:** 19 December 2026

This policy covers the remio apps for Android, iPhone, iPad and Mac (the "app"), published by Filip Šich (the "developer"). It does not cover a remio server: each server has its own operator, see "Who looks after your data".

## Summary

- The developer does not collect, receive or store your account or anything you create. The only exception is a push token of your device when your server sends notifications through the remio push relay (see below).
- The app talks only to the remio server whose address you enter, and only over encrypted HTTPS.
- The app has no advertising, no analytics and no tracking, and does not sell or share data with anyone.

## Who looks after your data

remio is self-hosted. Your account and everything you create are stored on the remio server you sign in to. That server is run by you or by someone you chose, for example a family member or your organisation (the "server operator"). The server operator, not the developer, decides how the data on that server is kept and is responsible for it. Every remio server publishes its own privacy page at `/privacy`. The developer has no access to any server and cannot see, change or delete data on it.

## Data the app processes

To work, the app sends the following to your server and keeps a copy on your device:

- **Account:** your name, e-mail address and password (the password is sent only when you sign in or change it; the server stores it hashed), or your sign-in through an identity provider set up by the server operator.
- **Your content:** lists, tasks, reminders, tags, notes, comments and attachments (photos and files you choose to add).
- **Sharing:** the people you share lists or notes with and the tasks you assign to them.
- **Device:** the device model and app version (shown to you among your signed-in devices) and a push token (see below).

The app keeps a copy of your data on the device so that it works offline and reminders ring without a connection. Sign-in tokens are stored encrypted on the device (Android Keystore, Apple Keychain). On Android, the app's data is excluded from device backups. If the app crashes, the error report stays on the device; it is shown to you the next time you open the app, and you decide whether to send it to anyone.

## Push notifications

To tell your devices about changes, your server sends push messages through Firebase Cloud Messaging (Google, on Android) or the Apple Push Notification service (on Apple devices). These services receive a device token and a message that contains no content of your tasks or notes: either a request to sync, or the general text "A task was assigned to you". Google's and Apple's own privacy policies apply to these services. On Android, the Firebase SDK also handles a Firebase installation ID used to deliver these messages.

A server that has no push keys of its own can send these messages through the remio push relay, run by the developer at push.remio.bitori.cz. The server operator turns the relay on, not the app. The relay then receives your device token, the platform (Apple or Android) and the same content-free message, and stores the token, linked only to the server that registered it, not to your name or account, until the device signs out or the token stops working. It uses the token for nothing but delivering these messages. On Android with UnifiedPush, your server sends messages to your chosen distributor directly, never through the relay.

## Permissions

- **Notifications, exact alarms and full-screen alerts:** to show reminders on time and to ring urgent tasks like an alarm.
- **Calendar (optional, Android):** only when you turn on "Show tasks in the calendar". The app creates events for your tasks in your device calendar and turns your edits of those events back into task changes. Other calendar events are not read or sent anywhere.
- **Photos and files:** only the items you pick as attachments.

## Deleting your data

You can delete your account yourself, in the app (Settings → Account → Delete account) or in the web app. It deletes your account and your data on that server at once; lists and notes you share with others pass to another member. Details are in [Deleting your remio account](DELETE-ACCOUNT.md). If you can no longer sign in, ask the operator of your server. Uninstalling the app removes all remio data from the device; on Android, signing out does the same. The developer holds none of your account data, so there is nothing else for the developer to delete; a token in the push relay is removed when the device signs out or the server unregisters it.

## Children

The app is not directed at children under 13.

## Changes

If this policy changes, the new version will be published at this address with a new effective date.

## Contact

Questions about this policy: hello@bitori.cz. Questions about data on a particular server: that server's operator.

---

# remio – Zásady ochrany osobních údajů

**Platné od:** 19. prosince 2026

Tyto zásady platí pro aplikace remio pro Android, iPhone, iPad a Mac („aplikace“), které vydává Filip Šich („vývojář“). Netýkají se serveru remio: každý server má vlastního provozovatele, viz „Kdo se stará o vaše data“.

## Stručně

- Vývojář nesbírá, nedostává ani neukládá váš účet ani nic, co vytvoříte. Jedinou výjimkou je token zařízení pro push, když váš server posílá oznámení přes push relay remio (viz níže).
- Aplikace komunikuje jen se serverem remio, jehož adresu zadáte, a jen šifrovaně přes HTTPS.
- Aplikace nemá reklamu, analytiku ani sledování a data nikomu neprodává ani nepředává.

## Kdo se stará o vaše data

remio běží na vlastním serveru. Váš účet i všechno, co vytvoříte, je uložené na serveru remio, ke kterému se přihlásíte. Ten server provozujete vy nebo někdo, koho jste si vybrali, třeba člen rodiny nebo vaše organizace („provozovatel serveru“). O tom, jak se s daty na serveru zachází, rozhoduje a odpovídá provozovatel serveru, ne vývojář. Každý server remio zveřejňuje vlastní zásady na adrese `/privacy`. Vývojář nemá přístup k žádnému serveru a data na něm nemůže vidět, měnit ani mazat.

## Jaká data aplikace zpracovává

Aby fungovala, posílá aplikace na váš server následující údaje a jejich kopii drží v zařízení:

- **Účet:** jméno, e-mail a heslo (heslo se posílá jen při přihlášení nebo změně, server ho ukládá jako hash), případně přihlášení přes poskytovatele identity, kterého nastavil provozovatel serveru.
- **Obsah:** seznamy, úkoly, připomínky, značky, poznámky, komentáře a přílohy (fotky a soubory, které sami přidáte).
- **Sdílení:** lidé, se kterými sdílíte seznamy nebo poznámky, a úkoly, které jim přiřadíte.
- **Zařízení:** model zařízení a verze aplikace (uvidíte je v seznamu svých přihlášených zařízení) a token pro push (viz níže).

Kopii dat drží aplikace v zařízení, aby fungovala offline a připomínky zazněly i bez připojení. Přihlašovací tokeny jsou v zařízení uložené šifrovaně (Android Keystore, Apple Keychain). Na Androidu se data aplikace nezálohují se zálohou zařízení. Když aplikace spadne, záznam o chybě zůstane v zařízení. Ukáže se vám při dalším spuštění a sami rozhodnete, jestli ho někomu pošlete.

## Push oznámení

O změnách dává váš server vědět zařízením přes Firebase Cloud Messaging (Google, na Androidu) nebo Apple Push Notification service (na zařízeních Apple). Tyto služby dostanou token zařízení a zprávu, která neobsahuje nic z vašich úkolů ani poznámek: buď pokyn k synchronizaci, nebo obecný text „Byl ti přiřazen úkol“. Na tyto služby se vztahují zásady Googlu a Applu. Na Androidu pracuje Firebase SDK také s identifikátorem instalace Firebase, který slouží k doručení zpráv.

Server, který nemá vlastní klíče pro push, může zprávy posílat přes push relay remio, který provozuje vývojář na push.remio.bitori.cz. Relay zapíná provozovatel serveru, ne aplikace. Relay pak dostane token vašeho zařízení, platformu (Apple nebo Android) a stejnou zprávu bez obsahu. Token uloží, svázaný jen se serverem, který ho zaregistroval, ne s vaším jménem ani účtem, dokud se zařízení neodhlásí nebo token nepřestane platit. Nepoužije ho k ničemu jinému než k doručení těchto zpráv. Na Androidu s UnifiedPush posílá váš server zprávy přímo zvolenému distributorovi, nikdy přes relay.

## Oprávnění

- **Oznámení, přesné alarmy a upozornění přes celou obrazovku:** aby připomínky přišly včas a naléhavé úkoly zvonily jako budík.
- **Kalendář (volitelné, Android):** jen po zapnutí volby „Zobrazovat úkoly v kalendáři“. Aplikace vytvoří v kalendáři zařízení události pro vaše úkoly a vaše úpravy těchto událostí převede zpět na úkoly. Jiné události nečte ani nikam neposílá.
- **Fotky a soubory:** jen položky, které vyberete jako přílohu.

## Smazání dat

Účet můžete smazat sami, v aplikaci (Nastavení → Účet → Smazat účet) nebo ve webové aplikaci. Smaže hned váš účet a vaše data na daném serveru, seznamy a poznámky sdílené s dalšími lidmi přejdou na jiného člena. Podrobnosti jsou v [Smazání účtu v remiu](DELETE-ACCOUNT.md#smazání-účtu-v-remiu). Pokud se už přihlásit nemůžete, požádejte provozovatele svého serveru. Odinstalace aplikace smaže všechna data remia ze zařízení, na Androidu stejně tak odhlášení. Vývojář žádná data vašeho účtu nemá, a tak u něj nic dalšího mazat netřeba; token v push relay zmizí, když se zařízení odhlásí nebo ho server odregistruje.

## Děti

Aplikace není určená dětem mladším 13 let.

## Změny

Pokud se zásady změní, nová verze bude zveřejněna na této adrese s novým datem platnosti.

## Kontakt

Dotazy k těmto zásadám: hello@bitori.cz. Dotazy k datům na konkrétním serveru: provozovatel daného serveru.
