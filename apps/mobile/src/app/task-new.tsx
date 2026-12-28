import { Redirect } from "expo-router";
import { hasPictures } from "../components/picture-chrome";
import { NewTaskSheet } from "../features/tasks/new-task-sheet";
/** The browser and the Mac keep the full editor. */
export default function Page() {
  return hasPictures ? (
    <NewTaskSheet />
  ) : (
    <Redirect href={{ pathname: "/task-editor", params: { kind: "task" } }} />
  );
}
