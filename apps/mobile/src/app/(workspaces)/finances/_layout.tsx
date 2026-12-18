import { WorkspaceTabs } from "../../../components/workspace-tabs";
import { useFinanceOpenSync } from "../../../features/finances/open-sync";
export default function Layout() {
  useFinanceOpenSync();
  return <WorkspaceTabs workspace="finances" />;
}
