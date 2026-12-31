/**
 * Card networks shorten and decorate a shop's name ("APLPAY CORNER COF NEW YORK NY"). These turn
 * it back into something readable, so one shop is one row.
 */
const paidWith =
  /^(?:(?:apl ?pay|apple pay|google pay|gpay|paypal|pp|sq|tst|sp|py|pos|debit card purchase|checkcard|recurring)(?:\s*\*+\s*|\s+))+/i;
const states =
  "AL|AK|AZ|AR|CA|CO|CT|DC|DE|FL|GA|HI|IA|ID|IL|IN|KS|KY|LA|MA|MD|ME|MI|MN|MO|MS|MT|NC|ND|NE|NH|NJ|NM|NV|NY|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VA|VT|WA|WI|WV|WY";

/** Words that really end in "new". */
const endsInNew = /^(?:re|a|k|si)new$/i;
/**
 * American Express cuts a name short and runs the city into what is left: "Joes Piznew" for Joe's
 * Pizza in New York. It also writes "AplPay" before whatever Apple Pay paid for.
 */
export function withoutCardNoise(raw: string) {
  const name = raw
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^aplpay (?=\S)/i, "")
    .replace(/\d{3}-\d{3}-\d{4}$/, "")
    .trim();
  const last = name.slice(name.lastIndexOf(" ") + 1);
  if (!/\p{L}new$/iu.test(last) || endsInNew.test(last)) return name || raw.trim();
  const cut = name.slice(0, -3);
  // One letter left over says nothing: "Upside Pnew" is Upside.
  return cut.replace(/(\S) [^\s]$/u, "$1");
}

export function shopName(raw: string) {
  const given = withoutCardNoise(raw);
  // A name in ordinary letters was already cleaned up, or typed by the person.
  const shouted = given === given.toUpperCase() && /[A-Z]/.test(given);
  let name = given.replace(paidWith, (prefix) =>
    // "Sp" or "Pos" can start a real name; only a star or capitals mark a processor.
    prefix.includes("*") || shouted ? "" : prefix,
  );
  if (shouted)
    name = name
      .replace(new RegExp(` (?:${states})(?: US| USA)?$`), "")
      .replace(/ NEW(?: YORK)?$/, "")
      .replace(/ (?:store )?#? ?\d[\d-]{2,}.*$/i, "")
      .replace(/ #\d+.*$/, "")
      .toLowerCase()
      .replace(/(^|[\s&/-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());
  return name.trim() || given;
}

/** Each written name's shop. A name cut off mid-word joins the full one it starts. */
export function shopNames(raws: Iterable<string>): Map<string, string> {
  const named = [...new Set(raws)].map((raw) => ({ raw, name: shopName(raw) }));
  const shops = new Map<string, string>();
  // The longest first, so "Corner Cof" finds "Corner Coffee" already there.
  for (const { name } of [...named].sort((a, b) => b.name.length - a.name.length)) {
    const key = name.toLowerCase();
    if (shops.has(key)) continue;
    const full =
      key.length >= 8 &&
      [...shops.keys()].find(
        (other) => other.startsWith(key) && /\p{L}/u.test(other.charAt(key.length)),
      );
    shops.set(key, (full && shops.get(full)) || name);
  }
  return new Map(named.map(({ raw, name }) => [raw, shops.get(name.toLowerCase()) ?? name]));
}
