import { type Computer, type ComputerPlatform, computerPairingMs } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { type Href, router } from "expo-router";
import { useEffect, useState } from "react";
import { EnumChoice } from "../../components/forms/enum-choice";
import { leaveTo } from "../../navigation/leave-to";
import { useAuth } from "../auth/context";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { StepRow } from "./agent-connect";
import { useComputers } from "./computers-data";
import { CopyLine } from "./copy-line";
import { devicesBack } from "./device";
import { devicePath, whatIsRead } from "./devices";
import { LoadState, PageBar, PageButton, PageNote, PhonePage } from "./phone-page";

const platforms = [
  { value: "macos", label: "Mac" },
  { value: "windows", label: "Windows" },
] as const satisfies readonly { value: ComputerPlatform; label: string }[];

const where: Record<ComputerPlatform, string> = {
  macos: "On that Mac, open Terminal and paste this",
  windows: "On that PC, open Terminal as an administrator and paste this",
};

export function DeviceAddScreen() {
  const { state, session } = useAuth();
  return state.user ? <Add key={`${state.user.id}:${session.epoch()}`} /> : null;
}

/** One line to run on the new computer. The page watches for it and then says so by itself. */
function Add() {
  const { state, session } = useAuth();
  const [platform, setPlatform] = useState<ComputerPlatform>("macos");
  const [opened] = useState(() => Date.now());
  const pairing = useQuery({
    queryKey: ["settings", state.user?.id, session.epoch(), "computer-pairing", opened],
    queryFn: () => session.api().startComputerPairing(),
    // Asking again makes a new line, so only an expired one is replaced.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const { data, refetch } = pairing;
  useEffect(() => {
    if (!data) return;
    const left = Math.max(1_000, Date.parse(data.expiresAt) - Date.now());
    const timer = setTimeout(() => void refetch(), left);
    return () => clearTimeout(timer);
  }, [data, refetch]);
  const list = useComputers({ often: true });
  // Also true for a computer that was here before and is set up again. Both times are the server's.
  const [made, setMade] = useState<number | null>(null);
  if (data && made === null) setMade(Date.parse(data.expiresAt) - computerPairingMs);
  const joined =
    made !== null &&
    list.data?.lately.find(({ kind, at }) => kind === "added" && Date.parse(at) >= made);
  const arrived = joined && list.data?.computers.find(({ id }) => id === joined.computerId);
  if (arrived) return <Arrived computer={arrived} />;
  return (
    <PhonePage>
      <PageBar title="Add a computer" back={devicesBack} />
      <PageTitle title="Paste one line on it" />
      <RowGroup>
        <EnumChoice
          pair
          label="Computer"
          icon="monitor"
          value={platform}
          options={platforms}
          onChange={(value) => setPlatform(value as ComputerPlatform)}
        />
      </RowGroup>
      {data && !pairing.isError ? (
        <>
          <RowGroup>
            <StepRow number={1} text={where[platform]}>
              <CopyLine label="setup line" text={data.commands[platform]} />
            </StepRow>
          </RowGroup>
          <PageNote text="The line works once. Keep this page open: it moves on by itself once the computer is in." />
        </>
      ) : (
        <LoadState query={pairing} label="Making a setup line" />
      )}
      <SectionTitle title="What nohmi reads" />
      <PageNote text={whatIsRead} />
      <PageNote text="It only calls out to nohmi, so nothing on the computer opens to the internet." />
    </PhonePage>
  );
}

function Arrived({ computer }: { computer: Computer }) {
  return (
    <PhonePage
      footer={
        <>
          <PageButton
            label="Add another"
            onPress={() => router.replace(`/settings/devices/add?again=${computer.id}` as Href)}
          />
          <PageButton primary label="Done" onPress={() => leaveTo("/settings/devices" as Href)} />
        </>
      }
    >
      <PageBar title="Added" back={devicesBack} />
      <PageTitle title={`${computer.name} is in`} />
      <RowGroup>
        <PageRow
          title="See how it’s doing"
          detail={computer.on ? "Its first numbers are here" : "Waiting for its first numbers"}
          onPress={() => router.replace(devicePath(computer.id))}
        />
      </RowGroup>
      <PageNote text="No app can reach it until you allow one under Who can use it." />
    </PhonePage>
  );
}
