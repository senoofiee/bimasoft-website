import crypto from "node:crypto";
import { logWebSocketAccess } from "./access-log.js";
import { verifyJwt } from "./auth.js";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const EXAM_CONTROL_PATH = /^\/api\/v2\/exam-control\/(\d+)\/([^/]+)\/([^/]+)$/;
const MAX_MESSAGE_BYTES = 1024 * 1024;

function roomKey(cbtindex, mapel, username) {
  return `${cbtindex}:${String(mapel || "").toUpperCase()}:${String(username || "").toUpperCase()}`;
}

function encodeFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), "utf8");
  let header;
  if (data.length < 126) {
    header = Buffer.from([0x80 | opcode, data.length]);
  } else if (data.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  return Buffer.concat([header, data]);
}

function decodeFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const second = buffer[offset + 1];
    const fin = (first & 0x80) !== 0;
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let length = second & 0x7f;
    let headerLength = 2;
    if (length === 126) {
      if (offset + 4 > buffer.length) break;
      length = buffer.readUInt16BE(offset + 2);
      headerLength = 4;
    } else if (length === 127) {
      if (offset + 10 > buffer.length) break;
      const bigLength = buffer.readBigUInt64BE(offset + 2);
      if (bigLength > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new Error("WebSocket frame is too large");
      }
      length = Number(bigLength);
      headerLength = 10;
    }
    if (length > MAX_MESSAGE_BYTES) {
      throw new Error("WebSocket frame is too large");
    }
    const maskOffset = offset + headerLength;
    const payloadOffset = maskOffset + (masked ? 4 : 0);
    if (payloadOffset + length > buffer.length) break;
    let payload = buffer.subarray(payloadOffset, payloadOffset + length);
    if (masked) {
      const mask = buffer.subarray(maskOffset, maskOffset + 4);
      const unmasked = Buffer.allocUnsafe(length);
      for (let i = 0; i < length; i += 1) {
        unmasked[i] = payload[i] ^ mask[i % 4];
      }
      payload = unmasked;
    }
    frames.push({ fin, opcode, payload });
    offset = payloadOffset + length;
  }
  return { frames, rest: buffer.subarray(offset) };
}

export function createExamControlHub({ accessLog = true } = {}) {
  const rooms = new Map();
  let attachedServer = null;
  let upgradeHandler = null;

  function removePeer(peer) {
    if (peer.closed) return;
    peer.closed = true;
    const peers = rooms.get(peer.key);
    if (!peers) return;
    peers.delete(peer);
    if (peers.size === 0) rooms.delete(peer.key);
  }

  function sendFrame(peer, payload, opcode = 0x1) {
    if (peer.closed || !peer.socket.writable) return false;
    try {
      peer.socket.write(encodeFrame(payload, opcode));
      return true;
    } catch {
      removePeer(peer);
      peer.socket.destroy();
      return false;
    }
  }

  function closePeer(peer) {
    if (peer.closed) return;
    try {
      peer.socket.write(encodeFrame(Buffer.alloc(0), 0x8));
    } catch {
      // ignore
    }
    removePeer(peer);
    peer.socket.destroy();
  }

  function handleFrame(peer, frame) {
    if (frame.opcode === 0x8) {
      closePeer(peer);
      return;
    }
    if (frame.opcode === 0x9) {
      sendFrame(peer, frame.payload, 0xa);
      return;
    }
    if (frame.opcode === 0x1) {
      // Students do not need to send anything. Accept JSON pings for future use.
      if (peer.bufferFragments.length > 0) {
        peer.bufferFragments.push(frame.payload);
      } else if (!frame.fin) {
        peer.bufferFragments.push(frame.payload);
      }
      if (frame.fin) peer.bufferFragments = [];
    }
  }

  function onSocketData(peer, chunk) {
    if (peer.buffer.length + chunk.length > MAX_MESSAGE_BYTES * 2) {
      closePeer(peer);
      return;
    }
    peer.buffer = Buffer.concat([peer.buffer, chunk]);
    let decoded;
    try {
      decoded = decodeFrames(peer.buffer);
    } catch {
      closePeer(peer);
      return;
    }
    peer.buffer = decoded.rest;
    for (const frame of decoded.frames) handleFrame(peer, frame);
  }

  function publish(cbtindex, mapel, username, payload) {
    const peers = rooms.get(roomKey(cbtindex, mapel, username));
    if (!peers || peers.size === 0) return 0;
    const message = JSON.stringify({ type: "exam-control", ...payload });
    let delivered = 0;
    for (const peer of [...peers]) {
      if (sendFrame(peer, message)) delivered += 1;
    }
    return delivered;
  }

  function isConnected(cbtindex, mapel, username) {
    const peers = rooms.get(roomKey(cbtindex, mapel, username));
    return Boolean(peers && peers.size > 0);
  }

  function closeAll() {
    for (const peers of rooms.values()) {
      for (const peer of [...peers]) {
        removePeer(peer);
        peer.socket.destroy();
      }
    }
    rooms.clear();
  }

  function attach(server) {
    if (attachedServer) return;
    attachedServer = server;
    upgradeHandler = (req, socket, head) => {
      let parsedUrl;
      try {
        parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      } catch {
        socket.destroy();
        return;
      }
      const match = parsedUrl.pathname.match(EXAM_CONTROL_PATH);
      if (!match) {
        socket.destroy();
        return;
      }
      logWebSocketAccess(req, parsedUrl.pathname, accessLog);
      if (String(req.headers.upgrade || "").toLowerCase() !== "websocket"
        || !req.headers["sec-websocket-key"]) {
        socket.destroy();
        return;
      }

      const cbtindex = Number.parseInt(match[1], 10);
      let mapel;
      let username;
      try {
        mapel = decodeURIComponent(match[2]);
        username = decodeURIComponent(match[3]);
      } catch {
        socket.destroy();
        return;
      }
      const protocols = String(req.headers["sec-websocket-protocol"] || "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      const bearerProtocol = protocols.find((value) => value.toLowerCase().startsWith("bearer."));
      const token = bearerProtocol ? bearerProtocol.slice("bearer.".length) : "";
      const claims = token ? verifyJwt(token) : null;
      const tokenIndex = claims ? Number(claims.index ?? claims.cbtindex) : NaN;
      const tokenUser = claims ? String(claims.user || claims.username || "").toUpperCase() : "";
      const tokenMapel = claims ? String(claims.mapel || "").toUpperCase() : "";
      const isStudent = claims && (claims.hakAkses === "student" || claims.role === "student");
      const valid = Boolean(
        isStudent
        && Number.isInteger(tokenIndex)
        && tokenIndex === cbtindex
        && tokenUser === username.toUpperCase()
        && (!tokenMapel || tokenMapel === mapel.toUpperCase())
      );
      if (!valid) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
        socket.destroy();
        return;
      }

      const accept = crypto
        .createHash("sha1")
        .update(`${req.headers["sec-websocket-key"]}${WS_GUID}`)
        .digest("base64");
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n"
        + "Upgrade: websocket\r\n"
        + "Connection: Upgrade\r\n"
        + `Sec-WebSocket-Accept: ${accept}\r\n`
        + "Sec-WebSocket-Protocol: exam-control\r\n\r\n"
      );
      socket.setNoDelay(true);
      if (head && head.length > 0) socket.unshift(head);

      const peer = {
        key: roomKey(cbtindex, mapel, username),
        socket,
        buffer: Buffer.alloc(0),
        bufferFragments: [],
        closed: false
      };
      const peers = rooms.get(peer.key) || new Set();
      peers.add(peer);
      rooms.set(peer.key, peers);

      socket.on("data", (chunk) => onSocketData(peer, chunk));
      socket.on("error", () => {
        removePeer(peer);
        socket.destroy();
      });
      socket.on("close", () => removePeer(peer));
    };
    server.on("upgrade", upgradeHandler);
    server.on("close", closeAll);
  }

  function detach() {
    if (!attachedServer || !upgradeHandler) return;
    attachedServer.off("upgrade", upgradeHandler);
    attachedServer.off("close", closeAll);
    attachedServer = null;
    upgradeHandler = null;
    closeAll();
  }

  return { attach, detach, publish, isConnected, closeAll };
}
