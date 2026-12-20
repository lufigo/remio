import { randomUUID } from "node:crypto";

/**
 * An Apple configuration profile (.mobileconfig) with one CalDAV account (D-106): installed on an iPhone, iPad or
 * Mac it sets up Calendar and Reminders against remio. Unsigned, so the device shows it as not verified.
 */
export type ProfileInput = {
  publicUrl: string; userId: string; username: string; password: string; deviceId: string; name: string; locale: "cs" | "en";
};

// characters XML 1.0 does not allow would make the profile unreadable, so they are dropped
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const str = (k: string, v: string) => `<key>${k}</key><string>${esc(v)}</string>`;
const int = (k: string, v: number) => `<key>${k}</key><integer>${v}</integer>`;
const bool = (k: string, v: boolean) => `<key>${k}</key><${v}/>`;
const uuid = () => randomUUID().toUpperCase();

export function appleProfile(p: ProfileInput): string {
  const url = new URL(p.publicUrl);
  const ssl = url.protocol === "https:";
  const port = url.port ? Number(url.port) : ssl ? 443 : 80;
  const base = p.publicUrl.replace(/\/$/, "");
  // reverse host, so profiles of two remio servers do not replace each other
  const ident = `${url.hostname.split(".").reverse().join(".")}.remio`;
  const t = p.locale === "en"
    ? { title: "remio calendar", account: `remio (${url.hostname})`, desc: "Sets up remio calendars and lists in Calendar and Reminders." }
    : { title: "remio kalendář", account: `remio (${url.hostname})`, desc: "Nastaví kalendáře a seznamy remia v Kalendáři a Připomínkách." };
  const account = [
    str("PayloadType", "com.apple.caldav.account"), int("PayloadVersion", 1),
    str("PayloadIdentifier", `${ident}.caldav.${p.deviceId}`), str("PayloadUUID", uuid()),
    str("PayloadDisplayName", t.account), str("PayloadDescription", t.desc),
    str("CalDAVAccountDescription", t.account), str("CalDAVHostName", url.hostname), int("CalDAVPort", port),
    str("CalDAVPrincipalURL", `${base}/dav/principals/${p.userId}/`), bool("CalDAVUseSSL", ssl),
    str("CalDAVUsername", p.username), str("CalDAVPassword", p.password),
  ].join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>${account}</dict></array>
${str("PayloadType", "Configuration")}${int("PayloadVersion", 1)}
${str("PayloadIdentifier", `${ident}.profile.${p.deviceId}`)}${str("PayloadUUID", uuid())}
${str("PayloadDisplayName", t.title)}${str("PayloadDescription", `${t.desc} ${p.name}`)}${str("PayloadOrganization", "remio")}
${bool("PayloadRemovalDisallowed", false)}
</dict></plist>
`;
}
