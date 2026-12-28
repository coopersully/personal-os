import type { MailAttachment } from "@personal-os/domain";
import type { IconName } from "../../components/icons";

export type FileKind = {
  icon: IconName;
  /** What the file is, in plain words. */
  label: string;
  tone: "document" | "picture" | "table" | "plain";
  /** The first page or the picture itself can stand for the file. */
  previewed?: boolean;
};

const kinds = {
  pdf: { icon: "filePdf", label: "PDF", tone: "document", previewed: true },
  photo: { icon: "fileImage", label: "Photo", tone: "picture", previewed: true },
  image: { icon: "fileImage", label: "Image", tone: "picture", previewed: true },
  video: { icon: "fileVideo", label: "Video", tone: "picture" },
  audio: { icon: "headphones", label: "Audio", tone: "picture" },
  spreadsheet: { icon: "grid", label: "Spreadsheet", tone: "table" },
  slides: { icon: "filePresentation", label: "Presentation", tone: "document" },
  document: { icon: "note", label: "Document", tone: "document" },
  text: { icon: "note", label: "Text file", tone: "plain" },
  zip: { icon: "fileZip", label: "Zip file", tone: "plain" },
  invite: { icon: "calendar", label: "Calendar invite", tone: "document" },
  contact: { icon: "profile", label: "Contact card", tone: "document" },
} satisfies Record<string, FileKind>;

const byExtension: Record<string, keyof typeof kinds> = {
  pdf: "pdf",
  jpg: "photo",
  jpeg: "photo",
  heic: "photo",
  heif: "photo",
  png: "image",
  gif: "image",
  webp: "image",
  mp4: "video",
  mov: "video",
  m4v: "video",
  mp3: "audio",
  m4a: "audio",
  wav: "audio",
  csv: "spreadsheet",
  xls: "spreadsheet",
  xlsx: "spreadsheet",
  numbers: "spreadsheet",
  ppt: "slides",
  pptx: "slides",
  key: "slides",
  doc: "document",
  docx: "document",
  pages: "document",
  rtf: "document",
  odt: "document",
  txt: "text",
  md: "text",
  zip: "zip",
  ics: "invite",
  vcf: "contact",
};

const byType: [RegExp, keyof typeof kinds][] = [
  [/^application\/pdf$/, "pdf"],
  [/^image\/(jpeg|heic|heif)$/, "photo"],
  [/^image\/(png|gif|webp)$/, "image"],
  [/^video\//, "video"],
  [/^audio\//, "audio"],
  [/^text\/csv$|spreadsheet|ms-excel/, "spreadsheet"],
  [/presentation|ms-powerpoint/, "slides"],
  [/wordprocessing|msword|\/rtf$/, "document"],
  [/^text\/calendar$|\/ics$/, "invite"],
  [/^text\/(x-)?vcard$/, "contact"],
  [/zip/, "zip"],
  [/^text\/plain$/, "text"],
];

/** What a file is. The name decides first, because mail apps often send a generic type. */
export function fileKind({
  filename,
  contentType,
}: Pick<MailAttachment, "filename" | "contentType">): FileKind {
  const extension = /\.([a-z0-9]{1,8})$/i.exec(filename.trim())?.[1]?.toLowerCase() ?? "";
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  const kind =
    (Object.hasOwn(byExtension, extension) ? byExtension[extension] : undefined) ??
    byType.find(([pattern]) => pattern.test(type))?.[1];
  if (kind) return kinds[kind];
  return {
    icon: "fileOther",
    label: extension ? `${extension.toUpperCase()} file` : "File",
    tone: "plain",
  };
}
