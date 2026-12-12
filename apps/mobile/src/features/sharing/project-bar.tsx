import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { AvatarStack } from "./avatars";
import { useSharedProject } from "./data";

/**
 * A shared Project is a normal Project: the header only adds its members' avatars and a Share
 * pill. The owner sees Share on any open Project; a member sees it on the Projects they joined,
 * where it opens the people list and Leave.
 */
export function ProjectShareBar({ projectId, canShare }: { projectId: string; canShare: boolean }) {
  const t = useTheme();
  const shared = useSharedProject(projectId);
  if (!shared && !canShare) return null;
  const color = workspaceColor(t, "tasks");
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        marginBottom: spacing.md,
      }}
    >
      {shared ? (
        <AvatarStack people={shared.members} />
      ) : (
        <Text style={{ color: t.secondary, fontSize: 13 }}>Only you</Text>
      )}
      <View style={{ flex: 1 }} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={shared ? "Share, people in this project" : "Share this project"}
        onPress={() => router.push({ pathname: "/project-share", params: { id: projectId } })}
        style={({ pressed }) => ({
          minHeight: 32,
          paddingHorizontal: spacing.lg,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: color,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Text style={{ color, fontSize: 15, fontWeight: "600" }}>Share</Text>
      </Pressable>
    </View>
  );
}
