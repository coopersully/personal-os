import { View } from "react-native";
import { Dropdown } from "../../components/dropdown";
import { Picture } from "./picture";

/** The picture across the top of a page. Pressing it changes it. */
export function Cover({
  file,
  tall,
  onChange,
  onRemove,
}: {
  file: string;
  tall: boolean;
  /** Left out where the page can't be changed. */
  onChange: (() => void) | undefined;
  onRemove: () => void;
}) {
  const place = {
    width: "100%",
    height: tall ? 240 : 168,
    borderRadius: 18,
    borderCurve: "continuous",
    overflow: "hidden",
    marginBottom: 12,
  } as const;
  const picture = <Picture file={file} label="Cover" />;
  if (!onChange) return <View style={place}>{picture}</View>;
  return (
    <Dropdown
      label="Cover"
      menuLabel="Cover"
      groups={[
        {
          id: "cover",
          items: [
            { id: "change", label: "Change cover", icon: "fileImage", onPress: onChange },
            {
              id: "remove",
              label: "Remove cover",
              icon: "trash",
              destructive: true,
              onPress: onRemove,
            },
          ],
        },
      ]}
      style={place}
    >
      {picture}
    </Dropdown>
  );
}
