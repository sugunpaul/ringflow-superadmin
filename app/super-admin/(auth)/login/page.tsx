import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/console/auth-forms";
import { Spinner } from "@/components/ui/form";
import { getPageSession } from "@/lib/auth/page";

export const metadata: Metadata = { title: "Sign in" };

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <AlreadySignedIn />
      <LoginForm />
    </Suspense>
  );
}

/** A signed-in Super Admin goes straight to the dashboard. */
async function AlreadySignedIn() {
  const session = await getPageSession().catch(() => null);
  if (session?.user.platformRole === "super_admin") redirect("/super-admin/dashboard");
  return null;
}

function Loading() {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-navy/60">
      <Spinner /> Loading…
    </p>
  );
}
