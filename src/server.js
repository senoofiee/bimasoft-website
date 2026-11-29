import http from "node:http";
import { DEFAULT_CBTINDEX, HOST, PORT } from "./config.js";
import { createDatabase } from "./db.js";
import { createExamControlHub } from "./exam-control.js";
import { seedDatabase } from "./seed.js";
import { createRequestHandler } from "./router.js";

export function startServer({ port = PORT, host = HOST, dbPath, uploadsDir } = {}) {
  const db = createDatabase(dbPath);
  seedDatabase(db);
  const examControl = createExamControlHub();
  const handler = createRequestHandler(db, { uploadsDir, examControl });
  const server = http.createServer(handler);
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
  console.log(`CBT SMAN 4 Kota Bengkulu (index ${DEFAULT_CBTINDEX}) running at http://localhost:${instance.port}`);
  console.log("Admin URL: http://localhost:" + instance.port + "/#/admin");
  console.log("Default seeded accounts (change via Admin -> Users / env vars):");
  console.log("  Admin    : admin / admin123");
  console.log("  Operator : operator / operator123");
  console.log("  Guru     : guru01 / guru123");
  console.log("  Pengawas : pengawas01 / pengawas123 (SERVER-A)");
  console.log("  Student  : SISWA01 / PASS123 (Mapel: SIMULASI-01)");
}
