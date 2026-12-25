import { useEffect, useRef, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { spacing, useTheme } from "../../theme";
import { SectionTitle } from "../tasks/page-parts";
import { appIcons, canChangeAppIcon, currentAppIcon, setAppIcon } from "./app-icons";

const pictureSize = 60;

/** Every nohmi icon, with a ring around the one on the Home Screen. A tap changes it at once. */
export function AppIconPicker() {
  const t = useTheme();
  const [chosen, setChosen] = useState<string | null>(null);
  const changing = useRef(false);
  useEffect(() => {
    if (!canChangeAppIcon) return;
    let live = true;
    // Without an answer no icon is ringed, and every one can still be picked.
    currentAppIcon()
      .then((id) => live && !changing.current && setChosen(id))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!canChangeAppIcon) return null;

  const pick = async (id: string) => {
    if (changing.current || id === chosen) return;
    changing.current = true;
    const before = chosen;
    setChosen(id);
    try {
      // iOS says the icon changed in a message of its own, so nohmi adds none.
      await setAppIcon(id);
    } catch {
      setChosen(before);
      actionToast("Couldn’t change the icon").error("Your icon is the same as before.");
    } finally {
      changing.current = false;
    }
  };

  return (
    <>
      <SectionTitle title="App icon" />
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="App icon"
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          rowGap: spacing.lg,
          paddingVertical: spacing.lg,
          paddingHorizontal: spacing.sm,
          borderRadius: 20,
          borderCurve: "continuous",
          backgroundColor: t.surface,
        }}
      >
        {appIcons.map(({ id, label, picture }) => {
          const checked = id === chosen;
          return (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked }}
              onPress={() => void pick(id)}
              style={({ pressed }) => ({
                width: "25%",
                alignItems: "center",
                gap: 5,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <View
                style={{
                  padding: 3,
                  borderWidth: 2.5,
                  borderRadius: 19,
                  borderCurve: "continuous",
                  borderColor: checked ? t.ink : "transparent",
                }}
              >
                <Image
                  accessible={false}
                  source={picture}
                  style={{ width: pictureSize, height: pictureSize, borderRadius: 14 }}
                />
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
                style={{ color: t.ink, fontSize: 12, fontWeight: checked ? "600" : "400" }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}
