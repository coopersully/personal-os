import type { MailMessage } from "@personal-os/domain";
import { MailMessageText } from "./message-text";
export type MessageBodyProps = {
  source: string;
  html?: string | undefined;
  onComposeEmail?: ((url: string) => void) | undefined;
  message?: MailMessage;
};
export function MailMessageBody({ source, html, onComposeEmail }: MessageBodyProps) {
  return <MailMessageText source={source} html={html} onComposeEmail={onComposeEmail} />;
}
