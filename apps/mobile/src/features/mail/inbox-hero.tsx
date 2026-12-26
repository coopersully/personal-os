import type { MailGlance } from "@personal-os/domain";
import { Pressable, useWindowDimensions, View } from "react-native";
import { Picture, pictureOverlap, pictureWidth } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { useTheme } from "../../theme";
import { inboxLetter, subjectText } from "./inbox-glance";
import { InboxArt, inboxPictureHeight, letterBounds } from "./inbox-picture";
import { senderName } from "./logic";
import { senderColor } from "./sender-avatar";

/** Gray only when Mail answered and has never been read. While it loads the page is already Mail's. */
export const inboxPalette = (glance: MailGlance | undefined) =>
  !glance || glance.checkedAt || glance.counts.needReply ? picturePalette.mail : picturePalette.fog;

/** The inbox's large drawing under its name: the letter waiting longest. */
export function InboxHero({
  glance,
  inset,
  open,
}: {
  /** Undefined while it loads. */
  glance: MailGlance | undefined;
  inset: number;
  open: (threadId: string) => void;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const need = glance?.counts.needReply ? glance.needsReply[0] : undefined;
  const known = !!glance && (!!glance.checkedAt || !!glance.counts.needReply);
  const scale = Math.min(width / pictureWidth, 1.4);
  return (
    <View>
      <Picture
        inset={inset}
        palette={inboxPalette(glance)}
        title="Inbox"
        tuck={known || !glance ? 40 : 0}
        detail={glance && !known && "The first check hasn’t finished yet."}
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
