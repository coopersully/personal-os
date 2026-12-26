import {
  type FinishConnectionInput,
  finishConnectionInputSchema,
  finishConnectionPath,
} from "@personal-os/domain";

/** A provider's answer on its way back, or null when part of it is missing. */
export function connectionAnswer(search: string): FinishConnectionInput | null {
  const answer = finishConnectionInputSchema.safeParse(
    Object.fromEntries(new URLSearchParams(search)),
  );
  return answer.success ? answer.data : null;
}

type Device = Pick<Navigator, "userAgent" | "maxTouchPoints">;

/**
 * The address that carries a provider's answer into this device's nohmi app, or null where there is
 * none. The sign-in may have started there, in a browser that knows no one.
 */
export function connectionAppLink(
  search: string,
  { userAgent, maxTouchPoints }: Device = navigator,
): string | null {
  const path = `${finishConnectionPath}${search}`;
  const mac = userAgent.includes("Macintosh");
  // An iPad says it is a Mac, but a Mac has no touch screen.
  if (/iPhone|iPad|iPod/.test(userAgent) || (mac && maxTouchPoints > 1))
    return `personal-os:/${path}`;
  return mac || userAgent.includes("Windows")
    ? `nohmi://open?${new URLSearchParams({ path })}`
    : null;
}
