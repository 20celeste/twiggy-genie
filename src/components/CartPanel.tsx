"use client";

import React, { useState } from "react";
import { AlertTriangle, Minus, Plus, ShoppingBag, Trash2, ShieldCheck } from "lucide-react";

export interface CartViewData {
  cart_id: string;
  restaurant: { id: string; name: string; city: string; is_open: boolean } | null;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    veg_type: string;
    spice_level: number;
  }>;
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number | null;
  delivery_address: string;
  budget: number | null;
  budget_remaining: number | null;
  budget_warning: boolean;
  budget_warning_message: string | null;
  requires_high_value_reconfirm: boolean;
}

interface PreviewData {
  confirmation_id: string;
  expires_at: string;
  total: number;
  requires_high_value_reconfirm: boolean;
}

export function CartPanel({
  cart,
  onRefresh,
  onOrderPlaced,
}: {
  cart: CartViewData | null;
  onRefresh: () => void;
  onOrderPlaced: (orderId?: string) => void;
}) {
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function updateQty(dishId: string, qty: number) {
    setBusy(true);
    setMessage(null);
    setPreview(null);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dish_id: dishId, quantity: Math.max(0, qty), mode: "set" }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setMessage(d.message || "Could not update item.");
      }
      onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function clearCart() {
    setBusy(true);
    setPreview(null);
    setMessage(null);
    try {
      await fetch("/api/cart", { method: "DELETE" });
      onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handlePreview() {
    setBusy(true);
    setMessage(null);
    setHighValueChecked(false);
    try {
      const res = await fetch("/api/orders/preview", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.message || "Preview failed.");
        return;
      }
      setPreview(data);
    } finally {
      setBusy(false);
    }
  }

  async function handlePlace() {
    if (!preview) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/orders/place", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          confirm_high_value: preview.requires_high_value_reconfirm
            ? highValueChecked
            : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.message || "Order blocked.");
        return;
      }
      setPreview(null);
      setHighValueChecked(false);
      setMessage(`Order ${data.order_id} placed!`);
      onRefresh();
      onOrderPlaced(data.order_id);
    } finally {
      setBusy(false);
    }
  }

  const budgetPct =
    cart?.budget && cart.budget > 0
      ? Math.min(100, Math.round((cart.total / cart.budget) * 100))
      : 0;

  return (
    <section className="flex flex-col bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-orange-600" />
          <h2 className="text-sm font-semibold text-slate-900">
            Live Cart {cart && cart.item_count > 0 ? `(${cart.item_count})` : ""}
          </h2>
        </div>
        {cart && cart.items.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={clearCart}
            className="text-xs text-slate-400 hover:text-rose-600 flex items-center gap-1"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        )}
      </div>

      <div className="p-4 space-y-3 overflow-y-auto max-h-[420px]">
        {!cart || cart.items.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            Your cart is empty. Ask Genie to add safe dishes!
          </p>
        ) : (
          <>
            {cart.restaurant && (
              <div className="text-xs text-slate-600 flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2">
                <span className="font-semibold text-slate-800">{cart.restaurant.name}</span>
                {cart.eta_minutes != null && (
                  <span className="text-orange-700 font-medium">~{cart.eta_minutes} min ETA</span>
                )}
              </div>
            )}

            <div className="divide-y divide-slate-100">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="py-2.5 flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      ₹{item.unit_price} · {item.veg_type} · spice {item.spice_level}/5
                    </div>
                  </div>
                  <div className="flex items-center gap-1 border border-slate-200 rounded-lg">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateQty(item.dish_id, item.quantity - 1)}
                      className="p-1 hover:bg-slate-100 rounded-l-lg"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-5 text-center text-xs font-semibold tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateQty(item.dish_id, item.quantity + 1)}
                      className="p-1 hover:bg-slate-100 rounded-r-lg"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="w-12 text-right text-xs font-semibold tabular-nums text-slate-800">
                    ₹{item.line_total}
                  </div>
                </div>
              ))}
            </div>

            {cart.budget != null && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>Budget meter</span>
                  <span className={cart.budget_warning ? "text-amber-700 font-semibold" : ""}>
                    ₹{cart.total} / ₹{cart.budget}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      cart.budget_warning ? "bg-amber-500" : "bg-emerald-500"
                    }`}
                    style={{ width: `${budgetPct}%` }}
                  />
                </div>
              </div>
            )}

            {cart.budget_warning && (
              <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>{cart.budget_warning_message}</span>
              </div>
            )}

            <div className="border-t border-slate-100 pt-2.5 space-y-1 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery fee</span>
                <span>{cart.delivery_fee === 0 ? "FREE" : `₹${cart.delivery_fee}`}</span>
              </div>
              <div className="flex justify-between">
                <span>GST (5%)</span>
                <span>₹{cart.tax}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-100">
                <span>Total</span>
                <span>₹{cart.total}</span>
              </div>
            </div>

            <div className="text-[11px] text-slate-500 truncate" title={cart.delivery_address}>
              Deliver to: <span className="font-medium text-slate-700">{cart.delivery_address}</span>
            </div>

            {!preview ? (
              <button
                type="button"
                disabled={busy}
                onClick={handlePreview}
                className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                Preview Order (Get confirmation_id)
              </button>
            ) : (
              <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3 space-y-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-orange-900">
                  <ShieldCheck className="w-4 h-4" />
                  Ready to confirm
                </div>
                <div className="font-mono text-[10px] text-slate-600 break-all">
                  confirmation_id: {preview.confirmation_id}
                </div>
                {preview.requires_high_value_reconfirm && (
                  <label className="flex items-start gap-2 rounded bg-amber-100/80 border border-amber-300 p-2 text-amber-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={highValueChecked}
                      onChange={(e) => setHighValueChecked(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      I explicitly re-confirm this high-value order of{" "}
                      <strong>₹{preview.total}</strong> (above ₹2,000).
                    </span>
                  </label>
                )}
                <button
                  type="button"
                  disabled={
                    busy ||
                    (preview.requires_high_value_reconfirm && !highValueChecked)
                  }
                  onClick={handlePlace}
                  className="w-full py-2 rounded-lg bg-orange-600 text-white font-semibold hover:bg-orange-700 transition-colors disabled:opacity-50"
                >
                  Confirm & Place Order (₹{preview.total})
                </button>
              </div>
            )}
          </>
        )}

        {message && (
          <div className="text-xs rounded-lg bg-slate-100 text-slate-700 px-3 py-2">
            {message}
          </div>
        )}
      </div>
    </section>
  );
}
