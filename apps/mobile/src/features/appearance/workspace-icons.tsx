import { Stack } from "expo-router";
import { Image, Linking, Text, View } from "react-native";
import calendar from "../../../assets/app-icons/Calendar.png";
import finances from "../../../assets/app-icons/Finances.png";
import mail from "../../../assets/app-icons/Mail.png";
import today from "../../../assets/app-icons/Sunrise.png";
import tasks from "../../../assets/app-icons/Tasks.png";
import { actionToast } from "../../components/action-toast";
import { publicDocumentUrl } from "../../lib/public-documents";
import { useTheme, withAlpha } from "../../theme";
import { PageNote, PhonePage } from "../settings/phone-page";
import { PageRow, RowGroup, SectionTitle } from "../tasks/page-parts";

/** The pages are apps/web/src/features/public-site/home-screen.ts; the ids are their addresses. */
const workspaces = [
  { id: "today", label: "Today", picture: today },
  { id: "mail", label: "Mail", picture: mail },
  { id: "tasks", label: "Tasks", picture: tasks },
  { id: "calendar", label: "Calendar", picture: calendar },
  { id: "finances", label: "Finances", picture: finances },
] as const;

const steps = [
  {
    title: "Tap Share",
    detail: "If you don’t see it, tap the menu button beside the address first.",
  },
  { title: "Tap Add to Home Screen", detail: "It may be under View More." },
  { title: "Tap Add", detail: "Then come back here for the next one." },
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
  const add = (id: string) =>
    void Linking.openURL(`${publicDocumentUrl(`open/${id}`)}?add`).catch(() =>
      actionToast("Couldn’t open the browser").error("Open nohmi.xyz/home-screen in Safari."),
    );
  return (
    <PhonePage>
      <Stack.Screen options={{ title: "Workspace icons" }} />
      <PageNote text="Put a workspace beside your other apps. Its icon opens nohmi right there." />
      <SectionTitle title="Pick a workspace" />
      <RowGroup>
        {workspaces.map(({ id, label, picture }) => (
          <PageRow
            key={id}
            leading={
              <Image
                accessible={false}
                source={picture}
                style={{ width: 40, height: 40, borderRadius: 9 }}
              />
            }
            title={label}
            accessibilityHint="Opens the page to add in your browser"
            onPress={() => add(id)}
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
      <PageNote text="The first time you tap a new icon, your iPhone may ask to open nohmi. Tap Open. To remove an icon, press and hold it." />
    </PhonePage>
  );
}
