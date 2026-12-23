"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Field, FormAlert, Spinner } from "@/components/ui/form";
import { ApiRequestError, apiRequest } from "@/lib/client/api";
import { cn } from "@/lib/utils";

/**
 * A form that sends JSON to a Super Admin API route. Field names map to JSON:
 *   name="platform.name"   → { platform: { name } }   (nested)
 *   name="features[]"      → { features: [...] }       (checked boxes / multiple)
 *   name="days:number"     → { days: 7 }               (empty → omitted)
 *   name="completed:bool"  → { completed: true }       (checkbox or "true"/"false")
 * The server validates everything again; this is only for a good experience.
 */

const FieldErrorsContext = createContext<Record<string, string>>({});

export function FieldError({ name }: { name: string }) {
  const message = useContext(FieldErrorsContext)[name];
  if (!message) return null;
  return (
    <p className="flex items-center gap-1.5 text-xs font-medium text-red-600">
      <AlertCircle aria-hidden className="size-3.5 shrink-0" />
      {message}
    </p>
  );
}

/**
 * A labelled field whose error comes from the surrounding ApiForm. `name` is the
 * JSON path the server reports errors under (e.g. "platform.name").
 */
export function FormField({ name, id, label, hint, optional, className, children }: { name: string; id: string; label: string; hint?: ReactNode; optional?: boolean; className?: string; children: ReactNode }) {
  const error = useContext(FieldErrorsContext)[name];
  return (
    <Field id={id} label={label} hint={hint} optional={optional} error={error} className={className}>
      {children}
    </Field>
  );
}

/** Replaces {field} placeholders with values from the response, e.g. "/super-admin/clients/{id}". */
function fill(template: string, data: unknown): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = (data as Record<string, unknown> | null)?.[key];
    return typeof value === "string" || typeof value === "number" ? encodeURIComponent(String(value)) : "";
  });
}

function setPath(target: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split(".");
  let node = target;
  for (const part of parts.slice(0, -1)) {
    node[part] ??= {};
    node = node[part] as Record<string, unknown>;
  }
  node[parts[parts.length - 1]!] = value;
}

export function formToJson(form: HTMLFormElement): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const arrays = new Map<string, unknown[]>();
  for (const el of Array.from(form.elements)) {
    const input = el as HTMLInputElement;
    if (!input.name || input.disabled || input.type === "submit" || input.type === "button") continue;
    let name = input.name;
    let kind: "string" | "number" | "bool" = "string";
    if (name.endsWith(":number")) {
      kind = "number";
      name = name.slice(0, -7);
    } else if (name.endsWith(":bool")) {
      kind = "bool";
      name = name.slice(0, -5);
    }
    const isArray = name.endsWith("[]");
    if (isArray) name = name.slice(0, -2);
    if (input.type === "radio" && !input.checked) continue;
    let value: unknown;
    if (input.type === "checkbox") {
      if (isArray) {
        if (!input.checked) {
          if (!arrays.has(name)) arrays.set(name, []);
          continue;
        }
        value = input.value;
      } else {
        value = kind === "bool" || input.value === "on" ? input.checked : input.checked ? input.value : null;
      }
    } else if (el instanceof HTMLSelectElement && el.multiple) {
      arrays.set(name, Array.from(el.selectedOptions).map((o) => o.value));
      continue;
    } else {
      value = input.value;
      if (kind === "number") {
        if (value === "") continue;
        value = Number(value);
      } else if (kind === "bool") {
        value = value === "true" || value === "on";
      }
    }
    if (isArray) {
      const list = arrays.get(name) ?? [];
      list.push(value);
      arrays.set(name, list);
    } else {
      setPath(out, name, value);
    }
  }
  for (const [name, list] of arrays) setPath(out, name, list);
  return out;
}

export interface ApiFormProps {
  action: string;
  method?: "POST" | "PUT" | "PATCH" | "DELETE";
  children: ReactNode;
  className?: string;
  /** Where to go after success; "{id}" etc. are filled from the response. Default: refresh the current page. */
  redirectTo?: string | ((data: unknown) => string);
  successMessage?: string | ((data: unknown) => string);
  /** Asked with window.confirm before sending. */
  confirm?: string;
  /** Extra values merged into the body. */
  extra?: Record<string, unknown>;
  resetOnSuccess?: boolean;
  onSuccess?: (data: unknown) => void;
}

export function ApiForm({ action, method = "POST", children, className, redirectTo, successMessage, confirm, extra, resetOnSuccess, onSuccess }: ApiFormProps) {
  const router = useRouter();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const form = event.currentTarget;
    const body = { ...formToJson(form), ...(extra ?? {}) };
    setError(null);
    setSuccess(null);
    setFieldErrors({});
    startTransition(async () => {
      try {
        const data = await apiRequest(action, { method, body });
        if (resetOnSuccess) form.reset();
        onSuccess?.(data);
        if (successMessage) setSuccess(typeof successMessage === "function" ? successMessage(data) : fill(successMessage, data));
        if (redirectTo) router.push(typeof redirectTo === "function" ? redirectTo(data) : fill(redirectTo, data));
        else router.refresh();
      } catch (e) {
        if (e instanceof ApiRequestError) {
          setFieldErrors(e.fieldErrors);
          setError(Object.keys(e.fieldErrors).length ? "Please correct the highlighted fields." : e.message);
        } else {
          setError("Something went wrong. Please try again.");
        }
      }
    });
  }

  return (
    <FieldErrorsContext.Provider value={fieldErrors}>
      <form onSubmit={onSubmit} className={cn("space-y-4", className)} noValidate aria-busy={pending}>
        {error ? <FormAlert tone="error">{error}</FormAlert> : null}
        {success ? <FormAlert tone="success">{success}</FormAlert> : null}
        <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
      </form>
    </FieldErrorsContext.Provider>
  );
}

const PendingContext = createContext(false);

/** Submit button that shows progress while its ApiForm is sending. */
export function SubmitButton({ children, pendingLabel, ...props }: ButtonProps & { pendingLabel?: string }) {
  const pending = useContext(PendingContext);
  return (
    <Button type="submit" disabled={pending || props.disabled} {...props}>
      {pending ? <Spinner /> : null}
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}
