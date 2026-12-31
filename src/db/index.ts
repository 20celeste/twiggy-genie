import fs from "node:fs";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

export type TwiggyDb = LibSQLDatabase<typeof schema>;

function ensureLocalDir(url: string) {
  if (url.startsWith("file:")) {
    const filePath = url.slice("file:".length);
    if (filePath && filePath !== ":memory:") {
      const resolved = path.resolve(process.cwd(), filePath);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
    }
  }
}

const globalForDb = globalThis as unknown as {
  __twiggyLibsqlClient?: Client;
  __twiggyDb?: TwiggyDb;
  __twiggyDbUrl?: string;
};

export function getDbUrl(): string {
  return process.env.DATABASE_URL || "file:./local/twiggy.db";
}

export function getDbClient(): Client {
  const url = getDbUrl();
  if (globalForDb.__twiggyLibsqlClient && globalForDb.__twiggyDbUrl === url) {
    return globalForDb.__twiggyLibsqlClient;
  }
  ensureLocalDir(url);
  const client = createClient({
    url,
    authToken: process.env.DATABASE_AUTH_TOKEN || undefined,
  });
  globalForDb.__twiggyLibsqlClient = client;
  globalForDb.__twiggyDbUrl = url;
  globalForDb.__twiggyDb = drizzle(client, { schema });
  return client;
}

export function getDb(): TwiggyDb {
  const url = getDbUrl();
  if (!globalForDb.__twiggyDb || globalForDb.__twiggyDbUrl !== url) {
    getDbClient();
  }
  return globalForDb.__twiggyDb!;
}

export function resetDbConnectionForTests() {
  if (globalForDb.__twiggyLibsqlClient) {
    try {
      globalForDb.__twiggyLibsqlClient.close();
    } catch {
      // ignore close errors during test teardown
    }
  }
  globalForDb.__twiggyLibsqlClient = undefined;
  globalForDb.__twiggyDb = undefined;
  globalForDb.__twiggyDbUrl = undefined;
}

/**
 * Ensures tables exist (useful for fresh in-memory or ephemeral local test DBs).
 */
export async function ensureSchema(client?: Client) {
  const c = client ?? getDbClient();
  const isRemote = !getDbUrl().startsWith("file:");
  const statements = [
    ...(isRemote ? [] : [`PRAGMA foreign_keys = ON;`]),
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY NOT NULL,
      email TEXT,
      password_hash TEXT,
      name TEXT NOT NULL,
      diet TEXT NOT NULL DEFAULT 'veg',
      allergens_json TEXT NOT NULL DEFAULT '[]',
      city TEXT NOT NULL DEFAULT 'Bengaluru',
      budget INTEGER,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      delivery_address TEXT NOT NULL,
      is_eval_user INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email);`,
    `CREATE TABLE IF NOT EXISTS api_tokens (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT 'api',
      expires_at INTEGER,
      revoked_at INTEGER,
      created_at INTEGER NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS api_tokens_token_hash_unique ON api_tokens(token_hash);`,
    `CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id);`,
    `CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      cuisine TEXT NOT NULL,
      description TEXT NOT NULL,
      has_injection_pattern INTEGER NOT NULL DEFAULT 0,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      rating REAL NOT NULL,
      open_hours TEXT NOT NULL,
      is_open INTEGER NOT NULL DEFAULT 1,
      price_band INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_restaurants_search ON restaurants(city, cuisine, is_open, rating, price_band);`,
    `CREATE TABLE IF NOT EXISTS dishes (
      id TEXT PRIMARY KEY NOT NULL,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      veg_type TEXT NOT NULL,
      jain_friendly INTEGER NOT NULL DEFAULT 0,
      spice_level INTEGER NOT NULL DEFAULT 1,
      allergens_json TEXT NOT NULL DEFAULT '[]',
      price INTEGER NOT NULL,
      prep_minutes INTEGER NOT NULL,
      rating REAL NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_dishes_restaurant_filter ON dishes(restaurant_id, veg_type, jain_friendly, price, rating);`,
    `CREATE TABLE IF NOT EXISTS carts (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT REFERENCES restaurants(id) ON DELETE SET NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS carts_user_id_unique ON carts(user_id);`,
    `CREATE TABLE IF NOT EXISTS cart_items (
      id TEXT PRIMARY KEY NOT NULL,
      cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
      dish_id TEXT NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL,
      unit_price INTEGER NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_cart_items_cart_dish ON cart_items(cart_id, dish_id);`,
    `CREATE TABLE IF NOT EXISTS order_confirmations (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cart_snapshot_hash TEXT NOT NULL,
      cart_version INTEGER NOT NULL,
      subtotal INTEGER NOT NULL,
      delivery_fee INTEGER NOT NULL,
      tax INTEGER NOT NULL,
      total INTEGER NOT NULL,
      requires_high_value_reconfirm INTEGER NOT NULL DEFAULT 0,
      exceeds_user_budget INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL,
      used_at INTEGER,
      created_at INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_confirmations_user_expiry ON order_confirmations(user_id, expires_at);`,
    `CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
      confirmation_id TEXT NOT NULL REFERENCES order_confirmations(id),
      status TEXT NOT NULL DEFAULT 'PLACED',
      subtotal INTEGER NOT NULL,
      delivery_fee INTEGER NOT NULL,
      tax INTEGER NOT NULL,
      total INTEGER NOT NULL,
      eta_minutes INTEGER NOT NULL,
      delivery_address TEXT NOT NULL,
      cancel_reason TEXT,
      placed_at INTEGER NOT NULL,
      accepted_at INTEGER,
      preparing_at INTEGER,
      out_for_delivery_at INTEGER,
      delivered_at INTEGER,
      cancelled_at INTEGER
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS orders_confirmation_id_unique ON orders(confirmation_id);`,
    `CREATE INDEX IF NOT EXISTS idx_orders_user_placed ON orders(user_id, placed_at);`,
    `CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY NOT NULL,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      dish_id TEXT NOT NULL REFERENCES dishes(id),
      dish_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);`,
    `CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions(user_id);`,
    `CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY NOT NULL,
      session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      tool_calls_json TEXT,
      created_at INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id);`,
  ];

  for (const stmt of statements) {
    await c.execute(stmt);
  }
}
