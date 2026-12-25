import {
  CLOUD_UNDO_DAYS,
  type CloudChange,
  cloudChangeTitle,
  cloudProviderNames,
  formatStorage,
} from "@personal-os/domain";
import { type Href, Redirect, useLocalSearchParams } from "expo-router";
import { leaveTo } from "../../navigation/leave-to";
import { useAuth } from "../auth/context";
import { PageRow, PageTitle, RowGroup } from "../tasks/page-parts";
import { useCloudChange, useCloudStorage } from "./cloud-data";
import { folderOf } from "./cloud-look";
import { cloudBack } from "./cloud-storage";
import { LoadState, PageBar, PageButton, PageNote, PhonePage } from "./phone-page";

const home = "/settings/cloud-storage" as Href;

/** Every file one request touches: before the person says yes, and afterwards with Undo. */
export function CloudChangeScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { state } = useAuth();
  const query = useCloudStorage();
  if (!state.user) return null;
  if (!query.data)
    return (
      <PhonePage refreshScope={["settings"]}>
        <PageBar title="Files" back={cloudBack} />
        <LoadState query={query} label="Loading files" />
      </PhonePage>
    );
  const item = query.data.changes.find((change) => change.id === id);
  return item ? <Change key={item.id} item={item} /> : <Redirect href={home} />;
}

/** A move says both folders. A new name in the same folder says the name. */
const moved = (from: string, to: string) =>
  folderOf(from) === folderOf(to)
    ? `Now ${to.slice(to.lastIndexOf("/") + 1)}`
    : `${folderOf(from)} to ${folderOf(to)}`;

function Change({ item }: { item: CloudChange }) {
  const change = useCloudChange();
  const { askedBy, bytes, files, id, provider, reason, status } = item;
  const asked = status === "asked";
  const count = files.length === 1 ? "this file" : `${files.length} files`;
  const answer = (yes: boolean) =>
    void change.save((api) => api.answerCloudChange(id, yes)).then(({ ok }) => ok && leaveTo(home));
  return (
    <PhonePage
      refreshScope={["settings"]}
      footer={
        asked ? (
          <>
            <PageButton label="Keep" disabled={change.pending} onPress={() => answer(false)} />
            <PageButton
              primary
              label="Put in the trash"
              disabled={change.pending}
              onPress={() => answer(true)}
            />
          </>
        ) : item.canUndo ? (
          <PageButton
            primary
            label="Undo"
            disabled={change.pending}
            onPress={() => change.undo(id)}
          />
        ) : null
      }
    >
      <PageBar title="Files" back={cloudBack} />
      <PageTitle title={asked ? `Put ${count} in the trash?` : cloudChangeTitle(item)} />
      <PageNote
        text={[
          `${askedBy ?? "You"}: “${reason}”`,
          asked &&
            `It frees ${formatStorage(bytes)} in ${cloudProviderNames[provider]}. You can undo it for ${CLOUD_UNDO_DAYS} days.`,
        ]
          .filter(Boolean)
          .join(" ")}
      />
      <RowGroup>
        {files.map((file) => (
          <PageRow
            key={file.from}
            title={file.name}
            detail={file.problem ?? (file.to ? moved(file.from, file.to) : folderOf(file.from))}
            value={formatStorage(file.size)}
          />
        ))}
      </RowGroup>
    </PhonePage>
  );
}
