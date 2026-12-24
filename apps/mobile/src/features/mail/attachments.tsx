import type { MailAttachmentContent } from "@personal-os/api-client";
import type { MailAttachment, MailMessage } from "@personal-os/domain";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { openAttachmentFile } from "./attachment-file";
import { fileKind } from "./attachment-kind";
import { attachmentPreview, canPreview } from "./attachment-preview";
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

/** Files drawn before a tap, so opening an email never downloads a whole folder of them. */
const PREVIEWS = 6;
const previewBudget = 12 * 1024 * 1024;

type Preview = { content: MailAttachmentContent; image: string | null };

/**
 * One preview downloads at a time across every open message, because the server gives a person two
 * downloads at once and the other is for the file they tap.
 */
let previewing: Promise<unknown> = Promise.resolve();
function inTurn<T>(read: () => Promise<T>): Promise<T> {
  const mine = previewing.then(read);
  previewing = mine.catch(() => undefined);
  return mine;
}

/** File ids can repeat between messages, so a preview is kept under both. */
const previewKey = (messageId: string, fileId: string) => `${messageId}\n${fileId}`;

/** The first pages and pictures of a message's files, drawn one at a time as they arrive. */
function usePreviews(message: MailMessage, files: MailAttachment[]) {
  const { api } = useMail();
  const [previews, setPreviews] = useState<ReadonlyMap<string, Preview>>(new Map());
  let left = previewBudget;
  const drawn = files
    .filter((file) => {
      const kind = fileKind(file);
      if (!kind.previewed || !canPreview(file) || file.projectionIssue) return false;
      if (file.size <= 0 || file.size > limit || file.size > left) return false;
      left -= file.size;
      return true;
    })
    .slice(0, PREVIEWS);
  const ids = drawn.map(({ id }) => id).join("\n");
  const latest = useRef({ api, drawn });
  latest.current = { api, drawn };
  useEffect(() => {
    if (!ids) return;
    const stop = new AbortController();
    void (async () => {
      for (const file of latest.current.drawn) {
        // A preview that can't be drawn leaves the icon. Opening the file reports its own failure.
        try {
          const content = await inTurn(async () => {
            stop.signal.throwIfAborted();
            return latest.current.api.downloadMailAttachment(message.id, file.id, stop.signal);
          });
          const image = await attachmentPreview(content).catch(() => null);
          if (stop.signal.aborted) return;
          setPreviews((current) =>
            new Map(current).set(previewKey(message.id, file.id), { content, image }),
          );
        } catch {
          if (stop.signal.aborted) return;
        }
      }
    })();
    return () => stop.abort();
  }, [ids, message.id]);
  return previews;
}

/** The files sent with one message: what each one is, and its first page where it has one. */
export function MessageAttachments({ message }: { message: MailMessage }) {
  const t = useTheme();
  const { api } = useMail();
  const busy = useRef(false);
  const [opening, setOpening] = useState<string | null>(null);
  const files = listedAttachments(message);
  const previews = usePreviews(message, files);
  const open = async (file: MailAttachment) => {
    if (busy.current) return;
    if (file.projectionIssue || file.size > limit) {
      actionToast("This file is over 10 MB. Open it in your mail provider.").error();
      return;
    }
    busy.current = true;
    setOpening(file.id);
    try {
      await openAttachmentFile(
        previews.get(previewKey(message.id, file.id))?.content ??
          (await api.downloadMailAttachment(message.id, file.id)),
      );
    } catch {
      actionToast("Couldn’t open this attachment.").error({
        action: { label: "Retry", onClick: () => void open(file) },
      });
    } finally {
      busy.current = false;
      setOpening(null);
    }
  };
  if (!files.length) return null;
  const tones = {
    document: workspaceColor(t, "mail"),
    picture: t.information,
    table: t.success,
    plain: t.secondary,
  };
  return (
    <View style={{ gap: spacing.sm }}>
      {files.map((file) => {
        const name = file.filename || "Untitled attachment";
        const kind = fileKind(file);
        const detail = [kind.label, fileSize(file.size)].filter(Boolean).join(", ");
        const image = previews.get(previewKey(message.id, file.id))?.image;
        const large = image && files.length === 1;
        return (
          <Pressable
            key={file.id}
            accessibilityRole="button"
            accessibilityLabel={`Open ${name}. ${detail}`}
            accessibilityState={{ busy: opening === file.id }}
            onPress={() => void open(file)}
            style={({ pressed }) => ({
              borderRadius: radius.menu,
              borderCurve: "continuous",
              overflow: "hidden",
              backgroundColor: t.surface,
              opacity: pressed ? 0.65 : 1,
            })}
          >
            {large && (
              <View style={{ padding: spacing.md, backgroundColor: t.pressed }}>
                <Image
                  accessible={false}
                  source={{ uri: image }}
                  resizeMode="contain"
                  style={{ width: "100%", height: 240 }}
                />
              </View>
            )}
            <View
              style={{
                minHeight: 60,
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.md,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
              }}
            >
              {image && !large ? (
                <Image
                  accessible={false}
                  source={{ uri: image }}
                  resizeMode="cover"
                  style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: t.pressed }}
                />
              ) : (
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 10,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: `${tones[kind.tone]}24`,
                  }}
                >
                  <Icon name={kind.icon} size={22} color={tones[kind.tone]} />
                </View>
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="middle"
                  style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}
                >
                  {name}
                </Text>
                <Text style={{ color: t.secondary, fontSize: 14 }}>{detail}</Text>
              </View>
              {opening === file.id ? (
                <ActivityIndicator />
              ) : (
                <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>Open</Text>
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
