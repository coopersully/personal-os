import { Stack } from "expo-router";
import { useState } from "react";
import { Image, Linking, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { EnumChoice } from "../../components/forms/enum-choice";
import { publicDocumentUrl } from "../../lib/public-documents";
import { useTheme, withAlpha } from "../../theme";
import { PageNote, PhonePage } from "../settings/phone-page";
import { PageRow, RowGroup, SectionTitle } from "../tasks/page-parts";
import { appIcons } from "./app-icons";

const workspaces = ["Today", "Mail", "Tasks", "Calendar", "Finances", "Notes"];

/** Each set's ending, in its icons' names and in its pages' addresses (home-screen.ts in apps/web). */
const sets = {
  solid: { label: "Solid", icon: "", page: "" },
  sun: { label: "Sun", icon: "Sun", page: "-sun" },
};
type IconSet = keyof typeof sets;

const steps = [
  {
    title: "Tap Share",
    detail: "If you don’t see it, tap the menu button beside the address first.",
  },
  { title: "Tap Add to Home Screen", detail: "It may be under View More." },
  {
    title: "Leave Open as Web App on, then tap Add",
    detail: "Then come back here for the next one.",
  },
];

function StepNumber({ value }: { value: number }) {
  const t = useTheme();
  return (
    <View
      style={{
        width: 30,
        height: 30,
        borderRadius: 15,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: withAlpha(t.ink, 0.08),
      }}
    >
      <Text
        allowFontScaling={false}
        style={{ color: t.ink, fontSize: 15, fontWeight: "600", fontVariant: ["tabular-nums"] }}
      >
        {value}
      </Text>
    </View>
  );
}

/**
 * Puts a workspace on the Home Screen as an icon of its own. iOS lets only the browser add one, so
 * each row opens that workspace's page there and the steps say what to tap.
 */
export function WorkspaceIconsScreen() {
  const [set, setSet] = useState<IconSet>("solid");
  const add = (page: string) =>
    void Linking.openURL(`${publicDocumentUrl(`open/${page}`)}?add`).catch(() =>
      actionToast("Couldn’t open the browser").error("Open nohmi.xyz/home-screen in Safari."),
    );
  return (
    <PhonePage>
      <Stack.Screen options={{ title: "Workspace icons" }} />
      <PageNote text="Put a workspace beside your other apps. Its icon opens nohmi right there." />
      <SectionTitle title="Pick a workspace" />
      <RowGroup>
        <EnumChoice
          pair
          label="Style"
          value={set}
          options={Object.entries(sets).map(([value, { label }]) => ({ value, label }))}
          onChange={(value) => setSet(value as IconSet)}
        />
        {workspaces.map((label) => (
          <PageRow
            key={label}
            leading={
              <Image
                accessible={false}
                source={appIcons.find(({ id }) => id === `${label}${sets[set].icon}`)?.picture}
                style={{ width: 40, height: 40, borderRadius: 9 }}
              />
            }
            title={label}
            accessibilityHint="Opens the page to add in your browser"
            onPress={() => add(`${label.toLowerCase()}${sets[set].page}`)}
          />
        ))}
      </RowGroup>
      <SectionTitle title="Then, in Safari" />
      <RowGroup>
        {steps.map(({ title, detail }, index) => (
          <PageRow
            key={title}
            leading={<StepNumber value={index + 1} />}
            title={title}
            detail={detail}
          />
        ))}
      </RowGroup>
      <PageNote text="With Open as Web App off, Safari asks each time before it opens nohmi. To remove an icon, press and hold it." />
    </PhonePage>
  );
}
