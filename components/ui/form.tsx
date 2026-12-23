import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

// Ported from the Phase 1 website (components/ui/form.tsx), with the teal focus ring.

const controlBase =
  "block w-full rounded-lg border bg-white px-3 text-sm text-navy shadow-xs transition placeholder:text-navy/40 focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:bg-navy-50 disabled:opacity-70";

function controlClasses(invalid: boolean, className?: string) {
  return cn(
    controlBase,
    invalid
      ? "border-red-400 focus:border-red-500 focus:ring-red-100"
      : "border-line hover:border-navy/25 focus:border-teal focus:ring-teal/15",
    className,
  );
}

interface FieldProps {
  id: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  className?: string;
  children: ReactNode;
}

/** Label, control, hint and error message, wired together for screen readers. */
export function Field({ id, label, error, hint, optional, className, children }: FieldProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="flex items-baseline justify-between text-sm font-medium text-navy">
        <span>{label}</span>
        {optional ? <span className="text-xs font-normal text-navy/50">Optional</span> : null}
      </label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-xs text-navy/55">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="flex items-center gap-1.5 text-xs font-medium text-red-600">
          <AlertCircle aria-hidden className="size-3.5 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

function describedBy(id: string, error?: string, hint?: ReactNode) {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

type ControlProps = { id: string; error?: string; hint?: ReactNode };

export function Input({ id, error, hint, className, ...props }: InputHTMLAttributes<HTMLInputElement> & ControlProps) {
  return (
    <input
      id={id}
      name={props.name ?? id}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(id, error, hint)}
      className={controlClasses(Boolean(error), cn("h-10", className))}
      {...props}
    />
  );
}

export function Textarea({ id, error, hint, className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & ControlProps) {
  return (
    <textarea
      id={id}
      name={props.name ?? id}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(id, error, hint)}
      className={controlClasses(Boolean(error), cn("min-h-24 py-2.5", className))}
      {...props}
    />
  );
}

export function Select({
  id,
  error,
  hint,
  className,
  placeholder,
  options,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> &
  ControlProps & { placeholder?: string; options: readonly { value: string; label: string }[] }) {
  return (
    <div className="relative">
      <select
        id={id}
        name={props.name ?? id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={controlClasses(Boolean(error), cn("h-10 appearance-none pr-9", className))}
        {...props}
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <svg
        aria-hidden
        viewBox="0 0 20 20"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-navy/50"
        fill="currentColor"
      >
        <path d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.06l3.71-3.83a.75.75 0 1 1 1.08 1.04l-4.25 4.39a.75.75 0 0 1-1.08 0L5.21 8.27a.75.75 0 0 1 .02-1.06Z" />
      </svg>
    </div>
  );
}

/** A labelled checkbox with an optional description. */
export function Checkbox({
  id,
  label,
  description,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { id: string; label: ReactNode; description?: ReactNode }) {
  return (
    <label htmlFor={id} className={cn("flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-navy-50", props.disabled && "cursor-not-allowed opacity-60", className)}>
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 rounded border-line accent-teal-700"
        {...props}
      />
      <span className="text-sm">
        <span className="font-medium text-navy">{label}</span>
        {description ? <span className="mt-0.5 block text-xs text-navy/60">{description}</span> : null}
      </span>
    </label>
  );
}

export function FormAlert({ tone, children }: { tone: "error" | "info" | "success"; children: ReactNode }) {
  const tones = {
    error: "border-red-200 bg-red-50 text-red-800",
    info: "border-navy-100 bg-navy-50 text-navy",
    success: "border-teal-100 bg-teal-50 text-teal-800",
  };
  const Icon = tone === "success" ? CheckCircle2 : AlertCircle;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-sm", tones[tone])}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={cn("size-4 animate-spin", className)} fill="none">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
