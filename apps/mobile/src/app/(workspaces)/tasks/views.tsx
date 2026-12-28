import { hasPictures } from "../../../components/picture-chrome";
import { BrowsePage } from "../../../features/tasks/directory-pages";
import { TasksHub } from "../../../features/tasks/hub";
export default function Page() {
  return hasPictures ? <BrowsePage /> : <TasksHub mode="views" />;
}
