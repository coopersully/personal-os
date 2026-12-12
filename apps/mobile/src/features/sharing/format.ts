import type { ProjectInvite } from "@personal-os/domain";

/** One or two letters for an avatar: first and last word initials. */
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "?";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toLocaleUpperCase();
}

/** "Avery and Sam", "Avery, Sam and Priya", "Avery, Sam and 3 others". */
export function namesLine(names: readonly string[], limit = 3) {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0] ?? "";
  if (names.length <= limit) return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  const rest = names.length - (limit - 1);
  return `${names.slice(0, limit - 1).join(", ")} and ${rest} others`;
}

/** The invite card's facts line: tasks and people, counted plainly. */
export function inviteFacts(invite: Pick<ProjectInvite, "members" | "openTaskCount">) {
  const people = invite.members.length;
  const tasks = invite.openTaskCount;
  return `${tasks} open ${tasks === 1 ? "task" : "tasks"} · ${people} ${people === 1 ? "person" : "people"}`;
}

/** The one privacy line every invite and share sheet carries. */
export const sharingPrivacyLine =
  "People in this project and their agents can see these tasks. Nothing else in your nohmi is shared.";
