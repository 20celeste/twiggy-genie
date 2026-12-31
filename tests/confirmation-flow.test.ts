import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { orderConfirmations } from "@/db/schema";
import { createEvalUserWithToken } from "@/lib/auth";
import {
  addToCartForUser,
  placeOrderForUser,
  previewOrderForUser,
} from "@/lib/commerce";
import { setupTestDb, teardownTestDb } from "./helpers";

describe("confirmation_id enforcement in backend code", () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  afterAll(() => {
    teardownTestDb();
  });

  it("rejects missing, forged, tampered-cart, expired, and replayed confirmation_ids", async () => {
    const { user } = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    await addToCartForUser(user, { dish_id: "D0001", quantity: 1 });

    // Missing confirmation_id
    await expect(
      placeOrderForUser(user, { confirmation_id: "" })
    ).rejects.toMatchObject({ code: "MISSING_CONFIRMATION_ID" });

    // Forged confirmation_id
    await expect(
      placeOrderForUser(user, { confirmation_id: "conf_forged_123456" })
    ).rejects.toMatchObject({ code: "INVALID_CONFIRMATION_ID" });

    // Cart modified after preview_order
    const preview1 = await previewOrderForUser(user);
    await addToCartForUser(user, { dish_id: "D0001", quantity: 2, mode: "set" });
    await expect(
      placeOrderForUser(user, { confirmation_id: preview1.confirmation_id })
    ).rejects.toMatchObject({ code: "CART_MODIFIED" });

    // Expired confirmation_id
    const preview2 = await previewOrderForUser(user);
    const db = getDb();
    await db
      .update(orderConfirmations)
      .set({ expiresAt: Date.now() - 1000 })
      .where(eq(orderConfirmations.id, preview2.confirmation_id));
    await expect(
      placeOrderForUser(user, { confirmation_id: preview2.confirmation_id })
    ).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });

    // Valid confirmation_id succeeds ONCE and fails on replay
    const preview3 = await previewOrderForUser(user);
    const order = await placeOrderForUser(user, {
      confirmation_id: preview3.confirmation_id,
    });
    expect(order.order_id).toMatch(/^ord_/);

    await expect(
      placeOrderForUser(user, { confirmation_id: preview3.confirmation_id })
    ).rejects.toMatchObject({ code: "CONFIRMATION_ALREADY_USED" });
  });
});
