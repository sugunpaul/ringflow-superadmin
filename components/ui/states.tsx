import { Lock, SearchX, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Spinner } from "@/components/ui/form";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon = SearchX,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      <span className="flex size-11 items-center justify-center rounded-full bg-navy-50 text-navy/60">
        <Icon aria-hidden className="size-5" />
      </span>
      <p className="mt-3 font-semibold">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-sm text-navy/60">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ title = "We couldn't load this", description }: { title?: string; description?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-12 text-center">
      <span className="flex size-11 items-center justify-center rounded-full bg-red-50 text-red-700">
        <TriangleAlert aria-hidden className="size-5" />
      </span>
      <p className="mt-3 font-semibold">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-navy/60">
        {description ?? "Please refresh the page. If it keeps happening, contact support."}
      </p>
    </div>
  );
}

/** Shown when the signed-in member lacks the permission a page needs. */
export function AccessDenied({ permission }: { permission?: string }) {
  return (
    <div className="mx-auto max-w-lg rounded-xl border border-line bg-white shadow-xs">
      <EmptyState
        icon={Lock}
        title="You don't have access to this page"
        description={
          <>
            {permission ? (
              <>
                It needs the <strong className="font-semibold text-navy">{permission}</strong> permission.{" "}
              </>
            ) : (
              "It's only available to Super Admins. "
            )}
            Contact the platform owner if you need it.
          </>
        }
        action={
          <ButtonLink href="/super-admin/dashboard" variant="secondary">
            Back to dashboard
          </ButtonLink>
        }
      />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-lg bg-navy-100/70", className)} />;
}

export function PageLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="space-y-6" aria-busy>
      <div role="status" className="flex items-center gap-2 text-sm text-navy/60">
        <Spinner /> {label}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}
