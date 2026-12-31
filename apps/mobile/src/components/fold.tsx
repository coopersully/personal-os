import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { spacing, tabular, useTheme } from "../theme";
import { Chevron } from "./chevron";
import { getItemAsync, setItemAsync } from "./device-storage";

export type Fold = { open: boolean; toggle: () => void };

/** The words of a section's title, folded or not. */
export const sectionHeading = { fontSize: 20, fontWeight: "700", letterSpacing: -0.2 } as const;

/** Folded until the person opens it, which this device remembers under `key`. */
export function useFold(key: string): Fold {
  const [open, setOpen] = useState(false);
  const touched = useRef(false);
  useEffect(() => {
    let current = true;
    void getItemAsync(key)
      .then((saved) => {
        // Someone can fold or open it before the device answers.
        if (current && !touched.current) setOpen(saved === "true");
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [key]);
  return {
    open,
    toggle: () => {
      touched.current = true;
      setOpen(!open);
      // A device that can't save it starts folded at the next launch.
      void Promise.resolve(setItemAsync(key, String(!open))).catch(() => {});
    },
  };
}

/** A section's title as a button that shows and hides what is under it. */
export function FoldTitle({
  title,
  aside,
  fold,
}: {
  title: string;
  /** Quiet text beside the title, such as a count. */
  aside?: string | null | undefined;
  fold: Fold;
}) {
  const t = useTheme();
  return (
    <View accessibilityRole="header">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, aside].filter(Boolean).join(", ")}
        accessibilityState={{ expanded: fold.open }}
        aria-expanded={fold.open}
        onPress={fold.toggle}
        hitSlop={10}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.sm,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Text maxFontSizeMultiplier={1.6} style={[sectionHeading, { color: t.ink, flex: 1 }]}>
          {title}
        </Text>
        {!!aside && (
          <Text maxFontSizeMultiplier={1.6} style={[tabular, { color: t.secondary, fontSize: 15 }]}>
            {aside}
          </Text>
        )}
        <Chevron direction={fold.open ? "up" : "down"} />
      </Pressable>
    </View>
  );
}
