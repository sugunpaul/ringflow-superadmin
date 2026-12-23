import "server-only";

import { createTransport } from "nodemailer";
import { serverEnv } from "@/lib/env.server";

/**
 * Transactional email. Without EMAIL_SERVER, development prints the link to
 * the server console (and tests read it from the in-memory outbox);
 * production refuses to continue silently.
 */

let transport: ReturnType<typeof createTransport> | null = null;
let transportUrl: string | undefined;
function getTransport() {
  const url = serverEnv.emailServer;
  if (!url) return null;
  if (!transport || transportUrl !== url) {
    transport = createTransport(url);
    transportUrl = url;
  }
  return transport;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const TEMPLATES = {
  verify_email: {
    subject: "Verify your RingFlow Super Admin email",
    intro: "Confirm your email address to activate your RingFlow Super Admin account. The link expires in 24 hours and can be used once.",
    button: "Verify email",
  },
  reset_password: {
    subject: "Reset your RingFlow Super Admin password",
    intro: "Use the button below to choose a new password. The link expires in 1 hour and can be used once.",
    button: "Choose a new password",
  },
  client_invite: {
    subject: "Your RingFlow workspace is ready",
    intro: "Your organization's RingFlow workspace has been created and you are its Client Admin. Choose a password to get started. The link expires in 7 days.",
    button: "Set up your account",
  },
} as const;

export type MailKind = keyof typeof TEMPLATES;

export interface OutboxItem {
  kind: MailKind;
  to: string;
  link: string;
}

const globalOutbox = globalThis as unknown as { __ringflowSuperAdminOutbox?: OutboxItem[] };
/** Development/test only: emails that were not sent because no SMTP server is configured. */
export function devOutbox(): OutboxItem[] {
  globalOutbox.__ringflowSuperAdminOutbox ??= [];
  return globalOutbox.__ringflowSuperAdminOutbox;
}

export async function sendEmail(kind: MailKind, to: { email: string; name: string }, link: string, extra?: string): Promise<void> {
  const t = getTransport();
  const tpl = TEMPLATES[kind];
  if (!t || !serverEnv.emailFrom) {
    if (serverEnv.isProduction) throw new Error("Email is not configured (EMAIL_SERVER / EMAIL_FROM)");
    devOutbox().push({ kind, to: to.email, link });
    if (!serverEnv.isTest) console.info(`\n[mail:dev] ${tpl.subject} — ${to.email}\n${link}\n`);
    return;
  }
  const name = to.name || "there";
  await t.sendMail({
    from: serverEnv.emailFrom,
    to: to.email,
    subject: tpl.subject,
    text: `Hi ${name},\n\n${extra ? `${extra}\n\n` : ""}${tpl.intro}\n\n${link}\n\nIf you weren't expecting this email, you can ignore it.\n\nRingFlow`,
    html: `<div style="font-family:Arial,sans-serif;color:#1B274A;max-width:520px">
  <p>Hi ${escapeHtml(name)},</p>
  ${extra ? `<p>${escapeHtml(extra)}</p>` : ""}
  <p>${escapeHtml(tpl.intro)}</p>
  <p style="margin:28px 0"><a href="${escapeHtml(link)}" style="background:#0b7a70;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">${escapeHtml(tpl.button)}</a></p>
  <p style="color:#5a6380;font-size:13px">If you weren't expecting this email, you can ignore it.</p>
</div>`,
  });
}
