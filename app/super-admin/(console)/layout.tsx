import { Suspense } from "react";
import { LogoMark } from "@/components/brand/logo";
import { ConsoleShell } from "@/components/console/console-shell";
import { Spinner } from "@/components/ui/form";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { getAlerts } from "@/lib/services/notifications";

/**
 * Super Admin console. The session is read at request time, so the shell
 * streams in behind Suspense (Cache Components). The role check here is the
 * real gate for every console page; each page also calls requireSuperAdminPage
 * (deduplicated per request), and every API route checks again on its own.
 */
export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

async function Shell({ children }: { children: React.ReactNode }) {
  const session = await requireSuperAdminPage();
  const alerts = await getAlerts().catch((error: unknown) => {
    console.error("[console] alerts", error instanceof Error ? error.message : error);
    return [];
  });
  return (
    <ConsoleShell user={{ fullName: session.user.fullName, email: session.user.email }} alerts={alerts}>
      {children}
    </ConsoleShell>
  );
}

function ShellFallback() {
  return (
    <div className="flex min-h-dvh">
      <div className="fixed inset-y-0 left-0 hidden w-64 bg-navy lg:block" />
      <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-navy/60 lg:pl-64">
        <LogoMark className="size-10" />
        <span className="flex items-center gap-2">
          <Spinner /> Loading the console…
        </span>
      </div>
    </div>
  );
}
