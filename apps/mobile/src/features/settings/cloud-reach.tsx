import { cloudProviderNames } from "@personal-os/domain";
import { type Href, Redirect, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { PageTitle, RowGroup } from "../tasks/page-parts";
import { ChoiceRow } from "./choice-row";
import { useCloudChange, useCloudStorage } from "./cloud-data";
import { cloudBack } from "./cloud-storage";
import { PageBar, PageButton, PageNote, PhonePage } from "./phone-page";

const home = "/settings/cloud-storage" as Href;
const seen = {
  google: "The total, Drive and the trash. Enough to warn you before Gmail stops getting mail.",
  dropbox: "The total and your plan. Enough to warn you before files stop syncing.",
};

/** What nohmi may see, asked before the provider asks. */
export function CloudReachScreen() {
  const { provider, address, id } = useLocalSearchParams<{
    provider?: string;
    address?: string;
    id?: string;
  }>();
  return provider === "google" || provider === "dropbox" ? (
    <Reach provider={provider} address={address} id={id} />
  ) : (
    <Redirect href={home} />
  );
}

function Reach({
  provider,
  address,
  id,
}: {
  provider: "google" | "dropbox";
  address: string | undefined;
  id: string | undefined;
}) {
  const change = useCloudChange();
  const { data } = useCloudStorage();
  const account = data?.accounts.find((item) => item.id === id);
  const now = account?.detail;
  const [picked, setPicked] = useState<"totals" | "files" | null>(null);
  const reach = picked ?? now ?? "totals";
  const name = cloudProviderNames[provider];
  return (
    <PhonePage
      footer={
        <PageButton
          primary
          label={`Continue to ${name}`}
          disabled={change.pending || reach === now}
          onPress={() =>
            change.signIn({
              provider,
              reach,
              ...(provider === "google" && address ? { address } : {}),
            })
          }
        />
      }
    >
      <PageBar title={name} back={cloudBack} />
      <PageTitle title="How much should nohmi see?" />
      <RowGroup>
        <ChoiceRow
          title="Only how full it is"
          detail={seen[provider]}
          checked={reach === "totals"}
          onPress={() => setPicked("totals")}
        />
        <ChoiceRow
          title="File names and sizes too"
          detail="Adds your biggest files and one search over everything. Not what’s inside them."
          checked={reach === "files"}
          onPress={() => setPicked("files")}
        />
      </RowGroup>
      <PageNote
        text={
          account && account.agentAccess !== "off"
            ? "Changing this turns agents off for this account until you allow them again."
            : `${name} asks you to sign in and confirm. Agents get nothing until you turn them on.`
        }
      />
    </PhonePage>
  );
}
