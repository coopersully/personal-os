import type {
  AssignTaskInput,
  Friend,
  Person,
  ProjectInvite,
  ProjectInviteLink,
  SharedProject,
  Task,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

const post = (body: unknown = {}): RequestInit => ({ body: JSON.stringify(body), method: "POST" });

/** Friends, invites and shared Projects. */
export function createSharingApiClient(request: Request) {
  return {
    async listSharedProjects(): Promise<SharedProject[]> {
      return (await request<{ projects: SharedProject[] }>("/v1/shared-projects")).projects;
    },
    async getSharedProject(id: string): Promise<SharedProject> {
      return (await request<{ project: SharedProject }>(`/v1/shared-projects/${id}`)).project;
    },
    async createProjectInviteLink(projectId: string): Promise<ProjectInviteLink> {
      return (
        await request<{ link: ProjectInviteLink }>(
          `/v1/shared-projects/${projectId}/invite-link`,
          post(),
        )
      ).link;
    },
    async inviteFriendToProject(projectId: string, friendUserId: string): Promise<ProjectInvite> {
      return (
        await request<{ invite: ProjectInvite }>(
          `/v1/shared-projects/${projectId}/invites`,
          post({ friendUserId }),
        )
      ).invite;
    },
    async leaveSharedProject(projectId: string): Promise<void> {
      await request(`/v1/shared-projects/${projectId}/leave`, post());
    },
    async removeProjectMember(projectId: string, memberUserId: string): Promise<SharedProject> {
      return (
        await request<{ project: SharedProject }>(
          `/v1/shared-projects/${projectId}/remove-member`,
          post({ memberUserId }),
        )
      ).project;
    },
    async assignTask(taskId: string, input: AssignTaskInput): Promise<Task> {
      return (await request<{ task: Task }>(`/v1/shared-tasks/${taskId}/assign`, post(input))).task;
    },
    async listProjectInvites(): Promise<ProjectInvite[]> {
      return (await request<{ invites: ProjectInvite[] }>("/v1/project-invites")).invites;
    },
    async previewProjectInvite(token: string): Promise<ProjectInvite> {
      return (
        await request<{ invite: ProjectInvite }>("/v1/project-invites/preview", post({ token }))
      ).invite;
    },
    async acceptProjectInvite(
      by: { token: string } | { inviteId: string },
    ): Promise<SharedProject> {
      const path =
        "token" in by ? "/v1/project-invites/accept" : `/v1/project-invites/${by.inviteId}/accept`;
      return (
        await request<{ project: SharedProject }>(
          path,
          post("token" in by ? { token: by.token } : {}),
        )
      ).project;
    },
    async declineProjectInvite(inviteId: string): Promise<void> {
      await request(`/v1/project-invites/${inviteId}/decline`, post());
    },
    async listFriends(): Promise<{ blocked: Person[]; friends: Friend[] }> {
      return request("/v1/friends");
    },
    async removeFriend(userId: string): Promise<void> {
      await request(`/v1/friends/${userId}`, { method: "DELETE" });
    },
    async blockPerson(userId: string): Promise<void> {
      await request(`/v1/friends/${userId}/block`, post());
    },
    async unblockPerson(userId: string): Promise<void> {
      await request(`/v1/friends/${userId}/unblock`, post());
    },
  };
}
