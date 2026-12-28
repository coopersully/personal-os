import { hasPictures } from "../../../components/picture-chrome";
import { ListsPage } from "../../../features/tasks/directory-pages";
import { TasksHub } from "../../../features/tasks/hub";
export default function Page() {
  return hasPictures ? <ListsPage /> : <TasksHub mode="lists" />;
}
