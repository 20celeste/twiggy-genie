import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "drizzle-kit";
import { loadLocalEnv } from "./src/lib/load-env";

loadLocalEnv();

const dbUrl = process.env.DATABASE_URL ?? "file:./local/twiggy.db";
if (dbUrl.startsWith("file:")) {
  const filePath = dbUrl.slice("file:".length);
  if (filePath && filePath !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(process.cwd(), filePath)), {
      recursive: true,
    });
  }
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "turso",
  dbCredentials: {
    url: dbUrl,
    authToken: process.env.DATABASE_AUTH_TOKEN || undefined,
  },
});
