import type { PropsWithChildren } from "react";
import { View } from "react-native";
import { Screen } from "../../components/screen";

/** A Decisions route. No shell pads or scrolls a page, so each one brings its own frame. */
export function DecisionsPage({
  workspace,
  children,
}: PropsWithChildren<{ workspace: "tasks" | "calendar" | "mail" | "finances" }>) {
  return (
    <Screen refreshScope={["decisions", workspace]}>
      <View style={{ gap: 12 }}>{children}</View>
    </Screen>
  );
}
