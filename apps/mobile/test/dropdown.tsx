import { type PropsWithChildren, useState } from "react";
import { Modal, Pressable, Text } from "react-native";
import type { DropdownGroup } from "../src/components/dropdown";

/** The menu without its place or motion, for suites about what its rows do. */
export function Dropdown({
  label,
  hint,
  disabled,
  groups,
  onOpen,
  onClosed,
  children,
}: PropsWithChildren<{
  label: string;
  hint?: string;
  disabled?: boolean;
  groups: readonly DropdownGroup[];
  onOpen?: () => void;
  onClosed?: () => void;
}>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ disabled: !!disabled, expanded: open }}
        disabled={!!disabled}
        onPress={() => {
          onOpen?.();
          setOpen(true);
        }}
      >
        {children}
      </Pressable>
      <Modal visible={open}>
        {groups.flatMap(({ items }) =>
          items.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole={item.choice ?? "button"}
              accessibilityLabel={
                item.spoken ?? [item.label, item.detail].filter(Boolean).join(", ")
              }
              accessibilityState={{ checked: !!item.selected, disabled: !!item.disabled }}
              disabled={!!item.disabled}
              onPress={() => {
                if (!item.stays) {
                  setOpen(false);
                  onClosed?.();
                }
                item.onPress();
              }}
            >
              <Text>{item.label}</Text>
            </Pressable>
          )),
        )}
      </Modal>
    </>
  );
}

/** The menu a header opens at its own anchor; suites about that header mock its contents. */
export const DropdownMenu = ({ children }: PropsWithChildren) => <>{children}</>;
