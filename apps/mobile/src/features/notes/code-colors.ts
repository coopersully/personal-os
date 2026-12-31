import type { useTheme } from "../../theme";
import type { CodeTone } from "./highlight";

export const codeColors = (t: ReturnType<typeof useTheme>): Record<CodeTone, string> => ({
  comment: t.secondary,
  string: t.success,
  keyword: t.dark ? "#c4a5ff" : "#7928ff",
  number: t.warning,
  name: t.information,
});
