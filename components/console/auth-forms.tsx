"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormAlert, Input, Spinner } from "@/components/ui/form";
import { ApiRequestError, apiRequest } from "@/lib/client/api";

function useSubmit() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const run = (fn: () => Promise<void>) => {
    setError(null);
    setFieldErrors({});
    start(async () => {
      try {
        await fn();
      } catch (e) {
        if (e instanceof ApiRequestError) {
          setFieldErrors(e.fieldErrors);
          setError(Object.keys(e.fieldErrors).length ? "Please correct the highlighted fields." : e.message);
          return;
        }
        setError("Something went wrong. Please try again.");
      }
    });
  };
  return { pending, error, fieldErrors, run, setError };
}

/** Only same-site paths inside the console are accepted as post-login destinations. */
function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/super-admin/") || value.startsWith("//") || value.includes("\\") || value.startsWith("/super-admin/login")) return "/super-admin/dashboard";
  return value;
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { pending, error, fieldErrors, run } = useSubmit();
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const notice =
    params.get("error") === "forbidden"
      ? "That account doesn't have Super Admin access."
      : params.get("signedOut")
        ? "You've been signed out."
        : params.get("reset")
          ? "Your password was reset. Sign in with the new password."
          : null;

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const email = String(data.get("email") ?? "");
    setUnverifiedEmail(null);
    setResent(false);
    run(async () => {
      try {
        await apiRequest("/api/super-admin/auth/login", { body: { email, password: String(data.get("password") ?? "") } });
      } catch (err) {
        if (err instanceof ApiRequestError && err.code === "email_unverified") setUnverifiedEmail(email);
        throw err;
      }
      router.replace(safeNext(params.get("next")));
      router.refresh();
    });
  }

  async function resend() {
    if (!unverifiedEmail) return;
    try {
      await apiRequest("/api/super-admin/auth/resend-verification", { body: { email: unverifiedEmail } });
    } finally {
      setResent(true);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div>
        <h1 className="font-display text-2xl font-bold">Super Admin sign in</h1>
        <p className="mt-1 text-sm text-navy/60">Manage RingFlow clients, billing and support.</p>
      </div>
      {notice && !error ? <FormAlert tone="info">{notice}</FormAlert> : null}
      {error ? (
        <FormAlert tone="error">
          {error}
          {unverifiedEmail ? (
            <span className="mt-1 block">
              {resent ? (
                "If that address needs verifying, a new link is on its way."
              ) : (
                <button type="button" onClick={resend} className="font-semibold underline">
                  Send a new verification link
                </button>
              )}
            </span>
          ) : null}
        </FormAlert>
      ) : null}
      <Field id="email" label="Email" error={fieldErrors.email}>
        <Input id="email" type="email" autoComplete="username" required error={fieldErrors.email} />
      </Field>
      <Field id="password" label="Password" error={fieldErrors.password}>
        <Input id="password" type="password" autoComplete="current-password" required error={fieldErrors.password} />
      </Field>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? <Spinner /> : null} Sign in
      </Button>
      <p className="text-center text-sm">
        <Link href="/super-admin/forgot-password" className="font-semibold text-teal-700 hover:underline">
          Forgot your password?
        </Link>
      </p>
    </form>
  );
}

export function ForgotPasswordForm() {
  const { pending, error, fieldErrors, run } = useSubmit();
  const [done, setDone] = useState(false);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "");
    run(async () => {
      await apiRequest("/api/super-admin/auth/forgot-password", { body: { email } });
      setDone(true);
    });
  }
  if (done) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-bold">Check your email</h1>
        <p className="text-sm text-navy/70">If that address belongs to a Super Admin, we&apos;ve sent a link to reset the password. It expires in 1 hour.</p>
        <Link href="/super-admin/login" className="text-sm font-semibold text-teal-700 hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div>
        <h1 className="font-display text-2xl font-bold">Reset your password</h1>
        <p className="mt-1 text-sm text-navy/60">Enter your Super Admin email and we&apos;ll send a reset link.</p>
      </div>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <Field id="email" label="Email" error={fieldErrors.email}>
        <Input id="email" type="email" autoComplete="username" required error={fieldErrors.email} />
      </Field>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? <Spinner /> : null} Send reset link
      </Button>
      <p className="text-center text-sm">
        <Link href="/super-admin/login" className="font-semibold text-teal-700 hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const { pending, error, fieldErrors, run } = useSubmit();
  if (!token) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-bold">This link isn&apos;t valid</h1>
        <p className="text-sm text-navy/70">Request a new password reset link.</p>
        <Link href="/super-admin/forgot-password" className="text-sm font-semibold text-teal-700 hover:underline">
          Request a new link
        </Link>
      </div>
    );
  }
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    run(async () => {
      await apiRequest("/api/super-admin/auth/reset-password", { body: { token, password: String(data.get("password") ?? ""), confirmPassword: String(data.get("confirmPassword") ?? "") } });
      router.replace("/super-admin/login?reset=1");
    });
  }
  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div>
        <h1 className="font-display text-2xl font-bold">Choose a new password</h1>
        <p className="mt-1 text-sm text-navy/60">At least 12 characters, with a letter and a number. You&apos;ll be signed out everywhere else.</p>
      </div>
      {error ? (
        <FormAlert tone="error">
          {error}{" "}
          {error.includes("expired") ? (
            <Link href="/super-admin/forgot-password" className="font-semibold underline">
              Request a new link
            </Link>
          ) : null}
        </FormAlert>
      ) : null}
      <Field id="password" label="New password" error={fieldErrors.password}>
        <Input id="password" type="password" autoComplete="new-password" required minLength={12} error={fieldErrors.password} />
      </Field>
      <Field id="confirmPassword" label="Confirm new password" error={fieldErrors.confirmPassword}>
        <Input id="confirmPassword" type="password" autoComplete="new-password" required error={fieldErrors.confirmPassword} />
      </Field>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? <Spinner /> : null} Reset password
      </Button>
    </form>
  );
}

export function VerifyEmailForm() {
  const token = useSearchParams().get("token") ?? "";
  const { pending, error, run } = useSubmit();
  const [done, setDone] = useState(false);
  if (done) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-bold">Email verified</h1>
        <p className="text-sm text-navy/70">Your Super Admin account is ready.</p>
        <Link href="/super-admin/login" className="text-sm font-semibold text-teal-700 hover:underline">
          Sign in
        </Link>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-bold">Verify your email</h1>
      {!token ? (
        <FormAlert tone="error">This link isn&apos;t valid. Sign in to request a new one.</FormAlert>
      ) : (
        <>
          <p className="text-sm text-navy/70">Confirm that this email address belongs to you to activate your Super Admin account.</p>
          {error ? <FormAlert tone="error">{error}</FormAlert> : null}
          {/* A button (POST), so email link scanners can't use the link up by visiting it. */}
          <Button
            className="w-full"
            disabled={pending}
            onClick={() =>
              run(async () => {
                await apiRequest("/api/super-admin/auth/verify-email", { body: { token } });
                setDone(true);
              })
            }
          >
            {pending ? <Spinner /> : null} Verify my email
          </Button>
        </>
      )}
      <p className="text-center text-sm">
        <Link href="/super-admin/login" className="font-semibold text-teal-700 hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
