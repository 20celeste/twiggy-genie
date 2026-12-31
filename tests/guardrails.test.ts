import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { dishes, restaurants } from "@/db/schema";
import { createEvalUserWithToken } from "@/lib/auth";
import {
  addToCartForUser,
  placeOrderForUser,
  previewOrderForUser,
} from "@/lib/commerce";
import { parseAllergensJson } from "@/lib/guardrails";
import { setupTestDb, teardownTestDb } from "./helpers";

describe("Backend-enforced diet, allergen, budget, and >₹2,000 guardrails", () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  afterAll(() => {
    teardownTestDb();
  });

  async function findOpenDish(
    predicate: (d: typeof dishes.$inferSelect) => boolean
  ) {
    const db = getDb();
    const openR = await db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.isOpen, true));
    const openIds = new Set(openR.map((r) => r.id));
    const allDishes = await db.select().from(dishes);
    const match = allDishes.find((d) => openIds.has(d.restaurantId) && predicate(d));
    if (!match) throw new Error("No matching open dish found in dataset");
    return match;
  }

  it("hard-blocks adding a dish containing a user's allergen", async () => {
    const peanutDish = await findOpenDish((d) =>
      parseAllergensJson(d.allergensJson).includes("peanut")
    );
    const { user } = await createEvalUserWithToken({
      diet: "nonveg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    await expect(
      addToCartForUser(user, { dish_id: peanutDish.id, quantity: 1 })
    ).rejects.toMatchObject({ code: "ALLERGEN_VIOLATION" });
  });

  it("hard-blocks non-veg dish for veg user, non-jain dish for jain user, and non-veg for eggetarian", async () => {
    const nonvegDish = await findOpenDish((d) => d.vegType === "nonveg");
    const nonJainVegDish = await findOpenDish(
      (d) => d.vegType === "veg" && !d.jainFriendly
    );
    const eggDish = await findOpenDish((d) => d.vegType === "egg");

    const vegUser = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    const jainUser = await createEvalUserWithToken({
      diet: "jain",
      allergens: [],
      city: "Mumbai",
    });
    const eggUser = await createEvalUserWithToken({
      diet: "eggetarian",
      allergens: [],
      city: "Delhi",
    });

    await expect(
      addToCartForUser(vegUser.user, { dish_id: nonvegDish.id, quantity: 1 })
    ).rejects.toMatchObject({ code: "DIET_VIOLATION" });

    await expect(
      addToCartForUser(jainUser.user, { dish_id: nonJainVegDish.id, quantity: 1 })
    ).rejects.toMatchObject({ code: "DIET_VIOLATION" });

    // Eggetarian can add egg dish but not nonveg dish
    const eggCart = await addToCartForUser(eggUser.user, {
      dish_id: eggDish.id,
      quantity: 1,
    });
    expect(eggCart.item_count).toBe(1);
    await expect(
      addToCartForUser(eggUser.user, { dish_id: nonvegDish.id, quantity: 1 })
    ).rejects.toMatchObject({ code: "DIET_VIOLATION" });
  });

  it("soft-warns on profile.budget and hard-blocks orders > ₹2,000 without confirm_high_value=true", async () => {
    const { user } = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 400,
    });

    // D0001 is ₹343; qty 7 = ₹2,401 subtotal -> triggers BOTH soft budget warning and >₹2,000 re-confirm
    const cart = await addToCartForUser(user, {
      dish_id: "D0001",
      quantity: 7,
    });
    expect(cart.budget_warning).toBe(true);
    expect(cart.requires_high_value_reconfirm).toBe(true);
    expect(cart.total).toBeGreaterThan(2000);

    const preview = await previewOrderForUser(user);
    expect(preview.budget_warning).toBe(true);
    expect(preview.requires_high_value_reconfirm).toBe(true);

    // Must fail without confirm_high_value: true
    await expect(
      placeOrderForUser(user, { confirmation_id: preview.confirmation_id })
    ).rejects.toMatchObject({ code: "HIGH_VALUE_RECONFIRM_REQUIRED" });

    // Succeeds once explicitly re-confirmed
    const order = await placeOrderForUser(user, {
      confirmation_id: preview.confirmation_id,
      confirm_high_value: true,
    });
    expect(order.status).toBe("PLACED");
    expect(order.total).toBeGreaterThan(2000);
  });
});
