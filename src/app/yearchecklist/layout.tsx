import type { ReactNode } from "react";
import { Suspense } from "react";
import Loading from "./loading";

/** Same reason /feed has its own layout: a client-side navigation here
 * from another top-level route wouldn't mount loading.tsx on its own, so
 * the boundary is placed by hand. */
export default function YearChecklistLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}
