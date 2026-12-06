import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./config.js";

const ENABLED = process.env.ACCESS_LOG !== "0" && !process.env.VERCEL;
const LOG_FILE = path.resolve(process.env.ACCESS_LOG_FILE || path.join(DATA_DIR, "access.log"));
const TO_CONSOLE = process.env.ACCESS_LOG_CONSOLE === "1";

const PACKAGE_HEADER = /(package|bundle|application.?id|app.?id|app.?name|client.?name|android)/i;
const EXTRA_HEADERS = new Set([
  "x-user-agent",
  "x-requested-with",
  "x-app-version",
  "x-client-version",
  "sec-ch-ua-platform",
  "sec-ch-ua-mobile"
]);

function clean(value, maxLength = 200) {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").slice(0, maxLength);
}

function maskSecret(value) {
  const text = String(value ?? "");
  return text ? `${text.slice(0, 4)}...(${text.length} chars)` : "";
}

function pathOnly(rawUrl) {
  try {
    return new URL(rawUrl || "/", "http://localhost").pathname;
  } catch {
    return "/";
  }
}

function urlWithoutQuery(rawUrl) {
  try {
    const parsed = new URL(rawUrl, "http://localhost");
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return clean(rawUrl);
  }
}

function clientIp(headers, socket) {
  const forwarded = String(
    headers["cf-connecting-ip"]
    || headers["x-real-ip"]
    || headers["x-forwarded-for"]
    || ""
  );
  return clean(forwarded.split(",")[0].trim() || socket?.remoteAddress || "-", 80);
}

function collectHeaders(headers) {
  const result = {};
  for (const [rawName, rawValue] of Object.entries(headers)) {
    const name = rawName.toLowerCase();
    if (name === "authorization" || name === "cookie" || name === "set-cookie" || name === "sec-websocket-key") {
      continue;
    }
    const value = Array.isArray(rawValue) ? rawValue.join(",") : rawValue;
    if (EXTRA_HEADERS.has(name) || PACKAGE_HEADER.test(name)) {
      result[name] = clean(value);
    }
  }
  if (headers["x-exam-key"]) result["x-exam-key"] = maskSecret(headers["x-exam-key"]);
  if (headers["x-app-signature"]) result["x-app-signature"] = maskSecret(headers["x-app-signature"]);
  return result;
}

function detectPackage(headers) {
  for (const [rawName, rawValue] of Object.entries(headers)) {
    if (PACKAGE_HEADER.test(rawName)) {
      return `${rawName.toLowerCase()}=${clean(rawValue, 120)}`;
    }
  }
  const requestedWith = String(headers["x-requested-with"] || "");
  if (/\./.test(requestedWith) && !/^xmlhttprequest$/i.test(requestedWith)) {
    return `x-requested-with=${clean(requestedWith, 120)}`;
  }
  return "-";
}

function writeLine(line) {
  if (!ENABLED) return;
  if (TO_CONSOLE) console.log(line);
  fs.appendFile(LOG_FILE, `${line}\n`, (error) => {
    if (error) console.error(`[access] failed to write ${LOG_FILE}: ${error.message}`);
  });
}

function buildFields(req) {
  const headers = req.headers || {};
  const hints = collectHeaders(headers);
  return {
    ip: clientIp(headers, req.socket),
    package: detectPackage(headers),
    ua: clean(headers["user-agent"] || "-"),
    origin: clean(headers.origin || "-"),
    referer: headers.referer ? urlWithoutQuery(headers.referer) : "-",
    hints
  };
}

export function accessLogPath() {
  return ENABLED ? LOG_FILE : null;
}

export function logHttpAccess(req, res, startedAt) {
  if (!ENABLED) return;
  const route = pathOnly(req.url);
  if (route !== "/" && route !== "/index.html" && !route.startsWith("/api/")) return;
  const fields = buildFields(req);
  const elapsed = Number(process.hrtime.bigint() - startedAt) / 1e6;
  writeLine(
    `[access] ${new Date().toISOString()} ${res.statusCode} ${elapsed.toFixed(0)}ms `
    + `${req.method} ${route} ip=${fields.ip} pkg=${fields.package} ua="${fields.ua}" `
    + `origin="${fields.origin}" referer="${fields.referer}" hdr=${JSON.stringify(fields.hints)}`
  );
}

export function logWebSocketAccess(req, route, enabled = ENABLED) {
  if (!enabled) return;
  const fields = buildFields(req);
  writeLine(
    `[access] ${new Date().toISOString()} 101 upgrade ${route} ip=${fields.ip} `
    + `pkg=${fields.package} ua="${fields.ua}" origin="${fields.origin}" `
    + `referer="${fields.referer}" hdr=${JSON.stringify(fields.hints)}`
  );
}
