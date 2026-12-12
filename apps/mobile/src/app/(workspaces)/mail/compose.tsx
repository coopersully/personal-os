import { Redirect } from "expo-router";
import { useContext } from "react";
import { InboxControls } from "../../../features/mail/inbox-controls";

export default function Compose() {
  const controls = useContext(InboxControls);
  return controls ? controls.compose : <Redirect href="/mail" />;
}
