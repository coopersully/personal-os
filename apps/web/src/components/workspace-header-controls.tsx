import type { ReactNode } from "react";

/** A page's own row of controls, under the title the shell draws. */
export function WorkspaceHeaderControls({
  children,
  label,
}: {
  children: ReactNode;
  label: string;
}) {
  return (
    <fieldset aria-label={label} className="workspace-header-controls">
      {children}
    </fieldset>
  );
}
