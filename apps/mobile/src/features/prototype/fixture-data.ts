import empty from "./empty-snapshots.json";
import loaded from "./qa-snapshots.json";
import recovery from "./recovery-snapshots.json";

const scenario = new URLSearchParams(globalThis.location?.search).get("fixtureState");
/** Each iframe gets its own copy; selectors never mix personal or remote data. */
const snapshots = structuredClone({
  ...loaded,
  ...(scenario === "empty" ? empty : scenario === "recovery" ? recovery : {}),
}) as typeof loaded;
export default snapshots;
