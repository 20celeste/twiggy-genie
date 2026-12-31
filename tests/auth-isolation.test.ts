import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEvalUserWithToken } from "@/lib/auth";
import {
  addToCartForUser,
  cancelOrderForUser,
  placeOrderForUser,
  previewOrderForUser,
  trackOrderForUser,
  viewCartForUser,
} from "@/lib/commerce";
import { setupTestDb, teardownTestDb } from "./helpers";

describe("Strict per-user auth isolation", () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  afterAll(() => {
    teardownTestDb();
  });

  it("isolates carts, confirmation_ids, and orders between two users", async () => {
    const alice = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000,
    });
    const bob = await createEvalUserWithToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000,
    });

    // Alice adds D0001 (Mysore Masala Dosa at R001)
    await addToCartForUser(alice.user, { dish_id: "D0001", quantity: 1 });
    const aliceCart = await viewCartForUser(alice.user);
    const bobCart = await viewCartForUser(bob.user);

    expect(aliceCart.item_count).toBe(1);
    expect(bobCart.item_count).toBe(0);

    // Alice previews order; Bob MUST NOT be able to use Alice's confirmation_id
    const preview = await previewOrderForUser(alice.user);
    await expect(
      placeOrderForUser(bob.user, { confirmation_id: preview.confirmation_id })
    ).rejects.toMatchObject({ code: "INVALID_CONFIRMATION_ID" });

    // Alice places order; Bob MUST NOT be able to track or cancel Alice's order
    const order = await placeOrderForUser(alice.user, {
      confirmation_id: preview.confirmation_id,
    });

    await expect(trackOrderForUser(bob.user, order.order_id)).rejects.toMatchObject(
      { code: "ORDER_NOT_FOUND" }
    );
    await expect(
      cancelOrderForUser(bob.user, order.order_id, "unauthorized attempt")
    ).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });

    // Alice can track her own order
    const tracked = await trackOrderForUser(alice.user, order.order_id);
    expect(tracked.order_id).toBe(order.order_id);
  });
});
