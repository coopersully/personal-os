import { ApiClientError } from "@personal-os/api-client";
import type { ProjectInvite, SharedProject } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { DetailsBody } from "../../components/forms/details-body";
import { Icon } from "../../components/icons";
import { SettingDetail, SettingLabel } from "../../components/settings-row-content";
import { spacing, useTheme } from "../../theme";
import { DecisionCard } from "../decisions/decision-card";
import type { OwnDecision } from "../decisions/decision-stack";
import { refreshTaskReads, useTaskAction, useTaskApi } from "../tasks/data";
import { Group, State, styles } from "../tasks/ui";
import { AvatarStack } from "./avatars";
import { usePendingInvites, useSharedProjects } from "./data";
import { inviteFace } from "./invite-card";

/** Opens a joined Project where its tasks are. */
export function sharedProjectHref(project: Pick<SharedProject, "id" | "listId" | "name">) {
  return {
    pathname: "/task-browser" as const,
    params: {
      title: project.name,
      view: "all",
      kind: "task",
      projectId: project.id,
      listId: project.listId,
    },
  };
}
export function openSharedProject(project: Pick<SharedProject, "id" | "listId" | "name">) {
  router.push(sharedProjectHref(project));
}

/** Direct invites from friends, as cards for Tasks' one stack. */
export function useInviteDecisions(): OwnDecision[] {
  const api = useTaskApi();
  const client = useQueryClient();
  const invites = usePendingInvites();
  return (invites.data ?? []).map((invite) => ({
    ...inviteFace(invite),
    key: `invite:${invite.id}`,
    decide: async (side) => {
      try {
        if (side === "yes") await api.acceptProjectInvite({ inviteId: invite.id });
        else await api.declineProjectInvite(invite.id);
      } catch (error) {
        void refreshTaskReads(client);
        // Only a refusal says something about the invite, such as that it expired.
        if (error instanceof ApiClientError && error.status < 500)
          return { outcome: "refused", title: error.message };
        throw error;
      }
      void refreshTaskReads(client);
      return {
        outcome: "applied",
        title: `${side === "yes" ? "Joined" : "Declined"} ${invite.projectName}`,
      };
    },
  }));
}

/** A shared link opened in nohmi: preview it, then Join or Not now. */
export function ProjectInviteScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  return <InviteFromLink key={token} token={token ?? ""} />;
}

function InviteFromLink({ token }: { token: string }) {
  const api = useTaskApi();
  const action = useTaskAction();
  const [joined, setJoined] = useState<SharedProject | null>(null);
  const preview = useQuery({
    queryKey: ["sharing", "invite-preview", token],
    meta: { scopedReadFeedback: true },
    enabled: token.length > 0,
    retry: false,
    queryFn: () => api.previewProjectInvite(token),
  });
  const close = () => (router.canGoBack() ? router.back() : router.replace("/tasks"));
  const invite: ProjectInvite | undefined = preview.data;
  // Only a refusal says something about the link. Anything else may work the next time.
  const { error } = preview;
  const refused = error instanceof ApiClientError && error.status < 500;
  // A link that was cut short never reaches the invite, so the answer is about the request instead.
  const refusal = refused && error.code !== "invalid_request" ? error.message : undefined;
  return (
    <DetailsBody refreshScope={["sharing"]}>
      <Stack.Screen options={{ title: "Invite" }} />
      {invite && !joined ? (
        <DecisionCard
          face={inviteFace(invite)}
          disabled={action.pending}
          onAnswer={(side) =>
            side === "no"
              ? close()
              : void action.run(
                  "Joining…",
                  () => api.acceptProjectInvite({ token }),
                  (project) => {
                    setJoined(project);
                    router.replace(sharedProjectHref(project));
                  },
                  undefined,
                  (project) => ({ message: `Joined ${project.name}` }),
                )
          }
        />
      ) : (
        <State
          loading={preview.isPending && token.length > 0}
          retry={error && !refused ? () => void preview.refetch() : undefined}
          empty={refusal ?? "This invite link isn’t valid. Ask for a new one."}
        />
      )}
    </DetailsBody>
  );
}

/**
 * Tasks' Shared section: every Project the person shares, owned or joined, each with its
 * members' avatars. It only appears once something is shared.
 */
export function SharedProjectsSection() {
  const t = useTheme();
  const shared = useSharedProjects();
  const projects = shared.data ?? [];
  if (projects.length === 0) return null;
  return (
    <View style={{ marginBottom: spacing.xl }}>
      <Text
        accessibilityRole="header"
        style={{
          color: t.secondary,
          fontSize: 13,
          marginHorizontal: spacing.lg,
          marginBottom: spacing.sm,
        }}
      >
        Shared
      </Text>
      <Group>
        {projects.map((project) => (
          <Pressable
            key={project.id}
            accessibilityRole="button"
            accessibilityLabel={project.name}
            accessibilityValue={{
              text: `${project.members.length} people${
                project.assignedToMeCount ? `, ${project.assignedToMeCount} assigned to you` : ""
              }`,
            }}
            onPress={() => openSharedProject(project)}
            style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Icon name="people" color={t.secondary} size={22} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <SettingLabel numberOfLines={1} style={{ flex: 0 }}>
                {project.name}
              </SettingLabel>
              {project.assignedToMeCount > 0 && (
                <SettingDetail numberOfLines={1}>
                  {project.assignedToMeCount} assigned to you
                </SettingDetail>
              )}
            </View>
            <AvatarStack people={project.members} max={3} size={24} />
            <Chevron />
          </Pressable>
        ))}
      </Group>
    </View>
  );
}
