import { byteWords, type Computer, theComputer } from "@personal-os/domain";
import { router } from "expo-router";
import { shortDate } from "../../components/when";
import { PageRow, PageTitle, RowGroup } from "../tasks/page-parts";
import { openAction, useComputerChange } from "./computers-data";
import { useOneComputer } from "./device";
import { devicePath } from "./devices";
import { PageBar, PageButton, PageNote, PhonePage } from "./phone-page";

/** The exact files a cleanup would delete, before anyone says yes. */
export function DeviceFilesScreen() {
  const { computer, instead, key } = useOneComputer();
  return computer ? <Files key={key} computer={computer} /> : instead;
}

function Files({ computer }: { computer: Computer }) {
  const change = useComputerChange();
  const { cleanup, name, on } = computer;
  const leave = () =>
    router.canGoBack() ? router.back() : router.replace(devicePath(computer.id));
  const back = { label: name, href: devicePath(computer.id) as string };
  const clearing = !!openAction(computer, "clear");
  if (!cleanup)
    return (
      <PhonePage>
        <PageBar title="Files" back={back} />
        <PageTitle title={clearing ? "Clearing them now" : "Nothing to clear"} />
        <PageNote text={`nohmi looks for old files on ${theComputer(name)} every hour.`} />
      </PhonePage>
    );
  const more = cleanup.count - cleanup.files.length;
  return (
    <PhonePage
      refreshScope={["settings"]}
      footer={
        <>
          <PageButton label="Keep them" onPress={leave} />
          <PageButton
            primary
            label={clearing ? "Clearing…" : `Clear ${byteWords(cleanup.bytes)}`}
            disabled={clearing || !on || change.pending}
            onPress={() =>
              void change
                .run(async (api) => {
                  await api.runComputerAction(computer.id, {
                    kind: "clear",
                    digest: cleanup.digest,
                  });
                  await change.reread();
                })
                .then(({ ok }) => ok && leave())
            }
          />
        </>
      }
    >
      <PageBar title="Files" back={back} />
      <PageTitle title={`${byteWords(cleanup.bytes)} of ${cleanup.label}`} />
      <PageNote
        text={[
          cleanup.keeps,
          "These files can’t be brought back.",
          !on && `${name} is off, so nothing can be cleared now.`,
        ]
          .filter(Boolean)
          .join(" ")}
      />
      <RowGroup>
        {cleanup.files.map((file) => (
          <PageRow
            key={file.name}
            title={file.name}
            detail={shortDate(file.changedAt)}
            value={byteWords(file.bytes)}
          />
        ))}
      </RowGroup>
      {more > 0 && <PageNote text={`And ${more} smaller ${more === 1 ? "file" : "files"}.`} />}
    </PhonePage>
  );
}
