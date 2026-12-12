"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, CircleCheckBig, Copy, ExternalLink, Printer } from "lucide-react";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";

export interface SummaryRow {
  label: string;
  value: React.ReactNode;
}

export function Confirmation({
  kind,
  reference,
  duplicate,
  rows,
  nextSteps,
  t,
  common,
  locale,
  onReset,
}: {
  kind: "abstract" | "project";
  reference: string;
  duplicate: boolean;
  rows: SummaryRow[];
  nextSteps: string;
  t: Dictionary["forms"]["confirmation"];
  common: Dictionary["common"];
  locale: string;
  onReset: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <section aria-labelledby="confirm-title" className="card overflow-hidden" tabIndex={-1} id="confirmation">
      <div className="bg-navy-900 px-6 py-8 text-white md:px-10 md:py-10">
        <p className="flex items-center gap-2 text-brass-300">
          <CircleCheckBig className="size-5" aria-hidden="true" />
          <span className="text-sm font-medium">{kind === "abstract" ? t.abstractSubtitle : t.projectSubtitle}</span>
        </p>
        <h2 id="confirm-title" className="mt-3 text-2xl font-semibold md:text-3xl">
          {t.title}
        </h2>
        <p className="mt-6 text-sm text-navy-200">{t.referenceLabel}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <p className="text-[clamp(1.75rem,5vw,2.5rem)] font-semibold tracking-wider tabular-nums ltr-isolate" data-testid="reference-code">
            {reference}
          </p>
          <button
            type="button"
            className="btn btn-sm border border-white/40 text-white hover:bg-white/10 no-print"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(reference);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                /* clipboard unavailable */
              }
            }}
          >
            {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            <span aria-live="polite">{copied ? common.copied : common.copy}</span>
          </button>
        </div>
      </div>

      <div className="space-y-8 px-6 py-8 md:px-10">
        {duplicate && (
          <p className="rounded-md bg-brass-100 px-4 py-3 text-sm font-medium text-brass-600" role="status">
            {t.duplicateNotice}
          </p>
        )}
        <p className="max-w-[60ch] text-md">{nextSteps}</p>

        <div>
          <h3 className="text-md font-semibold text-navy-900">{t.summary}</h3>
          <dl className="mt-4 divide-y divide-line border-y border-line">
            {rows.map((row) => (
              <div key={row.label} className="grid gap-1 py-3 sm:grid-cols-[12rem_1fr] sm:gap-4">
                <dt className="text-sm text-muted">{row.label}</dt>
                <dd className="text-sm text-ink [overflow-wrap:anywhere]">{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="flex flex-wrap gap-3 no-print">
          <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
            <Printer className="size-4" aria-hidden="true" />
            {common.print}
          </button>
          <button type="button" className="btn btn-quiet" onClick={onReset}>
            {t.submitAnother}
          </button>
          <Link href={`/${locale}`} className="btn btn-quiet">
            {t.backHome}
          </Link>
        </div>
      </div>
    </section>
  );
}

export function ExternalUrl({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-navy-700 underline underline-offset-4 ltr-isolate">
      {href}
      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
    </a>
  );
}
