import {
  type CloudAccount,
  type CloudChange,
  type CloudQuestion,
  type CloudStorage,
  cloudChangeTitle,
  cloudConnectProblemSchema,
  cloudHeadline,
  cloudName,
  cloudProviderNames,
  formatStorage,
} from "@personal-os/domain";
import { type Href, router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { relativeTime } from "../../components/when";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { RoomPicture, ThingPicture } from "../decisions/decision-pictures";
import { DecisionStack } from "../decisions/decision-stack";
import { PageRow, RowButton, RowGroup, SectionTitle } from "../tasks/page-parts";
import { MarkTile } from "./app-tile";
import { CloudSky, cloudPlaces } from "./cloud-art";
import {
  useAnswerCloud,
  useCloudAlert,
  useCloudChange,
  useCloudRefresh,
  useCloudStorage,
} from "./cloud-data";
import {
  changeLine,
  cloudLine,
  cloudPalettes,
  cloudPartName,
  cloudPrice,
  cloudPriceLong,
  cloudRoomLine,
  cloudShare,
  cloudTone,
  wholeDate,
} from "./cloud-look";
import { useComputerDay } from "./computers-data";
import { DeskColumns, DeskPage } from "./desk-page";
import { LoadState, PageBar, PageButton, PageNote } from "./phone-page";

const base = "/settings/cloud-storage";
export const cloudBack = { label: "Cloud storage", href: base };
const open = (path: string) => () => router.push(path as Href);
export const cloudAccountPath = (id: string) => `${base}/account?id=${id}` as Href;
export const cloudChangePath = (id: string) => `${base}/change?id=${id}` as Href;
/** What nohmi reads at first. Setup and an empty page both say it. */
export const whatCloudReads =
  "nohmi starts with one thing: how full each account is. It sees file names only if you say so.";

const addAction: RowAction = {
  id: "add",
  label: "Add storage",
  icon: "add",
  onPress: open(`${base}/add`),
};
const searchAction: RowAction = {
  id: "search",
  label: "Find a file",
  icon: "search",
  onPress: open(`${base}/files`),
};
export const hasFileNames = (accounts: readonly CloudAccount[]) =>
  accounts.some(({ detail }) => detail === "files");

const problems = {
  cancelled: null,
  expired: "That sign-in took too long. Try again.",
  permission: "nohmi didn’t get the permission it needs. Try again and leave every box ticked.",
  failed: "The sign-in didn’t finish. Try again.",
};
/** Says once why a sign-in elsewhere came back empty. A finished one shows as its account. */
function useSignInResult() {
  const { problem } = useLocalSearchParams<{ problem?: string }>();
  useEffect(() => {
    if (!problem) return;
    const known = cloudConnectProblemSchema.safeParse(problem);
    const message = known.success ? problems[known.data] : problems.failed;
    if (message) actionToast(message).error();
    router.setParams({ problem: undefined });
  }, [problem]);
}

function useCloudHome() {
  const query = useCloudStorage();
  const data = query.data;
  const today = useComputerDay();
  const some = !!data?.accounts.length;
  const said = some ? cloudHeadline(data.accounts, today) : null;
  const tones = data?.accounts.map((account) => cloudTone(account, today)) ?? [];
  const tone = tones.includes("tight") ? "tight" : tones.includes("fog") ? "fog" : "okay";
  const refresh = useCloudRefresh();
  useSignInResult();
  useCloudAlert(query);
  return {
    query,
    refresh,
    data,
    today,
    some,
    title:
      (said && wholeDate(said.title)) ??
      (data ? "Add your cloud storage" : query.isError ? "Cloud storage" : "Checking your storage"),
    detail:
      said?.detail ??
      (data ? "See how full iCloud, Google and Dropbox are, in one place." : undefined),
    palette: cloudPalettes[tone],
    menu: [...(data && hasFileNames(data.accounts) ? [searchAction] : []), addAction],
    drawing: data?.accounts
      .map((account) => `${cloudName(account, data.accounts)}, ${cloudRoomLine(account)}`)
      .join(". "),
  };
}

/** Settings, Cloud storage: every account the person keeps files in, and how full each one is. */
export function CloudStorageScreen() {
  const { state, session } = useAuth();
  if (!state.user) return null;
  const key = `${state.user.id}:${session.epoch()}`;
  return hasPictures ? <Phone key={key} /> : <Desk key={key} />;
}

const sky = { base: 132, height: 222 };

function Phone() {
  const home = useCloudHome();
  const { data, some, today } = home;
  return (
    <View style={{ flex: 1 }}>
      <PageBar title="Cloud storage" menu={home.menu} />
      <PictureScreen
        tabBar={false}
        onRefresh={home.refresh}
        picture={{
          palette: home.palette,
          title: home.title,
          waiting: !data && !home.query.isError,
          detail: home.detail,
          art: some && data && (
            <CloudSky
              accounts={data.accounts}
              today={today}
              width={390}
              base={sky.base}
              largest={1.4}
            />
          ),
          artHeight: some ? sky.height : 40,
          artLabel: home.drawing || undefined,
        }}
      >
        {!data ? (
          <LoadState query={home.query} label="Loading storage" />
        ) : some ? (
          <>
            <CloudQuestions questions={data.questions} accounts={data.accounts} />
            <RowGroup>
              {data.accounts.map((account) => (
                <PageRow
                  key={account.id}
                  leading={<MarkTile brand={account.provider} size={36} />}
                  title={cloudName(account, data.accounts)}
                  detail={cloudLine(account, today)}
                  value={account.cost ? cloudPrice(account.cost) : undefined}
                  accessibilityValue={account.cost ? cloudPriceLong(account.cost) : undefined}
                  onPress={() => router.push(cloudAccountPath(account.id))}
                />
              ))}
            </RowGroup>
            <FindRow data={data} />
            <Lately changes={data.changes} />
          </>
        ) : (
          <Empty />
        )}
      </PictureScreen>
    </View>
  );
}

function FindRow({ data }: { data: CloudStorage }) {
  if (!hasFileNames(data.accounts)) return null;
  return (
    <RowGroup>
      <PageRow
        leading={<RowTile icon="search" color={rowTone.ink} />}
        title={searchAction.label}
        onPress={searchAction.onPress}
      />
    </RowGroup>
  );
}

function Empty() {
  return (
    <>
      <PageNote text={whatCloudReads} />
      <View style={{ alignItems: "flex-end" }}>
        <PageButton primary label={addAction.label} onPress={addAction.onPress} />
      </View>
    </>
  );
}

/** What nohmi or an agent asks about storage, on the same card every other decision uses. */
export function CloudQuestions({
  questions,
  accounts,
}: {
  questions: readonly CloudQuestion[];
  accounts?: readonly CloudAccount[];
}) {
  const answer = useAnswerCloud();
  return (
    <DecisionStack
      decisions={questions.map((question) => cloudCard(question, accounts))}
      decide={(card, side) => answer(card.asked, side)}
    />
  );
}

/** A question about storage as a card. Today shows the same one. */
export const cloudCard = (question: CloudQuestion, accounts: readonly CloudAccount[] = []) => {
  const { batchId, provider } = question;
  const name = cloudProviderNames[provider];
  const account = accounts.find(({ id }) => id === question.accountId);
  return {
    key: `cloud:${batchId ?? `${question.accountId}:${question.kind}`}`,
    workspace: "tasks" as const,
    from: { label: name, icon: "cloud" as const },
    question: question.title,
    reason: question.reason,
    picture:
      account?.usedBytes && account.totalBytes ? (
        <RoomPicture title={name} used={cloudShare(account)} sub={cloudRoomLine(account) ?? ""} />
      ) : (
        <ThingPicture icon="cloud" title={name} />
      ),
    yesLabel: question.yesLabel,
    noLabel: question.noLabel,
    ...(batchId && {
      more: "See the files",
      onMore: () => router.push(cloudChangePath(batchId)),
    }),
    asked: question,
  };
};

/** What happened to files through nohmi. A choice still waiting is on its card instead. */
export function Lately({ changes }: { changes: readonly CloudChange[] }) {
  const change = useCloudChange();
  const past = changes.filter(({ status }) => status !== "asked" && status !== "declined");
  if (!past.length) return null;
  return (
    <>
      <SectionTitle title="Lately" />
      <RowGroup>
        {past.slice(0, 5).map((item) => (
          <PageRow
            key={item.id}
            leading={
              <RowTile
                icon={item.files.every(({ to }) => to === null) ? "trash" : "reply"}
                color={rowTone.gray}
              />
            }
            title={cloudChangeTitle(item)}
            detail={`${changeLine(item)}. ${relativeTime(item.createdAt)}`}
            onPress={() => router.push(cloudChangePath(item.id))}
            trailing={
              item.canUndo && (
                <RowButton
                  label="Undo"
                  accessibilityLabel={`Undo: ${cloudChangeTitle(item)}`}
                  disabled={change.pending}
                  onPress={() => change.undo(item.id)}
                />
              )
            }
          />
        ))}
      </RowGroup>
    </>
  );
}

/** The same page beside the sidebar: the clouds across the window, then a column for each one. */
function Desk() {
  const home = useCloudHome();
  const { data, some, today } = home;
  return (
    <DeskPage
      onRefresh={home.refresh}
      palette={home.palette}
      title={home.title}
      detail={home.detail}
      actions={data ? home.menu : []}
      drawing={
        some && data
          ? (width) => {
              const { scale } = cloudPlaces(data.accounts.length, width, 1.8);
              const rest = Math.round(66 * scale) + 20;
              return {
                height: rest + 54,
                label: home.drawing,
                children: (
                  <CloudSky
                    accounts={data.accounts}
                    today={today}
                    width={width}
                    base={rest}
                    largest={1.8}
                  />
                ),
              };
            }
          : null
      }
    >
      {(width) =>
        !data ? (
          <LoadState query={home.query} label="Loading storage" />
        ) : some ? (
          <>
            {data.questions.length > 0 && (
              <View style={{ maxWidth: 560, width: "100%" }}>
                <CloudQuestions questions={data.questions} accounts={data.accounts} />
              </View>
            )}
            <DeskColumns width={width}>
              {data.accounts.map((account) => (
                <AccountColumn
                  key={account.id}
                  account={account}
                  name={cloudName(account, data.accounts)}
                  today={today}
                />
              ))}
            </DeskColumns>
            <View style={{ maxWidth: 680, width: "100%", gap: 12 }}>
              <Lately changes={data.changes} />
            </View>
          </>
        ) : (
          <PageNote text={whatCloudReads} />
        )
      }
    </DeskPage>
  );
}

const partIcon = { drive: "inbox", other: "fileImage", trash: "trash" } as const;
function AccountColumn({
  account,
  name,
  today,
}: {
  account: CloudAccount;
  name: string;
  today: string;
}) {
  return (
    <>
      <SectionTitle title={name} />
      <RowGroup>
        {account.parts.map((part) => (
          <PageRow
            key={part.kind}
            leading={<RowTile icon={partIcon[part.kind]} color={rowTone.ink} />}
            title={cloudPartName(account, part, account.parts.length === 1)}
            value={formatStorage(part.bytes)}
          />
        ))}
        {account.cost && (
          <PageRow
            leading={<RowTile icon="categoryDollar" color={rowTone.ink} />}
            title="Costs"
            value={cloudPriceLong(account.cost)}
          />
        )}
        <PageRow
          title="Open"
          detail={cloudLine(account, today)}
          onPress={() => router.push(cloudAccountPath(account.id))}
        />
      </RowGroup>
    </>
  );
}
