"use client";

import { useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Daily time-series chart: stacked bars or lines on one y-axis.
 * - Series colors come from the validated palette tokens (--color-series-*).
 * - Hover (or keyboard focus) on a day column shows a tooltip with every series.
 * - A legend is always shown for 2+ series, and a table view is available,
 *   so no reading depends on color alone.
 */
export interface Series {
  key: string;
  label: string;
  color: string;
}

export interface Point {
  /** YYYY-MM-DD */
  day: string;
  values: Record<string, number>;
}

const W = 720;
const H = 240;
const PAD = { top: 12, right: 12, bottom: 28, left: 36 };

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

function dayLabel(day: string, long = false, granularity: "day" | "month" = "day") {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  if (granularity === "month") {
    return new Intl.DateTimeFormat("en-GB", { month: long ? "long" : "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(long ? { weekday: "short" } : {}),
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function TimeSeriesChart({
  data,
  series,
  mode = "stacked",
  title,
  height = H,
  granularity = "day",
}: {
  data: Point[];
  series: Series[];
  mode?: "stacked" | "line";
  title: string;
  height?: number;
  /** "month" when each point is a month (key YYYY-MM-01). */
  granularity?: "day" | "month";
}) {
  const label = (day: string, long = false) => dayLabel(day, long, granularity);
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const id = useId();

  const { max, ticks } = useMemo(() => {
    const totals = data.map((p) =>
      mode === "stacked" ? series.reduce((s, x) => s + (p.values[x.key] ?? 0), 0) : Math.max(0, ...series.map((x) => p.values[x.key] ?? 0)),
    );
    const m = niceMax(Math.max(0, ...totals));
    return { max: m, ticks: [0, m / 4, m / 2, (3 * m) / 4, m] };
  }, [data, series, mode]);

  const innerW = W - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;
  const n = Math.max(1, data.length);
  const band = innerW / n;
  const barW = Math.max(2, Math.min(28, band * 0.62));
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const x = (i: number) => PAD.left + band * i + band / 2;
  const labelEvery = Math.ceil(n / 8);
  const empty = data.every((p) => series.every((s) => !p.values[s.key]));

  return (
    <figure className="w-full">
      <figcaption className="sr-only">{title}</figcaption>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        {series.length > 1 ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-navy/70" aria-label="Legend">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className={cn("inline-block", mode === "line" ? "h-0.5 w-4 rounded" : "size-2.5 rounded-sm")}
                  style={{ background: s.color }}
                />
                {s.label}
              </li>
            ))}
          </ul>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={() => setShowTable(!showTable)}
          className="text-xs font-semibold text-teal-700 hover:underline"
          aria-expanded={showTable}
          aria-controls={`${id}-table`}
        >
          {showTable ? "View as chart" : "View as table"}
        </button>
      </div>

      {showTable ? (
        <div id={`${id}-table`} className="max-h-72 overflow-auto rounded-lg border border-line">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">{title}</caption>
            <thead className="sticky top-0 bg-navy-50 text-navy/60">
              <tr>
                <th scope="col" className="px-3 py-2">{granularity === "month" ? "Month" : "Day"}</th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="px-3 py-2 text-right">{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.map((p) => (
                <tr key={p.day}>
                  <th scope="row" className="px-3 py-1.5 font-medium">{label(p.day, true)}</th>
                  {series.map((s) => (
                    <td key={s.key} className="px-3 py-1.5 text-right tabular-nums">{p.values[s.key] ?? 0}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${height}`} className="h-auto w-full" role="img" aria-label={`${title}. Use View as table for the values.`}>
            {/* Recessive grid and axis */}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="#e5e8ef" strokeWidth={1} />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-navy/50 text-[10px]">
                  {Number.isInteger(t) ? t : t.toFixed(1)}
                </text>
              </g>
            ))}
            {data.map((p, i) =>
              i % labelEvery === 0 ? (
                <text key={p.day} x={x(i)} y={height - 8} textAnchor="middle" className="fill-navy/50 text-[10px]">
                  {label(p.day)}
                </text>
              ) : null,
            )}

            {active !== null ? (
              <rect x={PAD.left + band * active} y={PAD.top} width={band} height={innerH} fill="#1b274a" opacity={0.05} />
            ) : null}

            {mode === "stacked"
              ? data.map((p, i) => {
                  let acc = 0;
                  const segments = series.map((s) => {
                    const v = p.values[s.key] ?? 0;
                    const top = y(acc + v);
                    const bottom = y(acc);
                    acc += v;
                    return { s, v, top, bottom };
                  });
                  const last = segments.findLast((seg) => seg.v > 0);
                  return (
                    <g key={p.day}>
                      {segments.map(({ s, v, top, bottom }) => {
                        if (!v) return null;
                        // 2px surface gap between stacked segments.
                        const h = Math.max(1, bottom - top - (s === last?.s ? 0 : 2));
                        return (
                          <rect
                            key={s.key}
                            x={x(i) - barW / 2}
                            y={top + (s === last?.s ? 0 : 2)}
                            width={barW}
                            height={h}
                            rx={s === last?.s ? Math.min(4, barW / 2) : 0}
                            fill={s.color}
                          />
                        );
                      })}
                    </g>
                  );
                })
              : series.map((s) => (
                  <g key={s.key}>
                    <polyline
                      fill="none"
                      stroke={s.color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={data.map((p, i) => `${x(i)},${y(p.values[s.key] ?? 0)}`).join(" ")}
                    />
                    {active !== null && data[active] ? (
                      <circle cx={x(active)} cy={y(data[active].values[s.key] ?? 0)} r={4} fill={s.color} stroke="#fff" strokeWidth={2} />
                    ) : null}
                  </g>
                ))}

            {/* Hit targets: whole day column, larger than the mark. */}
            {data.map((p, i) => (
              <rect
                key={p.day}
                x={PAD.left + band * i}
                y={PAD.top}
                width={band}
                height={innerH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${label(p.day, true)}: ${series.map((s) => `${s.label} ${p.values[s.key] ?? 0}`).join(", ")}`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="outline-none"
              />
            ))}
          </svg>

          {empty ? (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-navy/50">
              No activity in this period
            </p>
          ) : null}

          {active !== null && data[active] ? (
            <div
              role="status"
              className="pointer-events-none absolute top-1 z-10 min-w-40 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lg"
              style={{
                left: `${(x(active) / W) * 100}%`,
                transform: active > n / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)",
              }}
            >
              <p className="mb-1 font-semibold text-navy">{label(data[active].day, true)}</p>
              {series.map((s) => (
                <p key={s.key} className="flex items-center justify-between gap-4 text-navy/70">
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <span className="font-semibold text-navy tabular-nums">{data[active]!.values[s.key] ?? 0}</span>
                </p>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </figure>
  );
}
