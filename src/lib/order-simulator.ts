import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { orders } from "@/db/schema";
import { env } from "./env";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const ORDER_LIFECYCLE: Exclude<OrderStatus, "CANCELLED">[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

// Base stage durations in seconds at ORDER_SIMULATOR_SPEED = 1
const BASE_OFFSETS_SEC = {
  ACCEPTED: 20,
  PREPARING: 50,
  OUT_FOR_DELIVERY: 100,
  DELIVERED: 160,
};

export function getStageOffsetsMs(speedMultiplier = env.orderSimulatorSpeed()) {
  const speed = Math.max(0.1, speedMultiplier);
  return {
    accepted: Math.round((BASE_OFFSETS_SEC.ACCEPTED * 1000) / speed),
    preparing: Math.round((BASE_OFFSETS_SEC.PREPARING * 1000) / speed),
    outForDelivery: Math.round(
      (BASE_OFFSETS_SEC.OUT_FOR_DELIVERY * 1000) / speed
    ),
    delivered: Math.round((BASE_OFFSETS_SEC.DELIVERED * 1000) / speed),
  };
}

export function computeSimulatedStatus(
  order: {
    status: OrderStatus;
    placedAt: number;
    cancelledAt: number | null;
  },
  now = Date.now(),
  speedMultiplier = env.orderSimulatorSpeed()
): {
  status: OrderStatus;
  acceptedAt: number | null;
  preparingAt: number | null;
  outForDeliveryAt: number | null;
  deliveredAt: number | null;
  progressPercent: number;
} {
  if (order.status === "CANCELLED" || order.cancelledAt != null) {
    return {
      status: "CANCELLED",
      acceptedAt: null,
      preparingAt: null,
      outForDeliveryAt: null,
      deliveredAt: null,
      progressPercent: 0,
    };
  }

  const offsets = getStageOffsetsMs(speedMultiplier);
  const elapsed = Math.max(0, now - order.placedAt);

  const acceptedAt =
    elapsed >= offsets.accepted ? order.placedAt + offsets.accepted : null;
  const preparingAt =
    elapsed >= offsets.preparing ? order.placedAt + offsets.preparing : null;
  const outForDeliveryAt =
    elapsed >= offsets.outForDelivery
      ? order.placedAt + offsets.outForDelivery
      : null;
  const deliveredAt =
    elapsed >= offsets.delivered ? order.placedAt + offsets.delivered : null;

  let status: OrderStatus = "PLACED";
  let progressPercent = 15;
  if (deliveredAt) {
    status = "DELIVERED";
    progressPercent = 100;
  } else if (outForDeliveryAt) {
    status = "OUT_FOR_DELIVERY";
    progressPercent = 80;
  } else if (preparingAt) {
    status = "PREPARING";
    progressPercent = 55;
  } else if (acceptedAt) {
    status = "ACCEPTED";
    progressPercent = 35;
  }

  return {
    status,
    acceptedAt,
    preparingAt,
    outForDeliveryAt,
    deliveredAt,
    progressPercent,
  };
}

export function canCancelStatus(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}

export async function syncOrderStatus(orderRow: typeof orders.$inferSelect) {
  if (orderRow.status === "CANCELLED" || orderRow.status === "DELIVERED") {
    return orderRow;
  }
  const sim = computeSimulatedStatus(orderRow);
  const changed =
    sim.status !== orderRow.status ||
    sim.acceptedAt !== orderRow.acceptedAt ||
    sim.preparingAt !== orderRow.preparingAt ||
    sim.outForDeliveryAt !== orderRow.outForDeliveryAt ||
    sim.deliveredAt !== orderRow.deliveredAt;

  if (changed) {
    const db = getDb();
    await db
      .update(orders)
      .set({
        status: sim.status,
        acceptedAt: sim.acceptedAt,
        preparingAt: sim.preparingAt,
        outForDeliveryAt: sim.outForDeliveryAt,
        deliveredAt: sim.deliveredAt,
      })
      .where(eq(orders.id, orderRow.id));

    return {
      ...orderRow,
      status: sim.status,
      acceptedAt: sim.acceptedAt,
      preparingAt: sim.preparingAt,
      outForDeliveryAt: sim.outForDeliveryAt,
      deliveredAt: sim.deliveredAt,
    };
  }
  return orderRow;
}
