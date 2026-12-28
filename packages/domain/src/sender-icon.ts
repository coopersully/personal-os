import { parse } from "tldts";

const personalDomains = new Set([
  "gmail.com",
  "googlemail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "yahoo.com",
  "aol.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "proton.me",
  "protonmail.com",
  "fastmail.com",
  "hey.com",
]);

/** Only the public registrable organization domain reaches the icon cache. */
export function senderIconUrl(address: string) {
  const parts = address.trim().toLowerCase().split("@");
  if (parts.length !== 2 || !parts[0] || !/^[a-z0-9.-]+$/.test(parts[1] ?? "")) return;
  const { domain, isIcann } = parse(parts[1] ?? "");
  if (!domain || !isIcann || personalDomains.has(domain)) return;
  return `https://icons.duckduckgo.com/ip3/${domain}.ico`;
}
