/** How an account was first created. Matches the backend's auth_provider. */
export type AuthProvider = "EMAIL" | "GOOGLE" | "FACEBOOK" | "APPLE";

/** Plain-English name for the admin screens. Anything unexpected shows as-is
 * rather than hiding, so a new method added later is never silently blank. */
export function providerLabel(provider?: string | null): string {
  switch (provider) {
    case "EMAIL":
      return "Email";
    case "GOOGLE":
      return "Google";
    case "FACEBOOK":
      return "Facebook";
    case "APPLE":
      return "Apple";
    default:
      return provider ? provider : "—";
  }
}
