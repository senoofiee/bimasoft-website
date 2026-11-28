import crypto from "node:crypto";
import { JWT_SECRET, TOKEN_BASE_SECRET } from "./config.js";

function toBase64Url(input) {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(str.length / 4) * 4, "=");
  return Buffer.from(padded, "base64").toString("utf8");
}

export function signJwt(payload, expiresInSeconds = 86400, secret = JWT_SECRET) {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds
  };
  const headerPart = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadPart = toBase64Url(JSON.stringify(fullPayload));
  const data = `${headerPart}.${payloadPart}`;
  const signature = toBase64Url(crypto.createHmac("sha256", secret).update(data).digest());
  return `${data}.${signature}`;
}

export function verifyJwt(token, secret = JWT_SECRET) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, sigPart] = parts;
  const data = `${headerPart}.${payloadPart}`;
  const expectedSig = toBase64Url(crypto.createHmac("sha256", secret).update(data).digest());
  const actualBuf = Buffer.from(sigPart);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(fromBase64Url(payloadPart));
    if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now()) {
      return null;
    }
    payload.hakAkses = payload.hakAkses || payload.role;
    return payload;
  } catch {
    return null;
  }
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string") return false;
  if (!storedHash.startsWith("scrypt:")) {
    return String(password) === storedHash;
  }
  const [, salt, hex] = storedHash.split(":");
  if (!salt || !hex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const storedBuf = Buffer.from(hex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

// Generate deterministic 6-character uppercase exam token for a tenant and interval window
export function generateExamToken(cbtindex, intervalMinutes = 360, timestampMs = Date.now()) {
  const mins = Math.max(1, Number.parseInt(String(intervalMinutes || "360"), 10) || 360);
  const periodMs = mins * 60 * 1000;
  const windowIndex = Math.floor(timestampMs / periodMs);
  const hmac = crypto
    .createHmac("sha256", `${TOKEN_BASE_SECRET}:${cbtindex}`)
    .update(String(windowIndex))
    .digest("hex");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let token = "";
  for (let i = 0; i < 6; i++) {
    const byte = Number.parseInt(hmac.slice(i * 2, i * 2 + 2), 16);
    token += alphabet[byte % alphabet.length];
  }
  const endMs = (windowIndex + 1) * periodMs;
  const startStr = new Date(windowIndex * periodMs).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta"
  });
  const endStr = new Date(endMs).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta"
  });
  return {
    token,
    aktif: `${startStr} - ${endStr} (${mins} menit)`
  };
}

export function verifyExamToken(cbtindex, candidateToken, intervalMinutes = 360, timestampMs = Date.now()) {
  const cleaned = String(candidateToken || "").trim().toUpperCase();
  if (!cleaned) return false;
  const mins = Math.max(1, Number.parseInt(String(intervalMinutes || "360"), 10) || 360);
  const periodMs = mins * 60 * 1000;
  const current = generateExamToken(cbtindex, mins, timestampMs).token;
  const previous = generateExamToken(cbtindex, mins, timestampMs - periodMs).token;
  return cleaned === current || cleaned === previous;
}

export function extractBearerToken(req) {
  const header = req.headers.authorization || "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  return header.slice(7).trim();
}
