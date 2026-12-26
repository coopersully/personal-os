import {
  type CloudAccount,
  type CloudAgentAccess,
  cloudAgentAccessSchema,
  cloudProviderNames,
} from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useTheme } from "../../theme";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { LevelPicker } from "./access-row";
import { useOneCloud } from "./cloud-account";
import { useCloudChange } from "./cloud-data";
import { cloudAccountPath } from "./cloud-storage";
import { PageBar, PageNote, PhonePage } from "./phone-page";

const levels = [
  { value: "off", label: "Off" },
  { value: "read", label: "Read" },
  { value: "change", label: "Change" },
] as const satisfies readonly { value: CloudAgentAccess; label: string }[];
const order = cloudAgentAccessSchema.options;
const reachPath = "/settings/cloud-storage/reach";

export function CloudAccessScreen() {
  const { account, instead, key } = useOneCloud();
  return account ? <Access key={key} account={account} /> : instead;
}

/** The most any agent may do in one account. Each app's own page can only allow less. */
function Access({ account }: { account: CloudAccount }) {
  const t = useTheme();
  const change = useCloudChange();
  const { agentAccess, detail, grantedAccess, id, provider } = account;
  const name = cloudProviderNames[provider];
  const [choice, setChoice] = useState<CloudAgentAccess | null>(null);
  const shown = choice ?? agentAccess;
  const save = async (level: CloudAgentAccess) => {
    if (level === shown) return;
    // More than the last sign-in allowed needs a new one, on the provider's own page.
    if (order.indexOf(level) > order.indexOf(grantedAccess)) {
      if (provider === "icloud") router.push(`${reachPath}?provider=icloud&id=${id}` as Href);
      else if (provider === "dropbox" && level !== "off")
        await change.signIn({ provider, reach: level });
      return;
    }
    setChoice(level);
    await change.save((api) => api.updateCloudAccount(id, { agentAccess: level }));
    setChoice(null);
  };
  const back = { label: name, href: cloudAccountPath(id) as string };
  if (provider === "google")
    return (
      <PhonePage refreshScope={["settings"]}>
        <PageBar title="What agents can do" back={back} />
        <PageTitle title={`Agents can’t use ${name} files yet`} />
        <PageNote text="Google is changing its rules for apps that show files to AI. nohmi keeps your Google files to itself until those are clear." />
      </PhonePage>
    );
  return (
    <PhonePage refreshScope={["settings"]}>
      <PageBar title="What agents can do" back={back} />
      <PageTitle
        title={
          {
            off: `Agents can’t see your ${name} files`,
            read: `Agents can read your ${name} files`,
            change: `Agents can tidy your ${name} files`,
          }[shown]
        }
      />
      <RowGroup>
        <View
          style={{
            minHeight: 61,
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 12,
            paddingHorizontal: 14,
            paddingVertical: 8,
          }}
        >
          <RowTile icon="bolt" color={rowTone.ink} />
          <Text
            maxFontSizeMultiplier={1.8}
            style={{
              flexGrow: 1,
              flexShrink: 1,
              flexBasis: 72,
              color: t.ink,
              fontSize: 16,
              fontWeight: "500",
            }}
          >
            Agents
          </Text>
          <LevelPicker
            label="Agents"
            levels={levels}
            value={shown}
            color={t.ink}
            disabled={change.pending}
            onChange={(level) => void save(level)}
          />
        </View>
      </RowGroup>
      <PageNote
        text={
          grantedAccess === "change"
            ? `This is the most any app can do here. Under Agents you can give one app less.${provider === "icloud" ? " Your Mac makes the changes, so they wait until it’s awake." : ""}`
            : provider === "icloud"
              ? "Choosing more first asks whether nohmi may see file names."
              : `Choosing more opens ${name}, where you sign in once more to allow it.${detail === "totals" ? " nohmi then reads file names too." : ""}`
        }
      />
      <SectionTitle title="They just do it" />
      <RowGroup>
        <PageRow
          leading={<RowTile icon="search" color={rowTone.ink} />}
          title={provider === "icloud" ? "Find files" : "Find and open files"}
          detail="With Read or Change"
        />
        <PageRow
          leading={<RowTile icon="edit" color={rowTone.ink} />}
          title="Move or rename files"
          detail="With Change. You can undo it"
        />
      </RowGroup>
      <SectionTitle title="They ask first" />
      <RowGroup>
        <PageRow
          leading={<RowTile icon="trash" color={rowTone.ink} />}
          title="Put files in the trash"
          detail="With Change. You can undo it for 30 days"
        />
      </RowGroup>
      <PageNote text="Agents can’t delete anything for good or share a file with anyone." />
    </PhonePage>
  );
}
