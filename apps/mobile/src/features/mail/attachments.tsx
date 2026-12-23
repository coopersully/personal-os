import type { MailAttachment, MailMessage } from "@personal-os/domain";
import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { radius, spacing, touchTarget, useTheme } from "../../theme";
import { openAttachmentFile } from "./attachment-file";
import { useMail } from "./data";

const limit = 10 * 1024 * 1024;

export function fileSize(bytes: number) {
  if (bytes < 1024) return bytes ? "Under 1 KB" : "";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Pictures the message already shows inside its text are not listed a second time. */
export function listedAttachments(message: MailMessage) {
  return message.attachments.filter(
    (file) =>
      !(
        file.contentId &&
        /^image\//i.test(file.contentType) &&
        message.bodyHtml?.includes(`cid:${file.contentId}`)
      ),
  );
}

/** The files sent with one message. A tap downloads the file and opens it. */
export function MessageAttachments({ message }: { message: MailMessage }) {
  const t = useTheme();
  const { api } = useMail();
  const busy = useRef(false);
  const [opening, setOpening] = useState<string | null>(null);
  const open = async (file: MailAttachment) => {
    if (busy.current) return;
    if (file.projectionIssue || file.size > limit) {
      actionToast("This file is over 10 MB. Open it in your mail provider.").error();
      return;
    }
    busy.current = true;
    setOpening(file.id);
    try {
      await openAttachmentFile(await api.downloadMailAttachment(message.id, file.id));
    } catch {
      actionToast("Couldn’t open this attachment.").error({
        action: { label: "Retry", onClick: () => void open(file) },
      });
    } finally {
      busy.current = false;
      setOpening(null);
    }
  };
  const files = listedAttachments(message);
  if (!files.length) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      {files.map((file) => {
        const name = file.filename || "Untitled attachment";
        const size = fileSize(file.size);
        return (
          <Pressable
            key={file.id}
            accessibilityRole="button"
            accessibilityLabel={`Open ${name}${size ? `, ${size}` : ""}`}
            accessibilityState={{ busy: opening === file.id }}
            onPress={() => void open(file)}
            style={({ pressed }) => ({
              minHeight: touchTarget,
              flexDirection: "row",
              alignItems: "center",
              gap: spacing.md,
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.sm,
              borderRadius: radius.menu,
              backgroundColor: t.surface,
              opacity: pressed ? 0.65 : 1,
            })}
          >
            <Icon name="note" size={20} color={t.secondary} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} ellipsizeMode="middle" style={{ color: t.ink, fontSize: 16 }}>
                {name}
              </Text>
              {!!size && <Text style={{ color: t.secondary, fontSize: 13 }}>{size}</Text>}
            </View>
            {opening === file.id ? (
              <ActivityIndicator />
            ) : (
              <Icon name="chevron" size={16} color={t.secondary} />
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
