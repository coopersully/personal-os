import { cloudProviderNames } from "@personal-os/domain";
import { type Href, Redirect, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { PageTitle, RowGroup } from "../tasks/page-parts";
import { ChoiceRow } from "./choice-row";
import { useCloudChange, useCloudStorage } from "./cloud-data";
import { cloudAccountPath, cloudBack } from "./cloud-storage";
import { PageBar, PageButton, PageNote, PhonePage } from "./phone-page";

const home = "/settings/cloud-storage" as Href;
const seen = {
  google: "The total, Drive and the trash. Enough to warn you before Gmail stops getting mail.",
  dropbox: "The total and your plan. Enough to warn you before files stop syncing.",
  icloud: "The total. Enough to warn you before backups and photos stop.",
};

/** What nohmi may see, asked before the provider asks. */
export function CloudReachScreen() {
  const { provider, address, id } = useLocalSearchParams<{
    provider?: string;
    address?: string;
    id?: string;
  }>();
  // iCloud has no sign-in, so there is only an account to change.
  return provider === "google" || provider === "dropbox" || (provider === "icloud" && id) ? (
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
  provider: "google" | "dropbox" | "icloud";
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
          label={
            provider !== "icloud" ? `Continue to ${name}` : change.pending ? "Saving…" : "Save"
          }
          // Until the account is here, what it has now is a guess, and saving a guess could turn names off.
          disabled={change.pending || reach === now || (provider === "icloud" && !account)}
          onPress={() =>
            provider === "icloud"
              ? void change
                  .save((api) => api.updateCloudAccount(id ?? "", { detail: reach }))
                  .then(
                    ({ ok }) =>
                      ok &&
                      (router.canGoBack()
                        ? router.back()
                        : router.replace(cloudAccountPath(id ?? ""))),
                  )
              : change.signIn({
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
          provider === "icloud"
            ? reach === "files"
              ? "One of your Macs reads the names. macOS asks you there, one time, whether that’s okay. Agents get nothing until you turn them on."
              : "nohmi forgets the file names it had, and agents lose access."
            : account && account.agentAccess !== "off"
              ? "Changing this turns agents off for this account until you allow them again."
              : `${name} asks you to sign in and confirm. Agents get nothing until you turn them on.`
        }
      />
    </PhonePage>
  );
}
