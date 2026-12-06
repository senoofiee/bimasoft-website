import { UPLOADS_DIR } from "../src/config.js";
import { createDatabase } from "../src/db.js";
import { createRequestHandler } from "../src/router.js";
import { seedDatabase } from "../src/seed.js";

let cachedHandler = null;

function getHandler() {
  if (!cachedHandler) {
    const db = createDatabase();
    seedDatabase(db);
    cachedHandler = createRequestHandler(db, { uploadsDir: UPLOADS_DIR, examControl: null });
  }
  return cachedHandler;
}

export default async function handler(req, res) {
  const parsed = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const rewrittenPath = parsed.searchParams.get("__path");
  if (rewrittenPath) {
    parsed.searchParams.delete("__path");
    const qs = parsed.searchParams.toString();
    req.url = qs ? `${rewrittenPath}?${qs}` : rewrittenPath;
  }
  return getHandler()(req, res);
}
