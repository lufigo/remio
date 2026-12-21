---
title: Android
description: Instalace aplikace remio na Android a nastavení spolehlivých připomínek.
sidebar:
  order: 2
---

## Požadavky

Android 12 nebo novější.

## Instalace

Aplikaci v Google Play připravujeme. Do té doby ji nainstalujete ze souboru APK:

1. V telefonu otevřete [poslední vydání na GitHubu](https://github.com/lufigo/remio-android/releases/latest).
2. V části **Assets** stáhněte soubor `remio-<verze>.apk`.
3. Otevřete stažený soubor. Android se zeptá, jestli smí prohlížeč instalovat aplikace z neznámých zdrojů. Klepněte na **Nastavení**, povolte **Povolit z tohoto zdroje** a vraťte se zpět.
4. Klepněte na **Instalovat**.

Přesné názvy položek se mohou podle výrobce telefonu trochu lišit.

Pak aplikaci otevřete a připojte se ke svému serveru, viz [Připojení aplikace](../connect/).

### Aktualizace

Aplikace z APK se sama neaktualizuje. Novou verzi nainstalujete stejně: stáhněte nový APK z GitHubu a otevřete ho. Instalace přepíše starou verzi, data i přihlášení zůstanou.

## Spolehlivé připomínky

Připomínky plánuje přímo telefon, takže zazvoní i bez připojení k internetu. Android ale aplikace na pozadí rád uspává. Aby připomínky chodily včas, potřebuje remio několik oprávnění. Jejich stav najdete v aplikaci v **Nastavení → Připomínky → Diagnostika připomínek**. Když je všechno v pořádku, uvidíte **Všechno potřebné je povoleno**. U každého chybějícího oprávnění je tlačítko, které vás přenese do správného místa v systému.

- **Oznámení**: bez nich se připomínky vůbec neukážou.
- **Přesné alarmy**: připomínka zazvoní přesně v danou minutu, i když telefon šetří energii.
- **Naléhavé na celou obrazovku**: naléhavý úkol se ukáže i na zamčeném telefonu a prorazí tichý režim.
- **Úspora baterie**: povolte remiu běh na pozadí (bez omezení). Jinak ho systém uspí a připomínky mohou přijít pozdě.

Naléhavá připomínka zvoní jako budík, i v tichém režimu, a opakuje se každé 2 minuty, dokud ji nepotvrdíte.

:::tip
Někteří výrobci (například Xiaomi, Huawei, OnePlus nebo Samsung) mají vlastní agresivní úsporu baterie navíc k té systémové. Pokud připomínky chodí pozdě, vyhledejte v nastavení telefonu remio a povolte mu automatické spouštění a běh na pozadí.
:::

## Okamžitá synchronizace (push)

Díky pushi se změny z jiných zařízení, třeba nově přiřazený úkol, objeví hned. Bez pushe se aplikace synchronizuje na pozadí zhruba každých 15 minut. Připomínky fungují v obou případech.

Způsob pushe zvolíte v **Nastavení → Synchronizace → Push**:

- **Automaticky** (výchozí): na telefonu se službami Google se použije Google (FCM), jinak UnifiedPush, pokud máte nainstalovaného distributora.
- **FCM (Google)**: jen přes služby Google.
- **UnifiedPush**: přes distributora, kterého si zvolíte.

### Telefon bez služeb Google

Na telefonech bez služeb Google (například s GrapheneOS nebo /e/OS) funguje push přes [UnifiedPush](https://unifiedpush.org/):

1. Nainstalujte distributora, například aplikaci [ntfy](https://ntfy.sh/) z F-Droidu.
2. V remiu otevřete **Nastavení → Synchronizace → Push** a nechte **Automaticky**, nebo zvolte **UnifiedPush**.
3. Pokud máte víc distributorů, vyberte ten správný v řádku **Distributor**.

Distributor musí být dostupný na veřejné adrese přes HTTPS (ntfy.sh nebo vlastní server ntfy).

Aby push fungoval přes Google, musí ho mít nastavený i server. Viz [Upozornění (push)](../../config/push/).
