import { z } from "zod";

/** The exact opaque route form is reserved. Other typed links are legacy searches. */
export function isMailSearchReference(route: string) {
  return /^~mail-search-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(route);
}

export type MailSearch = {
  text: string;
  from: string;
  filename: string;
  after: string;
  before: string;
  account: string;
  attachment: boolean;
};

const fields = ["from", "filename", "after", "before", "account"] as const;
const day = z.iso.date().refine((value) => !value.startsWith("0000"));

export function mailSearchDateError({ after, before }: Pick<MailSearch, "after" | "before">) {
  if ((after && !day.safeParse(after).success) || (before && !day.safeParse(before).success))
    return "Use a date like 2026-04-01.";
  if (after && before && after >= before) return "Choose an end date after the start date.";
  return null;
}

/** Keep malformed, duplicate and unknown operators literal. They must never silently broaden a search. */
export function parseMailSearch(query: string): MailSearch {
  const result: MailSearch = {
    text: "",
    from: "",
    filename: "",
    after: "",
    before: "",
    account: "",
    attachment: false,
  };
  result.text = query
    .replace(
      /(?:^|\s)(from|filename|after|before|account|has|keywords):("(?:\\.|[^"\\])*"|[^\s"]+)(?=\s|$)/giu,
      (literal: string, key: string, raw: string) => {
        let value: string;
        try {
          value = raw.startsWith('"') ? JSON.parse(raw) : raw;
        } catch {
          return literal;
        }
        if (!value.trim() || Array.from(value).some((character) => character.charCodeAt(0) < 32))
          return literal;
        const name = key.toLowerCase();
        // Replacement text is never parsed a second time. This lets the editor
        // preserve a literal operator when its corresponding filter is cleared.
        if (name === "keywords" && raw.startsWith('"'))
          return literal.startsWith(key) ? value : ` ${value}`;
        if (name === "has" && value.toLowerCase() === "attachment" && !result.attachment) {
          result.attachment = true;
          return "";
        }
        const field = fields.find((candidate) => candidate === name);
        if (!field || result[field]) return literal;
        if ((field === "after" || field === "before") && !day.safeParse(value).success)
          return literal;
        result[field] = value.trim();
        return "";
      },
    )
    .trim();
  return result;
}

export function formatMailSearch(search: MailSearch): string {
  const text = search.text.trim();
  const parts: string[] = [];
  for (const field of fields) {
    const value = search[field].trim();
    if (value) parts.push(`${field}:${/[\s"\\]/u.test(value) ? JSON.stringify(value) : value}`);
  }
  if (search.attachment) parts.push("has:attachment");
  // The Keywords field is literal, including duplicate operators parsed from
  // a typed query. Clearing a filter must not promote its duplicate.
  if (text)
    parts.unshift(parseMailSearch(text).text === text ? text : `keywords:${JSON.stringify(text)}`);
  return parts.join(" ");
}
