#!/usr/bin/env node
/*
 * Copies the Firebase service account fields the API worker needs into apps/api/.env.
 *
 *   node scripts/firebase-env.mjs /path/to/service-account.json
 *
 * Sets FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY (one line, newlines
 * escaped as \n, double-quoted). Other lines are left untouched. Never prints secret values:
 * error messages are generic on purpose (JSON.parse errors can quote file contents).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ENV_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../apps/api/.env");

function fail(message) {
  console.error(message);
  process.exit(1);
}

const jsonPath = process.argv[2];
if (!jsonPath) fail("usage: node scripts/firebase-env.mjs <path-to-service-account.json>");
if (!existsSync(jsonPath)) fail("service account file not found");
if (!existsSync(ENV_PATH)) fail("apps/api/.env not found: copy apps/api/.env.example first");

let account;
try {
  account = JSON.parse(readFileSync(jsonPath, "utf8"));
} catch {
  fail("could not parse the service account file as JSON");
}

const { project_id: projectId, client_email: clientEmail, private_key: privateKey } = account ?? {};
for (const [field, value] of Object.entries({ project_id: projectId, client_email: clientEmail, private_key: privateKey })) {
  if (typeof value !== "string" || value.length === 0) fail(`service account file is missing "${field}"`);
}

const vars = {
  FIREBASE_PROJECT_ID: projectId,
  FIREBASE_CLIENT_EMAIL: clientEmail,
  FIREBASE_PRIVATE_KEY: `"${privateKey.replace(/\r?\n/g, "\\n")}"`,
};

let content = readFileSync(ENV_PATH, "utf8");
for (const [key, value] of Object.entries(vars)) {
  const line = new RegExp(`^${key}=.*$`, "m");
  // Function replacements so "$" in a value is never treated as a replacement pattern.
  if (line.test(content)) content = content.replace(line, () => `${key}=${value}`);
  else content += `${content.endsWith("\n") ? "" : "\n"}${key}=${value}\n`;
}
writeFileSync(ENV_PATH, content);

console.log("updated 3 variables");
