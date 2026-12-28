import type { NoteColor, NoteSummary } from "@personal-os/domain";
import { Text, View } from "react-native";
import type { IconName } from "../../components/icons";
import { useTheme, workspaceColor } from "../../theme";
import type { Look, RecordLook } from "../appearance/data";
import { lookColors } from "../appearance/look-colors";
import { LookSheet } from "../appearance/look-editor";
import { lookIcon, lookIcons, RecordIcon } from "../appearance/record-icon";
import { listTint } from "../tasks/list-presentation";

type Page = Pick<NoteSummary, "title" | "kind" | "icon" | "color">;
const hexOf = (color: string | null) =>
  lookColors.find(({ label }) => label.toLowerCase() === color)?.value ?? null;
const colorOf = (hex: string | null | undefined) =>
  (lookColors.find(({ value }) => value === hex)?.label.toLowerCase() ?? null) as NoteColor | null;
const fallback = (kind: NoteSummary["kind"]): IconName => (kind === "collection" ? "grid" : "note");
/** An icon from an agent or an import can be an emoji instead of one of nohmi's. */
const emojiOf = (icon: string | null) => (icon && !(icon in lookIcons) ? icon : null);

/** A page's own color, or the workspace's. */
export function useNoteTint(color: string | null) {
  const t = useTheme();
  return listTint(hexOf(color), t.dark, workspaceColor(t, "notes"));
}

export function NoteIcon({ page, size = 36 }: { page: Page; size?: number }) {
  const t = useTheme();
  const tint = useNoteTint(page.color);
  const emoji = emojiOf(page.icon);
  if (!emoji)
    return (
      <RecordIcon
        size={size}
        color={tint}
        icon={lookIcon(
          { icon: page.icon as Look["icon"], color: null, description: null },
          page.title,
          fallback(page.kind),
        )}
      />
    );
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: `${tint}${t.dark ? "3d" : "24"}`,
      }}
    >
      <Text allowFontScaling={false} style={{ fontSize: size * 0.55 }}>
        {emoji}
      </Text>
    </View>
  );
}

/** The same icon and color sheet every other record has. */
export function NoteLookSheet({
  page,
  onChange,
  onClose,
}: {
  page: Page;
  onChange: (look: { icon?: string | null; color?: NoteColor | null }) => Promise<boolean>;
  onClose: () => void;
}) {
  const record: Pick<RecordLook, "look" | "pending" | "change"> = {
    look: {
      icon: emojiOf(page.icon) ? null : (page.icon as Look["icon"]),
      color: hexOf(page.color),
      description: null,
    },
    pending: false,
    change: ({ icon, color }) =>
      onChange({
        ...(icon !== undefined && { icon }),
        ...(color !== undefined && { color: colorOf(color) }),
      }),
  };
  return (
    <LookSheet
      record={record as RecordLook}
      name={page.title}
      fallback={fallback(page.kind)}
      onClose={onClose}
    />
  );
}
