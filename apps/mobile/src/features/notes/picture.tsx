import type { NoteBlock } from "@personal-os/domain";
import { Image } from "expo-image";
import { useState } from "react";
import { Platform, Text, TextInput, View } from "react-native";
import { useTheme } from "../../theme";
import { pictureAddress, usePicture } from "./pictures";

type ImageBlock = Extract<NoteBlock, { type: "image" }>;
/** A tall picture leaves room for the words around it. */
const tallest = 620;

/** One picture, filling the place it was given. */
export function Picture({ file, label }: { file: string; label: string }) {
  const t = useTheme();
  const { data, isError } = usePicture(file);
  if (data)
    return (
      <Image
        source={{ uri: pictureAddress(data) }}
        accessibilityLabel={label}
        contentFit="cover"
        style={{ width: "100%", height: "100%" }}
      />
    );
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: t.surface,
      }}
    >
      {isError && (
        <Text style={{ color: t.secondary, fontSize: 15 }}>This picture can’t be shown.</Text>
      )}
    </View>
  );
}

/** A picture on a page, with its caption under it. */
export function PictureBlock({
  block,
  readOnly,
  captioning,
  onCaption,
  onDone,
}: {
  block: ImageBlock;
  readOnly: boolean;
  /** A caption was asked for. A picture without one says nothing about it. */
  captioning: boolean;
  onCaption: (caption: string) => void;
  onDone: () => void;
}) {
  const t = useTheme();
  /** A caption wiped clean stays open until it is left. */
  const [writing, setWriting] = useState(false);
  const { file, width, height, caption } = block;
  // Never larger than it is, so a small one stays sharp.
  const widest = Math.min(width, (tallest * width) / height);
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 7 }}>
      <View
        style={{
          width: "100%",
          maxWidth: widest,
          aspectRatio: width / height,
          borderRadius: 14,
          borderCurve: "continuous",
          overflow: "hidden",
        }}
      >
        <Picture file={file} label={caption || "Picture"} />
      </View>
      {readOnly
        ? !!caption && (
            <Text style={{ color: t.secondary, fontSize: 14, lineHeight: 20 }}>{caption}</Text>
          )
        : (captioning || !!caption || writing) && (
            <TextInput
              accessibilityLabel="Caption"
              autoFocus={captioning}
              onFocus={() => setWriting(true)}
              onBlur={() => {
                setWriting(false);
                onDone();
              }}
              placeholder="Add a caption"
              placeholderTextColor={t.secondary}
              value={caption}
              maxLength={500}
              onChangeText={onCaption}
              submitBehavior="blurAndSubmit"
              returnKeyType="done"
              style={{
                color: t.secondary,
                fontSize: 14,
                lineHeight: 20,
                padding: 0,
                ...(Platform.OS === "web" && { outlineWidth: 0 }),
              }}
            />
          )}
    </View>
  );
}
