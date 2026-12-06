import type { TaskWorkspaceQuery } from "@personal-os/domain";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner-native";
import { MobileDataProvider } from "../src/features/tasks/data";
import { TaskEditorRecord } from "../src/features/tasks/task-editor";
import { TaskListScreen } from "../src/features/tasks/task-list";
import { listId } from "./account";
import { router, usePreviewRoute } from "./navigation";

function Preview() {
  const editor = usePreviewRoute();
  const [filters, setFilters] = useState<Partial<TaskWorkspaceQuery>>({});
  return (
    <MobileDataProvider>
      {editor ? (
        <TaskEditorRecord params={editor} close={router.back} />
      ) : (
        <TaskListScreen
          standalone
          title="Premiere night"
          scope={{ kind: "task", view: "all", listId }}
          initialFilters={filters}
          browser={{
            defaultStatus: "open_and_completed",
            setFilters,
            open: (item) => router.push({ params: { id: item.record.id, kind: "task" } }),
          }}
        />
      )}
      <Toaster position="top-center" duration={2200} />
    </MobileDataProvider>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<Preview />);
