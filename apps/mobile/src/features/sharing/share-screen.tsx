import {
  type Friend,
  type SharedProject,
  type SharedProjectMember,
  sharedProjectMemberLimit,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Platform, Share, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { DetailsBody } from "../../components/forms/details-body";
import { SectionNote } from "../../components/forms/section-content";
import { hasPictures } from "../../components/picture-chrome";
import { RowPressable } from "../../components/row-pressable";
import { SettingDetail, SettingLabel } from "../../components/settings-row-content";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import { useTaskAction, useTaskApi, useTaskResources } from "../tasks/data";
import { Action, confirm, Group, Section, State, styles } from "../tasks/ui";
import { Avatar } from "./avatars";
import { inviteUrl, sharingPrivacyLine, useSharedProjects } from "./data";
import { ProjectSharePage } from "./share-page";

export function ProjectShareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ProjectShare key={id} projectId={id} />;
}

/**
 * Sharing is one sheet: the people already in the Project, friends as one-tap invite rows, and
 * a link for anyone else. A member sees the same people and can leave.
 */
function ProjectShare({ projectId }: { projectId: string }) {
  const t = useTheme();
  const api = useTaskApi();
  const action = useTaskAction();
  const { state } = useAuth();
  const me = state.user?.id;
  const shared = useSharedProjects();
  const resources = useTaskResources();
  const project = shared.data?.find((row) => row.id === projectId);
  const own = resources.projects.data?.find((row) => row.id === projectId);
  const owner = project ? project.access === "owner" : !!own;
  const friends = useQuery({
    queryKey: ["tasks", "friends"],
    meta: { scopedReadFeedback: true },
    enabled: owner,
    queryFn: () => api.listFriends(),
  });
  const name = project?.name ?? own?.name ?? "Project";
  const members: SharedProjectMember[] = project?.members ?? [];
  const full = members.length >= sharedProjectMemberLimit;
  const invitable = (friends.data?.friends ?? []).filter(
    (friend) => !members.some((member) => member.userId === friend.userId),
  );
  if (!project && !own) {
    // A read that failed says nothing about whether the project is still shared.
    const failed = shared.isError || resources.projects.isError;
    const reread = () => {
      void shared.refetch();
      void resources.projects.refetch();
    };
    return (
      <DetailsBody refreshScope={["tasks"]}>
        <Stack.Screen options={{ title: "Share" }} />
        <State
          loading={shared.isPending || resources.projects.isPending}
          retry={failed ? reread : undefined}
          empty="This project isn’t shared with you anymore."
        />
      </DetailsBody>
    );
  }

  const sendLink = () =>
    void action.run(
      "Making a link…",
      () => api.createProjectInviteLink(projectId),
      (link) => void deliverLink(inviteUrl(link.token), name),
      undefined,
      () => ({ message: "Invite link ready · works for 7 days" }),
    );
  const invite = (friend: Friend) =>
    void action.run(
      `Inviting ${friend.displayName}…`,
      () => api.inviteFriendToProject(projectId, friend.userId),
      undefined,
      undefined,
      () => ({ message: `Invite sent to ${friend.displayName}` }),
    );
  const remove = (member: SharedProjectMember) =>
    confirm(
      `Remove ${member.displayName}?`,
      `${member.displayName} will lose access to ${name}. Their tasks stay; their assignments are cleared.`,
      () =>
        void action.run(
          `Removing ${member.displayName}…`,
          () => api.removeProjectMember(projectId, member.userId),
          undefined,
          undefined,
          () => ({ message: `${member.displayName} removed` }),
        ),
      true,
    );
  const leave = (current: SharedProject) =>
    confirm(
      `Leave ${current.name}?`,
      "It disappears from your nohmi and your assignments in it are cleared. Tasks you added stay with the project.",
      () =>
        void action.run(
          "Leaving…",
          () => api.leaveSharedProject(projectId),
          () => (router.canGoBack() ? router.dismissAll() : router.replace("/tasks")),
          undefined,
          () => ({ message: `You left ${current.name}` }),
        ),
      true,
    );
  if (hasPictures)
    return (
      <ProjectSharePage
        {...{ project, own, members, me, owner, full, leave, remove, invite, sendLink }}
        friends={invitable}
        pending={action.pending}
      />
    );
  return (
    <DetailsBody refreshScope={["tasks"]}>
      <Stack.Screen options={{ title: `Share ${name}` }} />
      <Section title={members.length ? `People · ${members.length}` : "People"}>
        <Group>
          {members.length === 0 ? (
            <View style={styles.row}>
              <SettingLabel>Only you so far</SettingLabel>
            </View>
          ) : (
            members.map((member) => (
              <PersonRow
                key={member.userId}
                member={member}
                me={member.userId === me}
                onPress={
                  owner && member.role === "member" && !action.pending
                    ? () => remove(member)
                    : undefined
                }
              />
            ))
          )}
        </Group>
      </Section>
      {owner && (
        <>
          <Section title="Friends">
            <Group>
              {friends.isPending ? (
                <State loading />
              ) : invitable.length === 0 ? (
                <View style={styles.row}>
                  <SettingDetail>
                    {friends.data?.friends.length
                      ? "Everyone you know is already here."
                      : "Friends appear here after they join one of your projects."}
                  </SettingDetail>
                </View>
              ) : (
                invitable.map((friend) => (
                  <FriendInviteRow
                    key={friend.userId}
                    friend={friend}
                    disabled={action.pending || full}
                    onPress={() => invite(friend)}
                  />
                ))
              )}
            </Group>
          </Section>
          <Section title="Anyone else">
            <Action
              label={Platform.OS === "web" ? "Copy invite link" : "Send invite link"}
              disabled={action.pending || full}
              onPress={sendLink}
            />
            <SectionNote>
              {full
                ? `A project holds ${sharedProjectMemberLimit} people. Remove someone to invite another.`
                : "Anyone with the link can ask to join for 7 days. They need a nohmi account."}
            </SectionNote>
          </Section>
        </>
      )}
      <Section>
        <SectionNote>{sharingPrivacyLine}</SectionNote>
      </Section>
      {project && !owner && (
        <Section>
          <Action
            label="Leave project"
            destructive
            disabled={action.pending}
            onPress={() => leave(project)}
          />
        </Section>
      )}
      {owner && members.length > 0 && (
        <Text style={{ color: t.secondary, fontSize: 13, textAlign: "center" }}>
          Tap a member to remove them.
        </Text>
      )}
    </DetailsBody>
  );
}

/** Web copies the link; iPhone and Mac open the system share sheet, which has Copy. */
async function deliverLink(url: string, name: string) {
  if (Platform.OS === "web") {
    try {
      await globalThis.navigator?.clipboard?.writeText(url);
      actionToast("Invite link copied").unseen();
    } catch {
      actionToast("Couldn’t copy the link. Select it from the address bar instead.").error();
    }
    return;
  }
  await Share.share({ message: `Join ${name} on nohmi: ${url}`, url }).catch(() =>
    actionToast("Couldn’t open the share sheet.").error(),
  );
}

function PersonRow({
  member,
  me,
  onPress,
}: {
  member: SharedProjectMember;
  me: boolean;
  onPress?: (() => void) | undefined;
}) {
  const role = member.role === "owner" ? "Owner" : "Member";
  return (
    <RowPressable
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={`${member.displayName}${me ? " (you)" : ""}, ${role}`}
      accessibilityHint={onPress ? "Remove from this project" : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Avatar person={member} />
      <SettingLabel>
        {member.displayName}
        {me ? " (you)" : ""}
      </SettingLabel>
      <SettingDetail>{role}</SettingDetail>
    </RowPressable>
  );
}

function FriendInviteRow({
  friend,
  disabled,
  onPress,
}: {
  friend: Friend;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const color = workspaceColor(t, "tasks");
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={`Invite ${friend.displayName}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: disabled ? 0.5 : pressed ? 0.6 : 1 }]}
    >
      <Avatar person={friend} />
      <SettingLabel>{friend.displayName}</SettingLabel>
      <Text style={{ color, fontSize: 15, fontWeight: "600", paddingLeft: spacing.sm }}>
        Invite
      </Text>
    </RowPressable>
  );
}
