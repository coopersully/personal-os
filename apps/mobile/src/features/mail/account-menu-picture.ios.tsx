import { Label, Image as MenuImage } from "@expo/ui/swift-ui";
import { clipShape, frame, resizable } from "@expo/ui/swift-ui/modifiers";
import { useQuery } from "@tanstack/react-query";
import { Asset } from "expo-asset";
import { Image } from "expo-image";
import { icons } from "../../components/icons";

export function AccountMenuLabel({ name, url }: { name: string; url?: string | null }) {
  const { data: path } = useQuery({
    queryKey: ["mail-menu-photo", url ?? null],
    staleTime: Infinity,
    retry: false,
    meta: { scopedReadFeedback: true },
    queryFn: async () => {
      if (url?.startsWith("https://")) {
        try {
          if (await Image.prefetch(url, "disk")) {
            const path = await Image.getCachePathAsync(url);
            if (path) return path.startsWith("file:") ? path : `file://${path}`;
          }
        } catch {
          /* A missing profile photo uses the local account glyph. */
        }
      }
      return (await Asset.fromModule(icons.profile).downloadAsync()).localUri;
    },
  });
  return (
    <Label
      title={name}
      icon={
        path ? (
          <MenuImage
            uiImage={path}
            modifiers={[resizable(), frame({ width: 24, height: 24 }), clipShape("circle")]}
          />
        ) : undefined
      }
    />
  );
}
