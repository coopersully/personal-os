import { Platform } from "react-native";

type ScreenRoute = { route: { params?: object | undefined } };
type Params = Record<string, unknown>;

/**
 * Options for an iPhone page that draws its own title and way out, decided from the address before
 * the page mounts. Hiding the bar from inside a sheet mounts the sheet again, and the first copy
 * takes its options with it as it goes, so the bar came back with a gap under it.
 */
const ownHeader =
  <Options extends object>(owns: (params: Params) => boolean) =>
  (options: Options) =>
  ({ route }: ScreenRoute) => ({
    ...options,
    ...(Platform.OS !== "web" && owns((route.params ?? {}) as Params) && { headerShown: false }),
  });

/** A record's form: a new one has its own header, a saved one the bar's. */
export const newRecordOptions = ownHeader((params) => !params.id);
/** Making or changing the budget, its buckets, and a new bucket. */
export const budgetPlanOptions = ownHeader(
  ({ view, id }) => view === "edit" || view === "buckets" || (view === "bucket" && !id),
);
/** Reviewing a proposed budget. The other finance references keep the bar. */
export const financeReferenceOptions = ownHeader(
  ({ kind, id, versionId }) => kind === "budget_plan" && !!id && !!versionId,
);
export const cashflowOptions = ownHeader(({ view }) => view === "add-bill");
/** A project opens as a picture; its tasks can still be arranged in a plain list. */
export const taskBrowserOptions = ownHeader(
  ({ projectId, arrange }) => !!projectId && arrange !== "1",
);
export const pictureOptions = ownHeader(() => true);

/**
 * For a pushed page whose cards or rows are swiped sideways. Since iOS 26 a swipe back can start
 * anywhere on a page, and it would take the swipe to the right from them. Here it starts at the edge.
 */
export const sideSwipes = { fullScreenGestureEnabled: false } as const;
