import { ThemeOverride } from "../src/theme";
import type { TaskWorkspaceQuery } from "@personal-os/domain";
import { useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner-native";
import { MobileDataProvider } from "../src/features/tasks/data";
import { TaskEditorRecord } from "../src/features/tasks/task-editor";
import { TaskListScreen } from "../src/features/tasks/task-list";
import { list, listId } from "./account";
import { router, usePreviewRoute } from "./navigation";

function subscribePalette(update: () => void) {
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-nohmi-theme"],
  });
  return () => observer.disconnect();
}

function Preview() {
  const theme = useSyncExternalStore(
    subscribePalette,
    () => document.documentElement.dataset.nohmiTheme,
  );
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  const palette = {
    dark: theme === "mid" || theme === "dark",
    canvas: token("--background"),
    surface: token("--card"),
    ink: token("--foreground"),
    secondary: token("--muted-foreground"),
    line: token("--border"),
    destructive: token("--destructive"),
  };
  const editor = usePreviewRoute();
  const [filters, setFilters] = useState<Partial<TaskWorkspaceQuery>>({});
  return (
    <ThemeOverride.Provider value={palette}>
      <MobileDataProvider>
        {editor ? (
          <TaskEditorRecord params={editor} close={router.back} />
        ) : (
          <TaskListScreen
            standalone
            title={list.title}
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
    </ThemeOverride.Provider>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<Preview />);
