import fs from "node:fs";
import path from "node:path";

/**
 * Zero-dependency .env loader for standalone CLI scripts (tsx eval/run-eval.ts,
 * tsx src/db/seed.ts, drizzle-kit) since Next.js loads .env automatically
 * only for `next dev` / `next start` / `next build`.
 * Never overrides variables that are already set in process.env.
 */
export function loadLocalEnv(fileName = ".env") {
  const filePath = path.resolve(process.cwd(), fileName);
  if (!fs.existsSync(filePath)) return;

  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}
