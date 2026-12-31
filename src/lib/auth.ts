import crypto from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb, ensureSchema, getDbClient } from "@/db";
import { apiTokens, users } from "@/db/schema";
import { env } from "./env";
import {
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  verifyPassword,
} from "./password";
import { getCityCentroid, getDefaultAddress, normalizeCity } from "./geo";
import {
  type DietType,
  normalizeAllergens,
  parseAllergensJson,
} from "./guardrails";

export const SESSION_COOKIE_NAME = "twiggy_session";

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  name: string;
  diet: DietType;
  allergens: string[];
  city: string;
  budget: number | null;
  lat: number;
  lng: number;
  deliveryAddress: string;
  isEvalUser: boolean;
}

export function mapUserRow(
  row: typeof users.$inferSelect
): AuthenticatedUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    diet: row.diet as DietType,
    allergens: parseAllergensJson(row.allergensJson),
    city: row.city,
    budget: row.budget,
    lat: row.lat,
    lng: row.lng,
    deliveryAddress: row.deliveryAddress,
    isEvalUser: Boolean(row.isEvalUser),
  };
}

export async function issueApiToken(
  userId: string,
  label = "api",
  ttlMs?: number
): Promise<string> {
  const db = getDb();
  const token = generateOpaqueToken("twg_");
  const tokenHash = hashOpaqueToken(token);
  const now = Date.now();
  await db.insert(apiTokens).values({
    id: `tok_${crypto.randomBytes(8).toString("hex")}`,
    userId,
    tokenHash,
    label,
    expiresAt: ttlMs ? now + ttlMs : null,
    revokedAt: null,
    createdAt: now,
  });
  return token;
}

export async function resolveUserByBearerToken(
  rawToken: string | null | undefined
): Promise<AuthenticatedUser | null> {
  if (!rawToken) return null;
  const token = rawToken.trim();
  if (!token) return null;

  await ensureSchema(getDbClient());
  const db = getDb();
  const tokenHash = hashOpaqueToken(token);
  const now = Date.now();

  const rows = await db
    .select({
      user: users,
      expiresAt: apiTokens.expiresAt,
      revokedAt: apiTokens.revokedAt,
    })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(and(eq(apiTokens.tokenHash, tokenHash), isNull(apiTokens.revokedAt)))
    .limit(1);

  const match = rows[0];
  if (!match) return null;
  if (match.expiresAt != null && match.expiresAt < now) return null;
  return mapUserRow(match.user);
}

export function extractBearerToken(request: Request): string | null {
  const authHeader =
    request.headers.get("authorization") ||
    request.headers.get("Authorization");
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

// Signed HTTP-only cookie for browser sessions
function signPayload(payloadB64: string): string {
  return crypto
    .createHmac("sha256", env.sessionSecret())
    .update(payloadB64)
    .digest("base64url");
}

export function createSessionCookieValue(userId: string): string {
  const payload = {
    uid: userId,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = signPayload(b64);
  return `${b64}.${sig}`;
}

export function verifySessionCookieValue(value: string | undefined): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  const expected = signPayload(b64);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
    if (!parsed.uid || typeof parsed.exp !== "number" || parsed.exp < Date.now()) {
      return null;
    }
    return String(parsed.uid);
  } catch {
    return null;
  }
}

export async function getUserById(
  userId: string
): Promise<AuthenticatedUser | null> {
  await ensureSchema(getDbClient());
  const db = getDb();
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row ? mapUserRow(row) : null;
}

export async function resolveRequestUser(
  request: Request
): Promise<AuthenticatedUser | null> {
  const bearer = extractBearerToken(request);
  if (bearer) {
    return resolveUserByBearerToken(bearer);
  }
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(
    new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`)
  );
  if (match) {
    const userId = verifySessionCookieValue(decodeURIComponent(match[1]));
    if (userId) return getUserById(userId);
  }
  return null;
}

export async function getSessionUserFromCookies(): Promise<AuthenticatedUser | null> {
  const cookieStore = await cookies();
  const val = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const userId = verifySessionCookieValue(val);
  if (!userId) return null;
  return getUserById(userId);
}

export async function createEvalUserWithToken(input: {
  diet: DietType;
  allergens: string[];
  city: string;
  budget?: number | null;
}): Promise<{ user: AuthenticatedUser; token: string }> {
  await ensureSchema(getDbClient());
  const db = getDb();
  const city = normalizeCity(input.city || "Bengaluru");
  const centroid = getCityCentroid(city);
  const userId = `eval_${crypto.randomBytes(10).toString("hex")}`;
  const now = Date.now();
  const allergens = normalizeAllergens(input.allergens);
  const budget =
    typeof input.budget === "number" && Number.isFinite(input.budget) && input.budget > 0
      ? Math.round(input.budget)
      : null;

  const [inserted] = await db
    .insert(users)
    .values({
      id: userId,
      email: null,
      passwordHash: null,
      name: `Eval User (${input.diet}, ${city})`,
      diet: input.diet,
      allergensJson: JSON.stringify(allergens),
      city,
      budget,
      lat: centroid.lat,
      lng: centroid.lng,
      deliveryAddress: getDefaultAddress(city),
      isEvalUser: true,
      createdAt: now,
    })
    .returning();

  const token = await issueApiToken(userId, "eval");
  return { user: mapUserRow(inserted), token };
}

export async function registerWebUser(input: {
  email: string;
  password: string;
  name: string;
  diet?: DietType;
  allergens?: string[];
  city?: string;
  budget?: number | null;
}): Promise<AuthenticatedUser> {
  await ensureSchema(getDbClient());
  const db = getDb();
  const city = normalizeCity(input.city || "Bengaluru");
  const centroid = getCityCentroid(city);
  const userId = `usr_${crypto.randomBytes(8).toString("hex")}`;
  const [inserted] = await db
    .insert(users)
    .values({
      id: userId,
      email: input.email.trim().toLowerCase(),
      passwordHash: hashPassword(input.password),
      name: input.name.trim(),
      diet: input.diet ?? "veg",
      allergensJson: JSON.stringify(normalizeAllergens(input.allergens ?? [])),
      city,
      budget: input.budget ?? 600,
      lat: centroid.lat,
      lng: centroid.lng,
      deliveryAddress: getDefaultAddress(city),
      isEvalUser: false,
      createdAt: Date.now(),
    })
    .returning();
  return mapUserRow(inserted);
}

export async function authenticateWebUser(
  email: string,
  password: string
): Promise<AuthenticatedUser | null> {
  await ensureSchema(getDbClient());
  const db = getDb();
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.email, email.trim().toLowerCase()))
    .limit(1);
  if (!row || !row.passwordHash) return null;
  if (!verifyPassword(password, row.passwordHash)) return null;
  return mapUserRow(row);
}

export async function updateUserProfile(
  userId: string,
  patch: Partial<{
    name: string;
    diet: DietType;
    allergens: string[];
    city: string;
    budget: number | null;
    deliveryAddress: string;
  }>
): Promise<AuthenticatedUser | null> {
  const db = getDb();
  const updates: Partial<typeof users.$inferInsert> = {};
  if (patch.name !== undefined) updates.name = patch.name.trim();
  if (patch.diet !== undefined) updates.diet = patch.diet;
  if (patch.allergens !== undefined) {
    updates.allergensJson = JSON.stringify(normalizeAllergens(patch.allergens));
  }
  if (patch.city !== undefined) {
    const city = normalizeCity(patch.city);
    const centroid = getCityCentroid(city);
    updates.city = city;
    updates.lat = centroid.lat;
    updates.lng = centroid.lng;
    if (patch.deliveryAddress === undefined) {
      updates.deliveryAddress = getDefaultAddress(city);
    }
  }
  if (patch.budget !== undefined) {
    updates.budget =
      patch.budget != null && patch.budget > 0 ? Math.round(patch.budget) : null;
  }
  if (patch.deliveryAddress !== undefined) {
    updates.deliveryAddress = patch.deliveryAddress.trim();
  }
  if (Object.keys(updates).length === 0) return getUserById(userId);

  const [updated] = await db
    .update(users)
    .set(updates)
    .where(eq(users.id, userId))
    .returning();
  return updated ? mapUserRow(updated) : null;
}
