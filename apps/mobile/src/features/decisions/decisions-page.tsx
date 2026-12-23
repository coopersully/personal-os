import type { PropsWithChildren } from "react";
import { Platform, View } from "react-native";
import { Screen } from "../../components/screen";

/** A Decisions route: the browser shell already scrolls and pads it, the iPhone needs both. */
export function DecisionsPage({
  workspace,
  children,
}: PropsWithChildren<{ workspace: "tasks" | "calendar" | "mail" | "finances" }>) {
  const content = <View style={{ gap: 12 }}>{children}</View>;
  if (Platform.OS === "web") return content;
  return <Screen refreshScope={["decisions", workspace]}>{content}</Screen>;
}
