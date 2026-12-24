import { useEffect } from "react";
import { SignIn } from "./sign-in";
import { noteSignIn } from "./tour-memory";

/** Sign-in comes first. The tour follows it, once permissions are settled. */
export default function SignInEntry() {
  useEffect(noteSignIn, []);
  return <SignIn />;
}
