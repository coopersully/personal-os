import type { Href } from "expo-router";
import type { PropsWithChildren } from "react";
import type { HeaderTrailing } from "../../components/header-page";
import type { RowAction } from "../../components/row-action-button";
import { WorkspaceChrome } from "../../components/workspace-chrome";
import { leaveTo } from "../../navigation/leave-to";

/**
 * An iPhone page opened above Finances: Back, a centered title and "…" on the page's own sky. Its
 * route must be listed in `navigation/own-header.ts`, which hides the system's bar.
 */
export function PushedPage({
  title,
  menu,
  trailing,
  parent,
  children,
}: PropsWithChildren<{
  title: string;
  menu?: readonly RowAction[];
  /** Takes the place of "…". */
  trailing?: HeaderTrailing;
  /** Where Back goes when this is the first page. */
  parent: Href;
}>) {
  return (
    <WorkspaceChrome
      detail={{
        title,
        ...(menu?.length ? { menu } : {}),
        ...(trailing ? { trailing } : {}),
        onBack: () => leaveTo(parent),
      }}
    >
      {children}
    </WorkspaceChrome>
  );
}
