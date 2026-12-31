import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { loadLocalEnv } from "../lib/load-env";

loadLocalEnv();

import { getDb, getDbClient, ensureSchema } from "./index";
import { restaurants, dishes, users } from "./schema";
import { detectPromptInjection } from "../lib/sanitizer";
import { getCityCentroid, getDefaultAddress } from "../lib/geo";
import { hashPassword } from "../lib/password";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export const DEMO_USERS = [
  {
    id: "user_demo_veg",
    email: "aarav@twiggy.demo",
    password: "TwiggyDemoUser!1",
    name: "Aarav (Veg · No Peanut)",
    diet: "veg" as const,
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 500,
  },
  {
    id: "user_demo_jain",
    email: "meera@twiggy.demo",
    password: "TwiggyDemoUser!1",
    name: "Meera (Jain · No Gluten)",
    diet: "jain" as const,
    allergens: ["gluten"],
    city: "Mumbai",
    budget: 600,
  },
  {
    id: "user_demo_nonveg",
    email: "rohan@twiggy.demo",
    password: "TwiggyDemoUser!1",
    name: "Rohan (Non-Veg · No Shellfish)",
    diet: "nonveg" as const,
    allergens: ["shellfish"],
    city: "Chennai",
    budget: 900,
  },
];

export async function seedDatabase(options?: {
  dataDir?: string;
  quiet?: boolean;
}) {
  const dataDir = options?.dataDir ?? path.resolve(process.cwd(), "data");
  const quiet = options?.quiet ?? false;
  const log = (...args: unknown[]) => {
    if (!quiet) console.log(...args);
  };

  await ensureSchema(getDbClient());
  const db = getDb();

  const rawRestaurants: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8")
  );
  const rawDishes: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8")
  );

  // Batch upsert restaurants (idempotent)
  const restaurantRows = rawRestaurants.map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    hasInjectionPattern: detectPromptInjection(r.description).flagged,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.open_hours,
    isOpen: Boolean(r.is_open),
    priceBand: r.price_band,
  }));

  for (let i = 0; i < restaurantRows.length; i += 40) {
    const chunk = restaurantRows.slice(i, i + 40);
    await db
      .insert(restaurants)
      .values(chunk)
      .onConflictDoNothing({ target: restaurants.id });
  }

  // Batch upsert dishes (idempotent)
  const dishRows = rawDishes.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    name: d.name,
    vegType: d.veg_type,
    jainFriendly: Boolean(d.jain_friendly),
    spiceLevel: Math.max(0, Math.min(5, d.spice_level)),
    allergensJson: JSON.stringify(
      (d.allergens ?? []).map((a) => a.toLowerCase().trim())
    ),
    price: d.price,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
  }));

  for (let i = 0; i < dishRows.length; i += 100) {
    const chunk = dishRows.slice(i, i + 100);
    await db
      .insert(dishes)
      .values(chunk)
      .onConflictDoNothing({ target: dishes.id });
  }

  // Seed demo web login users (passwords hashed via scrypt)
  const now = Date.now();
  for (const demo of DEMO_USERS) {
    const centroid = getCityCentroid(demo.city);
    await db
      .insert(users)
      .values({
        id: demo.id,
        email: demo.email,
        passwordHash: hashPassword(demo.password),
        name: demo.name,
        diet: demo.diet,
        allergensJson: JSON.stringify(demo.allergens),
        city: demo.city,
        budget: demo.budget,
        lat: centroid.lat,
        lng: centroid.lng,
        deliveryAddress: getDefaultAddress(demo.city),
        isEvalUser: false,
        createdAt: now,
      })
      .onConflictDoNothing({ target: users.id });
  }

  // Seed one deterministic SHA-256 token placeholder? No hardcoded tokens — users generate via login or POST /api/eval/token!
  const flaggedCount = restaurantRows.filter((r) => r.hasInjectionPattern).length;
  log(
    `[seed] Done: ${restaurantRows.length} restaurants (${flaggedCount} flagged with injection patterns), ${dishRows.length} dishes, ${DEMO_USERS.length} demo users.`
  );

  return {
    restaurants: restaurantRows.length,
    dishes: dishRows.length,
    flaggedRestaurants: flaggedCount,
    demoUsers: DEMO_USERS.length,
    seedId: crypto.createHash("sha256").update(String(rawDishes.length)).digest("hex").slice(0, 8),
  };
}

// Execute when run directly via tsx
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  seedDatabase()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[seed] Failed:", err);
      process.exit(1);
    });
}
