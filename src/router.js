import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  APP_VERSION,
  DEFAULT_CBTINDEX,
  DEFAULT_PENTEST_173,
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

export function createRequestHandler(db, { uploadsDir = UPLOADS_DIR } = {}) {
  return async function handleRequest(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept");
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
        const pentest = tenant ? tenant.pentest : DEFAULT_PENTEST_173;
        const mapel = db.listSubjects(cbtindex);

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
            data: tenant ? tenant.pentest : DEFAULT_PENTEST_173
          });
        }
        const body = await readJsonBody(req);
        const nextPentest = {
          ...(tenant ? tenant.pentest : DEFAULT_PENTEST_173),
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
          if (claims.hakAkses === "student" && claims.mapel !== kode) {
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
        db.updateStudentProgress(cbtindex, claims.mapel, claims.user, body.sisawaktu);
        return sendJson(res, 200, { success: true, data: { sisawaktu: body.sisawaktu } });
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
        if (claims.hakAkses === "student" && (claims.mapel !== mapel || claims.user.toUpperCase() !== user.toUpperCase())) {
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
        if (claims.hakAkses === "student") {
          if (claims.mapel !== body.mapel || claims.user.toUpperCase() !== String(body.username || "").toUpperCase()) {
            return sendJson(res, 403, { success: false, error: "Forbidden" });
          }
        }
        const saved = db.upsertAnswer(cbtindex, body);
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
        if (claims.hakAkses === "student" && (claims.mapel !== mapel || claims.user.toUpperCase() !== username.toUpperCase())) {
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
        if (claims.mapel !== mapel) {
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
