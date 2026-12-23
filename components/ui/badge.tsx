import { AlertTriangle, CheckCircle2, CircleDashed, Clock, FlaskConical, Info, XCircle, type LucideIcon } from "lucide-react";
import { cn, titleCase } from "@/lib/utils";

/** Status tones are reserved for state and always ship with an icon and a text label. */
export type Tone = "good" | "info" | "warning" | "critical" | "neutral";

const toneClasses: Record<Tone, string> = {
  good: "bg-teal-50 text-teal-800 ring-teal-700/20",
  info: "bg-blue-50 text-blue-800 ring-blue-700/20",
  warning: "bg-amber-50 text-amber-900 ring-amber-600/25",
  critical: "bg-red-50 text-red-800 ring-red-700/20",
  neutral: "bg-navy-50 text-navy/75 ring-navy/15",
};

const toneIcons: Record<Tone, LucideIcon> = {
  good: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
  critical: XCircle,
  neutral: CircleDashed,
};

export function Badge({
  tone = "neutral",
  icon,
  children,
  className,
}: {
  tone?: Tone;
  icon?: LucideIcon | null;
  children: React.ReactNode;
  className?: string;
}) {
  const Icon = icon === null ? null : (icon ?? toneIcons[tone]);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset",
        toneClasses[tone],
        className,
      )}
    >
      {Icon ? <Icon aria-hidden className="size-3.5" /> : null}
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Record<string, Tone>> = {
  call: { answered: "good", missed: "warning", busy: "neutral", failed: "critical", in_progress: "info" },
  enquiry: { new: "info", contacted: "neutral", in_progress: "warning", converted: "good", closed: "neutral" },
  message: { pending: "neutral", sent: "info", delivered: "good", failed: "critical" },
  integration: { not_connected: "neutral", demo_only: "warning", configured: "info", error: "critical", live: "good" },
  health: { unknown: "neutral", healthy: "good", degraded: "warning", down: "critical" },
  template: { draft: "neutral", submitted: "info", approved: "good", rejected: "critical", paused: "warning" },
  subscription: { active: "good", trialing: "info", past_due: "warning", canceled: "neutral" },
  invoice: { paid: "good", open: "info", draft: "neutral", void: "neutral", uncollectible: "critical" },
  payment: { succeeded: "good", pending: "neutral", failed: "critical", refunded: "neutral" },
  ticket: { open: "info", in_progress: "warning", awaiting_customer: "warning", resolved: "good", closed: "neutral" },
  priority: { low: "neutral", normal: "info", high: "warning", urgent: "critical" },
  member: { active: "good", invited: "info", inactive: "neutral" },
  workflow: { active: "good", inactive: "neutral" },
  consent: { granted: "good", declined: "neutral", withdrawn: "warning" },
  account: { active: "good", trial: "info", suspended: "critical" },
  lead: { new: "info", contacted: "neutral", qualified: "info", demo_scheduled: "info", proposal_sent: "warning", converted: "good", lost: "neutral" },
  plan: { active: "good", inactive: "neutral" },
  onboarding: { not_started: "neutral", in_progress: "warning", completed: "good" },
  platform: { active: "good", disabled: "critical", unverified: "warning" },
};

const LABELS: Record<string, string> = {
  not_connected: "NOT CONNECTED",
  demo_only: "DEMO ONLY",
  live: "LIVE",
  in_progress: "In progress",
  awaiting_customer: "Awaiting you",
  past_due: "Past due",
};

export function StatusBadge({ kind, status, className }: { kind: keyof typeof STATUS_TONES; status: string; className?: string }) {
  const tone = STATUS_TONES[kind]?.[status] ?? "neutral";
  const icon = kind === "ticket" && status === "in_progress" ? Clock : undefined;
  return (
    <Badge tone={tone} icon={icon} className={className}>
      {LABELS[status] ?? titleCase(status)}
    </Badge>
  );
}

/** Marks records created by the demo seed. */
export function SampleBadge({ className }: { className?: string }) {
  return (
    <span
      title="This record is SAMPLE DATA created for the demo organization"
      className={cn(
        "inline-flex items-center gap-1 rounded border border-dashed border-amber-500/70 bg-amber-50 px-1.5 py-px text-[10px] font-bold tracking-wide text-amber-900 uppercase",
        className,
      )}
    >
      <FlaskConical aria-hidden className="size-3" />
      Sample data
    </span>
  );
}
