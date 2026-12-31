import { type NoteRecord, type NoteRecordTitle, noteRecordHref } from "@personal-os/domain";

/** Names records in words that are copied out of nohmi. */
export const recordTitle =
  (records: ReadonlyMap<string, NoteRecord> | undefined): NoteRecordTitle =>
  (ref) => {
    const record = records?.get(noteRecordHref(ref));
    return record?.state === "ok" ? record.title : null;
  };
