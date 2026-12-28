import { type MailAddress, shortClock } from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { spacing, useTheme } from "../../theme";
import { subjectText } from "./inbox-glance";
import { senderInitial, senderName } from "./logic";
import { senderColor } from "./sender-avatar";

/** The paper's own width, as in the envelope on Mail's first page. */
export const letterWidth = 238;
export const letterRadius = 18;

/**
 * One conversation waiting for a reply, as the letter from Mail's open envelope without the
 * envelope: who wrote, since when, and about what.
 */
export function LetterCard({
  from,
  about,
  subject,
  hint,
  wide = false,
  onPress,
}: {
  from: MailAddress;
  /** "Since 8:12". */
  about: string;
  subject: string;
  hint?: string | undefined;
  /** The only letter takes the page's width. */
  wide?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const name = senderName(from);
  const title = subjectText(subject);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Reply to ${name}, ${title}, ${about}`}
      {...(hint ? { accessibilityHint: hint } : {})}
      onPress={onPress}
      style={({ pressed }) => ({
        width: wide ? "100%" : letterWidth,
        minHeight: wide ? 118 : 146,
        borderRadius: letterRadius,
        borderCurve: "continuous",
        backgroundColor: t.dark ? t.surface : t.white,
        padding: spacing.lg,
        gap: spacing.md,
        // Paper on the page. A dark page shows no shadow, so there the surface does it.
        ...(t.dark ? {} : { boxShadow: "0 1px 2px #3c281414, 0 8px 18px -10px #3c281447" }),
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 17,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: senderColor(from.address, t),
          }}
        >
          <Text
            maxFontSizeMultiplier={1}
            style={{ color: t.canvas, fontSize: 16, fontWeight: "700" }}
          >
            {senderInitial(from) ?? ""}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.4}
            style={{ color: t.ink, fontSize: 17, lineHeight: 21, fontWeight: "700" }}
          >
            {name}
          </Text>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.4}
            style={{ color: t.secondary, fontSize: 13, lineHeight: 17 }}
          >
            {about}
          </Text>
        </View>
      </View>
      <Text
        numberOfLines={3}
        maxFontSizeMultiplier={1.4}
        style={{ color: t.ink, fontSize: 18, lineHeight: 22, fontWeight: "600" }}
      >
        {title}
      </Text>
    </Pressable>
  );
}

/** "Since 8:12" today, "Since yesterday" or "Since Dec 5" before that. */
export function sinceWords(at: string, now: Date, timeZone: string) {
  const day = (value: Date) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(value);
  const days = Math.round((Date.parse(day(now)) - Date.parse(day(new Date(at)))) / 86_400_000);
  if (days < 1) return `Since ${shortClock(at, timeZone)}`;
  if (days === 1) return "Since yesterday";
  return `Since ${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone }).format(new Date(at))}`;
}
