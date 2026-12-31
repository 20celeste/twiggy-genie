import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureSchema, getDbClient, resetDbConnectionForTests } from "@/db";
import { seedDatabase } from "@/db/seed";

let tempDir: string | null = null;

export async function setupTestDb() {
  resetDbConnectionForTests();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "twiggy-test-"));
  const dbPath = path.join(tempDir, "test.db").replace(/\\/g, "/");
  process.env.DATABASE_URL = `file:${dbPath}`;
  delete process.env.DATABASE_AUTH_TOKEN;
  process.env.ORDER_SIMULATOR_SPEED = "100";
  await ensureSchema(getDbClient());
  await seedDatabase({ quiet: true });
}

export function teardownTestDb() {
  resetDbConnectionForTests();
  if (tempDir) {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore windows locked file cleanup race
    }
    tempDir = null;
  }
}
