import { taskWorkspaceQuerySchema } from "@personal-os/domain";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { hasPictures } from "../../../components/picture-chrome";
import { ProjectScreen } from "../../../features/tasks/project-screen";
import { State } from "../../../features/tasks/ui";
/** A project opened inside Tasks, with the bar still under it. Other pages open `/task-browser`. */
export default function Page() {
  const params = useLocalSearchParams<Record<string, string>>();
  const parsed = taskWorkspaceQuerySchema.safeParse(params);
  if (!parsed.success || !parsed.data.projectId)
    return <State empty="This task link is invalid." />;
  if (!hasPictures) return <Redirect href={{ pathname: "/task-browser", params }} />;
  return (
    <ProjectScreen
      docked
      projectId={parsed.data.projectId}
      listId={parsed.data.listId}
      title={params.title ?? "Project"}
      onArrange={() =>
        router.push({ pathname: "/task-browser", params: { ...params, arrange: "1" } })
      }
    />
  );
}
