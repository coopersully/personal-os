import type { Person, SharedProject } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { mobileAppOrigin } from "../auth/origin";
import { useTaskApi } from "../tasks/data";

export { initials, inviteFacts, namesLine, sharingPrivacyLine } from "./format";

/**
 * Shared Projects live under the Tasks query key, so every confirmed task change rereads them
 * with the rest of the workspace. Sharing is secondary on every screen it appears, so a failed
 * read stays quiet instead of adding a second error toast to the screen's own.
 */
export function useSharedProjects() {
  const api = useTaskApi();
  return arrayRead(
    useQuery({
      queryKey: ["tasks", "shared"],
      meta: { scopedReadFeedback: true },
      // A client without sharing (an older API, a test double) reads as nothing shared.
      queryFn: async () => {
        const projects = await api.listSharedProjects();
        return Array.isArray(projects) ? projects : [];
      },
    }),
  );
}

/** The shared Project a record belongs to, once shared Projects have loaded. */
export function useSharedProject(projectId: string | null | undefined): SharedProject | undefined {
  const shared = useSharedProjects();
  return projectId ? shared.data?.find((project) => project.id === projectId) : undefined;
}

/** Invites waiting on the person: each one is a yes/no decision. */
export function usePendingInvites() {
  const api = useTaskApi();
  return arrayRead(
    useQuery({
      queryKey: ["tasks", "invites"],
      meta: { scopedReadFeedback: true },
      queryFn: async () => {
        const invites = await api.listProjectInvites();
        return Array.isArray(invites) ? invites : [];
      },
    }),
  );
}

/** Everyone the person shares a Project with, by user id, for avatars and names on rows. */
export function usePeople(): Map<string, Person> {
  const shared = useSharedProjects();
  const people = new Map<string, Person>();
  for (const project of shared.data ?? [])
    for (const member of project.members) people.set(member.userId, member);
  return people;
}

/** Shared Project names by id, for rows whose Project is not in the person's own directory. */
export function useSharedProjectNames(): Map<string, string> {
  const shared = useSharedProjects();
  return new Map((shared.data ?? []).map((project) => [project.id, project.name]));
}

/** The link a person sends; opening it signed in shows the invite as one decision. */
export function inviteUrl(token: string, origin = mobileAppOrigin) {
  return `${origin}/join?invite=${encodeURIComponent(token)}`;
}

/** A list read whose data is a list or nothing, whatever a cache or double holds. */
function arrayRead<T extends { data: unknown }>(query: T): T {
  return Array.isArray(query.data) ? query : { ...query, data: undefined };
}
