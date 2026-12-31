"use client";

import React, { useState } from "react";
import { Check, Copy, KeyRound, Plug, X } from "lucide-react";

export function McpConnectModal({ onClose }: { onClose: () => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:3000";
  const mcpUrl = `${origin}/mcp`;

  async function generateToken() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/me", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to generate token.");
        return;
      }
      setToken(data.token);
    } finally {
      setBusy(false);
    }
  }

  async function copy(key: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  const displayToken = token ?? "<YOUR_BEARER_TOKEN>";
  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${displayToken}`,
          },
        },
      },
    },
    null,
    2
  );

  const curlSnippet = `curl -X POST "${mcpUrl}" \\
  -H "Authorization: Bearer ${displayToken}" \\
  -H "Accept: application/json, text/event-stream" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <Plug className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Connect via Remote MCP
              </h2>
              <p className="text-[11px] text-slate-500">
                Streamable HTTP endpoint with per-user Bearer auth
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs max-h-[80vh] overflow-y-auto">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-700">Endpoint URL</div>
            <div className="flex gap-2">
              <code className="flex-1 bg-slate-100 rounded-lg px-3 py-2 font-mono text-slate-800 truncate">
                {mcpUrl}
              </code>
              <button
                type="button"
                onClick={() => copy("url", mcpUrl)}
                className="px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center gap-1"
              >
                {copiedKey === "url" ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                Copy
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-orange-600" />
                Personal Bearer Token
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={generateToken}
                className="px-3 py-1 rounded-lg bg-orange-600 text-white font-medium hover:bg-orange-700 disabled:opacity-50"
              >
                {busy
                  ? "Generating..."
                  : token
                  ? "Regenerate"
                  : "Generate Token"}
              </button>
            </div>
            {token ? (
              <div className="flex gap-2">
                <code className="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono text-[11px] break-all text-slate-800">
                  {token}
                </code>
                <button
                  type="button"
                  onClick={() => copy("token", token)}
                  className="px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100"
                  title="Copy token"
                >
                  {copiedKey === "token" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Tokens are stored only as SHA-256 hashes in the database. Copy
                it once generated.
              </p>
            )}
            {error && <div className="text-rose-600">{error}</div>}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700">
                MCP Client Config Snippet
              </span>
              <button
                type="button"
                onClick={() => copy("cfg", claudeConfig)}
                className="text-orange-700 hover:underline flex items-center gap-1"
              >
                {copiedKey === "cfg" ? (
                  <Check className="w-3 h-3" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                Copy JSON
              </button>
            </div>
            <pre className="bg-slate-900 text-slate-100 rounded-xl p-3 font-mono text-[11px] overflow-x-auto">
              {claudeConfig}
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700">
                Verify with cURL (`tools/list`)
              </span>
              <button
                type="button"
                onClick={() => copy("curl", curlSnippet)}
                className="text-orange-700 hover:underline flex items-center gap-1"
              >
                {copiedKey === "curl" ? (
                  <Check className="w-3 h-3" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                Copy cURL
              </button>
            </div>
            <pre className="bg-slate-900 text-slate-100 rounded-xl p-3 font-mono text-[11px] overflow-x-auto">
              {curlSnippet}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
