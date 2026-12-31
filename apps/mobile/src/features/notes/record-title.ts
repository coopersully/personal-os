import {
  type NoteRecord,
  type NoteRecordRef,
  type NoteRecordTitle,
  noteRecordHref,
  noteRecordKindLabels,
} from "@personal-os/domain";

/** Names records in words that are copied out of nohmi. */
export const recordTitle =
  (records: ReadonlyMap<string, NoteRecord> | undefined): NoteRecordTitle =>
  (ref) => {
    const record = records?.get(noteRecordHref(ref));
    return record?.state === "ok" ? record.title : null;
  };
/** The same on screen, where a record that can't be read is called what it is. */
export const recordName =
  (records: ReadonlyMap<string, NoteRecord> | undefined) => (ref: NoteRecordRef) =>
    recordTitle(records)(ref) || noteRecordKindLabels[ref.kind];
