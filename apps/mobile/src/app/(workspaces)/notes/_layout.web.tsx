import { NotesKeys } from "../../../features/notes/keys";
import { WebLeafLayout } from "../../../navigation/web-workspace-slot";

export default function Layout() {
  return (
    <>
      <WebLeafLayout />
      <NotesKeys />
    </>
  );
}
