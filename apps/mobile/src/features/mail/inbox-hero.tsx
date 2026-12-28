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

/** Leaves room for the list below the drawing in a window. */
const paneArtWidth = 330;

/** The inbox's large drawing under its name: the letter waiting longest. */
export function InboxHero({
  glance,
  inset,
  pane,
  open,
}: {
  /** Undefined while it loads. */
  glance: MailGlance | undefined;
  inset: number;
  /** The width of the list in the browser and on the Mac, where the drawing is smaller. */
  pane?: number | undefined;
  open: (threadId: string) => void;
}) {
  const t = useTheme();
  const window = useWindowDimensions();
  const room = pane || window.width;
  const width = pane === undefined ? room : Math.min(room, paneArtWidth);
  const need = glance?.counts.needReply ? glance.needsReply[0] : undefined;
  const known = !!glance && (!!glance.checkedAt || !!glance.counts.needReply);
  const scale = Math.min(width / pictureWidth, 1.4);
  return (
    <View>
      <Picture
        width={width}
        inset={inset}
        palette={inboxPalette(glance)}
        // The browser's own header already says it.
        title={pane === undefined ? "Inbox" : ""}
        tuck={pane === undefined && (known || !glance) ? 40 : 0}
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
            left: (room - width) / 2 + (letterBounds.left * width) / pictureWidth,
            width: (letterBounds.width * width) / pictureWidth,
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
