import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Filters are plain GET forms: the URL holds the state, pages render on the
 * server, and they work without JavaScript.
 */
export function FilterBar({ basePath, children, className }: { basePath: string; children: ReactNode; className?: string }) {
  return (
    <form method="get" action={basePath} className={cn("flex flex-wrap items-end gap-3 border-b border-line px-4 py-3", className)} role="search">
      {children}
      <div className="flex gap-2">
        <button type="submit" className={buttonClasses({ variant: "navy", size: "sm", className: "h-9" })}>
          Apply
        </button>
        <Link href={basePath} className={buttonClasses({ variant: "ghost", size: "sm", className: "h-9" })}>
          Reset
        </Link>
      </div>
    </form>
  );
}

const control =
  "h-9 rounded-lg border border-line bg-white px-2.5 text-sm text-navy shadow-xs hover:border-navy/25 focus:border-teal focus:ring-4 focus:ring-teal/15 focus:outline-none";

export function FilterSearch({ name = "q", value, placeholder, label = "Search" }: { name?: string; value?: string; placeholder: string; label?: string }) {
  return (
    <div className="min-w-48 flex-1">
      <label htmlFor={`f-${name}`} className="mb-1 block text-xs font-medium text-navy/60">
        {label}
      </label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-navy/40" />
        <input id={`f-${name}`} type="search" name={name} defaultValue={value ?? ""} placeholder={placeholder} maxLength={100} className={cn(control, "w-full pl-8")} />
      </div>
    </div>
  );
}

export function FilterSelect({ name, label, value, options, allLabel = "All" }: { name: string; label: string; value?: string; options: readonly { value: string; label: string }[]; allLabel?: string }) {
  return (
    <div>
      <label htmlFor={`f-${name}`} className="mb-1 block text-xs font-medium text-navy/60">
        {label}
      </label>
      <select id={`f-${name}`} name={name} defaultValue={value ?? ""} className={cn(control, "pr-8")}>
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FilterDate({ name, label, value }: { name: string; label: string; value?: string }) {
  return (
    <div>
      <label htmlFor={`f-${name}`} className="mb-1 block text-xs font-medium text-navy/60">
        {label}
      </label>
      <input id={`f-${name}`} type="date" name={name} defaultValue={value ?? ""} className={control} />
    </div>
  );
}

/** Column header that toggles ?sort=&dir= while keeping the other filters. */
export function SortHeader({
  label,
  column,
  basePath,
  params,
  className,
}: {
  label: string;
  column: string;
  basePath: string;
  params: Record<string, string | undefined>;
  className?: string;
}) {
  const active = params.sort === column;
  const dir = active && params.dir === "asc" ? "desc" : "asc";
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v && k !== "page" && k !== "sort" && k !== "dir") q.set(k, v);
  q.set("sort", column);
  q.set("dir", dir);
  const Icon = !active ? ArrowUpDown : params.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={active ? (params.dir === "asc" ? "ascending" : "descending") : "none"} className={cn("px-4 py-2.5 font-semibold whitespace-nowrap", className)}>
      <Link href={`${basePath}?${q.toString()}`} className="inline-flex items-center gap-1 hover:text-navy">
        {label}
        <Icon aria-hidden className={cn("size-3.5", !active && "opacity-40")} />
      </Link>
    </th>
  );
}

export const RANGE_CHOICES = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "month", label: "This month" },
  { value: "12m", label: "Last 12 months" },
  { value: "custom", label: "Custom range" },
] as const;

/** Date range + organization + sample-data filters for analytics pages. */
export function RangeFilter({
  basePath,
  params,
  organizations,
}: {
  basePath: string;
  params: Record<string, string | undefined>;
  organizations?: { id: string; name: string; isSample: boolean }[];
}) {
  return (
    <FilterBar basePath={basePath} className="rounded-xl border bg-white shadow-xs">
      <FilterSelect name="range" label="Period" value={params.range ?? "30d"} options={RANGE_CHOICES} allLabel="Last 30 days" />
      <FilterDate name="from" label="From (custom)" value={params.from} />
      <FilterDate name="to" label="To (custom)" value={params.to} />
      {organizations ? (
        <FilterSelect name="org" label="Organization" value={params.org} allLabel="All organizations" options={organizations.map((o) => ({ value: o.id, label: o.isSample ? `${o.name} (sample)` : o.name }))} />
      ) : null}
      <FilterSelect name="sample" label="Sample data" value={params.sample} allLabel="Include" options={[{ value: "exclude", label: "Exclude" }]} />
    </FilterBar>
  );
}
