// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { choosePictures } from "./choose-pictures";
import * as web from "./choose-pictures.web";
import { insertPictures } from "./editing";
import { line } from "./notes.test-support";
import { fitPicture } from "./pictures";

const h = vi.hoisted(() => ({ launch: vi.fn(), resize: vi.fn(), save: vi.fn() }));
vi.mock("expo-image-picker", () => ({ launchImageLibraryAsync: h.launch }));
vi.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  ImageManipulator: {
    manipulate: () => ({
      resize: (size: object) => {
        h.resize(size);
        return { renderAsync: async () => ({ saveAsync: h.save }) };
      },
    }),
  },
}));
vi.mock("expo-router", () => ({ router: {} }));
vi.mock("expo-crypto", () => ({ randomUUID: vi.fn() }));
vi.mock("../auth/context", () => ({ useAuth: vi.fn() }));
vi.mock("../../components/action-toast", () => ({ actionToast: vi.fn(), dismissToast: vi.fn() }));

/** The first bytes of a GIF, 2 by 1. */
const gif = (more = 0, type = "image/gif") =>
  new Blob(["GIF89a", new Uint8Array([2, 0, 1, 0]), new Uint8Array(20 + more)], { type });

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("keeps a picture's own size, up to 2,000 on its longest side", () => {
  expect(fitPicture(800, 600)).toEqual({ width: 800, height: 600 });
  expect(fitPicture(4000, 3000)).toEqual({ width: 2000, height: 1500 });
  expect(fitPicture(10, 40_000)).toEqual({ width: 1, height: 2000 });
});

it("puts pictures after the line, or in the place of an empty one", () => {
  const two = [1, 2].map((n) => ({ file: `f${n}`, width: 2, height: 1 }));
  const kinds = (blocks: readonly { type: string }[]) => blocks.map(({ type }) => type).join(" ");
  const after = insertPictures([line("a", "One"), line("b", "Two")], "a", two);
  expect(kinds(after.blocks)).toBe("text image image text");
  expect(after.caret).toMatchObject({ id: "b", at: 0 });
  const empty = insertPictures([line("a", "")], "a", two);
  expect(kinds(empty.blocks)).toBe("image image text");
  expect(empty.blocks).toMatchObject([{ file: "f1" }, { file: "f2" }, { text: "" }]);
  expect(empty.caret?.id).toBe(empty.blocks[2]?.id);
  const last = insertPictures([line("a", "One")], null, two.slice(1));
  expect(kinds(last.blocks)).toBe("text image text");
  expect(insertPictures([line("a", "One")], "a", []).blocks).toHaveLength(1);
});

it("takes what is chosen on an iPhone, written again and smaller", async () => {
  h.launch.mockResolvedValue({ assets: [{ uri: "one", width: 4000, height: 3000 }] });
  h.save.mockResolvedValue({ base64: "AAAA" });
  expect(await choosePictures()).toEqual([{ data: "AAAA" }]);
  expect(h.resize).toHaveBeenCalledWith({ width: 2000, height: 1500 });
  expect(h.launch).toHaveBeenCalledWith(
    expect.objectContaining({ exif: false, selectionLimit: 10, allowsMultipleSelection: true }),
  );
  h.launch.mockResolvedValue({ assets: null, canceled: true });
  expect(await choosePictures(1)).toEqual([]);
});

it("draws a picture again in a browser, as WebP or else JPEG", async () => {
  const draws = vi.fn();
  HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: draws })) as never;
  const kinds: string[] = [];
  let large = 10;
  let webp = true;
  HTMLCanvasElement.prototype.toBlob = (done, type = "") => {
    kinds.push(type);
    const given = type === "image/webp" && !webp ? "image/png" : type;
    done(large ? new Blob([new Uint8Array(large)], { type: given }) : null);
  };
  vi.stubGlobal("createImageBitmap", async (file: Blob) => {
    if (file.type === "image/heic") throw new Error("no");
    return { width: 4000, height: 3000, close: vi.fn() };
  });
  const png = new Blob(["x"], { type: "image/png" });
  expect((await web.picturesFrom([png]))[0]?.data).toBe("AAAAAAAAAAAAAA==");
  expect(draws).toHaveBeenCalledWith(expect.anything(), 0, 0, 2000, 1500);
  webp = false;
  large = 1_000_000;
  await web.picturesFrom([png]);
  expect(kinds).toEqual(["image/webp", "image/webp", "image/jpeg"]);
  large = 0;
  await expect(web.picturesFrom([png])).rejects.toThrow("can’t be read");
  await expect(web.picturesFrom([new Blob(["x"], { type: "image/heic" })])).rejects.toThrow(
    "Try a JPEG",
  );
  // One that moves is kept as it is.
  expect((await web.picturesFrom([gif(0, "image/png")]))[0]?.data).toMatch(/^R0lGODlhAgABAA/);
  await expect(web.picturesFrom([gif(2_500_000)])).rejects.toThrow("larger than 2.5 MB");
  // One that is only called a GIF is drawn again, which drops where it was taken.
  large = 10;
  await web.picturesFrom([new Blob(["photo"], { type: "image/gif" })]);
  expect(kinds.at(-1)).toBe("image/webp");
});

it("asks with the browser's own window, and takes closing it for no", async () => {
  const made: HTMLInputElement[] = [];
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (
    this: HTMLInputElement,
  ) {
    made.push(this);
  });
  const none = web.choosePictures(1);
  expect(made[0]).toMatchObject({ type: "file", accept: "image/*", multiple: false });
  made[0]?.dispatchEvent(new Event("cancel"));
  expect(await none).toEqual([]);
  const some = web.choosePictures();
  Object.defineProperty(made[1], "files", { value: [gif(), gif()] });
  made[1]?.dispatchEvent(new Event("change"));
  expect(await some).toHaveLength(2);
});
