import {
  type Friend,
  type SharedProject,
  type SharedProjectMember,
  sharedProjectMemberLimit,
  type TaskProject,
} from "@personal-os/domain";
import { Stack } from "expo-router";
import { type ReactNode, useState } from "react";
import { Text, View } from "react-native";
import { editorActionsOptions, editorDismissOptions } from "../../components/editor-header";
import { FootButton, FootButtons, footSpace } from "../../components/forms/foot-buttons";
import { rowTone } from "../../components/forms/row-look";
import { Icon } from "../../components/icons";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { leaveTo } from "../../navigation/leave-to";
import { tabular, useTheme, withAlpha, workspaceColor } from "../../theme";
import { useLooks } from "../appearance/data";
import { standardColor } from "../appearance/look-colors";
import { containerLook, RecordIcon } from "../appearance/record-icon";
import { listTint } from "../tasks/list-presentation";
import { useProjectProgress } from "../tasks/navigation-counts";
import { PageRow, Patch, RowGroup } from "../tasks/page-parts";
import { formatTargetDate } from "../tasks/presentation";
import { ProjectPath } from "../tasks/project-path";
import { Avatar } from "./avatars";
import { namesLine } from "./format";

type Person = Pick<SharedProjectMember, "displayName">;
const firstName = ({ displayName }: Person) => displayName.trim().split(/\s+/)[0] ?? displayName;
/** Anyone without a one-tap invite gets a link. */
const link = "link";

/** Share on iPhone: the project itself, who sees it, and one invite to send. */
export function ProjectSharePage({
  project,
  own,
  members,
  me,
  owner,
  full,
  friends,
  pending,
  leave,
  remove,
  invite,
  sendLink,
}: {
  /** The project as its members see it, once it has any. */
  project: SharedProject | undefined;
  own: TaskProject | undefined;
  members: readonly SharedProjectMember[];
  me: string | undefined;
  owner: boolean;
  full: boolean;
  friends: readonly Friend[];
  pending: boolean;
  leave: (project: SharedProject) => void;
  remove: (member: SharedProjectMember) => void;
  invite: (friend: Friend) => void;
  sendLink: () => void;
}) {
  const t = useTheme();
  // Another person's project has no look here, only the color its page opens with.
  const sharedColor = project ? listTint(standardColor(project.id), t.dark, t.tasks) : t.tasks;
  const [choice, setChoice] = useState<string>(link);
  // Someone who joined while this was open is no longer there to invite.
  const chosen = friends.find((friend) => friend.userId === choice);
  const others = members.filter((member) => member.userId !== me);
  const names = namesLine(others.map(firstName));
  const actions: RowAction[] = owner
    ? others.map((member) => ({
        id: member.userId,
        label: `Remove ${member.displayName}`,
        icon: "disconnected",
        destructive: true,
        disabled: pending,
        onPress: () => remove(member),
      }))
    : project
      ? [
          {
            id: "leave",
            label: "Leave project",
            icon: "logout",
            destructive: true,
            disabled: pending,
            onPress: () => leave(project),
          },
        ]
      : [];
  const picked = <Icon name="check" size={20} color={t.ink} />;
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: "Share",
          ...editorDismissOptions({ label: "Back", onPress: () => leaveTo("/tasks") }),
          ...editorActionsOptions("Project actions", actions, t),
        }}
      />
      <Screen refreshScope={["tasks"]}>
        <View style={{ gap: 16, marginHorizontal: -2, paddingBottom: owner ? footSpace : 0 }}>
          {own ? (
            <OwnProjectCard project={own} people={names} />
          ) : (
            <ProjectCard
              name={project?.name ?? "Project"}
              color={sharedColor}
              icon={<RecordIcon icon="project" color={sharedColor} size={48} solid />}
              people={names}
              fact={joined([
                project && `${project.openTaskCount} to do`,
                project?.targetDate && formatTargetDate(project.targetDate),
              ])}
            />
          )}
          <Text style={{ color: t.secondary, fontSize: 16, lineHeight: 22 }}>
            {others.length
              ? `${names} ${others.length === 1 ? "sees" : "see"} this project and nothing else.`
              : "Anyone you invite sees this project and nothing else."}
          </Text>
          <RowGroup>
            {others.map((member) => (
              <PageRow
                key={member.userId}
                title={member.displayName}
                detail={
                  member.role === "owner" ? "Owns this project" : "Can add and check off tasks"
                }
                leading={<Avatar person={member} size={36} solid />}
              />
            ))}
            {owner &&
              !full &&
              friends.map((friend) => (
                <PageRow
                  key={friend.userId}
                  title={friend.displayName}
                  detail="Not in this project yet"
                  leading={<Avatar person={friend} size={36} solid />}
                  accessibilityLabel={`Invite ${friend.displayName}`}
                  accessibilityValue={chosen === friend ? "Chosen" : undefined}
                  trailing={chosen === friend && <View style={{ padding: 16 }}>{picked}</View>}
                  disabled={pending}
                  onPress={() => setChoice(friend.userId)}
                />
              ))}
            {owner && !full && (
              <PageRow
                key={link}
                title="Someone else"
                detail="With a link that works for 7 days"
                leading={<Patch icon="add" color={rowTone.gray} />}
                accessibilityValue={chosen ? undefined : "Chosen"}
                trailing={!chosen && <View style={{ padding: 16 }}>{picked}</View>}
                disabled={pending}
                onPress={() => setChoice(link)}
              />
            )}
            <PageRow
              key="agents"
              title={owner ? "Their agents can read it" : "Everyone’s agents can read it"}
              detail="Only the tasks in this project"
              leading={<Patch icon="memory" color={rowTone.gray} />}
            />
          </RowGroup>
          {owner && full && (
            <Text style={{ color: t.secondary, fontSize: 15 }}>
              {`A project holds ${sharedProjectMemberLimit} people. Remove someone to invite another.`}
            </Text>
          )}
        </View>
      </Screen>
      {owner && (
        <FootButtons>
          <FootButton
            label="Send invite"
            color={t.tasks}
            disabled={pending || full}
            onPress={() => (chosen ? invite(chosen) : sendLink())}
          />
        </FootButtons>
      )}
    </View>
  );
}

const joined = (parts: readonly (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(" · ");

/** The person's own project, with its icon, how far it is and what comes next. */
function OwnProjectCard({ project, people }: { project: TaskProject; people: string }) {
  const t = useTheme();
  const look = containerLook("project", project, useLooks()("task_project", project.id));
  const color = listTint(look.color, t.dark, workspaceColor(t, "tasks"));
  const progress = useProjectProgress(project);
  const measured = !!progress && progress.total > 0;
  return (
    <ProjectCard
      name={project.name}
      color={color}
      icon={<RecordIcon icon={look.icon} color={color} size={48} solid />}
      people={people}
      path={measured && <ProjectPath done={progress.done} total={progress.total} color={color} />}
      next={progress?.next}
      fact={joined([
        measured && `${progress.done} of ${progress.total}`,
        project.targetDate && formatTargetDate(project.targetDate),
      ])}
    />
  );
}

function ProjectCard({
  name,
  color,
  icon,
  people,
  path,
  next,
  fact,
}: {
  name: string;
  color: string;
  icon: ReactNode;
  people: string;
  path?: ReactNode;
  next?: string | undefined;
  fact: string;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        padding: 18,
        paddingTop: 16,
        gap: 8,
        borderRadius: 24,
        borderCurve: "continuous",
        backgroundColor: withAlpha(color, t.dark ? 0.2 : 0.13),
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        {icon}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            accessibilityRole="header"
            style={{ color: t.ink, fontSize: 19, fontWeight: "700", letterSpacing: -0.3 }}
          >
            {name}
          </Text>
          <Text style={{ color: t.secondary, fontSize: 15 }}>
            {people ? `With ${people}` : "Only you so far"}
          </Text>
        </View>
      </View>
      {path}
      {(!!next || !!fact) && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12 }}>
          <Text numberOfLines={1} style={{ flex: 1, minWidth: 120, color: t.ink, fontSize: 15 }}>
            {next ? `Next: ${next}` : ""}
          </Text>
          {!!fact && <Text style={{ color: t.secondary, fontSize: 15, ...tabular }}>{fact}</Text>}
        </View>
      )}
    </View>
  );
}
