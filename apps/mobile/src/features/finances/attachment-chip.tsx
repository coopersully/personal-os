import { Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { radius, spacing, useTheme } from "../../theme";

/**
 * Anything a message carries or is about: a transaction, a decision, a record nohmi linked.
 * Every attachment is drawn this one way, in the composer and inside sent messages alike: an
 * outlined glyph, a title, one line of detail, then remove or open.
 */
export function AttachmentChip({
  icon,
  title,
  detail,
  hint,
  onPress,
  onRemove,
  removeLabel,
  disabled = false,
}: {
  icon: IconName;
  title: string;
  detail?: string | null | undefined;
  hint?: string | undefined;
  onPress?: (() => void) | undefined;
  onRemove?: (() => void) | undefined;
  removeLabel?: string | undefined;
  disabled?: boolean;
}) {
  const t = useTheme();
  const body = (
    <>
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 9,
          borderWidth: 1,
          borderColor: t.line,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={icon} color={t.secondary} size={18} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>
          {title}
        </Text>
        {detail ? (
          <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 13 }}>
            {detail}
          </Text>
        ) : null}
      </View>
    </>
  );
  const row = { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm } as const;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        minHeight: 48,
        paddingLeft: spacing.sm,
        paddingRight: onRemove ? 0 : spacing.sm,
        paddingVertical: 6,
        borderRadius: radius.menu,
        borderWidth: 1,
        borderColor: t.line,
        backgroundColor: t.canvas,
      }}
    >
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={detail ? `${title}, ${detail}` : title}
          accessibilityHint={hint}
          disabled={disabled}
          onPress={onPress}
          style={row}
        >
          {body}
          {!onRemove && <Icon name="chevron" color={t.secondary} size={14} />}
        </Pressable>
      ) : (
        <View style={row}>{body}</View>
      )}
      {onRemove && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={removeLabel ?? `Remove ${title}`}
          disabled={disabled}
          onPress={onRemove}
          style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="cancel" color={t.secondary} size={16} />
        </Pressable>
      )}
    </View>
  );
}
