import type { CloudStorage } from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { leaveTo } from "../../navigation/leave-to";
import { useAuth } from "../auth/context";
import { PageRow, PageTitle, RowGroup } from "../tasks/page-parts";
import { MarkTile } from "./app-tile";
import { useCloudChange, useCloudStorage } from "./cloud-data";
import { cloudBack, whatCloudReads } from "./cloud-storage";
import { useComputers } from "./computers-data";
import { LoadState, PageBar, PageNote, PhonePage } from "./phone-page";

const home = "/settings/cloud-storage";

export function CloudAddScreen() {
  const { state, session } = useAuth();
  return state.user ? <Add key={`${state.user.id}:${session.epoch()}`} /> : null;
}

function Add() {
  const query = useCloudStorage();
  return (
    <PhonePage refreshScope={["settings"]}>
      <PageBar title="Add storage" back={cloudBack} />
      <PageTitle title="Where do you keep files?" />
      {query.data ? (
        <Places storage={query.data} />
      ) : (
        <LoadState query={query} label="Loading storage" />
      )}
      <PageNote text={whatCloudReads} />
    </PhonePage>
  );
}

function Places({ storage }: { storage: CloudStorage }) {
  const change = useCloudChange();
  const computers = useComputers();
  const hasMac = !!computers.data?.computers.some(({ platform }) => platform === "macos");
  const { accounts, available, googleAddresses } = storage;
  const connect = (provider: "google" | "dropbox", address?: string) => () =>
    router.push(
      `${home}/reach?provider=${provider}${address ? `&address=${encodeURIComponent(address)}` : ""}` as Href,
    );
  const icloud =
    available.includes("icloud") && !accounts.some(({ provider }) => provider === "icloud");
  const again = (provider: CloudStorage["accounts"][number]["provider"]) =>
    accounts.some((account) => account.provider === provider);
  return (
    <>
      <RowGroup>
        {available.includes("google") &&
          googleAddresses.map((address) => (
            <PageRow
              key={address}
              leading={<MarkTile brand="google" size={36} />}
              title={address}
              detail="Already in nohmi. One more yes at Google"
              onPress={connect("google", address)}
            />
          ))}
        {available.includes("google") && (
          <PageRow
            leading={<MarkTile brand="google" size={36} />}
            title={googleAddresses.length || again("google") ? "Another Google account" : "Google"}
            detail="Drive, Gmail and Photos share one plan"
            onPress={connect("google")}
          />
        )}
        {icloud && (
          <PageRow
            leading={<MarkTile brand="icloud" size={36} />}
            title="iCloud"
            detail={
              hasMac
                ? "Your Mac reads it. Nothing to sign in to"
                : "Needs one of your Macs. Add it under Devices first"
            }
            disabled={change.pending || !computers.data}
            onPress={() =>
              hasMac
                ? void change
                    .save((api) => api.addICloud())
                    .then(({ ok }) => ok && leaveTo(home as Href))
                : router.push("/settings/devices/add" as Href)
            }
          />
        )}
        {available.includes("dropbox") && (
          <PageRow
            leading={<MarkTile brand="dropbox" size={36} />}
            title={again("dropbox") ? "Another Dropbox account" : "Dropbox"}
            detail="Sign in once"
            onPress={connect("dropbox")}
          />
        )}
      </RowGroup>
    </>
  );
}
