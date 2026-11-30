import { idSchema } from "@personal-os/domain";

export function isExpoMailRoute(pathname: string, search: string | URLSearchParams = "") {
  if (pathname !== "/mail") return false;
  const p = new URLSearchParams(search);
  const supported = ["account", "mailbox", "thread", "compose", "q", "view", "unread"];
  if ([...p.keys()].some((key) => !supported.includes(key))) return false;
  if (supported.some((key) => key !== "account" && p.getAll(key).length > 1)) return false;
  for (const key of ["thread", "mailbox", "account"])
    if (p.getAll(key).some((id) => !idSchema.safeParse(id).success)) return false;
  if (p.has("view") && !["snoozed", "sent", "starred", "drafts"].includes(p.get("view") ?? ""))
    return false;
  if (p.has("unread") && (p.get("unread") !== "1" || p.has("view") || p.has("mailbox")))
    return false;
  if (p.has("view") && p.get("view") === "drafts" && p.has("thread")) return false;
  if (p.has("compose") && (p.get("compose") !== "new" || p.has("thread"))) return false;
  return !(p.has("mailbox") && p.has("view")) && (p.get("q")?.length ?? 0) <= 200;
}
