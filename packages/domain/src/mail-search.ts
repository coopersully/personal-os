import { z } from "zod";

/** The exact opaque route form is reserved. Other typed links are legacy searches. */
export function isMailSearchReference(route: string) {
  return /^~mail-search-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(route);
}

const intentSchema = z.enum(["receipt", "delivery", "promotion", "reply", "follow_up", "decision"]);
const replySchema = z.enum(["needed", "waiting"]);

export type MailSearch = {
  intent?: z.infer<typeof intentSchema> | undefined;
  reply?: z.infer<typeof replySchema> | undefined;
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
      /(?:^|\s)(from|filename|after|before|account|has|keywords|intent|reply):("(?:\\.|[^"\\])*"|[^\s"]+)(?=\s|$)/giu,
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
        if (name === "intent" || name === "reply") {
          const parsed = (name === "intent" ? intentSchema : replySchema).safeParse(
            value.toLowerCase(),
          );
          if (!parsed.success || result[name]) return literal;
          Object.assign(result, { [name]: parsed.data });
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
  if (search.intent) parts.push(`intent:${search.intent}`);
  if (search.reply) parts.push(`reply:${search.reply}`);
  // The Keywords field is literal, including duplicate operators parsed from
  // a typed query. Clearing a filter must not promote its duplicate.
  if (text)
    parts.unshift(parseMailSearch(text).text === text ? text : `keywords:${JSON.stringify(text)}`);
  return parts.join(" ");
}

export const MAIL_VIEW_LIMIT = 12;
export const savedMailViewSchema = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1).max(60),
    accountIds: z
      .array(z.uuid())
      .min(1)
      .max(32)
      .refine((ids) => new Set(ids).size === ids.length),
    query: z.string().trim().min(1).max(200),
  })
  .strict()
  .refine((view) => {
    const search = parseMailSearch(view.query);
    return (
      !mailSearchDateError(search) &&
      (!search.account || (view.accountIds.length === 1 && view.accountIds[0] === search.account))
    );
  }, "Choose a connected account and valid dates.");
export const savedMailViewsSchema = z
  .object({
    revision: z.int().nonnegative(),
    views: z.array(savedMailViewSchema).max(MAIL_VIEW_LIMIT),
  })
  .strict();
export const changeMailViewSchema = z.union([
  z.object({ expectedRevision: z.int().nonnegative(), view: savedMailViewSchema }).strict(),
  z.object({ expectedRevision: z.int().nonnegative(), removeId: z.uuid() }).strict(),
]);
export type SavedMailView = z.infer<typeof savedMailViewSchema>;
export type SavedMailViews = z.infer<typeof savedMailViewsSchema>;
export type ChangeMailView = z.infer<typeof changeMailViewSchema>;
