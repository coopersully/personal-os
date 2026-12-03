import type { MailMessage } from "@personal-os/domain";
import { MailMessageText } from "./message-text";
export type MessageBodyProps = { source: string; html?: string | undefined; message?: MailMessage };
export function MailMessageBody({ source, html }: MessageBodyProps) {
  return <MailMessageText source={source} html={html} />;
}
