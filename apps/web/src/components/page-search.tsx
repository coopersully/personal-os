import type { ComponentProps, ReactNode } from "react";
import { SearchIcon } from "@/components/icons";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ExpandableSearch } from "./expandable-search";
import { WorkspaceHeaderControls } from "./workspace-header-controls";

export function PageSearchIcon() {
  return (
    <InputGroupAddon>
      <SearchIcon aria-hidden="true" />
    </InputGroupAddon>
  );
}

export function PageSearch({
  label,
  children,
  onClear,
  ...props
}: ComponentProps<"input"> & { label: string; children?: ReactNode; onClear: () => void }) {
  return (
    <ExpandableSearch label={label} value={String(props.value ?? "")} onClear={onClear}>
      <InputGroup className="page-search rounded-full">
        <PageSearchIcon />
        <InputGroupInput aria-label={label} placeholder={`${label}…`} {...props} />
        {children}
      </InputGroup>
    </ExpandableSearch>
  );
}

/** On Mac, the route owns the search state and the shell hosts both control rows. */
export function PageSearchHeader({
  label,
  search,
  filters,
}: {
  label: string;
  search: ReactNode;
  filters: ReactNode;
}) {
  return (
    <>
      <WorkspaceHeaderControls label={label} placement="workspace">
        {search}
      </WorkspaceHeaderControls>
      <WorkspaceHeaderControls label={label + " filters"} placement="filters">
        {filters}
      </WorkspaceHeaderControls>
    </>
  );
}
