import type { IconName } from "./icons";
export interface WorkspacePickerProps {
  selected: string | null;
  options: readonly { id: string; label: string; icon: IconName }[];
  /** One short status line per workspace id, drawn under its name. */
  statuses?: Partial<Record<string, string>>;
}
// The web header retains its existing pointer-accessible dropdown.
export function WorkspacePicker(_props: WorkspacePickerProps) {
  return null;
}
