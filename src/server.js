import http from "node:http";
import { accessLogPath, logHttpAccess } from "./access-log.js";
import { DEFAULT_CBTINDEX, HOST, PORT, UPLOADS_DIR } from "./config.js";
import { createDatabase } from "./db.js";
import { createExamControlHub } from "./exam-control.js";
import { seedDatabase } from "./seed.js";
import { createRequestHandler } from "./router.js";

let serverlessHandler = null;

function getServerlessHandler() {
  if (!serverlessHandler) {
    const db = createDatabase();
    seedDatabase(db);
    serverlessHandler = createRequestHandler(db, { uploadsDir: UPLOADS_DIR, examControl: null });
  }
  return serverlessHandler;
}

export default function handleVercelRequest(req, res) {
  return getServerlessHandler()(req, res);
}

export function startServer({ port = PORT, host = HOST, dbPath, uploadsDir, accessLog = process.env.ACCESS_LOG !== "0" } = {}) {
  const db = createDatabase(dbPath);
  seedDatabase(db);
  const examControl = createExamControlHub({ accessLog });
  const handler = createRequestHandler(db, { uploadsDir, examControl });
  const server = http.createServer((req, res) => {
    if (accessLog) {
      const startedAt = process.hrtime.bigint();
      res.once("finish", () => logHttpAccess(req, res, startedAt));
    }
    handler(req, res);
  });
  examControl.attach(server);

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      const addr = server.address();
      resolve({
        server,
        db,
        examControl,
        port: typeof addr === "object" && addr ? addr.port : port,
        close: () =>
          new Promise((res) => {
            examControl.closeAll();
            server.close(() => {
              db.close();
              res();
            });
          })
      });
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const instance = await startServer();
  console.log(`CBT Online Mandiri (index ${DEFAULT_CBTINDEX}) running at http://localhost:${instance.port}`);
  console.log("Admin URL: http://localhost:" + instance.port + "/#/admin");
  const logPath = accessLogPath();
  if (logPath) console.log(`Access log: ${logPath} (set ACCESS_LOG=0 to disable)`);
  console.log("Default seeded accounts (change via Admin -> Users / env vars):");
  console.log("  Admin    : admin / admin123");
  console.log("  Operator : operator / operator123");
  console.log("  Guru     : guru01 / guru123");
  console.log("  Pengawas : pengawas01 / pengawas123 (SERVER-A)");
  console.log("  Student  : SISWA01 / PASS123 (Mapel: SIMULASI-01)");
}
