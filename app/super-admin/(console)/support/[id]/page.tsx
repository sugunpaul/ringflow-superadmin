import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Lock } from "lucide-react";
import { ApiForm, FormField, SubmitButton } from "@/components/console/api-form";
import { SampleBadge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, DetailList } from "@/components/ui/card";
import { Checkbox, Select, Textarea } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { TICKET_PRIORITIES, TICKET_STATUSES } from "@/lib/constants";
import { formatDateTime } from "@/lib/dates";
import { isNotFound, routeId } from "@/lib/page-query";
import { listSuperAdmins, platformTimezone } from "@/lib/services/common";
import { getTicket } from "@/lib/services/support";
import { cn, titleCase } from "@/lib/utils";

export const metadata: Metadata = { title: "Support ticket" };

type Rec = Record<string, unknown>;
const s = (o: Rec, k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");

export default function Page(props: PageProps<"/super-admin/support/[id]">) {
  return (
    <Suspense fallback={<PageLoading label="Loading ticket…" />}>
      <Ticket params={props.params} />
    </Suspense>
  );
}

async function Ticket({ params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdminPage();
  const id = await routeId(params);
  let data: Awaited<ReturnType<typeof getTicket>>;
  let owners: Awaited<ReturnType<typeof listSuperAdmins>>;
  let tz: string;
  try {
    [data, owners, tz] = await Promise.all([getTicket(id), listSuperAdmins(), platformTimezone()]);
  } catch (error) {
    if (isNotFound(error)) notFound();
    console.error("[support/detail]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const t = data.ticket as Rec & { organizationName: string; isSample: boolean; createdByName: string; createdByEmail: string | null };
  const replies = data.replies as Rec[];
  const notes = data.notes as Rec[];
  const history = data.history as (Rec & { actorName: string })[];
  const api = `/api/super-admin/support/tickets/${id.toHexString()}`;
  const closed = t.status === "closed";

  return (
    <div className="space-y-6">
      <PageHeader
        title={`#${String(t.number)} ${s(t, "subject")}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="ticket" status={s(t, "status")} />
            <StatusBadge kind="priority" status={s(t, "priority")} />
            {t.isSample ? <SampleBadge /> : null}
            <Link href={`/super-admin/clients/${s(t, "organizationId")}`} className="hover:underline">
              {t.organizationName}
            </Link>
          </span>
        }
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Conversation" description="Replies are visible to the client in their workspace." />
            <ol className="space-y-4 p-5">
              <li className="rounded-xl border border-line bg-white p-4">
                <p className="mb-1 text-xs text-navy/55">
                  {t.createdByName}
                  {t.createdByEmail ? ` · ${t.createdByEmail}` : ""} · {formatDateTime(String(t.createdAt), tz)}
                </p>
                <p className="text-sm whitespace-pre-wrap">{s(t, "description")}</p>
              </li>
              {replies.map((r) => {
                const support = r.authorType === "support";
                return (
                  <li key={String(r.id)} className={cn("rounded-xl border p-4", support ? "ml-8 border-teal-100 bg-teal-50/60" : "mr-8 border-line bg-white")}>
                    <p className="mb-1 text-xs text-navy/55">
                      {s(r, "authorName") || (support ? "RingFlow support" : "Client")} {support ? "(support)" : ""} · {formatDateTime(String(r.createdAt), tz)}
                    </p>
                    <p className="text-sm whitespace-pre-wrap">{s(r, "body")}</p>
                  </li>
                );
              })}
            </ol>
            {!closed ? (
              <CardBody className="border-t border-line">
                <ApiForm action={`${api}/replies`} successMessage="Reply sent." resetOnSuccess>
                  <FormField name="body" id="replyBody" label="Reply to the client">
                    <Textarea id="replyBody" name="body" required maxLength={5000} />
                  </FormField>
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="flex flex-wrap items-end gap-3">
                      <FormField name="setStatus" id="setStatus" label="Then set status">
                        <Select id="setStatus" name="setStatus" defaultValue="awaiting_customer" options={[{ value: "awaiting_customer", label: "Awaiting customer" }, { value: "in_progress", label: "In progress" }, { value: "resolved", label: "Resolved" }]} />
                      </FormField>
                      <Checkbox id="notifyClient" name="notifyClient:bool" defaultChecked label="Notify the client" />
                    </div>
                    <SubmitButton pendingLabel="Sending…">Send reply</SubmitButton>
                  </div>
                </ApiForm>
              </CardBody>
            ) : null}
          </Card>

          <Card className="border-amber-200">
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Lock aria-hidden className="size-4" /> Internal notes
                </span>
              }
              description="Only Super Admins can see these. They are stored separately from client-visible replies."
            />
            {notes.length ? (
              <ul className="divide-y divide-line">
                {notes.map((n) => (
                  <li key={String(n.id)} className="px-5 py-3">
                    <p className="text-xs text-navy/55">
                      {s(n, "authorName") || "Super Admin"} · {formatDateTime(String(n.createdAt), tz)}
                    </p>
                    <p className="text-sm whitespace-pre-wrap">{s(n, "body")}</p>
                  </li>
                ))}
              </ul>
            ) : null}
            <CardBody className="border-t border-line">
              <ApiForm action={`${api}/notes`} successMessage="Note added." resetOnSuccess>
                <FormField name="body" id="noteBody" label="Add a note">
                  <Textarea id="noteBody" name="body" required maxLength={5000} className="min-h-16" />
                </FormField>
                <SubmitButton size="sm" variant="secondary" pendingLabel="Saving…">Add note</SubmitButton>
              </ApiForm>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Manage" />
            <CardBody>
              <ApiForm action={api} method="PATCH" successMessage="Ticket updated.">
                <FormField name="status" id="status" label="Status">
                  <Select id="status" defaultValue={s(t, "status")} options={TICKET_STATUSES.map((v) => ({ value: v, label: titleCase(v) }))} />
                </FormField>
                <FormField name="priority" id="priority" label="Priority">
                  <Select id="priority" defaultValue={s(t, "priority")} options={TICKET_PRIORITIES.map((v) => ({ value: v, label: titleCase(v) }))} />
                </FormField>
                <FormField name="assignedTo" id="assignedTo" label="Assigned to">
                  <Select id="assignedTo" defaultValue={s(t, "assignedTo")} placeholder="Unassigned" options={owners.map((o) => ({ value: o.id, label: o.fullName }))} />
                </FormField>
                <SubmitButton size="sm" pendingLabel="Saving…">Save</SubmitButton>
              </ApiForm>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Details" />
            <CardBody>
              <DetailList
                items={[
                  { label: "Category", value: titleCase(s(t, "category")) },
                  { label: "Opened", value: formatDateTime(String(t.createdAt), tz) },
                  { label: "Last reply", value: t.lastReplyAt ? formatDateTime(String(t.lastReplyAt), tz) : "—" },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="History" />
            {history.length ? (
              <ul className="divide-y divide-line">
                {history.map((h) => (
                  <li key={String(h.id)} className="px-5 py-2.5">
                    <p className="text-sm">{s(h, "summary")}</p>
                    <p className="text-xs text-navy/55">
                      {h.actorName} · {formatDateTime(String(h.createdAt), tz)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-sm text-navy/60">No changes yet.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
