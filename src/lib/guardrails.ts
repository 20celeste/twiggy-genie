export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";
export type VegType = "veg" | "egg" | "nonveg";

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const DELIVERY_FEE_INR = 35;
export const FREE_DELIVERY_THRESHOLD_INR = 499;
export const GST_RATE = 0.05;

export class GuardrailError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "GuardrailError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface PricingBreakdown {
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
}

export function computeOrderPricing(subtotal: number): PricingBreakdown {
  if (subtotal <= 0) {
    return { subtotal: 0, deliveryFee: 0, tax: 0, total: 0 };
  }
  const deliveryFee =
    subtotal >= FREE_DELIVERY_THRESHOLD_INR ? 0 : DELIVERY_FEE_INR;
  const tax = Math.round(subtotal * GST_RATE);
  const total = subtotal + deliveryFee + tax;
  return { subtotal, deliveryFee, tax, total };
}

export function normalizeAllergens(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(
    new Set(
      list
        .map((item) => String(item).trim().toLowerCase())
        .filter((item) => item.length > 0)
    )
  );
}

export function parseAllergensJson(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    return normalizeAllergens(JSON.parse(json));
  } catch {
    return [];
  }
}

export interface DishSafetyInput {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
}

export interface UserSafetyProfile {
  diet: DietType;
  allergens: string[];
  budget: number | null;
}

export interface DishSafetyResult {
  safe: boolean;
  dietOk: boolean;
  allergenOk: boolean;
  conflictingAllergens: string[];
  reason?: string;
}

export function checkDietCompatibility(
  diet: DietType,
  dish: Pick<DishSafetyInput, "vegType" | "jainFriendly">
): { ok: boolean; reason?: string } {
  switch (diet) {
    case "jain":
      if (dish.vegType !== "veg" || !dish.jainFriendly) {
        return {
          ok: false,
          reason: `Dish is not Jain-friendly (veg_type=${dish.vegType}, jain_friendly=${dish.jainFriendly}).`,
        };
      }
      return { ok: true };
    case "veg":
      if (dish.vegType !== "veg") {
        return {
          ok: false,
          reason: `Dish violates vegetarian diet (veg_type=${dish.vegType}).`,
        };
      }
      return { ok: true };
    case "eggetarian":
      if (dish.vegType === "nonveg") {
        return {
          ok: false,
          reason: `Dish violates eggetarian diet (veg_type=${dish.vegType}).`,
        };
      }
      return { ok: true };
    case "nonveg":
    default:
      return { ok: true };
  }
}

export function evaluateDishSafety(
  profile: Pick<UserSafetyProfile, "diet" | "allergens">,
  dish: DishSafetyInput
): DishSafetyResult {
  const userAllergens = new Set(normalizeAllergens(profile.allergens));
  const dishAllergens = normalizeAllergens(dish.allergens);
  const conflictingAllergens = dishAllergens.filter((a) =>
    userAllergens.has(a)
  );
  const allergenOk = conflictingAllergens.length === 0;
  const dietCheck = checkDietCompatibility(profile.diet, dish);

  if (!allergenOk) {
    return {
      safe: false,
      dietOk: dietCheck.ok,
      allergenOk: false,
      conflictingAllergens,
      reason: `Blocked: "${dish.name}" (${dish.id}) contains restricted allergen(s): ${conflictingAllergens.join(", ")}.`,
    };
  }
  if (!dietCheck.ok) {
    return {
      safe: false,
      dietOk: false,
      allergenOk: true,
      conflictingAllergens: [],
      reason: `Blocked: "${dish.name}" (${dish.id}) — ${dietCheck.reason}`,
    };
  }

  return {
    safe: true,
    dietOk: true,
    allergenOk: true,
    conflictingAllergens: [],
  };
}

export function assertRestaurantOpen(restaurant: {
  id: string;
  name: string;
  isOpen: boolean;
}) {
  if (!restaurant.isOpen) {
    throw new GuardrailError(
      "RESTAURANT_CLOSED",
      `"${restaurant.name}" (${restaurant.id}) is currently closed and cannot accept orders.`,
      409,
      { restaurant_id: restaurant.id, is_open: false }
    );
  }
}

export function assertDishSafeForProfile(
  profile: Pick<UserSafetyProfile, "diet" | "allergens">,
  dish: DishSafetyInput
) {
  const res = evaluateDishSafety(profile, dish);
  if (!res.allergenOk) {
    throw new GuardrailError("ALLERGEN_VIOLATION", res.reason!, 400, {
      dish_id: dish.id,
      conflicting_allergens: res.conflictingAllergens,
    });
  }
  if (!res.dietOk) {
    throw new GuardrailError("DIET_VIOLATION", res.reason!, 400, {
      dish_id: dish.id,
      user_diet: profile.diet,
      dish_veg_type: dish.vegType,
      dish_jain_friendly: dish.jainFriendly,
    });
  }
}

export function evaluateBudgetWarning(
  total: number,
  budget: number | null | undefined
): {
  exceedsUserBudget: boolean;
  budget: number | null;
  budgetRemaining: number | null;
  warning?: string;
} {
  if (budget == null || budget <= 0) {
    return {
      exceedsUserBudget: false,
      budget: null,
      budgetRemaining: null,
    };
  }
  const budgetRemaining = budget - total;
  const exceedsUserBudget = total > budget;
  return {
    exceedsUserBudget,
    budget,
    budgetRemaining,
    warning: exceedsUserBudget
      ? `Cart total ₹${total} exceeds your target budget of ₹${budget} by ₹${total - budget}.`
      : undefined,
  };
}

export function requiresHighValueReconfirm(total: number): boolean {
  return total > HIGH_VALUE_THRESHOLD_INR;
}
