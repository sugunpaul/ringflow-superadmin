import { cn } from "@/lib/utils";

/**
 * Horizontal magnitude bars with a direct label and value on every row, so
 * they need no legend, hover or color key. One hue (magnitude, not identity).
 */
export function BreakdownBars({
  items,
  className,
  unit,
  color = "var(--color-series-1)",
}: {
  items: { label: string; value: number; hint?: string }[];
  className?: string;
  unit?: string;
  color?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const total = items.reduce((s, i) => s + i.value, 0);
  return (
    <ul className={cn("space-y-3", className)}>
      {items.map((item) => (
        <li key={item.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-medium">{item.label}</span>
            <span className="text-navy/65 tabular-nums">
              {new Intl.NumberFormat("en-GB").format(item.value)}
              {unit ? ` ${unit}` : ""}
              {total > 0 ? <span className="ml-1.5 text-xs text-navy/45">{Math.round((item.value / total) * 100)}%</span> : null}
            </span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-navy-50">
            <div className="h-full rounded-full" style={{ width: `${(item.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
