import type { CloudFile } from "@personal-os/domain";
import { cloudName, cloudProviderNames, formatStorage } from "@personal-os/domain";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { SearchField } from "../../components/forms/form-rows";
import { shortDate } from "../../components/when";
import { useShownInterval } from "../../navigation/shown";
import { useAuth } from "../auth/context";
import { chipWrap, PageChip, PageRow, PageTitle, RowGroup } from "../tasks/page-parts";
import { MarkTile } from "./app-tile";
import { useCloudStorage } from "./cloud-data";
import { cloudBack } from "./cloud-storage";
import { useSettingsAction } from "./data";
import { openOutside } from "./open-outside";
import { LoadState, PageBar, PageButton, PageNote, PhonePage } from "./phone-page";

const pageSize = 50;
const typingMs = 250;
/** How often to look again while nohmi is still reading file names. */
export const namesMs = 8_000;
const sorts = [
  { value: "best", label: "Newest" },
  { value: "largest", label: "Biggest" },
  { value: "oldest", label: "Oldest" },
] as const;
type Sort = (typeof sorts)[number]["value"];

/** One file. Tapping it opens it at its provider. */
export function CloudFileRow({ file, mark = false }: { file: CloudFile; mark?: boolean }) {
  const action = useSettingsAction();
  return (
    <PageRow
      leading={mark && <MarkTile brand={file.provider} size={36} />}
      title={file.name}
      detail={[file.folder, shortDate(file.modifiedAt)].filter(Boolean).join(", ")}
      value={formatStorage(file.size)}
      accessibilityHint={`Opens it in ${cloudProviderNames[file.provider]}`}
      disabled={action.pending}
      onPress={() => void action.run(() => openOutside(file.url))}
    />
  );
}

export function CloudFilesScreen() {
  const { state, session } = useAuth();
  const { account, sort } = useLocalSearchParams<{ account?: string; sort?: string }>();
  return state.user ? (
    <Files
      key={`${state.user.id}:${session.epoch()}:${account}`}
      accountId={account}
      first={sorts.find(({ value }) => value === sort)?.value ?? "best"}
    />
  ) : null;
}

/** One search over every account nohmi may read file names in. */
function Files({ accountId, first }: { accountId: string | undefined; first: Sort }) {
  const { state, session } = useAuth();
  const storage = useCloudStorage();
  const [text, setText] = useState("");
  const [asked, setAsked] = useState("");
  const [sort, setSort] = useState<Sort>(first);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(text.trim()), typingMs);
    return () => clearTimeout(timer);
  }, [text]);
  const shown = useShownInterval(namesMs);
  const query = useInfiniteQuery({
    queryKey: [
      "settings",
      state.user?.id,
      session.epoch(),
      "cloud-files",
      accountId ?? null,
      sort,
      asked,
    ],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      session.api().searchCloudFiles({
        q: asked,
        sort,
        offset: pageParam,
        limit: pageSize,
        ...(accountId ? { accountId } : {}),
      }),
    getNextPageParam: (last, pages) => (last.more ? pages.length * pageSize : undefined),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state: { data } }) => !!data?.pages[0]?.reading.length && shown,
    retry: false,
    meta: { scopedReadFeedback: true },
  });
  const files = query.data?.pages.flatMap((page) => page.files) ?? [];
  const reading = query.data?.pages[0]?.reading.length ?? 0;
  const accounts = storage.data?.accounts ?? [];
  const one = accounts.find(({ id }) => id === accountId);
  const place = one ? cloudName(one, accounts) : null;
  return (
    <PhonePage refreshScope={["settings"]}>
      <PageBar title={place ? `Files in ${place}` : "Find a file"} back={cloudBack} />
      <PageTitle title={place ? `Files in ${place}` : "Find a file"} />
      <SearchField
        accessibilityLabel="File name"
        placeholder="File name"
        value={text}
        onChangeText={setText}
        autoFocus={!place}
        style={{ marginBottom: 0 }}
      />
      <View style={chipWrap}>
        {sorts.map(({ value, label }) => (
          <PageChip key={value} label={label} on={sort === value} onPress={() => setSort(value)} />
        ))}
      </View>
      {!query.data ? (
        <LoadState query={query} label="Loading files" />
      ) : files.length ? (
        <RowGroup>
          {files.map((file) => (
            <CloudFileRow key={`${file.accountId}:${file.id}`} file={file} mark={!place} />
          ))}
        </RowGroup>
      ) : query.isPlaceholderData ? null : (
        <PageNote text={asked ? `No file is called “${asked}”.` : "No files yet."} />
      )}
      {query.hasNextPage && (
        <View style={{ alignItems: "flex-end" }}>
          <PageButton
            label={query.isFetchingNextPage ? "Loading…" : "Show more"}
            disabled={query.isFetchingNextPage}
            onPress={() => void query.fetchNextPage()}
          />
        </View>
      )}
      {reading > 0 && (
        <PageNote text="nohmi is still reading file names, so something can be missing." />
      )}
    </PhonePage>
  );
}
