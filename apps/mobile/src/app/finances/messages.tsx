import { LegacyMessagesRedirect } from "../../features/manager/legacy-messages";

/** Legacy bookmark (inventory W-15): the manager conversation scoped to finances. */
export default function FinancesMessagesRoute() {
  return <LegacyMessagesRedirect workspace="finances" />;
}
