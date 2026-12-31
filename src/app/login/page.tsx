import { cookies } from "next/headers";
import { RedirectIfNotAllowed } from "@/components/auth/RedirectIfNotAllowed";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  // A browser that already carries a session cookie is most likely logged
  // in — don't flash the form at them, hold a skeleton until the quiet
  // check answers (see RedirectIfNotAllowed). No cookie = brand-new guest =
  // form paints instantly like before.
  const jar = await cookies();
  const hasSession = jar.has("kampos_rt") || jar.has("kampos_at");
  return (
    /* needs-otp is allowed here too — an unverified visitor can freely
       land on /login instead of being immediately bounced to
       /verify-otp just for showing up. Only an actual login attempt
       (see LoginForm) reveals they're unverified and sends them on,
       with a fresh code (the backend already sends one automatically
       on an unverified login attempt). */
    <RedirectIfNotAllowed allow={["guest", "needs-otp"]} holdWhileChecking={hasSession}>
      <LoginForm />
    </RedirectIfNotAllowed>
  );
}
