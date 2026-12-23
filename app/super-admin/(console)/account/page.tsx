import type { Metadata } from "next";
import { Suspense } from "react";
import { ApiForm, FormField, SubmitButton } from "@/components/console/api-form";
import { Card, CardBody, CardHeader, DetailList } from "@/components/ui/card";
import { Input } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDateTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Your account" };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Account />
    </Suspense>
  );
}

async function Account() {
  const session = await requireSuperAdminPage();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Your account" />
      <Card>
        <CardHeader title="Profile" description="Super Admin accounts are managed with the server-side setup script; roles can't be changed from the console." />
        <CardBody>
          <DetailList
            items={[
              { label: "Name", value: session.user.fullName },
              { label: "Email", value: session.user.email },
              { label: "Role", value: "Super Admin" },
              { label: "Session expires", value: formatDateTime(session.expiresAt.toISOString(), "UTC") + " UTC" },
            ]}
          />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Change password" description="Your other sessions are signed out when the password changes." />
        <CardBody>
          <ApiForm action="/api/super-admin/auth/change-password" successMessage="Password changed." resetOnSuccess>
            <FormField name="currentPassword" id="currentPassword" label="Current password">
              <Input id="currentPassword" type="password" autoComplete="current-password" required />
            </FormField>
            <FormField name="password" id="password" label="New password" hint="At least 12 characters, with a letter and a number.">
              <Input id="password" type="password" autoComplete="new-password" required minLength={12} />
            </FormField>
            <FormField name="confirmPassword" id="confirmPassword" label="Confirm new password">
              <Input id="confirmPassword" type="password" autoComplete="new-password" required />
            </FormField>
            <SubmitButton pendingLabel="Saving…">Change password</SubmitButton>
          </ApiForm>
        </CardBody>
      </Card>
    </div>
  );
}
