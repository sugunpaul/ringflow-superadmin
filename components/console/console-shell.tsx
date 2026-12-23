"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CreditCard,
  FileText,
  Gauge,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Megaphone,
  Plug,
  Receipt,
  ScrollText,
  Search,
  Settings,
  Tags,
  Target,
  X,
  type LucideIcon,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { Spinner } from "@/components/ui/form";
import { apiRequest } from "@/lib/client/api";
import { cn, initials } from "@/lib/utils";

export const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/super-admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/super-admin/clients", label: "Clients", icon: Building2 },
  { href: "/super-admin/leads", label: "Leads", icon: Target },
  { href: "/super-admin/subscriptions", label: "Subscriptions", icon: CreditCard },
  { href: "/super-admin/plans", label: "Plans & Pricing", icon: Tags },
  { href: "/super-admin/invoices", label: "Invoices", icon: FileText },
  { href: "/super-admin/payments", label: "Payments", icon: Receipt },
  { href: "/super-admin/usage", label: "Usage & Analytics", icon: Gauge },
  { href: "/super-admin/integrations", label: "Integrations", icon: Plug },
  { href: "/super-admin/support", label: "Support Tickets", icon: LifeBuoy },
  { href: "/super-admin/notifications", label: "Notifications", icon: Megaphone },
  { href: "/super-admin/audit-logs", label: "Audit Logs", icon: ScrollText },
  { href: "/super-admin/settings", label: "Platform Settings", icon: Settings },
];

const SEGMENT_LABELS: Record<string, string> = Object.fromEntries([
  ...NAV.map((n) => [n.href.split("/")[2]!, n.label]),
  ["new", "New"],
  ["account", "My account"],
]);

export interface ConsoleAlert {
  id: string;
  tone: "info" | "warning" | "critical";
  title: string;
  body: string;
  href: string;
  count: number;
}

export interface ConsoleShellProps {
  user: { fullName: string; email: string };
  alerts: ConsoleAlert[];
  children: ReactNode;
}

const COLLAPSE_KEY = "rf_sa_sidebar_collapsed";

export function ConsoleShell({ user, alerts, children }: ConsoleShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setMobileOpen(false);
  }
  useEffect(() => {
    // Read after mount so the server and first client render match.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1");
  }, []);
  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
  };

  const navList = (compact: boolean) => (
    <ul className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
      {NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              title={compact ? item.label : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                compact && "justify-center px-0",
                active ? "bg-white/12 text-white" : "text-white/65 hover:bg-white/6 hover:text-white",
              )}
            >
              <item.icon aria-hidden className={cn("size-4.5 shrink-0", active ? "text-teal-100" : "text-white/50")} />
              <span className={cn(compact && "sr-only")}>{item.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>

      <aside className={cn("fixed inset-y-0 left-0 hidden bg-navy transition-[width] duration-200 lg:block", collapsed ? "w-[4.5rem]" : "w-64")}>
        <nav aria-label="Super Admin" className="flex h-full flex-col">
          <div className={cn("flex h-16 items-center", collapsed ? "justify-center" : "px-5")}>
            {collapsed ? <LogoMark className="size-8" /> : <Logo tone="light" />}
          </div>
          {navList(collapsed)}
          <button
            type="button"
            onClick={toggleCollapsed}
            className="m-3 flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-white/60 hover:bg-white/6 hover:text-white"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronsRight aria-hidden className="size-4" /> : <ChevronsLeft aria-hidden className="size-4" />}
            {collapsed ? null : "Collapse"}
          </button>
        </nav>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button type="button" aria-label="Close navigation" className="absolute inset-0 bg-navy-950/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative flex h-full w-72 flex-col bg-navy animate-fade-in">
            <button type="button" onClick={() => setMobileOpen(false)} className="absolute top-4 right-3 rounded-lg p-1.5 text-white/70 hover:bg-white/10" aria-label="Close navigation">
              <X aria-hidden className="size-5" />
            </button>
            <div className="flex h-16 items-center px-5">
              <Logo tone="light" />
            </div>
            {navList(false)}
          </aside>
        </div>
      ) : null}

      <div className={cn("flex min-w-0 flex-1 flex-col transition-[padding] duration-200", collapsed ? "lg:pl-[4.5rem]" : "lg:pl-64")}>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur sm:px-6">
          <button type="button" className="rounded-lg p-2 text-navy hover:bg-navy-50 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu aria-hidden className="size-5" />
          </button>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-1.5">
            <AlertsMenu alerts={alerts} />
            <UserMenu user={user} />
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Breadcrumbs pathname={pathname} />
          {children}
        </main>
      </div>
    </div>
  );
}

function Breadcrumbs({ pathname }: { pathname: string }) {
  const segments = pathname.split("/").filter(Boolean).slice(1); // drop "super-admin"
  if (segments.length < 2) return null;
  const crumbs = segments.map((seg, i) => ({
    href: `/super-admin/${segments.slice(0, i + 1).join("/")}`,
    label: SEGMENT_LABELS[seg] ?? (/^[0-9a-f]{24}$/i.test(seg) ? "Details" : seg.replace(/-/g, " ")),
  }));
  return (
    <nav aria-label="Breadcrumb" className="mb-4 text-sm">
      <ol className="flex flex-wrap items-center gap-1 text-navy/55">
        <li>
          <Link href="/super-admin/dashboard" className="hover:text-navy hover:underline">
            Super Admin
          </Link>
        </li>
        {crumbs.map((c, i) => (
          <li key={c.href} className="flex items-center gap-1">
            <ChevronRight aria-hidden className="size-3.5" />
            {i === crumbs.length - 1 ? (
              <span aria-current="page" className="font-medium text-navy">
                {c.label}
              </span>
            ) : (
              <Link href={c.href} className="hover:text-navy hover:underline">
                {c.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** A button-triggered panel that closes on outside click and Escape. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return { open, setOpen, ref };
}

interface SearchResult {
  type: string;
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

const TYPE_LABELS: Record<string, string> = { client: "Clients", user: "Client users", lead: "Leads", invoice: "Invoices", ticket: "Tickets" };

function GlobalSearch() {
  const router = useRouter();
  const { open, setOpen, ref } = usePopover();
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const q = term.trim();
    if (q.length < 2) return;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setFailed(false);
      try {
        const data = await apiRequest<{ results: SearchResult[] }>(`/api/super-admin/search?q=${encodeURIComponent(q)}`);
        setResults(data.results);
      } catch {
        setFailed(true);
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [term]);

  const groups = Object.entries(
    results.reduce<Record<string, SearchResult[]>>((acc, r) => {
      (acc[r.type] ??= []).push(r);
      return acc;
    }, {}),
  );
  const showPanel = open && term.trim().length >= 2;

  return (
    <div ref={ref} className="relative w-full max-w-md">
      <label htmlFor="global-search" className="sr-only">
        Search clients, users, leads, invoices and tickets
      </label>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-navy/45" />
      <input
        id="global-search"
        type="search"
        autoComplete="off"
        value={term}
        onChange={(e) => {
          setTerm(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results[0]) {
            setOpen(false);
            router.push(results[0].href);
          }
        }}
        placeholder="Search clients, leads, invoices, tickets…"
        className="h-10 w-full rounded-lg border border-line bg-navy-50/60 pr-3 pl-9 text-sm placeholder:text-navy/45 focus:border-teal focus:bg-white focus:ring-4 focus:ring-teal/15 focus:outline-none"
      />
      {showPanel ? (
        <div className="absolute left-0 mt-2 w-full min-w-[20rem] rounded-xl border border-line bg-white shadow-lg animate-fade-in" role="listbox" aria-label="Search results">
          {loading ? (
            <p className="flex items-center gap-2 px-4 py-4 text-sm text-navy/60">
              <Spinner /> Searching…
            </p>
          ) : failed ? (
            <p className="px-4 py-4 text-sm text-red-700">Search isn&apos;t available right now.</p>
          ) : results.length === 0 ? (
            <p className="px-4 py-4 text-sm text-navy/60">No matches for “{term.trim()}”.</p>
          ) : (
            <div className="max-h-96 overflow-y-auto py-1.5">
              {groups.map(([type, items]) => (
                <div key={type}>
                  <p className="px-4 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-navy/45 uppercase">{TYPE_LABELS[type] ?? type}</p>
                  {items.map((r) => (
                    <Link key={`${r.type}-${r.id}`} href={r.href} onClick={() => setOpen(false)} className="block px-4 py-2 hover:bg-navy-50" role="option" aria-selected={false}>
                      <span className="block truncate text-sm font-medium">{r.title}</span>
                      <span className="block truncate text-xs text-navy/55">{r.subtitle}</span>
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

const ALERT_DOT: Record<ConsoleAlert["tone"], string> = { critical: "bg-status-critical", warning: "bg-series-3", info: "bg-series-2" };

function AlertsMenu({ alerts }: { alerts: ConsoleAlert[] }) {
  const { open, setOpen, ref } = usePopover();
  const urgent = alerts.filter((a) => a.tone !== "info").length;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={alerts.length ? `Notifications, ${alerts.length} alerts` : "Notifications"}
        onClick={() => setOpen(!open)}
        className="relative rounded-lg p-2 text-navy hover:bg-navy-50"
      >
        <Bell aria-hidden className="size-5" />
        {alerts.length ? (
          <span className={cn("absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-4 font-bold text-white", urgent ? "bg-status-critical" : "bg-series-2")}>
            {alerts.length > 9 ? "9+" : alerts.length}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-white shadow-lg animate-fade-in">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="font-semibold">Needs attention</p>
            <Link href="/super-admin/notifications" onClick={() => setOpen(false)} className="text-xs font-semibold text-teal-700 hover:underline">
              All notifications
            </Link>
          </div>
          {alerts.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-navy/60">Nothing needs attention right now.</p>
          ) : (
            <ul className="max-h-96 divide-y divide-line overflow-y-auto">
              {alerts.map((a) => (
                <li key={a.id}>
                  <Link href={a.href} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 hover:bg-navy-50">
                    <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", ALERT_DOT[a.tone])} />
                    <span>
                      <span className="block text-sm font-semibold">{a.title}</span>
                      <span className="mt-0.5 block text-xs text-navy/60">{a.body}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

function UserMenu({ user }: { user: ConsoleShellProps["user"] }) {
  const { open, setOpen, ref } = usePopover();
  const [signingOut, setSigningOut] = useState(false);
  const name = user.fullName || user.email;
  async function logout() {
    setSigningOut(true);
    try {
      await apiRequest("/api/super-admin/auth/logout", { method: "POST", body: {} });
    } catch {
      // The session is cleared server-side whenever the request arrives; go to the login page regardless.
    }
    // A full navigation on purpose: it discards the client router cache of the signed-out session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/super-admin/login?signedOut=1");
  }
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} aria-label="Account menu" onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-navy-50">
        <span className="flex size-8 items-center justify-center rounded-full bg-navy text-xs font-bold text-white">{initials(name)}</span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block max-w-40 truncate text-sm font-semibold">{name}</span>
          <span className="block text-xs text-navy/55">Super Admin</span>
        </span>
        <ChevronDown aria-hidden className="hidden size-4 text-navy/50 md:block" />
      </button>
      {open ? (
        <div className="absolute right-0 mt-2 w-64 rounded-xl border border-line bg-white p-1.5 shadow-lg animate-fade-in">
          <div className="px-3 py-2.5">
            <p className="truncate text-sm font-semibold">{name}</p>
            <p className="truncate text-xs text-navy/60">{user.email}</p>
            <p className="mt-1 text-xs text-navy/60">Super Admin</p>
          </div>
          <div className="my-1 border-t border-line" />
          <Link href="/super-admin/account" onClick={() => setOpen(false)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-navy hover:bg-navy-50">
            <KeyRound aria-hidden className="size-4" /> Change password
          </Link>
          <button type="button" onClick={logout} disabled={signingOut} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-navy hover:bg-navy-50 disabled:opacity-60">
            {signingOut ? <Spinner /> : <LogOut aria-hidden className="size-4" />} Log out
          </button>
        </div>
      ) : null}
    </div>
  );
}
