import type { ComponentProps, ReactNode } from "react";
import { SearchIcon } from "@/components/icons";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";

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
  ...props
}: ComponentProps<"input"> & { label: string; children?: ReactNode }) {
  return (
    <InputGroup className="page-search rounded-full">
      <PageSearchIcon />
      <InputGroupInput aria-label={label} placeholder={`${label}…`} {...props} />
      {children}
    </InputGroup>
  );
}
