import { noteFileLimits, readImage } from "@personal-os/domain";
import { type Chosen, fitPicture } from "./pictures";

const base64 = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => fail(new Error("That picture can’t be read."));
    reader.readAsDataURL(blob);
  });
const drawn = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.82));

async function shrink(file: Blob): Promise<Chosen> {
  // Drawing one that moves would stop it.
  const kind = readImage(new Uint8Array(await file.arrayBuffer()))?.type;
  if (kind === "image/gif") {
    if (file.size > noteFileLimits.bytes) throw new Error("That GIF is larger than 2.5 MB.");
    return { data: await base64(file) };
  }
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("This browser can’t read that picture. Try a JPEG or a PNG.");
  });
  const canvas = document.createElement("canvas");
  Object.assign(canvas, fitPicture(picture.width, picture.height));
  canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  // Written again, which also leaves out where it was taken. Safari has no WebP and gives a PNG.
  let made = await drawn(canvas, "image/webp");
  if (made && made.type !== "image/webp" && made.size > noteFileLimits.bytes / 4)
    made = await drawn(canvas, "image/jpeg");
  if (!made) throw new Error("That picture can’t be read.");
  return { data: await base64(made) };
}

export async function picturesFrom(files: readonly Blob[]): Promise<Chosen[]> {
  const chosen: Chosen[] = [];
  for (const file of files) chosen.push(await shrink(file));
  return chosen;
}

/** The browser's own file window. Closing it is not an answer in every browser, and asks nothing. */
export const choosePictures = (most = 10) =>
  new Promise<Chosen[]>((done, fail) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = most > 1;
    input.oncancel = () => done([]);
    input.onchange = () => picturesFrom([...(input.files ?? [])].slice(0, most)).then(done, fail);
    input.click();
  });
