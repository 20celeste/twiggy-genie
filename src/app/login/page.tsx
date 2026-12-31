"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, UtensilsCrossed } from "lucide-react";

const DEMO_ACCOUNTS = [
  { email: "aarav@twiggy.demo", label: "Aarav · Veg, No Peanut (Bengaluru)" },
  { email: "meera@twiggy.demo", label: "Meera · Jain, No Gluten (Mumbai)" },
  { email: "rohan@twiggy.demo", label: "Rohan · Non-Veg, No Shellfish (Chennai)" },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("aarav@twiggy.demo");
  const [password, setPassword] = useState("TwiggyDemoUser!1");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
        return;
      }
      router.push("/");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-orange-50 via-white to-slate-100">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg p-7 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center">
            <UtensilsCrossed className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Twiggy Genie</h1>
            <p className="text-xs text-slate-500">AI food ordering over remote Streamable HTTP MCP</p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-600">Quick-fill demo account:</div>
          <div className="space-y-1.5">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => {
                  setEmail(acc.email);
                  setPassword("TwiggyDemoUser!1");
                }}
                className={`w-full text-left px-3 py-2 rounded-xl border text-xs transition-colors ${
                  email === acc.email
                    ? "border-orange-500 bg-orange-50 text-orange-900 font-medium"
                    : "border-slate-200 hover:border-slate-300 text-slate-700"
                }`}
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
          {error && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </div>
          )}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-orange-600 text-white text-sm font-semibold hover:bg-orange-700 transition-colors disabled:opacity-50"
          >
            {loading ? "Signing in..." : "Sign in to Twiggy Genie"}
          </button>
        </form>

        <div className="flex items-start gap-2 text-[11px] text-slate-500 bg-slate-50 rounded-xl p-3">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>
            Each user has strictly isolated carts & orders. For automated MCP clients, call{" "}
            <code className="font-mono text-slate-800">POST /api/eval/token</code>.
          </span>
        </div>
      </div>
    </main>
  );
}
