import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  APP_VERSION,
  DEFAULT_CBTINDEX,
  DEFAULT_PENTEST,
  EXAM_CLIENT_WARNING,
  PUBLIC_DIR,
  UPLOADS_DIR,
  sanitizePublicPentest
} from "./config.js";
import {
  extractBearerToken,
  generateExamToken,
  signJwt,
  verifyExamToken,
  verifyJwt,
  verifyPassword
} from "./auth.js";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf"
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendText(res, statusCode, contentType, content) {
  res.writeHead(statusCode, { "Content-Type": contentType });
  res.end(content);
}

async function readBodyBuffer(req, maxBytes = 25 * 1024 * 1024) {
  if (req.readableEnded && req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) return req.body;
    if (typeof req.body === "string") return Buffer.from(req.body, "utf8");
    return Buffer.from(JSON.stringify(req.body), "utf8");
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error("Payload exceeds limit");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(req) {
  const buf = await readBodyBuffer(req);
  if (buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    throw new Error("Invalid JSON body");
  }
}

function parseCbtIndex(raw) {
  const n = Number.parseInt(String(raw), 10);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function getAuthClaims(req, cbtindex) {
  const token = extractBearerToken(req);
  if (!token) return null;
  const claims = verifyJwt(token);
  if (!claims) return null;
  const tokenIndex = Number(claims.index ?? claims.cbtindex);
  if (cbtindex !== null && (!Number.isInteger(tokenIndex) || tokenIndex !== cbtindex)) {
    return null;
  }
  return claims;
}

function requireRoles(req, res, cbtindex, allowedRoles) {
  const claims = getAuthClaims(req, cbtindex);
  if (!claims) {
    sendJson(res, 401, { success: false, error: "Unauthorized" });
    return null;
  }
  if (!allowedRoles.includes(claims.hakAkses)) {
    sendJson(res, 403, { success: false, error: "Forbidden" });
    return null;
  }
  return claims;
}

function sanitizeFileKey(rawKey) {
  const base = path.basename(String(rawKey || `file-${Date.now()}`));
  return base.replace(/[^a-zA-Z0-9._-]/g, "_") || `file-${Date.now()}`;
}

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, "&");
}

function extractXmlMember(xml, memberName) {
  const re = new RegExp(`<name>${memberName}</name>\\s*<value>(?:<string>)?([\\s\\S]*?)(?:</string>)?</value>`, "i");
  const m = xml.match(re);
  return m ? decodeXmlEntities(m[1]) : "";
}

function serveSafeFile(res, baseDir, relPath) {
  const normalized = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
  const fullPath = path.join(baseDir, normalized);
  if (!fullPath.startsWith(baseDir)) {
    sendText(res, 403, "text/plain; charset=utf-8", "Forbidden");
    return true;
  }
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    return false;
  }
  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": mime });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

/** Validates Exam Client credentials (useragent, examkey, appsignature) against tenant pentest rules. */
function isAuthorizedExamClient(pentest, req, body) {
  const clientUa = body.useragent !== undefined
    ? String(body.useragent || "").trim()
    : String(req.headers["user-agent"] || "").trim();
  const clientKey = String(body.examkey ?? "").trim();
  const clientSig = String(body.appsignature ?? "").trim();

  const uaPatterns = String(pentest.useragent || "")
    .split(":")
    .map((s) => s.trim())
    .filter(Boolean);
  if (uaPatterns.length > 0 && !uaPatterns.some((pattern) => clientUa.includes(pattern))) {
    return false;
  }

  const configuredKey = String(pentest.examkey || "").trim();
  if (configuredKey && clientKey !== configuredKey) {
    return false;
  }

  const configuredSig = String(pentest.appsignature || "").trim();
  if (configuredSig) {
    const sigPatterns = configuredSig
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!sigPatterns.some((sig) => sig.toLowerCase() === clientSig.toLowerCase())) {
      return false;
    }
  }

  return true;
}

function studentMayAccess(claims, mapel, username) {
  if (!claims || claims.hakAkses !== "student") return false;
  if (String(claims.user || "").toUpperCase() !== String(username || "").toUpperCase()) return false;
  const scopedMapel = String(claims.mapel || "").toUpperCase();
  return !scopedMapel || scopedMapel === String(mapel || "").toUpperCase();
}

function collectAllSubjectClasses(db, cbtindex) {
  const seen = new Map();
  for (const subject of db.listExamSubjects(cbtindex)) {
    for (const cls of String(subject.class || "").split(",")) {
      const trimmed = cls.trim();
      if (trimmed && !seen.has(trimmed.toUpperCase())) {
        seen.set(trimmed.toUpperCase(), trimmed);
      }
    }
  }
  return seen.size > 0 ? Array.from(seen.values()).join(", ") : "UMUM";
}

export function createRequestHandler(db, { uploadsDir = UPLOADS_DIR, examControl = null } = {}) {
  return async function handleRequest(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, Accept, X-Exam-Key, X-App-Signature, X-User-Agent"
    );
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = parsedUrl.pathname;
    const method = req.method || "GET";

    try {
      // 1. Utility endpoints replacing external Bimasoft/CDN helpers
      if (pathname === "/api/ip" && method === "GET") {
        const forwarded = req.headers["x-forwarded-for"];
        const ip = typeof forwarded === "string"
          ? forwarded.split(",")[0].trim()
          : (req.socket.remoteAddress || "127.0.0.1");
        return sendJson(res, 200, { ip });
      }

      if (pathname === "/api/time" && method === "GET") {
        const nowMs = Date.now();
        return sendJson(res, 200, {
          utc: new Date(nowMs).toISOString(),
          unixtime_ms: nowMs,
          reference: { synced: true }
        });
      }

      if (pathname === "/api/avatar" && method === "GET") {
        const seed = (parsedUrl.searchParams.get("seed") || "U").trim();
        const initials = seed
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0].toUpperCase())
          .join("") || "U";
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="16" fill="#1965a0"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="52" font-weight="bold">${escapeXml(initials)}</text></svg>`;
        return sendText(res, 200, "image/svg+xml; charset=utf-8", svg);
      }

      let match = pathname.match(/^\/api\/cdn-keys\/([^/]+)\.json$/);
      if (match && method === "GET") {
        const keyName = decodeURIComponent(match[1]);
        const value = db.getCdnKey(keyName);
        if (value === null) {
          if (keyName === "reactmandiri-version") return sendJson(res, 200, APP_VERSION);
          return sendJson(res, 200, "");
        }
        return sendJson(res, 200, value);
      }

      if ((pathname === "/api/files/" || pathname === "/api/files") && method === "POST") {
        const fileKey = sanitizeFileKey(parsedUrl.searchParams.get("filekey"));
        const buf = await readBodyBuffer(req);
        fs.mkdirSync(uploadsDir, { recursive: true });
        fs.writeFileSync(path.join(uploadsDir, fileKey), buf);
        return sendJson(res, 200, {
          success: true,
          url: `/uploads/${encodeURIComponent(fileKey)}`,
          file: fileKey
        });
      }

      if (pathname.startsWith("/uploads/") && (method === "GET" || method === "HEAD")) {
        const fileKey = decodeURIComponent(pathname.slice("/uploads/".length));
        if (serveSafeFile(res, uploadsDir, fileKey)) return;
        return sendJson(res, 404, { success: false, error: "File not found" });
      }

      // 2. WordPress Bimasoft soal compatibility endpoints
      match = pathname.match(/^\/wp-json\/bimasoft-unbk\/v1\/server-getsoal\/([^/]+)$/);
      if (match && method === "GET") {
        const kode = decodeURIComponent(match[1]);
        const wp = db.getWpSoal(kode);
        if (!wp) {
          return sendJson(res, 404, { status: "FAILED", message: "Soal not found" });
        }
        return sendJson(res, 200, { status: "OK", soal: wp.html });
      }

      match = pathname.match(/^\/archives\/soalujian---([^/]+)$/);
      if (match && method === "GET") {
        const kode = decodeURIComponent(match[1]);
        const wp = db.getWpSoal(kode);
        const content = wp
          ? wp.html
          : `<p>Soal untuk kode <strong>${escapeXml(kode)}</strong> belum dipublish.</p>`;
        const html = `<!doctype html><html><head><meta charset="utf-8"><title>Soal ${escapeXml(kode)}</title><style>body{font-family:Arial,sans-serif;padding:24px}table{border-collapse:collapse;width:100%}td{border:1px solid #ccc;padding:6px 10px}</style></head><body><h2>Arsip Soal: ${escapeXml(kode)}</h2>${content}</body></html>`;
        return sendText(res, 200, "text/html; charset=utf-8", html);
      }

      if (pathname === "/xmlrpc.php" && method === "POST") {
        const xmlBody = (await readBodyBuffer(req)).toString("utf8");
        const title = extractXmlMember(xmlBody, "title");
        const description = extractXmlMember(xmlBody, "description");
        const kode = title.startsWith("soalujian---") ? title.slice("soalujian---".length).trim() : title.trim();
        if (kode && description) {
          db.upsertWpSoal(kode, description);
        }
        const reply = `<?xml version="1.0" encoding="UTF-8"?><methodResponse><params><param><value><string>${escapeXml(kode || "1")}</string></value></param></params></methodResponse>`;
        return sendText(res, 200, "text/xml; charset=utf-8", reply);
      }

      // 3. Authentication endpoints
      match = pathname.match(/^\/api\/v2\/auth\/(admin|operator|guru|pengawas)\/(\d+)$/);
      if (match && method === "POST") {
        const role = match[1];
        const cbtindex = parseCbtIndex(match[2]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const body = await readJsonBody(req);
        const username = String(body.username || "").trim();
        const password = String(body.password || "");
        const staff = db.getStaffAuth(cbtindex, role, username);
        if (!staff || !verifyPassword(password, staff.password_hash)) {
          return sendJson(res, 401, { success: false, error: "Username atau password salah" });
        }
        const token = signJwt({
          username: staff.username,
          nama: staff.nama,
          role,
          hakAkses: role,
          index: cbtindex,
          cbtindex,
          ...(role === "pengawas" ? { server: staff.server, idserver: staff.server } : {})
        });
        return sendJson(res, 200, {
          success: true,
          data: {
            token,
            user: {
              username: staff.username,
              nama: staff.nama,
              role,
              hakAkses: role,
              ...(role === "pengawas" ? { server: staff.server, idserver: staff.server } : {})
            }
          }
        });
      }

      match = pathname.match(/^\/api\/v2\/auth\/student\/(\d+)$/);
      if (match && method === "POST") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const body = await readJsonBody(req);
        const mapel = String(body.mapel || "").trim();
        const subject = db.getSubject(cbtindex, mapel);
        if (!mapel || !subject) {
          return sendJson(res, 401, { success: false, error: "Mata pelajaran tidak ditemukan" });
        }
        const rawUsername = String(body.username || "").trim().toUpperCase();
        const resolvedUsername = rawUsername || `PESERTA-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        const password = String(body.password || "").trim().toUpperCase();
        const defaultAlokasi = Number.parseInt(String(subject.alokasi || "60"), 10) || 60;

        let student = db.getStudent(cbtindex, mapel, resolvedUsername);
        if (!student) {
          // Auto-provision guest/unregistered student so any credentials can enter the exam
          const created = db.upsertStudents(cbtindex, mapel, [
            {
              user: resolvedUsername,
              pass: password,
              nama: resolvedUsername,
              nis: resolvedUsername,
              server: "SERVER-A",
              sesi: "1",
              sisawaktu: defaultAlokasi
            }
          ]);
          student = created[0];
        }

        const sisawaktu = student.sisawaktu > 0 ? student.sisawaktu : defaultAlokasi;
        const token = signJwt({
          user: student.user,
          username: student.user,
          nama: student.nama,
          mapel: student.mapel,
          server: student.server,
          role: "student",
          hakAkses: "student",
          index: cbtindex,
          cbtindex
        });
        return sendJson(res, 200, {
          success: true,
          data: {
            token,
            student: {
              ...student,
              sisawaktu,
              timestamp: student.timestamp || new Date().toISOString()
            }
          }
        });
      }

      // 4. Tenant datatest and pentest settings
      match = pathname.match(/^\/api\/v2\/tenant\/(\d+)\/datatest$/);
      if (match && (method === "GET" || method === "POST")) {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const tenant = db.getTenant(cbtindex);
        if (!tenant && cbtindex !== DEFAULT_CBTINDEX) {
          return sendJson(res, 404, { success: false, error: "Tenant not found" });
        }
        const pentest = tenant ? tenant.pentest : DEFAULT_PENTEST;
        const mapel = parsedUrl.searchParams.has("skipTenantSubjects") ? {} : db.listSubjects(cbtindex);

        if (method === "GET") {
          const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas"]);
          if (!claims) return;
          return sendJson(res, 200, {
            success: true,
            data: { mapel, pentest, dateTime: new Date().toISOString() }
          });
        }

        const body = await readJsonBody(req);
        const publicPentest = sanitizePublicPentest(pentest);
        if (!isAuthorizedExamClient(pentest, req, body)) {
          publicPentest.welcome = EXAM_CLIENT_WARNING;
        }
        return sendJson(res, 200, {
          success: true,
          data: {
            mapel,
            pentest: publicPentest,
            dateTime: new Date().toISOString()
          }
        });
      }

      match = pathname.match(/^\/api\/v2\/pentest\/(\d+)$/);
      if (match && (method === "GET" || method === "PUT")) {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, method === "GET" ? ["admin", "operator"] : ["admin"]);
        if (!claims) return;
        const tenant = db.getTenant(cbtindex);
        if (method === "GET") {
          return sendJson(res, 200, {
            success: true,
            data: tenant ? tenant.pentest : DEFAULT_PENTEST
          });
        }
        const body = await readJsonBody(req);
        const nextPentest = {
          ...(tenant ? tenant.pentest : DEFAULT_PENTEST),
          ...(body.data || body)
        };
        const saved = db.setPentest(cbtindex, nextPentest);
        return sendJson(res, 200, { success: true, data: saved });
      }

      // 5. Subjects (mapel)
      match = pathname.match(/^\/api\/v2\/subjects\/(\d+)$/);
      if (match && method === "GET") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas"]);
        if (!claims) return;
        return sendJson(res, 200, { success: true, data: db.listSubjects(cbtindex) });
      }

      match = pathname.match(/^\/api\/v2\/subjects\/(\d+)\/([^/]+)$/);
      if (match && (method === "POST" || method === "DELETE")) {
        const cbtindex = parseCbtIndex(match[1]);
        const kode = decodeURIComponent(match[2]).trim();
        if (cbtindex === null || !kode) return sendJson(res, 400, { success: false, error: "Invalid subject request" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru"]);
        if (!claims) return;

        const existing = db.getSubject(cbtindex, kode);
        if (claims.hakAkses === "guru" && existing && existing.guru && existing.guru !== claims.username) {
          return sendJson(res, 403, { success: false, error: "Anda tidak memiliki akses ke mapel ini" });
        }

        if (method === "POST") {
          const body = await readJsonBody(req);
          if (claims.hakAkses === "guru") {
            body.guru = claims.username;
          }
          const saved = db.upsertSubject(cbtindex, kode, body);
          return sendJson(res, 200, { success: true, data: saved });
        }

        db.deleteSubject(cbtindex, kode);
        return sendJson(res, 200, { success: true, data: { deleted: kode } });
      }

      // 6. Exam tokens
      match = pathname.match(/^\/api\/v2\/token\/(\d+)$/);
      if (match && method === "POST") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "pengawas", "guru"]);
        if (!claims) return;
        const tenant = db.getTenant(cbtindex);
        const interval = (tenant && tenant.pentest && tenant.pentest.waktutoken) || "360";
        return sendJson(res, 200, { success: true, data: generateExamToken(cbtindex, interval) });
      }

      match = pathname.match(/^\/api\/v2\/token\/(\d+)\/verify$/);
      if (match && method === "POST") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const body = await readJsonBody(req);
        const tenant = db.getTenant(cbtindex);
        // Open-token: accept any non-empty token string
        const candidateToken = String(body.token || "").trim();
        const valid = candidateToken.length > 0 ? true : false;
        return sendJson(res, 200, { success: true, data: { valid } });
      }

      // 7. Staff user management (admin-users, operator-users, guru, pengawas)
      match = pathname.match(/^\/api\/v2\/(admin|operator)-users\/(\d+)$/);
      if (match && (method === "GET" || method === "POST")) {
        const role = match[1];
        const cbtindex = parseCbtIndex(match[2]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin"]);
        if (!claims) return;
        if (method === "GET") {
          return sendJson(res, 200, { success: true, data: db.listStaff(cbtindex, role) });
        }
        const body = await readJsonBody(req);
        const username = String(body.username || "").trim();
        const password = String(body.password || "");
        const nama = String(body.nama || "").trim();
        if (!username || !password || !nama) {
          return sendJson(res, 400, { success: false, error: "Username, password, dan nama wajib diisi" });
        }
        const result = db.createStaff(cbtindex, role, { username, password, nama }, false);
        if (result.conflict) {
          return sendJson(res, 409, { success: false, error: `Username ${username} sudah terdaftar` });
        }
        return sendJson(res, 200, { success: true, data: result.user });
      }

      match = pathname.match(/^\/api\/v2\/(admin|operator)-users\/(\d+)\/([^/]+)$/);
      if (match && (method === "PUT" || method === "DELETE")) {
        const role = match[1];
        const cbtindex = parseCbtIndex(match[2]);
        const username = decodeURIComponent(match[3]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin"]);
        if (!claims) return;
        if (method === "PUT") {
          const body = await readJsonBody(req);
          const updated = db.updateStaff(cbtindex, role, username, body);
          if (!updated) return sendJson(res, 404, { success: false, error: "Akun tidak ditemukan" });
          return sendJson(res, 200, { success: true, data: updated });
        }
        if (role === "admin" && username === claims.username) {
          return sendJson(res, 400, { success: false, error: "Tidak dapat menghapus akun admin yang sedang login" });
        }
        const deleted = db.deleteStaff(cbtindex, role, username);
        if (!deleted) return sendJson(res, 404, { success: false, error: "Akun tidak ditemukan" });
        return sendJson(res, 200, { success: true, data: { username } });
      }

      match = pathname.match(/^\/api\/v2\/guru\/(\d+)$/);
      if (match && (method === "GET" || method === "POST")) {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin"]);
        if (!claims) return;
        if (method === "GET") {
          return sendJson(res, 200, { success: true, data: db.listStaff(cbtindex, "guru") });
        }
        const body = await readJsonBody(req);
        const users = Array.isArray(body.users) ? body.users : [];
        let count = 0;
        for (const u of users) {
          if (u.username && u.password && u.nama) {
            db.createStaff(cbtindex, "guru", u, true);
            count++;
          }
        }
        return sendJson(res, 200, { success: true, count });
      }

      match = pathname.match(/^\/api\/v2\/guru\/(\d+)\/([^/]+)$/);
      if (match && (method === "POST" || method === "PUT" || method === "DELETE")) {
        const cbtindex = parseCbtIndex(match[1]);
        const username = decodeURIComponent(match[2]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin"]);
        if (!claims) return;
        if (method === "POST") {
          const body = await readJsonBody(req);
          const result = db.createStaff(cbtindex, "guru", { ...body, username }, true);
          return sendJson(res, 200, { success: true, data: result.user });
        }
        if (method === "PUT") {
          const body = await readJsonBody(req);
          const updated = db.updateStaff(cbtindex, "guru", username, body);
          if (!updated) return sendJson(res, 404, { success: false, error: "Guru tidak ditemukan" });
          return sendJson(res, 200, { success: true, data: updated });
        }
        const deleted = db.deleteStaff(cbtindex, "guru", username);
        if (!deleted) return sendJson(res, 404, { success: false, error: "Guru tidak ditemukan" });
        return sendJson(res, 200, { success: true, data: { username } });
      }

      match = pathname.match(/^\/api\/v2\/pengawas\/(\d+)$/);
      if (match && (method === "GET" || method === "POST")) {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin"]);
        if (!claims) return;
        if (method === "GET") {
          return sendJson(res, 200, { success: true, data: db.listStaff(cbtindex, "pengawas") });
        }
        const body = await readJsonBody(req);
        const users = Array.isArray(body.users) ? body.users : [];
        let count = 0;
        for (const u of users) {
          if (u.username && u.password && u.nama) {
            db.createStaff(cbtindex, "pengawas", u, true);
            count++;
          }
        }
        return sendJson(res, 200, { success: true, count });
      }

      match = pathname.match(/^\/api\/v2\/pengawas\/(\d+)\/([^/]+)$/);
      if (match && method === "DELETE") {
        const cbtindex = parseCbtIndex(match[1]);
        const username = decodeURIComponent(match[2]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin"]);
        if (!claims) return;
        const deleted = db.deleteStaff(cbtindex, "pengawas", username);
        if (!deleted) return sendJson(res, 404, { success: false, error: "Pengawas tidak ditemukan" });
        return sendJson(res, 200, { success: true, data: { username } });
      }

      // 8. Question bank (soal) & Answer keys (keys)
      match = pathname.match(/^\/api\/v2\/soal\/(\d+)$/);
      if (match && method === "GET") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator"]);
        if (!claims) return;
        return sendJson(res, 200, { success: true, data: db.listSoal(cbtindex) });
      }

      match = pathname.match(/^\/api\/v2\/soal\/(\d+)\/([^/]+)$/);
      if (match && (method === "GET" || method === "POST" || method === "DELETE")) {
        const cbtindex = parseCbtIndex(match[1]);
        const kode = decodeURIComponent(match[2]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        if (method === "GET") {
          const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "student"]);
          if (!claims) return;
          if (claims.hakAkses === "student" && claims.mapel
            && String(claims.mapel).toUpperCase() !== kode.toUpperCase()) {
            return sendJson(res, 403, { success: false, error: "Forbidden" });
          }
          const item = db.getSoal(cbtindex, kode);
          if (!item) return sendJson(res, 404, { success: false, error: "Soal not found" });
          return sendJson(res, 200, { success: true, data: item });
        }
        if (method === "POST") {
          const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru"]);
          if (!claims) return;
          const body = await readJsonBody(req);
          const soalStr = typeof body.soal === "string" ? body.soal : JSON.stringify(body.soal || []);
          const saved = db.upsertSoal(cbtindex, kode, soalStr, body.jumlah_soal, body.locking || {}, body.grouping || {});
          return sendJson(res, 200, { success: true, data: saved });
        }
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator"]);
        if (!claims) return;
        const deleted = db.deleteSoal(cbtindex, kode);
        if (!deleted) return sendJson(res, 404, { success: false, error: "Soal not found" });
        return sendJson(res, 200, { success: true, data: { kode } });
      }

      match = pathname.match(/^\/api\/v2\/keys\/(\d+)\/([^/]+)$/);
      if (match && (method === "GET" || method === "POST")) {
        const cbtindex = parseCbtIndex(match[1]);
        const kode = decodeURIComponent(match[2]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru"]);
        if (!claims) return;
        if (method === "GET") {
          const item = db.getKeys(cbtindex, kode);
          if (!item) return sendJson(res, 404, { success: false, error: "Keys not found" });
          return sendJson(res, 200, { success: true, data: item });
        }
        const body = await readJsonBody(req);
        const saved = db.upsertKeys(cbtindex, kode, body.kunci || {}, body.bobot || {});
        return sendJson(res, 200, { success: true, data: saved });
      }

      // 9. Students CRUD, self-registration, progress
      match = pathname.match(/^\/api\/v2\/students\/(\d+)\/register$/);
      if (match && method === "POST") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const tenant = db.getTenant(cbtindex);
        if (!tenant || Number(tenant.pentest.bolehdaftar) !== 1) {
          return sendJson(res, 403, { success: false, error: "Pendaftaran mandiri dinonaktifkan" });
        }
        const body = await readJsonBody(req);
        const mapel = String(body.mapel || "").trim();
        const username = String(body.username || "").trim().toUpperCase();
        const password = String(body.password || "").trim().toUpperCase();
        const nama = String(body.nama || "").trim();
        const nis = String(body.nis || "").trim();
        if (!mapel || !username || !password || !nama) {
          return sendJson(res, 400, { success: false, error: "Data pendaftaran tidak lengkap" });
        }
        if (db.getStudent(cbtindex, mapel, username)) {
          return sendJson(res, 409, { success: false, error: "Username sudah terdaftar pada mapel ini" });
        }
        const saved = db.upsertStudents(cbtindex, mapel, [{ user: username, pass: password, nama, nis }]);
        return sendJson(res, 200, { success: true, data: saved[0] });
      }

      match = pathname.match(/^\/api\/v2\/students\/(\d+)\/progress$/);
      if (match && method === "PUT") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["student"]);
        if (!claims) return;
        const body = await readJsonBody(req);
        const mapel = String(body.mapel || claims.mapel || "").trim();
        if (!mapel || !studentMayAccess(claims, mapel, claims.user)) {
          return sendJson(res, 403, { success: false, error: "Forbidden" });
        }
        if (db.isSubjectBlocked(cbtindex, mapel, claims.user)) {
          return sendJson(res, 403, { success: false, error: "Akses mata pelajaran ini diblokir oleh pengawas" });
        }
        const result = db.updateStudentProgress(cbtindex, mapel, claims.user, body.sisawaktu, body.resetVersion);
        if (result.conflict) {
          return sendJson(res, 409, {
            success: false,
            error: "Sesi ujian telah direset. Silakan login kembali.",
            resetVersion: result.resetVersion
          });
        }
        return sendJson(res, 200, {
          success: true,
          data: {
            sisawaktu: Math.max(0, Number.parseInt(String(body.sisawaktu), 10) || 0),
            resetVersion: result.resetVersion
          }
        });
      }

      match = pathname.match(/^\/api\/v2\/students\/(\d+)$/);
      if (match && (method === "GET" || method === "POST")) {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        if (method === "GET") {
          const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas"]);
          if (!claims) return;
          const mapel = parsedUrl.searchParams.get("mapel") || "";
          const serverParam = parsedUrl.searchParams.get("server") || "ALL";
          const effectiveServer = claims.hakAkses === "pengawas" ? (claims.idserver || claims.server || serverParam) : serverParam;
          const sesi = parsedUrl.searchParams.get("sesi") || "ALL";
          return sendJson(res, 200, { success: true, data: db.listStudents(cbtindex, mapel, effectiveServer, sesi) });
        }
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru"]);
        if (!claims) return;
        const body = await readJsonBody(req);
        const mapel = String(body.mapel || "").trim();
        const students = Array.isArray(body.students) ? body.students : [];
        const saved = db.upsertStudents(cbtindex, mapel, students);
        return sendJson(res, 200, { success: true, data: saved });
      }

      match = pathname.match(/^\/api\/v2\/students\/(\d+)\/([^/]+)\/([^/]+)$/);
      if (match && (method === "GET" || method === "PUT" || method === "DELETE")) {
        const cbtindex = parseCbtIndex(match[1]);
        const mapel = decodeURIComponent(match[2]);
        const user = decodeURIComponent(match[3]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas", "student"]);
        if (!claims) return;
        if (claims.hakAkses === "student" && !studentMayAccess(claims, mapel, user)) {
          return sendJson(res, 403, { success: false, error: "Forbidden" });
        }
        if (method === "GET") {
          const student = db.getStudent(cbtindex, mapel, user);
          if (!student) return sendJson(res, 404, { success: false, error: "Student not found" });
          return sendJson(res, 200, { success: true, data: student });
        }
        if (method === "PUT") {
          if (claims.hakAkses === "student") return sendJson(res, 403, { success: false, error: "Forbidden" });
          const body = await readJsonBody(req);
          const updated = db.updateStudent(cbtindex, mapel, user, body);
          if (!updated) return sendJson(res, 404, { success: false, error: "Student not found" });
          return sendJson(res, 200, { success: true, data: updated });
        }
        if (!["admin", "operator", "guru"].includes(claims.hakAkses)) {
          return sendJson(res, 403, { success: false, error: "Forbidden" });
        }
        db.deleteStudent(cbtindex, mapel, user);
        return sendJson(res, 200, { success: true, data: { deleted: true } });
      }

      // 10. Answers & Exam status
      match = pathname.match(/^\/api\/v2\/answers\/(\d+)$/);
      if (match && (method === "GET" || method === "POST")) {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        if (method === "GET") {
          const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas"]);
          if (!claims) return;
          const mapel = parsedUrl.searchParams.get("mapel") || "";
          let rows = db.listAnswers(cbtindex, mapel);
          if (claims.hakAkses === "pengawas") {
            rows = rows.map((r) => ({ ...r, jawaban: "{}", log: "" }));
          }
          return sendJson(res, 200, { success: true, data: rows });
        }
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas", "student"]);
        if (!claims) return;
        const body = await readJsonBody(req);
        const bodyMapel = String(body.mapel || "").trim();
        const bodyUsername = String(body.username || "").trim();
        if (claims.hakAkses === "student" && !studentMayAccess(claims, bodyMapel, bodyUsername)) {
          return sendJson(res, 403, { success: false, error: "Forbidden" });
        }
        if (claims.hakAkses === "student" && db.isSubjectBlocked(cbtindex, bodyMapel, bodyUsername)) {
          return sendJson(res, 403, { success: false, error: "Akses mata pelajaran ini diblokir oleh pengawas" });
        }
        const saved = db.upsertAnswer(cbtindex, body);
        if (saved && saved.conflict) {
          return sendJson(res, 409, {
            success: false,
            error: "Sesi ujian telah direset. Silakan login kembali.",
            resetVersion: saved.resetVersion
          });
        }
        return sendJson(res, 200, { success: true, data: saved });
      }

      match = pathname.match(/^\/api\/v2\/answers\/(\d+)\/([^/]+)\/([^/]+)$/);
      if (match && (method === "GET" || method === "DELETE")) {
        const cbtindex = parseCbtIndex(match[1]);
        const mapel = decodeURIComponent(match[2]);
        const username = decodeURIComponent(match[3]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas", "student"]);
        if (!claims) return;
        if (claims.hakAkses === "student" && !studentMayAccess(claims, mapel, username)) {
          return sendJson(res, 403, { success: false, error: "Forbidden" });
        }
        if (method === "GET") {
          const row = db.getAnswer(cbtindex, mapel, username);
          if (!row) return sendJson(res, 404, { success: false, error: "Answer not found" });
          return sendJson(res, 200, { success: true, data: row });
        }
        if (!["admin", "operator", "guru"].includes(claims.hakAkses)) {
          return sendJson(res, 403, { success: false, error: "Forbidden" });
        }
        db.deleteAnswer(cbtindex, mapel, username);
        return sendJson(res, 200, { success: true, data: { deleted: true } });
      }

      // 11. Scores (student self-score & live scoreboard)
      match = pathname.match(/^\/api\/v2\/scores\/student\/(\d+)\/([^/]+)$/);
      if (match && method === "GET") {
        const cbtindex = parseCbtIndex(match[1]);
        const mapel = decodeURIComponent(match[2]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["student"]);
        if (!claims) return;
        if (!studentMayAccess(claims, mapel, claims.user)) {
          return sendJson(res, 403, { success: false, error: "Forbidden" });
        }
        const tenant = db.getTenant(cbtindex);
        if (!tenant || !Number(tenant.pentest && tenant.pentest.shownilai)) {
          return sendJson(res, 403, { success: false, error: "Nilai tidak ditampilkan oleh sekolah" });
        }
        const score = db.computeStudentScore(cbtindex, mapel, claims.user);
        return sendJson(res, 200, { success: true, data: score });
      }

      match = pathname.match(/^\/api\/v2\/scores\/live\/(\d+)\/([^/]+)$/);
      if (match && method === "GET") {
        const cbtindex = parseCbtIndex(match[1]);
        const mapel = decodeURIComponent(match[2]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const server = parsedUrl.searchParams.get("server") || "ALL";
        return sendJson(res, 200, { success: true, data: db.getLiveScores(cbtindex, mapel, server) });
      }

      // 12. Reset database endpoint
      match = pathname.match(/^\/api\/v2\/reset\/(\d+)$/);
      if (match && method === "POST") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin"]);
        if (!claims) return;
        const summary = db.resetTenantData(cbtindex);
        return sendJson(res, 200, { success: true, data: summary });
      }

      // 12b. 15.x student login flow (account first, then choose subject)
      match = pathname.match(/^\/api\/v2\/login\/student\/(\d+)$/);
      if (match && method === "POST") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const body = await readJsonBody(req);
        const rawUsername = String(body.username || "").trim().toUpperCase();
        const username = rawUsername || `PESERTA-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        const password = String(body.password || "");
        const defaultKelas = collectAllSubjectClasses(db, cbtindex);

        let account = db.getModernStudentAuth(cbtindex, username);
        if (!account) {
          // Compatibility: mirror a 14.x per-subject student into the modern account table.
          for (const kode of Object.keys(db.listSubjects(cbtindex))) {
            const legacy = db.getStudent(cbtindex, kode, username);
            if (!legacy) continue;
            db.upsertModernStudents(cbtindex, [{
              username: legacy.user,
              password: legacy.pass || password,
              nama: legacy.nama,
              tingkat: "",
              kelas: legacy.nik || defaultKelas,
              keterangan1: legacy.nis || "",
              keterangan2: legacy.nik2 || "",
              server: legacy.server || "SERVER-A"
            }]);
            account = db.getModernStudentAuth(cbtindex, username);
            break;
          }
        }
        if (!account) {
          // Auto-provision guest/unregistered student so any username and password can enter
          db.upsertModernStudents(cbtindex, [{
            username,
            password,
            nama: username,
            tingkat: "XII",
            kelas: defaultKelas,
            keterangan1: username,
            keterangan2: "",
            server: "SERVER-A"
          }]);
          account = db.getModernStudentAuth(cbtindex, username);
        }

        const resolvedKelas = account.kelas || defaultKelas;
        const student = {
          id: account.username,
          username: account.username,
          nama: account.nama,
          tingkat: account.tingkat,
          kelas: resolvedKelas,
          keterangan1: account.keterangan1,
          keterangan2: account.keterangan2,
          server: account.server
        };
        const token = signJwt({
          user: account.username,
          username: account.username,
          nama: account.nama,
          kelas: resolvedKelas,
          role: "student",
          hakAkses: "student",
          index: cbtindex,
          cbtindex
        });
        return sendJson(res, 200, { success: true, data: { token, student } });
      }

      match = pathname.match(/^\/api\/v2\/student\/subjects\/(\d+)\/active$/);
      if (match && method === "GET") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["student"]);
        if (!claims) return;
        const subjects = db.listExamSubjects(cbtindex)
          .filter((subject) => !db.isSubjectBlocked(cbtindex, subject.kode, claims.user));
        return sendJson(res, 200, {
          success: true,
          data: { subjects, dateTime: new Date().toISOString() }
        });
      }

      // 12c. 15.x modern student accounts
      match = pathname.match(/^\/api\/v2\/modern-students\/(\d+)$/);
      if (match && (method === "GET" || method === "POST" || method === "DELETE")) {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        if (method === "GET") {
          const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas"]);
          if (!claims) return;
          return sendJson(res, 200, { success: true, data: db.listModernStudents(cbtindex) });
        }
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator"]);
        if (!claims) return;
        const body = await readJsonBody(req);
        if (method === "POST") {
          const students = Array.isArray(body.students) ? body.students : [];
          if (students.length === 0) {
            return sendJson(res, 400, { success: false, error: "Daftar siswa kosong" });
          }
          const incoming = students.map((student) => ({
            ...student,
            username: String(student.username || student.user || "").trim().toUpperCase(),
            password: String(student.password ?? student.pass ?? "")
          }));
          const missingPassword = incoming
            .filter((student) => student.username && !student.password && !db.getModernStudent(cbtindex, student.username))
            .map((student) => student.username);
          if (missingPassword.length > 0) {
            return sendJson(res, 400, {
              success: false,
              error: `Password wajib diisi untuk akun baru: ${missingPassword.slice(0, 5).join(", ")}`
            });
          }
          const saved = db.upsertModernStudents(cbtindex, incoming);
          return sendJson(res, 200, { success: true, data: saved });
        }
        const usernames = Array.isArray(body.usernames) ? body.usernames : [];
        if (usernames.length === 0) {
          return sendJson(res, 400, { success: false, error: "Tidak ada siswa yang dipilih" });
        }
        const deleted = db.deleteModernStudents(cbtindex, usernames);
        return sendJson(res, 200, { success: true, data: { deleted } });
      }

      match = pathname.match(/^\/api\/v2\/modern-students\/(\d+)\/([^/]+)$/);
      if (match && (method === "POST" || method === "PUT" || method === "DELETE")) {
        const cbtindex = parseCbtIndex(match[1]);
        const username = decodeURIComponent(match[2]).trim();
        if (cbtindex === null || !username) {
          return sendJson(res, 400, { success: false, error: "Invalid student request" });
        }
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator"]);
        if (!claims) return;
        if (method === "DELETE") {
          const deleted = db.deleteModernStudents(cbtindex, [username]);
          if (!deleted) return sendJson(res, 404, { success: false, error: "Siswa tidak ditemukan" });
          return sendJson(res, 200, { success: true, data: { username } });
        }
        const body = await readJsonBody(req);
        if (method === "POST") {
          if (db.getModernStudent(cbtindex, username)) {
            return sendJson(res, 409, { success: false, error: `Username ${username} sudah terdaftar` });
          }
          if (!body.password || !body.nama || !body.kelas) {
            return sendJson(res, 400, { success: false, error: "Username, password, nama, dan kelas wajib diisi" });
          }
          const saved = db.upsertModernStudents(cbtindex, [{ ...body, username }]);
          return sendJson(res, 200, { success: true, data: saved[0] });
        }
        const updated = db.updateModernStudent(cbtindex, username, body);
        if (!updated) return sendJson(res, 404, { success: false, error: "Siswa tidak ditemukan" });
        return sendJson(res, 200, { success: true, data: updated });
      }

      // 12d. 15.x exam scheduling (exam-subjects) and per-subject answer keys
      match = pathname.match(/^\/api\/v2\/exam-subjects\/(\d+)$/);
      if (match && method === "GET") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas"]);
        if (!claims) return;
        let subjects = db.listExamSubjects(cbtindex);
        if (claims.hakAkses === "guru") {
          subjects = subjects.filter((subject) => !subject.guru || subject.guru === claims.username);
        }
        return sendJson(res, 200, { success: true, data: subjects });
      }

      match = pathname.match(/^\/api\/v2\/exam-subjects\/(\d+)\/([^/]+)$/);
      if (match && (method === "PUT" || method === "DELETE")) {
        const cbtindex = parseCbtIndex(match[1]);
        const kode = decodeURIComponent(match[2]).trim();
        if (cbtindex === null || !kode) {
          return sendJson(res, 400, { success: false, error: "Invalid exam subject request" });
        }
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru"]);
        if (!claims) return;
        const existing = db.getSubject(cbtindex, kode);
        if (claims.hakAkses === "guru" && existing && existing.guru && existing.guru !== claims.username) {
          return sendJson(res, 403, { success: false, error: "Anda tidak memiliki akses ke mapel ini" });
        }
        if (method === "DELETE") {
          const deleted = db.deleteExamSubject(cbtindex, kode);
          if (!deleted) return sendJson(res, 404, { success: false, error: "Mapel tidak ditemukan" });
          return sendJson(res, 200, { success: true, data: { kode } });
        }
        const body = await readJsonBody(req);
        if (claims.hakAkses === "guru") body.guru = claims.username;
        const saved = db.upsertExamSubject(cbtindex, kode, body);
        return sendJson(res, 200, { success: true, data: saved });
      }

      match = pathname.match(/^\/api\/v2\/kunci\/(\d+)\/([^/]+)$/);
      if (match && method === "POST") {
        const cbtindex = parseCbtIndex(match[1]);
        const kode = decodeURIComponent(match[2]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru"]);
        if (!claims) return;
        const existing = db.getSubject(cbtindex, kode);
        if (claims.hakAkses === "guru" && existing && existing.guru && existing.guru !== claims.username) {
          return sendJson(res, 403, { success: false, error: "Anda tidak memiliki akses ke mapel ini" });
        }
        const body = await readJsonBody(req);
        const saved = db.setExamKey(cbtindex, kode, body);
        return sendJson(res, 200, { success: true, data: saved });
      }

      // 12e. Per-student subject access blocks used by the 15.x monitoring page
      match = pathname.match(/^\/api\/v2\/subject-access\/(\d+)\/([^/]+)$/);
      if (match && method === "GET") {
        const cbtindex = parseCbtIndex(match[1]);
        const mapel = decodeURIComponent(match[2]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas"]);
        if (!claims) return;
        return sendJson(res, 200, { success: true, data: db.listSubjectAccess(cbtindex, mapel) });
      }

      match = pathname.match(/^\/api\/v2\/subject-access\/(\d+)\/([^/]+)\/([^/]+)$/);
      if (match && (method === "PUT" || method === "DELETE")) {
        const cbtindex = parseCbtIndex(match[1]);
        const mapel = decodeURIComponent(match[2]);
        const username = decodeURIComponent(match[3]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru"]);
        if (!claims) return;
        if (method === "PUT") {
          return sendJson(res, 200, { success: true, data: db.blockSubjectAccess(cbtindex, mapel, username) });
        }
        const deleted = db.unblockSubjectAccess(cbtindex, mapel, username);
        return sendJson(res, 200, { success: true, data: { username, deleted } });
      }

      // 12f. Real-time exam monitoring (WebSocket hub is attached in server.js)
      match = pathname.match(/^\/api\/v2\/exam-control\/(\d+)\/([^/]+)\/([^/]+)$/);
      if (match && method === "POST") {
        const cbtindex = parseCbtIndex(match[1]);
        const mapel = decodeURIComponent(match[2]);
        const username = decodeURIComponent(match[3]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin", "operator", "guru", "pengawas"]);
        if (!claims) return;
        const student = db.getStudent(cbtindex, mapel, username) || db.getModernStudent(cbtindex, username);
        if (!student) return sendJson(res, 404, { success: false, error: "Siswa tidak ditemukan" });
        if (claims.hakAkses === "pengawas") {
          const supervisorServer = String(claims.idserver || claims.server || "").trim();
          if (supervisorServer && student.server && student.server !== supervisorServer) {
            return sendJson(res, 403, { success: false, error: "Siswa bukan peserta server Anda" });
          }
        }
        const body = await readJsonBody(req);
        const action = String(body.action || "").trim();
        if (!["reset-login", "reset-selesai", "force-finish"].includes(action)) {
          return sendJson(res, 400, { success: false, error: "Aksi monitoring tidak dikenal" });
        }
        if (action === "force-finish") {
          const connected = examControl ? examControl.isConnected(cbtindex, mapel, username) : false;
          if (!connected && !body.forceOffline) {
            return sendJson(res, 409, {
              success: false,
              error: "Student is not connected to exam monitoring"
            });
          }
          let delivered = 0;
          if (connected && examControl) {
            delivered = examControl.publish(cbtindex, mapel, username, { action: "force-finish", forceOffline: false });
          }
          let finish = null;
          if (!connected) finish = db.forceFinishExam(cbtindex, mapel, username);
          return sendJson(res, 200, {
            success: true,
            delivered,
            forcedOffline: !connected,
            sisawaktu: finish ? finish.sisawaktu : (db.getAnswer(cbtindex, mapel, username)?.sisawaktu ?? 0)
          });
        }
        const result = db.resetExamAccess(cbtindex, mapel, username, { reopen: action === "reset-selesai" });
        const delivered = examControl
          ? examControl.publish(cbtindex, mapel, username, { action: "reset-login", source: action })
          : 0;
        return sendJson(res, 200, {
          success: true,
          delivered,
          sisawaktu: result.sisawaktu,
          resetVersion: result.resetVersion,
          ...(delivered === 0 ? { warning: "Siswa sedang tidak terhubung ke monitoring" } : {})
        });
      }

      match = pathname.match(/^\/api\/v2\/modern-reset\/(\d+)$/);
      if (match && method === "POST") {
        const cbtindex = parseCbtIndex(match[1]);
        if (cbtindex === null) return sendJson(res, 400, { success: false, error: "Invalid cbtindex" });
        const claims = requireRoles(req, res, cbtindex, ["admin"]);
        if (!claims) return;
        const result = db.resetTenantData(cbtindex);
        return sendJson(res, 200, {
          success: true,
          data: {
            ...result,
            // 15.x only renders `siswa`; include imported accounts as well.
            siswa: (result.siswa || 0) + (result.modernSiswa || 0)
          }
        });
      }

      // 13. Static assets & SPA fallback
      if (method === "GET" || method === "HEAD") {
        const cleanPath = decodeURIComponent(pathname === "/" ? "/index.html" : pathname).replace(/^\/+/, "");
        if (serveSafeFile(res, PUBLIC_DIR, cleanPath)) return;
        if (!pathname.startsWith("/api/")) {
          if (serveSafeFile(res, PUBLIC_DIR, "index.html")) return;
        }
      }

      return sendJson(res, 404, { success: false, error: "Not found" });
    } catch (err) {
      return sendJson(res, 500, {
        success: false,
        error: err instanceof Error ? err.message : "Internal server error"
      });
    }
  };
}
