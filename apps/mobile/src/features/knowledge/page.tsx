import { Stack } from "expo-router";
import type { PropsWithChildren } from "react";
import { useWorkspaceHeader } from "../../components/header-page";
import { hasPictures } from "../../components/picture-chrome";
import type { RowAction } from "../../components/row-action-button";
import { WorkspaceChrome } from "../../components/workspace-chrome";
import { plainHeader } from "./controls";

/** A page behind Memory: the shared iPhone header with a way back, or the system's elsewhere. */
export function MemoryPage({
  title,
  onBack,
  menu,
  children,
}: PropsWithChildren<{ title: string; onBack: () => void; menu?: readonly RowAction[] }>) {
  if (!hasPictures)
    return (
      <>
        <Stack.Screen options={{ title, ...plainHeader }} />
        {children}
      </>
    );
  return (
    <WorkspaceChrome place="memory">
      <PageHeader {...{ title, onBack, menu }} />
      {children}
    </WorkspaceChrome>
  );
}
function PageHeader({
  title,
  onBack,
  menu,
}: {
  title: string;
  onBack: () => void;
  menu: readonly RowAction[] | undefined;
}) {
  useWorkspaceHeader({ detail: { title, onBack }, ...(menu?.length && { menu }) });
  return null;
}
