import { cookies } from "next/headers";
import { RedirectIfNotAllowed } from "@/components/auth/RedirectIfNotAllowed";
import { SignupForm } from "./SignupForm";

export default async function SignupPage() {
  // Same session-cookie hold as /login — see there.
  const jar = await cookies();
  const hasSession = jar.has("kampos_rt") || jar.has("kampos_at");
  return (
    /* needs-otp allowed too, same reasoning as /login — see there. */
    <RedirectIfNotAllowed allow={["guest", "needs-otp"]} holdWhileChecking={hasSession}>
      <SignupForm />
    </RedirectIfNotAllowed>
  );
}
