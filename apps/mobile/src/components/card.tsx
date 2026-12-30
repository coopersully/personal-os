import type { PropsWithChildren } from "react";
import { radius, spacing, useTheme } from "../theme";
import { InGroup } from "./forms/in-group";
import { Arrive } from "./motion";

/** A panel that sets one thing apart. `rows` drops the padding rows bring themselves. */
export function Card({ children, rows = false }: PropsWithChildren<{ rows?: boolean }>) {
  const t = useTheme();
  return (
    <Arrive
      style={{
        backgroundColor: t.surface,
        borderRadius: radius.panel,
        paddingHorizontal: spacing.lg,
        paddingVertical: rows ? 2 : spacing.lg,
        gap: rows ? 0 : spacing.md,
      }}
    >
      <InGroup value={false}>{children}</InGroup>
    </Arrive>
  );
}
