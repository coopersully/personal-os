import type { KnowledgePage } from "@personal-os/domain";
import { exportJsonFile } from "../../lib/json-export";

export { jsonExportMode as memoryExportMode } from "../../lib/json-export";

export function shareMemoryPage(data: KnowledgePage, page: number, current: () => boolean) {
  return exportJsonFile(data, `nohmi-memory-${page}`, "nohmi memory export", current);
}
