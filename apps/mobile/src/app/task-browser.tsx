import { taskWorkspaceQuerySchema } from "@personal-os/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { stackChromeOptions } from "../components/editor-header";
import { hasPictures } from "../components/picture-chrome";
import { ProjectScreen } from "../features/tasks/project-screen";
import { TaskListScreen } from "../features/tasks/task-list";
import { State } from "../features/tasks/ui";
import { useTheme } from "../theme";
export default function Page() {
  const t = useTheme();
  const params = useLocalSearchParams();
  const [arranging, setArranging] = useState(params.arrange === "1");
  const parsed = taskWorkspaceQuerySchema.safeParse(params);
  if (!parsed.success)
    return (
      <>
        <Stack.Screen options={{ headerShown: true }} />
        <State empty="This task link is invalid." />
      </>
    );
  const title = typeof params.title === "string" ? params.title : "Tasks";
  const { projectId, listId } = parsed.data;
  if (hasPictures && projectId && !arranging)
    return (
      <ProjectScreen
        projectId={projectId}
        listId={listId}
        title={title}
        onArrange={() => setArranging(true)}
      />
    );
  return (
    <>
      {/* The project’s sky may have been here a moment ago. */}
      <Stack.Screen options={{ title, ...stackChromeOptions(t), headerShown: true }} />
      <TaskListScreen title={title} scope={parsed.data} standalone />
    </>
  );
}
