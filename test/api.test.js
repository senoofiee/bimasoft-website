import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "../src/server.js";

async function api(baseUrl, pathname, { method = "GET", token, body, rawBody, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  let payload = rawBody;
  if (body !== undefined) {
    reqHeaders["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${pathname}`, { method, headers: reqHeaders, body: payload });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, json, text };
}

test("Full-stack CBT SMAN 4 Kota Bengkulu workflow", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cbt-smanpa-test-"));
  const dbPath = path.join(tmpDir, "test.sqlite");
  const uploadsDir = path.join(tmpDir, "uploads");
  const instance = await startServer({ port: 0, host: "127.0.0.1", dbPath, uploadsDir });
  const baseUrl = `http://127.0.0.1:${instance.port}`;

  t.after(async () => {
    await instance.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Static frontend assets are served cleanly
  const home = await api(baseUrl, "/");
  assert.equal(home.status, 200);
  assert.match(home.text, /plugin\.js/);
  assert.match(home.text, /cs-input\.js/);

  const logo = await fetch(`${baseUrl}/images/school-logo.png`);
  assert.equal(logo.status, 200);
  const checkImg = await fetch(`${baseUrl}/images/check.png`);
  assert.equal(checkImg.status, 200);

  // 2. Public datatest returns SMA NEGERI 4 KOTA BENGKULU profile without secrets
  //    and mirrors Bimasoft's Exam Client validation via welcome warning
  const pubBlocked = await api(baseUrl, "/api/v2/tenant/173/datatest", {
    method: "POST",
    body: { examkey: "", useragent: "TestRunner", appsignature: "" }
  });
  assert.equal(pubBlocked.status, 200);
  assert.equal(pubBlocked.json.success, true);
  assert.equal(pubBlocked.json.data.pentest.namasekolah, "SMA NEGERI 4 KOTA BENGKULU");
  assert.equal(pubBlocked.json.data.pentest.tema, "theme4");
  assert.equal(pubBlocked.json.data.pentest.modetimer, "Dynamic");
  assert.equal(pubBlocked.json.data.pentest.allmapel, 1);
  assert.equal(pubBlocked.json.data.pentest.minimalsisawaktu, 0);
  assert.equal(pubBlocked.json.data.pentest.passwordadmin, undefined);
  assert.equal(pubBlocked.json.data.pentest.useragent, undefined);
  assert.match(pubBlocked.json.data.pentest.welcome, /Silakan Menggunakan Aplikasi Exam Client Yang Disediakan oleh Sekolah/);

  const pubValidUa = await api(baseUrl, "/api/v2/tenant/173/datatest", {
    method: "POST",
    body: {
      examkey: "",
      useragent: "Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 dkg-cbt-sekolahkita.co.id",
      appsignature: ""
    }
  });
  assert.equal(pubValidUa.status, 200);
  assert.equal(pubValidUa.json.data.pentest.welcome, "");

  // 3. Staff authentication and token issuance
  const badLogin = await api(baseUrl, "/api/v2/auth/admin/173", {
    method: "POST",
    body: { username: "admin", password: "wrong" }
  });
  assert.equal(badLogin.status, 401);

  const adminLogin = await api(baseUrl, "/api/v2/auth/admin/173", {
    method: "POST",
    body: { username: "admin", password: process.env.ADMIN_PASSWORD || "admin123" }
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.json.data.token;
  assert.ok(adminToken);

  const tokenGen = await api(baseUrl, "/api/v2/token/173", {
    method: "POST",
    token: adminToken
  });
  assert.equal(tokenGen.status, 200);
  const examToken = tokenGen.json.data.token;
  assert.equal(examToken.length, 6);

  const tokenVerify = await api(baseUrl, "/api/v2/token/173/verify", {
    method: "POST",
    body: { token: examToken, interval: "360" }
  });
  assert.equal(tokenVerify.status, 200);
  assert.equal(tokenVerify.json.data.valid, true);

  // 4. WordPress soal endpoint & XML-RPC publish
  const wpGet = await api(baseUrl, "/wp-json/bimasoft-unbk/v1/server-getsoal/WP-DEMO");
  assert.equal(wpGet.status, 200);
  assert.equal(wpGet.json.status, "OK");
  assert.match(wpGet.json.soal, /<table><tbody>/);

  const xmlrpcPayload = `<?xml version="1.0"?><methodCall><methodName>metaWeblog.newPost</methodName><params><param><value><struct><member><name>title</name><value><string>soalujian---XMLDEMO</string></value></member><member><name>description</name><value><string>&lt;div&gt;&lt;table&gt;&lt;tbody&gt;&lt;tr&gt;&lt;td&gt;1&lt;/td&gt;&lt;td&gt;Test&lt;/td&gt;&lt;/tr&gt;&lt;tr&gt;&lt;td&gt;&lt;/td&gt;&lt;td&gt;A&lt;/td&gt;&lt;td&gt;Ans&lt;/td&gt;&lt;/tr&gt;&lt;tr&gt;&lt;td&gt;&lt;/td&gt;&lt;td&gt;B&lt;/td&gt;&lt;td&gt;&amp;nbsp;&lt;/td&gt;&lt;/tr&gt;&lt;tr&gt;&lt;td&gt;&lt;/td&gt;&lt;td&gt;C&lt;/td&gt;&lt;td&gt;&amp;nbsp;&lt;/td&gt;&lt;/tr&gt;&lt;tr&gt;&lt;td&gt;&lt;/td&gt;&lt;td&gt;D&lt;/td&gt;&lt;td&gt;&amp;nbsp;&lt;/td&gt;&lt;/tr&gt;&lt;tr&gt;&lt;td&gt;&lt;/td&gt;&lt;td&gt;E&lt;/td&gt;&lt;td&gt;&amp;nbsp;&lt;/td&gt;&lt;/tr&gt;&lt;/tbody&gt;&lt;/table&gt;&lt;/div&gt;</string></value></member></struct></value></param></params></methodCall>`;
  const xmlrpcRes = await api(baseUrl, "/xmlrpc.php", {
    method: "POST",
    headers: { "Content-Type": "text/xml" },
    rawBody: xmlrpcPayload
  });
  assert.equal(xmlrpcRes.status, 200);
  const wpXmlDemo = await api(baseUrl, "/wp-json/bimasoft-unbk/v1/server-getsoal/XMLDEMO");
  assert.equal(wpXmlDemo.status, 200);

  // 5. Student auth, answering, score gating, and live score
  const stuLogin = await api(baseUrl, "/api/v2/auth/student/173", {
    method: "POST",
    body: { mapel: "SIMULASI-01", username: "SISWA01", password: "PASS123" }
  });
  assert.equal(stuLogin.status, 200);
  assert.equal(stuLogin.json.data.student.sisawaktu, 60);
  const stuToken = stuLogin.json.data.token;

  const soalRes = await api(baseUrl, "/api/v2/soal/173/SIMULASI-01", { token: stuToken });
  assert.equal(soalRes.status, 200);
  assert.equal(JSON.parse(soalRes.json.data.soal).length, 5);

  // Student cannot read answer keys
  const stuKeys = await api(baseUrl, "/api/v2/keys/173/SIMULASI-01", { token: stuToken });
  assert.equal(stuKeys.status, 403);

  // Save answers (4 out of 5 correct => 80.00)
  const saveAns = await api(baseUrl, "/api/v2/answers/173", {
    method: "POST",
    token: stuToken,
    body: {
      key: "SIMULASI-01-SISWA01",
      mapel: "SIMULASI-01",
      username: "SISWA01",
      jawaban: { 1: "A", 2: "B", 3: "C", 4: "A", 5: "A" },
      server: "SERVER-A",
      status: "1"
    }
  });
  assert.equal(saveAns.status, 200);

  // Score blocked while shownilai=0
  const hiddenScore = await api(baseUrl, "/api/v2/scores/student/173/SIMULASI-01", { token: stuToken });
  assert.equal(hiddenScore.status, 403);

  // Enable shownilai and bolehdaftar via admin pentest update
  const updatePentest = await api(baseUrl, "/api/v2/pentest/173", {
    method: "PUT",
    token: adminToken,
    body: { data: { shownilai: 1, bolehdaftar: 1 } }
  });
  assert.equal(updatePentest.status, 200);

  const visibleScore = await api(baseUrl, "/api/v2/scores/student/173/SIMULASI-01", { token: stuToken });
  assert.equal(visibleScore.status, 200);
  assert.equal(visibleScore.json.data.nilai, "80.00");
  assert.equal(visibleScore.json.data.benar, "4.00");

  const liveScores = await api(baseUrl, "/api/v2/scores/live/173/SIMULASI-01");
  assert.equal(liveScores.status, 200);
  const siswa01 = liveScores.json.data.find((s) => s.user === "SISWA01");
  assert.equal(siswa01.nilai, 80);
  assert.equal(siswa01.status, 1);

  // 6. Staff user CRUD & duplicate conflict
  const createOp = await api(baseUrl, "/api/v2/operator-users/173", {
    method: "POST",
    token: adminToken,
    body: { username: "op2", password: "secret", nama: "Operator Dua" }
  });
  assert.equal(createOp.status, 200);
  const dupOp = await api(baseUrl, "/api/v2/operator-users/173", {
    method: "POST",
    token: adminToken,
    body: { username: "op2", password: "secret", nama: "Operator Dua" }
  });
  assert.equal(dupOp.status, 409);

  // 7. File upload & serving
  const uploadRes = await api(baseUrl, "/api/files/?filekey=logo-custom.png", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    rawBody: Buffer.from("PNGDATA")
  });
  assert.equal(uploadRes.status, 200);
  const uploadedFile = await api(baseUrl, uploadRes.json.url);
  assert.equal(uploadedFile.status, 200);
  assert.equal(uploadedFile.text, "PNGDATA");

  // 8. Open student login accepts any username/password and auto-provisions the student
  const wrongPassExisting = await api(baseUrl, "/api/v2/auth/student/173", {
    method: "POST",
    body: { mapel: "SIMULASI-01", username: "SISWA01", password: "WRONG-PASSWORD" }
  });
  assert.equal(wrongPassExisting.status, 200);
  assert.equal(wrongPassExisting.json.data.student.user, "SISWA01");

  const anyNewStudent = await api(baseUrl, "/api/v2/auth/student/173", {
    method: "POST",
    body: { mapel: "SIMULASI-01", username: "peserta_bebas", password: "apa_saja_123" }
  });
  assert.equal(anyNewStudent.status, 200);
  assert.equal(anyNewStudent.json.data.student.user, "PESERTA_BEBAS");
  const guestToken = anyNewStudent.json.data.token;

  const guestSoal = await api(baseUrl, "/api/v2/soal/173/SIMULASI-01", { token: guestToken });
  assert.equal(guestSoal.status, 200);

  const blankCredsLogin = await api(baseUrl, "/api/v2/auth/student/173", {
    method: "POST",
    body: { mapel: "SIMULASI-01", username: "", password: "" }
  });
  assert.equal(blankCredsLogin.status, 200);
  assert.match(blankCredsLogin.json.data.student.user, /^PESERTA-/);

  const unknownMapelLogin = await api(baseUrl, "/api/v2/auth/student/173", {
    method: "POST",
    body: { mapel: "TIDAK-ADA", username: "ANY", password: "ANY" }
  });
  assert.equal(unknownMapelLogin.status, 401);

  // 9. Registration, role isolation, guru/pengawas CRUD, utility, traversal
  const regRes = await api(baseUrl, "/api/v2/students/173/register", {
    method: "POST",
    body: {
      mapel: "SIMULASI-01",
      username: "siswa99",
      password: "secret",
      nama: "Siswa Baru",
      nis: "99001"
    }
  });
  assert.equal(regRes.status, 200);
  assert.equal(regRes.json.data.user, "SISWA99");

  const pengawasLogin = await api(baseUrl, "/api/v2/auth/pengawas/173", {
    method: "POST",
    body: { username: "pengawas01", password: process.env.PENGAWAS_PASSWORD || "pengawas123" }
  });
  assert.equal(pengawasLogin.status, 200);
  const pengawasToken = pengawasLogin.json.data.token;

  const stu99Login = await api(baseUrl, "/api/v2/auth/student/173", {
    method: "POST",
    body: { mapel: "SIMULASI-01", username: "SISWA99", password: "SECRET" }
  });
  assert.equal(stu99Login.status, 200);
  const stu99Token = stu99Login.json.data.token;

  await api(baseUrl, "/api/v2/students/173/progress", {
    method: "PUT",
    token: stu99Token,
    body: { sisawaktu: 45 }
  });
  await api(baseUrl, "/api/v2/answers/173", {
    method: "POST",
    token: stu99Token,
    body: {
      mapel: "SIMULASI-01",
      username: "SISWA99",
      jawaban: { 1: "A" },
      server: "SERVER-A",
      status: "2"
    }
  });

  // Pengawas cannot read raw student answers/logs or admin settings
  const pengawasAnswers = await api(baseUrl, "/api/v2/answers/173?mapel=SIMULASI-01", { token: pengawasToken });
  assert.equal(pengawasAnswers.status, 200);
  assert.equal(pengawasAnswers.json.data[0].jawaban, "{}");
  const pengawasPentest = await api(baseUrl, "/api/v2/pentest/173", { token: pengawasToken });
  assert.equal(pengawasPentest.status, 403);

  // Guru CRUD and subject scoping
  const guruCreate = await api(baseUrl, "/api/v2/guru/173/guru02", {
    method: "POST",
    token: adminToken,
    body: { username: "guru02", password: "g2", nama: "Guru Dua" }
  });
  assert.equal(guruCreate.status, 200);
  const guru2Login = await api(baseUrl, "/api/v2/auth/guru/173", {
    method: "POST",
    body: { username: "guru02", password: "g2" }
  });
  assert.equal(guru2Login.status, 200);
  const forbiddenSubj = await api(baseUrl, "/api/v2/subjects/173/SIMULASI-01", {
    method: "POST",
    token: guru2Login.json.data.token,
    body: { kode: "SIMULASI-01", nama: "Hijack" }
  });
  assert.equal(forbiddenSubj.status, 403);
  await api(baseUrl, "/api/v2/guru/173/guru02", { method: "DELETE", token: adminToken });

  // Utility endpoints & traversal rejection
  const ipRes = await api(baseUrl, "/api/ip");
  assert.equal(ipRes.status, 200);
  assert.ok(ipRes.json.ip);
  const avatarRes = await api(baseUrl, "/api/avatar?seed=Seno");
  assert.equal(avatarRes.status, 200);
  assert.match(avatarRes.text, /<svg/);
  const verRes = await api(baseUrl, "/api/cdn-keys/reactmandiri-version.json");
  assert.equal(verRes.status, 200);
  assert.match(verRes.json, /^14\./);
  const archiveRes = await api(baseUrl, "/archives/soalujian---WP-DEMO");
  assert.equal(archiveRes.status, 200);
  assert.match(archiveRes.text, /Arsip Soal/);

  const traversalRes = await api(baseUrl, "/uploads/..%2F..%2Fpackage.json");
  assert.notEqual(traversalRes.status, 200);

  // 10. Custom security rules (multi-UA, examkey, appsignature) dynamically gate welcome
  const secPentest = await api(baseUrl, "/api/v2/pentest/173", {
    method: "PUT",
    token: adminToken,
    body: {
      data: {
        useragent: "ua-satu:ua-dua",
        examkey: "KEY123",
        appsignature: "13d1b9ab06054aff7be29d449869f9a59c1ed9eecf7565a3c508ff72e87146cd"
      }
    }
  });
  assert.equal(secPentest.status, 200);

  const partialMatch = await api(baseUrl, "/api/v2/tenant/173/datatest", {
    method: "POST",
    body: { useragent: "Custom ua-dua", examkey: "WRONG", appsignature: "" }
  });
  assert.match(partialMatch.json.data.pentest.welcome, /Silakan Menggunakan Aplikasi Exam Client/);

  const fullMatch = await api(baseUrl, "/api/v2/tenant/173/datatest", {
    method: "POST",
    body: {
      useragent: "Custom ua-dua",
      examkey: "KEY123",
      appsignature: "13D1B9AB06054AFF7BE29D449869F9A59C1ED9EECF7565A3C508FF72E87146CD"
    }
  });
  assert.equal(fullMatch.json.data.pentest.welcome, "");

  // 11. Database reset clears soal/students/answers but preserves pentest and subjects
  const resetRes = await api(baseUrl, "/api/v2/reset/173", {
    method: "POST",
    token: adminToken
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.json.data.soal, 1);
  assert.equal(resetRes.json.data.siswa, 5);
  assert.equal(resetRes.json.data.jawaban, 2);
  const subjectsAfterReset = await api(baseUrl, "/api/v2/subjects/173", { token: adminToken });
  assert.ok(subjectsAfterReset.json.data["SIMULASI-01"]);
});
