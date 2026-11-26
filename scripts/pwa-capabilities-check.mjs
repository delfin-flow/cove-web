#!/usr/bin/env node
// Purpose: Walk the capability acceptance scenario through the built PWA in
//          headless Chrome — install a skill, send a prompt, check that the
//          slot filled, the ledger row is spent and the refusals are visible.
// Usage: node scripts/pwa-capabilities-check.mjs [--url URL]
//   (run `pnpm build:pwa && pnpm preview:pwa` first; default http://localhost:4173/?scripted)
// Notes:
//   - `?scripted` mounts the scripted engine: the 135M model cannot be relied on
//     to write a <capability> block, so the protocol is demonstrated through a
//     labelled scripted engine over the same widget and host path.
//   - Geolocation is pre-granted in the browser context; the click still drives
//     the read, as it does for a real owner answering the browser prompt.
//   - Uses playwright-core with the *system* Chrome: no browser download.
//   - Project-local acceptance tool (versioned with web/), not a general script.

import { chromium } from "playwright-core";

const argv = process.argv.slice(2);
const urlAt = argv.indexOf("--url");
const URL =
  urlAt === -1
    ? process.env.COVE_PWA_URL ?? "http://localhost:4173/?scripted"
    : argv[urlAt + 1] ?? "http://localhost:4173/?scripted";
const browser = await chromium.launch({
  executablePath: process.env.COVE_CHROME ?? "/usr/bin/google-chrome",
  headless: true,
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  geolocation: { latitude: 55.9533, longitude: -3.1883, accuracy: 12 },
  permissions: ["geolocation"],
});
const page = await context.newPage();
const problems = [];
page.on("console", (m) => {
  if (m.type() === "error") problems.push(`console: ${m.text()}`);
});
page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));

const log = (label, value) => console.log(`\n## ${label}\n${value}`);

const slot = (id) => page.locator(`[data-cove-slot="${id}"]`);
const ledger = async () => {
  const toggle = page.getByRole("button", { name: /^Context/ });
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  return page.locator(".cx-ledger");
};
const addSkill = async (name) => {
  const row = page.locator(".pwa-skill", { hasText: name });
  await row.getByRole("button", { name: "Add to context" }).click();
};

await page.goto(URL);
await page.waitForSelector(".chat-widget");

// --- 1. the form fixture and a skill install -------------------------------
await page.getByLabel("Client").fill("Acme Ltd");
await page.getByLabel("Task").fill("Renew the support contract");
await page.getByLabel("Due").fill("Friday");
await page.getByRole("button", { name: "Submit" }).click();
log("form status", await page.locator(".pwa-form-card [role=status]").innerText());

await addSkill("Summarise the form");
await page.waitForTimeout(300);
const ledgerText1 = await (await ledger()).innerText();
log("ledger after installing the form skill", ledgerText1);
log("grant panel", await page.locator(".pwa-grant-list").innerText());

// --- 2. the model's answer runs one capability call ------------------------
await page.locator("#chat-prompt").fill("summarise the form");
await page.getByRole("button", { name: "Send" }).click();
await page.waitForSelector(".chat-capability.is-done", { timeout: 15000 });
log("capability row", await page.locator(".chat-capability").first().innerText());
log("answer bubble", await page.locator(".bubble-ai .bubble-text").count());
log("slot form-summary", await slot("form-summary").innerText());
log("slot filled marker", await slot("form-summary").getAttribute("data-cove-slot-filled"));

// the block must not be in the visible transcript
const conversation = await page.getByLabel("Conversation").innerText();
log("visible transcript", conversation);
log("block leaked?", conversation.includes("<capability>"));
await page.waitForTimeout(300);
log("ledger after the call", await (await ledger()).innerText());
log("grant panel after the call", await page.locator(".pwa-grant-list").innerText());

// --- 3. the location skill: permission from the click ----------------------
await addSkill("Use the current location");
await page.waitForTimeout(300);
log("ledger after installing the location skill", await (await ledger()).innerText());

// --- 4. the location call, and the spent row -------------------------------
await page.locator("#chat-prompt").fill("put my location in the readout");
await page.getByRole("button", { name: "Send" }).click();
await page.waitForFunction(
  () => document.querySelector('[data-cove-slot="location-readout"]')?.textContent?.length > 0,
  undefined,
  { timeout: 15000 },
);
log("slot location-readout", await slot("location-readout").innerText());
const spentRows = page.locator(".cx-row.is-spent");
log("spent ledger rows", await spentRows.count());
log("spent row text", await spentRows.first().innerText());
log("spent row colour", await spentRows.first().locator(".chat-context-source").evaluate(
  (node) => getComputedStyle(node).color,
));

// --- 5. a new mandate, then two refusals that still spend it ---------------
await addSkill("Summarise the form");
await page.waitForTimeout(300);
await page.locator("#chat-prompt").fill("write some unsafe html");
await page.getByRole("button", { name: "Send" }).click();
await page.waitForSelector(".chat-capability.is-failed", { timeout: 15000 });
log("refusal row (markup)", await page.locator(".chat-capability.is-failed").last().innerText());

await addSkill("Summarise the form");
await page.waitForTimeout(300);
await page.locator("#chat-prompt").fill("use an undeclared slot");
await page.getByRole("button", { name: "Send" }).click();
await page.waitForFunction(
  () => document.querySelectorAll(".chat-capability.is-failed").length >= 2,
  undefined,
  { timeout: 15000 },
);
log("refusal row (slot)", await page.locator(".chat-capability.is-failed").last().innerText());
log("grant panel at the end", await page.locator(".pwa-grant-list").innerText());
log("spent rows at the end", await page.locator(".cx-row.is-spent").count());

// --- 6. the page and the panel still work ---------------------------------
await page.locator("#chat-prompt").fill("hello");
await page.getByRole("button", { name: "Send" }).click();
await page.waitForTimeout(500);
log("scripted freedom answer", await page.locator(".bubble-ai .bubble-text").last().innerText());

await page.screenshot({ path: "/tmp/pwa-acceptance.png", fullPage: true });
log("console/page errors", problems.length === 0 ? "none" : problems.join("\n"));

await browser.close();
