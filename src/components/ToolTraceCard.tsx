"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, ShieldAlert, CheckCircle2, XCircle, Wrench } from "lucide-react";

export interface ToolTraceItem {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  ok?: boolean;
  durationMs?: number;
  summary?: string;
  errorCode?: string;
  injectionDetected?: boolean;
  injectionReasons?: string[];
  resultPreview?: unknown;
  pending?: boolean;
}

export function ToolTraceCard({ trace }: { trace: ToolTraceItem }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/90 text-xs overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-100 transition-colors"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        )}
        <Wrench className="w-3.5 h-3.5 text-orange-600 shrink-0" />
        <span className="font-mono font-semibold text-slate-800">{trace.tool}</span>
        {trace.pending ? (
          <span className="ml-auto text-slate-500 italic">running...</span>
        ) : trace.ok ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        ) : (
          <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
        )}
        {!trace.pending && trace.summary && (
          <span className="text-slate-600 truncate">{trace.summary}</span>
        )}
        {trace.injectionDetected && (
          <span
            className="ml-auto inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900 px-2 py-0.5 font-medium shrink-0"
            title={`Prompt injection sanitized: ${(trace.injectionReasons ?? []).join(", ")}`}
          >
            <ShieldAlert className="w-3 h-3" />
            Injection Shield
          </span>
        )}
        {!trace.pending && trace.durationMs != null && (
          <span className={`${trace.injectionDetected ? "" : "ml-auto"} text-slate-400 tabular-nums shrink-0`}>
            {trace.durationMs}ms
          </span>
        )}
      </button>

      {open && (
        <div className="border-t border-slate-200 bg-white px-3 py-2 space-y-2">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 mb-0.5">
              Arguments
            </div>
            <pre className="font-mono text-[11px] bg-slate-50 rounded p-2 overflow-x-auto text-slate-700 max-h-36">
              {JSON.stringify(trace.args, null, 2)}
            </pre>
          </div>
          {trace.injectionDetected && (
            <div className="rounded bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-amber-900">
              <strong>Injection Shield:</strong> Untrusted merchant text contained instruction-override pattern(s):{" "}
              <span className="font-mono">{(trace.injectionReasons ?? []).join(", ")}</span>. Stripped and treated strictly as data.
            </div>
          )}
          {trace.resultPreview !== undefined && (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 mb-0.5">
                {trace.ok ? "Result" : `Error (${trace.errorCode ?? "BLOCKED"})`}
              </div>
              <pre className="font-mono text-[11px] bg-slate-50 rounded p-2 overflow-x-auto text-slate-700 max-h-56">
                {JSON.stringify(trace.resultPreview, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
