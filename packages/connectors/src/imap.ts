import { IMAP_PROVIDER_BRAND } from "./failures.js";
import { createICloudConnector } from "./icloud.js";
import type { ImapConnector } from "./types.js";

type ImapConnectorOptions = Omit<
  NonNullable<Parameters<typeof createICloudConnector>[0]>,
  "createDavClient" | "mailBrand"
>;

/**
 * Any IMAP/SMTP mailbox reached with an app password. It reuses the iCloud mail paths (bounded
 * sync, IDLE, flag and move write-through, SMTP submission) with the person's own servers,
 * resolved and pinned to public addresses before every connection.
 */
export function createImapConnector(options: ImapConnectorOptions = {}): ImapConnector {
  const mail = createICloudConnector({ ...options, mailBrand: IMAP_PROVIDER_BRAND });
  return {
    downloadMailAttachment: mail.downloadMailAttachment as ImapConnector["downloadMailAttachment"],
    listenForMailChanges: mail.listenForMailChanges as ImapConnector["listenForMailChanges"],
    readMailHtml: mail.readMailHtml as ImapConnector["readMailHtml"],
    sendMail: mail.sendMail as ImapConnector["sendMail"],
    syncMail: mail.syncMail,
    updateMailThread: mail.updateMailThread as ImapConnector["updateMailThread"],
    verifyMail: mail.verifyMail as ImapConnector["verifyMail"],
  };
}
