import { hasPictures } from "../../../components/picture-chrome";
import { ProjectsPage } from "../../../features/tasks/directory-pages";
import { TasksHub } from "../../../features/tasks/hub";
export default function Page() {
  return hasPictures ? <ProjectsPage /> : <TasksHub mode="projects" />;
}
