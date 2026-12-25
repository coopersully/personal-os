import { HeaderRoom } from "../../../components/header-room";
import { WebLeafLayout } from "../../../navigation/web-workspace-slot";

/** Mail's own controls stand between the app bar and its lists, so nothing passes behind the bar. */
export default function MailLayout() {
  return (
    <HeaderRoom value={0}>
      <WebLeafLayout />
    </HeaderRoom>
  );
}
