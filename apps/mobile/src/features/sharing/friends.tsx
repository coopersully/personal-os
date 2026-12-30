import type { Friend, Person } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Pressable, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { DetailsBody } from "../../components/forms/details-body";
import { SectionNote } from "../../components/forms/section-content";
import { Icon } from "../../components/icons";
import { SettingDetail, SettingLabel } from "../../components/settings-row-content";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { useSettingsAction, useSettingsResource } from "../settings/data";
import { SettingsActionRow, SettingsIdentity } from "../settings/settings-row";
import { confirm, Group, Section, State, styles } from "../tasks/ui";
import { Avatar } from "./avatars";
import { namesLine } from "./format";

/** Friends are made only by sharing a Project; there is no search or add. */
function useFriends() {
  return useSettingsResource("friends", (api) => api.listFriends());
}

/** After a friend change, Tasks' shared reads (members, invites) are stale too. */
function useAfterChange() {
  const client = useQueryClient();
  return () =>
    client.invalidateQueries({
      predicate: ({ queryKey }) =>
        (queryKey[0] === "settings" && queryKey[3] === "friends") ||
        (queryKey[0] === "tasks" &&
          (queryKey[1] === "shared" || queryKey[1] === "invites" || queryKey[1] === "friends")),
    });
}

/** Settings › Friends: a plain list of avatar, name and the Projects you share. */
export function FriendsSettingsScreen() {
  const { state, session } = useAuth();
  return state.user ? <Friends key={`${state.user.id}:${session.epoch()}`} /> : null;
}

function Friends() {
  const friends = useFriends();
  const action = useSettingsAction();
  const refresh = useAfterChange();
  const unblock = (person: Person) =>
    confirm(
      `Unblock ${person.displayName}?`,
      "They can invite you to projects again. You won’t be friends until you share a project.",
      () =>
        void action
          .run((api) => api.unblockPerson(person.userId), `${person.displayName} unblocked`)
          .then(refresh),
    );
  if (!friends.data)
    return (
      <DetailsBody refreshScope={["settings", "tasks"]}>
        <State
          resource="friends"
          loading={friends.isPending}
          retry={() => void friends.refetch()}
        />
      </DetailsBody>
    );
  const { friends: people, blocked } = friends.data;
  return (
    <DetailsBody refreshScope={["settings", "tasks"]}>
      <Section title="Friends">
        <Group>
          {people.length === 0 ? (
            <View style={styles.row}>
              <SettingDetail>
                Share a project in Tasks. Everyone who joins becomes your friend here.
              </SettingDetail>
            </View>
          ) : (
            people.map((friend) => (
              <Pressable
                key={friend.userId}
                accessibilityRole="button"
                accessibilityLabel={friend.displayName}
                accessibilityValue={{ text: sharedLine(friend) }}
                onPress={() =>
                  router.push({
                    pathname: "/settings/friends/person",
                    params: { id: friend.userId },
                  })
                }
                style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Avatar person={friend} size={32} />
                <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
                  <SettingLabel numberOfLines={1} style={{ flex: 0 }}>
                    {friend.displayName}
                  </SettingLabel>
                  <SettingDetail numberOfLines={1}>{sharedLine(friend)}</SettingDetail>
                </View>
                <Chevron />
              </Pressable>
            ))
          )}
        </Group>
        <SectionNote>
          Friends see your name and the projects you share, nothing else in your nohmi.
        </SectionNote>
      </Section>
      {blocked.length > 0 && (
        <Section title="Blocked">
          <Group>
            {blocked.map((person) => (
              <Pressable
                key={person.userId}
                accessibilityRole="button"
                accessibilityLabel={`${person.displayName}, blocked`}
                accessibilityHint="Unblock"
                disabled={action.pending}
                onPress={() => unblock(person)}
                style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Avatar person={person} size={32} />
                <SettingLabel>{person.displayName}</SettingLabel>
                <SettingDetail>Unblock</SettingDetail>
              </Pressable>
            ))}
          </Group>
        </Section>
      )}
    </DetailsBody>
  );
}

function sharedLine(friend: Friend) {
  return friend.sharedProjects.length
    ? namesLine(friend.sharedProjects.map((project) => project.name))
    : "No shared projects right now";
}

/** One friend: the Projects you share, then Remove and Block. */
export function FriendSettingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, session } = useAuth();
  return state.user ? (
    <FriendPage key={`${state.user.id}:${session.epoch()}:${id}`} userId={id} />
  ) : null;
}

function FriendPage({ userId }: { userId: string }) {
  const t = useTheme();
  const friends = useFriends();
  const action = useSettingsAction();
  const refresh = useAfterChange();
  const friend = friends.data?.friends.find((row) => row.userId === userId);
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/settings/friends"));
  if (!friend)
    return (
      <DetailsBody refreshScope={["settings", "tasks"]}>
        <Stack.Screen options={{ title: "Friend" }} />
        <State
          resource="friend details"
          loading={friends.isPending}
          retry={friends.isError ? () => void friends.refetch() : undefined}
          empty="You’re not friends with this person anymore."
        />
      </DetailsBody>
    );
  return (
    <DetailsBody refreshScope={["settings", "tasks"]}>
      <Stack.Screen options={{ title: friend.displayName }} />
      <Section>
        <SettingsIdentity
          name={friend.displayName}
          detail={`Friends since ${new Date(friend.since).toLocaleDateString(undefined, { month: "long", year: "numeric" })}`}
          leading={<Avatar person={friend} size={44} />}
        />
      </Section>
      <Section title="Shared projects">
        <Group>
          {friend.sharedProjects.length === 0 ? (
            <View style={styles.row}>
              <SettingDetail>None right now.</SettingDetail>
            </View>
          ) : (
            friend.sharedProjects.map((project) => (
              <View key={project.id} style={styles.row}>
                <Icon name="project" color={t.secondary} size={22} />
                <SettingLabel>{project.name}</SettingLabel>
              </View>
            ))
          )}
        </Group>
      </Section>
      <Section>
        <SettingsActionRow
          label="Remove friend"
          disabled={action.pending}
          onPress={() =>
            confirm(
              `Remove ${friend.displayName}?`,
              "You stay in any projects you share. They just won’t be a one-tap invite anymore.",
              () =>
                void action
                  .run(
                    (api) => api.removeFriend(friend.userId),
                    `${friend.displayName} removed from friends`,
                  )
                  .then((result) => {
                    void refresh();
                    if (result.ok) leave();
                  }),
              true,
            )
          }
        />
        <SettingsActionRow
          label="Block"
          destructive
          disabled={action.pending}
          onPress={() =>
            confirm(
              `Block ${friend.displayName}?`,
              "They can’t invite you anymore, and you both leave any project the other one owns. You can unblock later in Friends.",
              () =>
                void action
                  .run((api) => api.blockPerson(friend.userId), `${friend.displayName} blocked`)
                  .then((result) => {
                    void refresh();
                    if (result.ok) leave();
                  }),
              true,
            )
          }
        />
      </Section>
    </DetailsBody>
  );
}
