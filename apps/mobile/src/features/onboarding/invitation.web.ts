import { takeInvitationLink } from "../shell/invitation-link";

/** Reports the code of the link that opened this page, and of one opened while it is showing. */
export function listenForInvitation(open: (code: string) => void) {
  const read = () => {
    const code = takeInvitationLink();
    if (code) open(code);
  };
  read();
  window.addEventListener("hashchange", read);
  return () => window.removeEventListener("hashchange", read);
}
