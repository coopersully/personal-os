import type { MailMessage } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { requireNativeView } from "expo";
import { useMemo, useState } from "react";
import { Linking, type NativeSyntheticEvent, View, type ViewProps } from "react-native";
import { actionToast } from "../../components/action-toast";
import { radius, useTheme } from "../../theme";
import { useMail } from "./data";
import { mailDocument } from "./mail-document";
import { isMailHtml } from "./message-content";
import { MailMessageText } from "./message-text";

const Document = requireNativeView<
  ViewProps & {
    document: string;
    onHeight(event: NativeSyntheticEvent<{ height: number }>): void;
    onLink(event: NativeSyntheticEvent<{ url: string }>): void;
  }
>("MailPresentation", "MailDocumentView");

export function MailMessageBody({
  source,
  html,
  message,
  onComposeEmail,
}: {
  source: string;
  html?: string | undefined;
  message?: MailMessage;
  onComposeEmail?: ((url: string) => void) | undefined;
}) {
  const theme = useTheme();
  const [height, setHeight] = useState(1);
  const original = html || (isMailHtml(source) ? source : null);
  const { api, owner } = useMail();
  const inline =
    message?.attachments.filter(
      (a) =>
        a.contentId &&
        /^image\/(png|jpeg|gif|webp)$/i.test(a.contentType) &&
        a.size > 0 &&
        original?.includes(`cid:${a.contentId}`),
    ) ?? [];
  const { data: images } = useQuery({
    queryKey: ["mail", owner, "inline-images", message?.id, inline.map((a) => a.id)],
    enabled: !!owner && inline.length > 0,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const result = new Map<string, string>();
      let remaining = 8 * 1024 * 1024;
      for (const part of inline.slice(0, 24)) {
        if (!message || !part.contentId || part.size > remaining) continue;
        remaining -= part.size;
        const file = await api
          .downloadMailAttachment(message.id, part.id, signal)
          .catch(() => null);
        if (file && file.size <= part.size && file.contentType === part.contentType)
          result.set(part.contentId, `data:${file.contentType};base64,${file.data}`);
      }
      return result;
    },
  });
  const document = useMemo(
    () => original && mailDocument(original, theme.dark, images),
    [original, theme.dark, images],
  );
  if (!document) return <MailMessageText source={source} />;
  return (
    <View style={{ borderRadius: radius.menu, borderCurve: "continuous", overflow: "hidden" }}>
      <Document
        document={document}
        style={{ height }}
        onHeight={({ nativeEvent }) => {
          if (nativeEvent.height > 0) setHeight(nativeEvent.height);
        }}
        onLink={({ nativeEvent }) => {
          if (onComposeEmail && /^mailto:/i.test(nativeEvent.url)) {
            onComposeEmail(nativeEvent.url);
            return;
          }
          void Linking.openURL(nativeEvent.url).catch(() =>
            actionToast("Couldn’t open this link.").error(),
          );
        }}
      />
    </View>
  );
}
