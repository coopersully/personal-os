import type { MailGlance } from "@personal-os/domain";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { Picture, pictureOverlap, pictureWidth } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { touchTarget, useTheme } from "../../theme";
import { inboxLetter, inboxSentence, subjectText } from "./inbox-glance";
import { InboxArt, inboxPictureHeight, letterBounds } from "./inbox-picture";
import { senderName } from "./logic";
import { senderColor } from "./sender-avatar";

/** Gray only when Mail answered and has never been read. While it loads the page is already Mail's. */
export const inboxPalette = (glance: MailGlance | undefined) =>
  !glance || glance.checkedAt || glance.counts.needReply ? picturePalette.mail : picturePalette.fog;

/** The inbox's large drawing: the letter waiting longest, on the mail already handled today. */
export function InboxHero({
  glance,
  inset,
  open,
  recap,
}: {
  /** Undefined while it loads. */
  glance: MailGlance | undefined;
  inset: number;
  open: (threadId: string) => void;
  recap: () => void;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const need = glance?.counts.needReply ? glance.needsReply[0] : undefined;
  const known = !!glance && (!!glance.checkedAt || !!glance.counts.needReply);
  const handled = glance?.counts.handledToday ?? 0;
  const scale = Math.min(width / pictureWidth, 1.4);
  return (
    <View>
      <Picture
        inset={inset}
        palette={inboxPalette(glance)}
        waiting={!glance}
        title={glance ? inboxSentence(glance) : "Checking your mail"}
        actions={
          // The line keeps its height while it loads, so the drawing doesn't move.
          <View style={{ minHeight: touchTarget, justifyContent: "center" }}>
            {handled > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${handled} handled today`}
                accessibilityHint="Shows what was handled for you today"
                onPress={recap}
                style={({ pressed }) => ({
                  minHeight: touchTarget,
                  alignSelf: "flex-start",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Text maxFontSizeMultiplier={1.6} style={{ color: "#ffffff", fontSize: 16 }}>
                  {handled} handled today
                </Text>
                <Chevron size="text" color="#ffffff" />
              </Pressable>
            ) : glance && !known ? (
              <Text maxFontSizeMultiplier={1.6} style={{ color: "#ffffff", fontSize: 16 }}>
                The first check hasn’t finished yet.
              </Text>
            ) : null}
          </View>
        }
        artHeight={inboxPictureHeight}
        art={
          known && (
            <InboxArt
              letter={need ? inboxLetter(need) : null}
              color={need && senderColor(need.from.address, t)}
              initialColor={t.canvas}
              waiting={glance.counts.needReply}
            />
          )
        }
      />
      {need && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${subjectText(need.subject)} from ${senderName(need.from)}`}
          onPress={() => open(need.threadId)}
          style={({ pressed }) => ({
            position: "absolute",
            left: `${(letterBounds.left / pictureWidth) * 100}%`,
            width: `${(letterBounds.width / pictureWidth) * 100}%`,
            bottom: pictureOverlap,
            height: (inboxPictureHeight - letterBounds.top) * scale - pictureOverlap,
            borderRadius: 14,
            backgroundColor: pressed ? "#47042322" : undefined,
          })}
        />
      )}
    </View>
  );
}
