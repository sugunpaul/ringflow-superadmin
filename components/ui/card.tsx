import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Card({ className, children, as: Tag = "section" }: { className?: string; children: ReactNode; as?: "section" | "div" | "article" }) {
  return <Tag className={cn("rounded-xl border border-line bg-white shadow-xs", className)}>{children}</Tag>;
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4", className)}>
      <div className="min-w-0">
        <h2 className="text-base font-semibold">{title}</h2>
        {description ? <p className="mt-0.5 text-sm text-navy/60">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("p-5", className)}>{children}</div>;
}

/** A single headline number. */
export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  accent = "navy",
}: {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  hint?: ReactNode;
  accent?: "navy" | "teal" | "amber" | "red" | "blue";
}) {
  const accents = {
    navy: "bg-navy-50 text-navy",
    teal: "bg-teal-50 text-teal-800",
    amber: "bg-amber-50 text-amber-800",
    red: "bg-red-50 text-red-700",
    blue: "bg-blue-50 text-blue-700",
  };
  return (
    <div className="rounded-xl border border-line bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-navy/65">{label}</p>
        {Icon ? (
          <span className={cn("flex size-8 items-center justify-center rounded-lg", accents[accent])}>
            <Icon aria-hidden className="size-4" />
          </span>
        ) : null}
      </div>
      <p className="mt-2 font-display text-2xl font-bold tracking-tight tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-navy/55">{hint}</p> : null}
    </div>
  );
}

/** Usage meter with an accessible value. Turns amber at 80% and red at 100%. */
export function UsageMeter({ label, used, limit, unit }: { label: string; used: number; limit: number; unit: string }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const tone = pct >= 100 ? "bg-status-critical" : pct >= 80 ? "bg-series-3" : "bg-teal";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-navy/65 tabular-nums">
          {new Intl.NumberFormat("en-GB").format(Math.round(used))} / {new Intl.NumberFormat("en-GB").format(limit)} {unit}
        </span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.round(used)}
        className="mt-2 h-2 overflow-hidden rounded-full bg-navy-50"
      >
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${pct}%` }} />
      </div>
      {pct >= 80 ? (
        <p className="mt-1 text-xs text-navy/60">{pct >= 100 ? "Allowance used up." : "Over 80% of the allowance used."}</p>
      ) : null}
    </div>
  );
}

/** Label/value rows. */
export function DetailList({ items, className }: { items: { label: string; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("divide-y divide-line text-sm", className)}>
      {items.map((item) => (
        <div key={item.label} className="grid grid-cols-[minmax(0,10rem)_1fr] gap-4 py-2.5">
          <dt className="text-navy/60">{item.label}</dt>
          <dd className="min-w-0 font-medium break-words text-navy">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
