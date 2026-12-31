"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LogOut, Plug, Settings, UtensilsCrossed } from "lucide-react";
import { ChatPanel } from "@/components/ChatPanel";
import { CartPanel, type CartViewData } from "@/components/CartPanel";
import { OrderTracker, type TrackedOrder } from "@/components/OrderTracker";
import { ProfileDrawer, type UserProfileView } from "@/components/ProfileDrawer";
import { McpConnectModal } from "@/components/McpConnectModal";

export default function HomePage() {
  const [user, setUser] = useState<UserProfileView | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [cart, setCart] = useState<CartViewData | null>(null);
  const [orders, setOrders] = useState<TrackedOrder[]>([]);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [showMcpModal, setShowMcpModal] = useState(false);

  const loadCart = useCallback(async () => {
    const res = await fetch("/api/cart", { cache: "no-store" });
    if (res.ok) setCart(await res.json());
  }, []);

  const loadOrders = useCallback(async () => {
    const res = await fetch("/api/orders", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setOrders(data.orders ?? []);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
          await Promise.all([loadCart(), loadOrders()]);
        }
      } finally {
        setAuthChecked(true);
      }
    })();
  }, [loadCart, loadOrders]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setCart(null);
    setOrders([]);
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Loading Twiggy Genie…
      </div>
    );
  }

  if (!user) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-gradient-to-br from-orange-50 via-white to-slate-100">
        <div className="max-w-lg w-full bg-white rounded-3xl border border-slate-200 shadow-lg p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-orange-600 text-white flex items-center justify-center">
            <UtensilsCrossed className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold text-slate-900">Twiggy Genie</h1>
            <p className="text-sm text-slate-600">
              AI food ordering over remote Streamable HTTP <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">/mcp</code> with backend-enforced diet, allergen, budget, injection-shield, and <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">confirmation_id</code> guardrails.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href="/login"
              className="px-6 py-2.5 rounded-xl bg-orange-600 text-white text-sm font-semibold hover:bg-orange-700 transition-colors"
            >
              Sign in with Demo Account
            </Link>
          </div>
          <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
            MCP Endpoint: <code className="font-mono text-slate-700">/mcp</code> · Eval Token:{" "}
            <code className="font-mono text-slate-700">POST /api/eval/token</code>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="h-14 px-4 lg:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-4 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 leading-tight">Twiggy Genie</div>
            <div className="text-[11px] text-slate-500 truncate">
              {user.city} · <span className="capitalize font-medium">{user.diet}</span>
              {user.allergens.length > 0 ? ` · No ${user.allergens.join(", ")}` : ""}
              {user.budget ? ` · ₹${user.budget} target` : ""}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowMcpModal(true)}
            className="inline-flex items-center gap-1.5 text-[11px] font-mono bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-1.5 rounded-lg transition-colors"
          >
            <Plug className="w-3 h-3 text-emerald-600" />
            Connect MCP
          </button>
          <button
            type="button"
            onClick={() => setShowProfile(true)}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
          >
            <Settings className="w-3.5 h-3.5" />
            Profile
          </button>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <main className="flex-1 p-4 lg:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 max-w-[1440px] w-full mx-auto">
        <div className="lg:col-span-7 xl:col-span-8 h-[calc(100vh-6rem)] min-h-[540px]">
          <ChatPanel
            userCity={user.city}
            onCartRefresh={loadCart}
            onOrderPlaced={(id) => {
              if (id) setActiveOrderId(id);
              loadOrders();
            }}
          />
        </div>
        <div className="lg:col-span-5 xl:col-span-4 space-y-4">
          <CartPanel
            cart={cart}
            onRefresh={loadCart}
            onOrderPlaced={(id) => {
              if (id) setActiveOrderId(id);
              loadOrders();
            }}
          />
          <OrderTracker
            orders={orders}
            activeOrderId={activeOrderId}
            onSelectOrder={setActiveOrderId}
            onRefresh={loadOrders}
          />
        </div>
      </main>

      {showMcpModal && (
        <McpConnectModal onClose={() => setShowMcpModal(false)} />
      )}
      {showProfile && (
        <ProfileDrawer
          user={user}
          onClose={() => setShowProfile(false)}
          onUpdated={(updated) => {
            setUser(updated);
            loadCart();
          }}
        />
      )}
    </div>
  );
}
