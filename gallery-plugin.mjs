// Dev-only preference log for the chat widget gallery (`gallery.html`).
//
// Plain JS on purpose: it runs inside the Vite dev server, and the web
// TypeScript program deliberately carries no Node types. A pick is one JSON
// line in `.gallery/picks.jsonl` (git-ignored), so design decisions accumulate
// as data instead of living in a conversation.

import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const LOG = fileURLToPath(new URL(".gallery/picks.jsonl", import.meta.url));

/** @returns {import("vite").Plugin} */
export const galleryPicks = () => ({
  name: "cove-gallery-picks",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use("/__gallery/pick", (req, res) => {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end();
        return;
      }
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", async () => {
        try {
          const parsed = JSON.parse(body);
          const line = JSON.stringify({ at: new Date().toISOString(), ...parsed });
          await mkdir(dirname(LOG), { recursive: true });
          await appendFile(LOG, `${line}\n`, "utf8");
          res.setHeader("content-type", "application/json");
          res.end('{"ok":true}');
        } catch {
          res.statusCode = 400;
          res.end('{"ok":false}');
        }
      });
    });
  },
});
