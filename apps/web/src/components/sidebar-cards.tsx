import { createContext, type ReactNode, useContext, useState } from "react";
import { createPortal } from "react-dom";
import { SidebarMenu } from "@/components/ui/sidebar";

export const SidebarOwner = createContext<string | null>(null);
const CardTarget = createContext<HTMLUListElement | null>(null);

/** Keep the featured links above the independently scrolling sidebar. */
export function SidebarCards({
  children,
  enabled,
  ownerId,
}: {
  children: ReactNode;
  enabled: boolean;
  ownerId?: string;
}) {
  const [target, setTarget] = useState<HTMLUListElement | null>(null);
  return (
    <CardTarget.Provider value={enabled ? target : null}>
      {enabled && (
        <nav className="sidebar-cards" aria-label="Pinned views">
          <SidebarMenu ref={setTarget} />
        </nav>
      )}
      <SidebarOwner.Provider value={enabled ? (ownerId ?? null) : null}>
        {children}
      </SidebarOwner.Provider>
    </CardTarget.Provider>
  );
}

/** Move the existing items, preserving route, counts, tooltips and selection. */
export function useSidebarCards() {
  const target = useContext(CardTarget);
  return target && ((items: ReactNode, key: string) => createPortal(items, target, key));
}
