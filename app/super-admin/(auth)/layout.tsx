import { ShieldCheck } from "lucide-react";
import { Logo } from "@/components/brand/logo";

/** Public Super Admin pages: sign in, password reset, email verification. No registration page exists. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-navy">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
        <div className="mb-8 flex justify-center">
          <Logo tone="light" href="/super-admin/login" />
        </div>
        <div className="rounded-2xl bg-white p-6 shadow-xl sm:p-8">{children}</div>
        <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-white/55">
          <ShieldCheck aria-hidden className="size-3.5" />
          Restricted to RingFlow Super Admins. Every sign-in is recorded.
        </p>
      </div>
    </div>
  );
}
