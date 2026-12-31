import { WebLeafLayout } from "../../navigation/web-workspace-slot";

/** The Settings list, or the link back to it, is beside or above every section. */
const framed = ["index", "[section]"];

export default function SettingsLayout() {
  return <WebLeafLayout framed={framed} />;
}
