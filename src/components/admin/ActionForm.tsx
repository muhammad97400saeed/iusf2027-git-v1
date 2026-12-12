"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { CircleAlert, CircleCheck } from "lucide-react";
import { initialActionState, type ActionState } from "@/lib/action-state";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

/**
 * Admin form bound to a server action through useActionState. Shows the
 * action's message inline (announced to screen readers) and can reset itself
 * after a successful create.
 */
export function ActionForm({
  action,
  locale,
  children,
  className = "",
  resetOnSuccess = false,
  confirm,
  hidden,
  messagePosition = "bottom",
  encType,
}: {
  action: Action;
  locale: string;
  children: React.ReactNode | ((state: ActionState) => React.ReactNode);
  className?: string;
  resetOnSuccess?: boolean;
  confirm?: string;
  hidden?: Record<string, string>;
  messagePosition?: "top" | "bottom" | "none";
  encType?: "multipart/form-data";
}) {
  const [state, formAction] = useActionState(action, initialActionState);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok && resetOnSuccess && state.ts) ref.current?.reset();
  }, [state, resetOnSuccess]);

  const message = state.ts > 0 && state.message && messagePosition !== "none" && (
    <p
      role="status"
      key={state.ts}
      className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${
        state.ok ? "bg-verdigris-100 text-verdigris-700" : "bg-danger-50 text-danger-700"
      }`}
    >
      {state.ok ? <CircleCheck className="size-4 shrink-0" aria-hidden="true" /> : <CircleAlert className="size-4 shrink-0" aria-hidden="true" />}
      {state.message}
    </p>
  );

  return (
    <form
      ref={ref}
      action={formAction}
      encType={encType}
      className={className}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      <input type="hidden" name="locale" value={locale} />
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {messagePosition === "top" && message}
      {typeof children === "function" ? children(state) : children}
      {messagePosition === "bottom" && message && <div className="mt-3">{message}</div>}
    </form>
  );
}

export function SubmitButton({
  children,
  pendingLabel,
  className = "btn btn-primary",
  name,
  value,
}: {
  children: React.ReactNode;
  pendingLabel?: string;
  className?: string;
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} name={name} value={value}>
      {pending && <span className="size-4 animate-spin rounded-full border-2 border-current/30 border-t-current" aria-hidden="true" />}
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}
