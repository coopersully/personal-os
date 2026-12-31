import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";
import { type Chosen, fitPicture } from "./pictures";

/** The iPhone's own picker. It gives nohmi only what is chosen, so there is nothing to allow first. */
export async function choosePictures(most = 10): Promise<Chosen[]> {
  const { assets } = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: most > 1,
    selectionLimit: most,
    exif: false,
  });
  const chosen: Chosen[] = [];
  for (const { uri, width, height } of assets ?? []) {
    // Written again, which also leaves out where it was taken.
    const drawn = await ImageManipulator.manipulate(uri)
      .resize(fitPicture(width, height))
      .renderAsync();
    const { base64 } = await drawn.saveAsync({
      base64: true,
      compress: 0.82,
      format: SaveFormat.JPEG,
    });
    if (base64) chosen.push({ data: base64 });
  }
  return chosen;
}
/** Pictures come in by being pasted or dropped in a browser only. */
export const picturesFrom = async (_files: readonly Blob[]): Promise<Chosen[]> => [];
