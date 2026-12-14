import type { ReactNode } from "react";
import type { IconName } from "./icons";

export type HeaderMenuItem = {
  label: string;
  icon: IconName;
  badge?: IconName;
  detail?: string;
  disabled?: boolean;
  destructive?: boolean;
  selected?: boolean;
  onPress: () => void;
};
export type HeaderMenuProps = {
  label: string;
  icon: IconName;
  color: string;
  title?: string;
  items: HeaderMenuItem[];
  children: ReactNode;
};
export function HeaderMenu({ children }: HeaderMenuProps) {
  return <>{children}</>;
}
