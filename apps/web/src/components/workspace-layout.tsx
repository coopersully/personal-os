import { createContext, type Dispatch, type ReactNode, type SetStateAction, useState } from "react";

// Undefined means a standalone feature preview, rather than a mounted layout.
export const WorkspaceSecondarySlotContext = createContext<HTMLElement | null | undefined>(
  undefined,
);

export const WorkspaceHeaderSlotContext = createContext<
  | {
      filterTarget: HTMLElement | null;
      workspaceTarget: HTMLElement | null;
      setWorkspaceTarget: Dispatch<SetStateAction<HTMLDivElement | null>>;
      titleTarget: HTMLElement | null;
      setTitleTarget: Dispatch<SetStateAction<HTMLDivElement | null>>;
      target: HTMLElement | null;
      leadingTarget: HTMLElement | null;
      setLeadingTarget: Dispatch<SetStateAction<HTMLDivElement | null>>;
      setTarget: Dispatch<SetStateAction<HTMLDivElement | null>>;
    }
  | undefined
>(undefined);

/**
 * Intrinsic chrome plus content. Pane workspaces own their inner scroll regions;
 * page workspaces use the shell/document scroller. Spatial axes stay inline.
 */
export function WorkspaceLayout({
  banner,
  children,
  primaryNavigation,
  sidebar,
  contentMode = "page",
}: {
  contentMode?: "page" | "panes";
  banner?: ReactNode;
  children: ReactNode;
  primaryNavigation: ReactNode;
  sidebar?: ReactNode;
}) {
  const [secondarySlot, setSecondarySlot] = useState<HTMLDivElement | null>(null);
  const [leadingSlot, setLeadingSlot] = useState<HTMLDivElement | null>(null);
  const [filterTarget, setFilterTarget] = useState<HTMLDivElement | null>(null);
  const [workspaceSlot, setWorkspaceSlot] = useState<HTMLDivElement | null>(null);
  const [titleSlot, setTitleSlot] = useState<HTMLDivElement | null>(null);
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);
  // Collection controls stay aligned with their records below the shared header.
  const secondary = (
    <div
      className="workspace-secondary-slot"
      data-slot="workspace-layout-secondary-navigation"
      ref={setSecondarySlot}
    />
  );
  return (
    <WorkspaceHeaderSlotContext.Provider
      value={{
        filterTarget,
        workspaceTarget: workspaceSlot,
        setWorkspaceTarget: setWorkspaceSlot,
        titleTarget: titleSlot,
        setTitleTarget: setTitleSlot,
        target: headerSlot,
        setTarget: setHeaderSlot,
        leadingTarget: leadingSlot,
        setLeadingTarget: setLeadingSlot,
      }}
    >
      <WorkspaceSecondarySlotContext.Provider value={secondarySlot}>
        <div className="workspace" data-content-mode={contentMode}>
          <div className="workspace-chrome">
            {banner}
            {primaryNavigation}
            <div className="workspace-filter-slot" ref={setFilterTarget} />
            {!sidebar && secondary}
          </div>
          {sidebar}
          {sidebar && secondary}
          {children}
        </div>
      </WorkspaceSecondarySlotContext.Provider>
    </WorkspaceHeaderSlotContext.Provider>
  );
}
