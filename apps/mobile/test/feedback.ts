import { toast } from "sonner-native";
import { afterEach, type Mock, vi } from "vitest";
import type * as Module from "../src/components/action-toast";
import { beginWork, resetFeedback } from "../src/components/feedback-store";

type Detail = Parameters<ReturnType<typeof Module.actionToast>["loading"]>[0];
type Said = "loading" | "success" | "error" | "info";

/**
 * The real `actionToast`, which also tells a mocked `sonner-native` what never became a toast.
 * The ids a mock hands out are the ids of the work, as they were its toasts' ids.
 */
export function hearFeedback(module: typeof Module): typeof Module {
  afterEach(resetFeedback);
  const double = toast as unknown as Partial<Record<Said, Mock>> | undefined;
  const heardByTest = Object.values(double ?? {}).some((method) => vi.isMockFunction(method));
  // Some doubles name only the methods their file asserts.
  if (heardByTest && double)
    for (const kind of ["dismiss", "loading", "success", "error"] as const)
      if (!(kind in double)) Object.assign(double, { [kind]: () => {} });
  const mocked = (kind: Said) => (heardByTest ? double?.[kind] : undefined);
  /** Runs a report, then repeats it on the mock when no toast came of it. */
  function heard<T>(kind: Said, title: string, detail: Detail, report: () => T): T {
    const spy = mocked(kind);
    const before = spy?.mock?.calls.length;
    const result = report();
    if (spy && spy.mock?.calls.length === before) {
      if (detail === undefined) spy(title);
      else spy(title, typeof detail === "string" ? { description: detail } : detail);
    }
    return result;
  }
  return {
    ...module,
    actionToast(title) {
      const real = module.actionToast(title);
      return {
        ...real,
        loading(detail) {
          const options = typeof detail === "string" ? { description: detail } : detail;
          const id = mocked("loading")?.(...(options ? [title, options] : [title]));
          return options?.id === undefined && id !== undefined
            ? beginWork(title, id as string)
            : real.loading(detail);
        },
        success: (detail) => heard("success", title, detail, () => real.success(detail)),
        error: (detail) => heard("error", title, detail, () => real.error(detail)),
        info: (detail) => heard("info", title, detail, () => real.info(detail)),
        field: (label) => heard("error", title, undefined, () => real.field(label)),
        problem: (detail) => heard("error", title, detail, () => real.problem(detail)),
      };
    },
  };
}
