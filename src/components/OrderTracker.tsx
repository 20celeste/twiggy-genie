"use client";

import React, { useEffect, useState } from "react";
import { Check, Clock, MapPin, PackageX, Truck } from "lucide-react";

export interface TrackedOrder {
  order_id: string;
  status:
    | "PLACED"
    | "ACCEPTED"
    | "PREPARING"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "CANCELLED";
  progress_percent: number;
  can_cancel: boolean;
  restaurant: { id: string; name: string; city: string };
  total: number;
  eta_minutes: number;
  delivery_address: string;
  cancel_reason: string | null;
}

const STEPS = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "On the way" },
  { key: "DELIVERED", label: "Delivered" },
] as const;

export function OrderTracker({
  activeOrderId,
  onSelectOrder,
  orders,
  onRefresh,
}: {
  activeOrderId: string | null;
  orders: TrackedOrder[];
  onSelectOrder: (id: string) => void;
  onRefresh: () => void;
}) {
  const [liveOrder, setLiveOrder] = useState<TrackedOrder | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedId = activeOrderId || orders[0]?.order_id || null;

  useEffect(() => {
    if (!selectedId) {
      setLiveOrder(null);
      return;
    }
    const initial = orders.find((o) => o.order_id === selectedId) ?? null;
    if (initial) setLiveOrder(initial);

    const es = new EventSource(`/api/orders/${selectedId}/stream`);
    es.addEventListener("order_update", (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data) as TrackedOrder;
        setLiveOrder(data);
      } catch {
        // ignore parse errors
      }
    });
    es.addEventListener("error", () => {
      es.close();
    });
    return () => es.close();
  }, [selectedId, orders]);

  async function handleCancel(orderId: string) {
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled from live tracker" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Could not cancel order.");
        return;
      }
      setLiveOrder(data);
      onRefresh();
    } finally {
      setCancelling(false);
    }
  }

  const currentIdx = liveOrder
    ? STEPS.findIndex((s) => s.key === liveOrder.status)
    : -1;

  return (
    <section className="flex flex-col bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Truck className="w-4 h-4 text-orange-600" />
          <h2 className="text-sm font-semibold text-slate-900">Live Order Tracker</h2>
        </div>
        {liveOrder && (
          <span className="text-[10px] font-mono uppercase tracking-wide px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
            SSE Live
          </span>
        )}
      </div>

      <div className="p-4 space-y-3">
        {orders.length > 1 && (
          <select
            value={selectedId ?? ""}
            onChange={(e) => onSelectOrder(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
          >
            {orders.map((o) => (
              <option key={o.order_id} value={o.order_id}>
                {o.order_id} · {o.restaurant.name} (₹{o.total}) — {o.status}
              </option>
            ))}
          </select>
        )}

        {!liveOrder ? (
          <p className="text-sm text-slate-500 py-5 text-center">
            No active orders yet. Confirm a preview to watch live status updates!
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-mono text-slate-500">{liveOrder.order_id}</div>
                <div className="text-sm font-semibold text-slate-900">
                  {liveOrder.restaurant.name} · ₹{liveOrder.total}
                </div>
              </div>
              <div className="text-right">
                <div className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 bg-orange-50 px-2.5 py-1 rounded-full">
                  <Clock className="w-3.5 h-3.5" />
                  {liveOrder.status === "DELIVERED"
                    ? "Arrived"
                    : liveOrder.status === "CANCELLED"
                    ? "Cancelled"
                    : `${liveOrder.eta_minutes} min ETA`}
                </div>
              </div>
            </div>

            {liveOrder.status === "CANCELLED" ? (
              <div className="flex items-center gap-2 rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
                <PackageX className="w-4 h-4 shrink-0" />
                <span>
                  Order cancelled{liveOrder.cancel_reason ? `: ${liveOrder.cancel_reason}` : "."}
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-orange-500 transition-all duration-500"
                    style={{ width: `${liveOrder.progress_percent}%` }}
                  />
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {STEPS.map((step, i) => {
                    const done = i <= currentIdx;
                    return (
                      <div key={step.key} className="text-center">
                        <div
                          className={`mx-auto w-5 h-5 rounded-full flex items-center justify-center text-[10px] mb-1 ${
                            done
                              ? "bg-orange-600 text-white"
                              : "bg-slate-100 text-slate-400"
                          }`}
                        >
                          {done ? <Check className="w-3 h-3" /> : i + 1}
                        </div>
                        <div
                          className={`text-[10px] leading-tight ${
                            done ? "text-slate-900 font-medium" : "text-slate-400"
                          }`}
                        >
                          {step.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{liveOrder.delivery_address}</span>
            </div>

            {liveOrder.can_cancel && (
              <button
                type="button"
                disabled={cancelling}
                onClick={() => handleCancel(liveOrder.order_id)}
                className="w-full py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-medium hover:bg-rose-50 transition-colors disabled:opacity-50"
              >
                {cancelling ? "Cancelling..." : "Cancel Order"}
              </button>
            )}

            {error && (
              <div className="text-xs text-rose-700 bg-rose-50 rounded p-2">{error}</div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
