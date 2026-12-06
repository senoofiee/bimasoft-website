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

test("Full-stack CBT Online Mandiri workflow", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cbt-online-test-"));
  const dbPath = path.join(tmpDir, "test.sqlite");
  const uploadsDir = path.join(tmpDir, "uploads");
  const instance = await startServer({ port: 0, host: "127.0.0.1", dbPath, uploadsDir, accessLog: false });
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

  // 2. Public datatest returns CBT ONLINE MANDIRI profile without secrets
  //    and allows standard browsers when no Exam Client UA/key/signature is enforced
  const pubDefault = await api(baseUrl, "/api/v2/tenant/1/datatest", {
    method: "POST",
    body: { examkey: "", useragent: "TestRunner", appsignature: "" }
  });
  assert.equal(pubDefault.status, 200);
  assert.equal(pubDefault.json.success, true);
  assert.equal(pubDefault.json.data.pentest.namasekolah, "CBT ONLINE MANDIRI");
  assert.equal(pubDefault.json.data.pentest.tema, "theme4");
  assert.equal(pubDefault.json.data.pentest.modetimer, "Dynamic");
  assert.equal(pubDefault.json.data.pentest.allmapel, 1);
  assert.equal(pubDefault.json.data.pentest.minimalsisawaktu, 0);
  assert.equal(pubDefault.json.data.pentest.passwordadmin, undefined);
  assert.equal(pubDefault.json.data.pentest.useragent, undefined);
  assert.equal(pubDefault.json.data.pentest.welcome, "");

  const pubSkipSubjects = await api(baseUrl, "/api/v2/tenant/1/datatest?skipTenantSubjects", {
    method: "POST",
    body: { examkey: "", useragent: "TestRunner", appsignature: "" }
  });
  assert.equal(pubSkipSubjects.status, 200);
  assert.deepEqual(pubSkipSubjects.json.data.mapel, {});

  // 3. Staff authentication and token issuance
  const badLogin = await api(baseUrl, "/api/v2/auth/admin/1", {
    method: "POST",
    body: { username: "admin", password: "wrong" }
  });
  assert.equal(badLogin.status, 401);

  const adminLogin = await api(baseUrl, "/api/v2/auth/admin/1", {
    method: "POST",
    body: { username: "admin", password: process.env.ADMIN_PASSWORD || "admin123" }
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.json.data.token;
  assert.ok(adminToken);

  const tokenGen = await api(baseUrl, "/api/v2/token/1", {
    method: "POST",
    token: adminToken
  });
  assert.equal(tokenGen.status, 200);
  const examToken = tokenGen.json.data.token;
  assert.equal(examToken.length, 6);

  const tokenVerify = await api(baseUrl, "/api/v2/token/1/verify", {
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
  const stuLogin = await api(baseUrl, "/api/v2/auth/student/1", {
    method: "POST",
    body: { mapel: "SIMULASI-01", username: "SISWA01", password: "PASS123" }
  });
  assert.equal(stuLogin.status, 200);
  assert.equal(stuLogin.json.data.student.sisawaktu, 60);
  const stuToken = stuLogin.json.data.token;

  const soalRes = await api(baseUrl, "/api/v2/soal/1/SIMULASI-01", { token: stuToken });
  assert.equal(soalRes.status, 200);
  assert.equal(JSON.parse(soalRes.json.data.soal).length, 5);

  // Student cannot read answer keys
  const stuKeys = await api(baseUrl, "/api/v2/keys/1/SIMULASI-01", { token: stuToken });
  assert.equal(stuKeys.status, 403);

  // Save answers (4 out of 5 correct => 80.00)
  const saveAns = await api(baseUrl, "/api/v2/answers/1", {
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
  const hiddenScore = await api(baseUrl, "/api/v2/scores/student/1/SIMULASI-01", { token: stuToken });
  assert.equal(hiddenScore.status, 403);

  // Enable shownilai and bolehdaftar via admin pentest update
  const updatePentest = await api(baseUrl, "/api/v2/pentest/1", {
    method: "PUT",
    token: adminToken,
    body: { data: { shownilai: 1, bolehdaftar: 1 } }
  });
  assert.equal(updatePentest.status, 200);

  const visibleScore = await api(baseUrl, "/api/v2/scores/student/1/SIMULASI-01", { token: stuToken });
  assert.equal(visibleScore.status, 200);
  assert.equal(visibleScore.json.data.nilai, "80.00");
  assert.equal(visibleScore.json.data.benar, "4.00");

  const liveScores = await api(baseUrl, "/api/v2/scores/live/1/SIMULASI-01");
  assert.equal(liveScores.status, 200);
  const siswa01 = liveScores.json.data.find((s) => s.user === "SISWA01");
  assert.equal(siswa01.nilai, 80);
  assert.equal(siswa01.status, 1);

  // 6. Staff user CRUD & duplicate conflict
  const createOp = await api(baseUrl, "/api/v2/operator-users/1", {
    method: "POST",
    token: adminToken,
    body: { username: "op2", password: "secret", nama: "Operator Dua" }
  });
  assert.equal(createOp.status, 200);
  const dupOp = await api(baseUrl, "/api/v2/operator-users/1", {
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
  const wrongPassExisting = await api(baseUrl, "/api/v2/auth/student/1", {
    method: "POST",
    body: { mapel: "SIMULASI-01", username: "SISWA01", password: "WRONG-PASSWORD" }
  });
  assert.equal(wrongPassExisting.status, 200);
  assert.equal(wrongPassExisting.json.data.student.user, "SISWA01");

  const anyNewStudent = await api(baseUrl, "/api/v2/auth/student/1", {
    method: "POST",
    body: { mapel: "SIMULASI-01", username: "peserta_bebas", password: "apa_saja_123" }
  });
  assert.equal(anyNewStudent.status, 200);
  assert.equal(anyNewStudent.json.data.student.user, "PESERTA_BEBAS");
  const guestToken = anyNewStudent.json.data.token;

  const guestSoal = await api(baseUrl, "/api/v2/soal/1/SIMULASI-01", { token: guestToken });
  assert.equal(guestSoal.status, 200);

  const blankCredsLogin = await api(baseUrl, "/api/v2/auth/student/1", {
    method: "POST",
    body: { mapel: "SIMULASI-01", username: "", password: "" }
  });
  assert.equal(blankCredsLogin.status, 200);
  assert.match(blankCredsLogin.json.data.student.user, /^PESERTA-/);

  const unknownMapelLogin = await api(baseUrl, "/api/v2/auth/student/1", {
    method: "POST",
    body: { mapel: "TIDAK-ADA", username: "ANY", password: "ANY" }
  });
  assert.equal(unknownMapelLogin.status, 401);

  // 9. Registration, role isolation, guru/pengawas CRUD, utility, traversal
  const regRes = await api(baseUrl, "/api/v2/students/1/register", {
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

  const pengawasLogin = await api(baseUrl, "/api/v2/auth/pengawas/1", {
    method: "POST",
    body: { username: "pengawas01", password: process.env.PENGAWAS_PASSWORD || "pengawas123" }
  });
  assert.equal(pengawasLogin.status, 200);
  const pengawasToken = pengawasLogin.json.data.token;

  const stu99Login = await api(baseUrl, "/api/v2/auth/student/1", {
    method: "POST",
    body: { mapel: "SIMULASI-01", username: "SISWA99", password: "SECRET" }
  });
  assert.equal(stu99Login.status, 200);
  const stu99Token = stu99Login.json.data.token;

  await api(baseUrl, "/api/v2/students/1/progress", {
    method: "PUT",
    token: stu99Token,
    body: { sisawaktu: 45 }
  });
  await api(baseUrl, "/api/v2/answers/1", {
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
  const pengawasAnswers = await api(baseUrl, "/api/v2/answers/1?mapel=SIMULASI-01", { token: pengawasToken });
  assert.equal(pengawasAnswers.status, 200);
  assert.equal(pengawasAnswers.json.data[0].jawaban, "{}");
  const pengawasPentest = await api(baseUrl, "/api/v2/pentest/1", { token: pengawasToken });
  assert.equal(pengawasPentest.status, 403);

  // Guru CRUD and subject scoping
  const guruCreate = await api(baseUrl, "/api/v2/guru/1/guru02", {
    method: "POST",
    token: adminToken,
    body: { username: "guru02", password: "g2", nama: "Guru Dua" }
  });
  assert.equal(guruCreate.status, 200);
  const guru2Login = await api(baseUrl, "/api/v2/auth/guru/1", {
    method: "POST",
    body: { username: "guru02", password: "g2" }
  });
  assert.equal(guru2Login.status, 200);
  const forbiddenSubj = await api(baseUrl, "/api/v2/subjects/1/SIMULASI-01", {
    method: "POST",
    token: guru2Login.json.data.token,
    body: { kode: "SIMULASI-01", nama: "Hijack" }
  });
  assert.equal(forbiddenSubj.status, 403);
  await api(baseUrl, "/api/v2/guru/1/guru02", { method: "DELETE", token: adminToken });

  // 9b. 15.x account login (accepts any username & password), active subjects, scheduling, access control & monitoring
  const modernLogin = await api(baseUrl, "/api/v2/login/student/1", {
    method: "POST",
    body: { username: "SISWA01", password: "PASS123" }
  });
  assert.equal(modernLogin.status, 200);
  const modernToken = modernLogin.json.data.token;
  assert.equal(modernLogin.json.data.student.username, "SISWA01");
  assert.equal(modernLogin.json.data.student.kelas, "XII IPA 1");

  const modernAnyPassLogin = await api(baseUrl, "/api/v2/login/student/1", {
    method: "POST",
    body: { username: "SISWA01", password: "SALAH" }
  });
  assert.equal(modernAnyPassLogin.status, 200);
  assert.equal(modernAnyPassLogin.json.data.student.username, "SISWA01");

  const activeSubjects = await api(baseUrl, "/api/v2/student/subjects/1/active", { token: modernToken });
  assert.equal(activeSubjects.status, 200);
  assert.equal(typeof activeSubjects.json.data.dateTime, "string");
  const activeSubject = activeSubjects.json.data.subjects.find((s) => s.kode === "SIMULASI-01");
  assert.ok(activeSubject);
  assert.match(activeSubject.class, /XII IPA 1/);

  const modernList = await api(baseUrl, "/api/v2/modern-students/1", { token: adminToken });
  assert.equal(modernList.status, 200);
  assert.equal(modernList.json.data.length, 2);
  assert.equal(modernList.json.data[0].password, undefined);
  assert.deepEqual(
    modernList.json.data.map((s) => s.username).sort(),
    ["SISWA01", "SISWA02"]
  );

  // Any unregistered username/password and blank credentials can enter the 15.x flow
  const openModernLogin = await api(baseUrl, "/api/v2/login/student/1", {
    method: "POST",
    body: { username: "peserta_v15_bebas", password: "password_apa_saja" }
  });
  assert.equal(openModernLogin.status, 200);
  assert.equal(openModernLogin.json.data.student.username, "PESERTA_V15_BEBAS");
  assert.match(openModernLogin.json.data.student.kelas, /XII IPA 1/);
  const openModernToken = openModernLogin.json.data.token;
  const openModernSubjects = await api(baseUrl, "/api/v2/student/subjects/1/active", { token: openModernToken });
  assert.equal(openModernSubjects.status, 200);
  assert.ok(openModernSubjects.json.data.subjects.some((s) => s.kode === "SIMULASI-01"));
  const openModernAnswer = await api(baseUrl, "/api/v2/answers/1", {
    method: "POST",
    token: openModernToken,
    body: { mapel: "SIMULASI-01", username: "PESERTA_V15_BEBAS", jawaban: { 1: "A", 2: "B" }, status: 2 }
  });
  assert.equal(openModernAnswer.status, 200);
  const openForceFinish = await api(baseUrl, "/api/v2/exam-control/1/SIMULASI-01/PESERTA_V15_BEBAS", {
    method: "POST",
    token: adminToken,
    body: { action: "force-finish", forceOffline: true }
  });
  assert.equal(openForceFinish.status, 200);
  assert.equal(openForceFinish.json.forcedOffline, true);
  const openGetOneAnswer = await api(baseUrl, "/api/v2/answers/1/SIMULASI-01/PESERTA_V15_BEBAS", { token: adminToken });
  assert.equal(openGetOneAnswer.status, 200);
  assert.equal(openGetOneAnswer.json.data.status, 1);
  const openLiveScores = await api(baseUrl, "/api/v2/scores/live/1/SIMULASI-01");
  assert.ok(openLiveScores.json.data.some((row) => row.username === "PESERTA_V15_BEBAS" && row.nilai === 40));
  await api(baseUrl, "/api/v2/answers/1/SIMULASI-01/PESERTA_V15_BEBAS", { method: "DELETE", token: adminToken });
  await api(baseUrl, "/api/v2/modern-students/1/PESERTA_V15_BEBAS", { method: "DELETE", token: adminToken });

  const openBlankLogin = await api(baseUrl, "/api/v2/login/student/1", {
    method: "POST",
    body: { username: "", password: "" }
  });
  assert.equal(openBlankLogin.status, 200);
  assert.match(openBlankLogin.json.data.student.username, /^PESERTA-/);
  await api(baseUrl, `/api/v2/modern-students/1/${openBlankLogin.json.data.student.username}`, {
    method: "DELETE",
    token: adminToken
  });

  // A legacy 14.x student can sign in to the 15.x flow with any password
  const legacyOnly = await api(baseUrl, "/api/v2/students/1", {
    method: "POST",
    token: adminToken,
    body: {
      mapel: "SIMULASI-01",
      students: [{ user: "LEGACY15", pass: "LEGACY123", nama: "Legacy Only", nik: "XII IPA 1" }]
    }
  });
  assert.equal(legacyOnly.status, 200);
  const legacyAnyPassLogin = await api(baseUrl, "/api/v2/login/student/1", {
    method: "POST",
    body: { username: "LEGACY15", password: "SALAH" }
  });
  assert.equal(legacyAnyPassLogin.status, 200);
  assert.equal(legacyAnyPassLogin.json.data.student.username, "LEGACY15");
  await api(baseUrl, "/api/v2/modern-students/1/LEGACY15", { method: "DELETE", token: adminToken });
  await api(baseUrl, "/api/v2/students/1/SIMULASI-01/LEGACY15", { method: "DELETE", token: adminToken });

  const addedStudent = await api(baseUrl, "/api/v2/modern-students/1/SISWA03", {
    method: "POST",
    token: adminToken,
    body: {
      username: "SISWA03",
      password: "PASS123",
      nama: "Peserta Tiga",
      tingkat: "XII",
      kelas: "XII IPA 1",
      server: "SERVER-A"
    }
  });
  assert.equal(addedStudent.status, 200);
  assert.equal(addedStudent.json.data.username, "SISWA03");
  const duplicateStudent = await api(baseUrl, "/api/v2/modern-students/1/SISWA03", {
    method: "POST",
    token: adminToken,
    body: { password: "PASS123", nama: "Duplikat", kelas: "XII IPA 1" }
  });
  assert.equal(duplicateStudent.status, 409);
  const updatedStudent = await api(baseUrl, "/api/v2/modern-students/1/SISWA03", {
    method: "PUT",
    token: adminToken,
    body: { nama: "Peserta Tiga Edit", kelas: "XII IPA 2" }
  });
  assert.equal(updatedStudent.status, 200);
  assert.equal(updatedStudent.json.data.nama, "Peserta Tiga Edit");
  assert.equal(updatedStudent.json.data.kelas, "XII IPA 2");

  // Bulk import must not create new accounts without a password, and a
  // rejected batch must not write the rows that were otherwise valid.
  const bulkMissingPassword = await api(baseUrl, "/api/v2/modern-students/1", {
    method: "POST",
    token: adminToken,
    body: {
      students: [
        { username: "SISWA04", password: "PASS123", nama: "Peserta Empat", kelas: "XII IPA 1" },
        { username: "SISWA05", nama: "Peserta Lima", kelas: "XII IPA 1" }
      ]
    }
  });
  assert.equal(bulkMissingPassword.status, 400);
  assert.match(bulkMissingPassword.json.error, /SISWA05/);
  const afterRejectedBulk = await api(baseUrl, "/api/v2/modern-students/1", { token: adminToken });
  assert.ok(!afterRejectedBulk.json.data.some((s) => s.username === "SISWA04"));
  assert.ok(!afterRejectedBulk.json.data.some((s) => s.username === "SISWA05"));

  // Imported accounts are one row per username, not per subject
  const bulkStudents = await api(baseUrl, "/api/v2/modern-students/1", {
    method: "POST",
    token: adminToken,
    body: {
      students: [
        { username: "SISWA03", nama: "Peserta Tiga Bulk", kelas: "XII IPA 2" },
        { username: "SISWA04", password: "PASS123", nama: "Peserta Empat", kelas: "XII IPA 1" }
      ]
    }
  });
  assert.equal(bulkStudents.status, 200);
  assert.equal(bulkStudents.json.data.length, 2);
  assert.equal(bulkStudents.json.data[0].password, undefined);
  const deletedBulk = await api(baseUrl, "/api/v2/modern-students/1", {
    method: "DELETE",
    token: adminToken,
    body: { usernames: ["SISWA03", "SISWA04"] }
  });
  assert.equal(deletedBulk.status, 200);
  assert.equal(deletedBulk.json.data.deleted, 2);
  const afterDelete = await api(baseUrl, "/api/v2/modern-students/1", { token: adminToken });
  assert.equal(afterDelete.json.data.length, 2);

  // Scheduled subject metadata is what the 15.x active-subject filter reads
  const examSubjects = await api(baseUrl, "/api/v2/exam-subjects/1", { token: adminToken });
  assert.equal(examSubjects.status, 200);
  const scheduled = examSubjects.json.data.find((s) => s.kode === "SIMULASI-01");
  assert.ok(scheduled);
  assert.equal(typeof scheduled.alokasi, "number");
  assert.equal(typeof scheduled.acaksoal, "number");
  const savedSchedule = await api(baseUrl, "/api/v2/exam-subjects/1/SIMULASI-01", {
    method: "PUT",
    token: adminToken,
    body: {
      nama: scheduled.nama,
      subtest: scheduled.subtest,
      tanggal: scheduled.tanggal,
      waktu: scheduled.waktu,
      class: "XII IPA 1, XII IPA 2",
      alokasi: scheduled.alokasi,
      jumlahsoal: scheduled.jumlahsoal,
      dikerjakan: scheduled.dikerjakan,
      acaksoal: 1,
      acakoption: 1,
      guru: scheduled.guru
    }
  });
  assert.equal(savedSchedule.status, 200);
  assert.equal(savedSchedule.json.data.acaksoal, 1);
  assert.equal(savedSchedule.json.data.acakoption, 1);

  // Per-student subject access blocks hide the subject from that account only
  await api(baseUrl, "/api/v2/subject-access/1/SIMULASI-01/SISWA02", {
    method: "PUT",
    token: adminToken
  });
  const blocks = await api(baseUrl, "/api/v2/subject-access/1/SIMULASI-01", { token: adminToken });
  assert.equal(blocks.status, 200);
  assert.deepEqual(blocks.json.data, [{ username: "SISWA02" }]);
  const blockedLogin = await api(baseUrl, "/api/v2/login/student/1", {
    method: "POST",
    body: { username: "SISWA02", password: "PASS123" }
  });
  const blockedActive = await api(baseUrl, "/api/v2/student/subjects/1/active", {
    token: blockedLogin.json.data.token
  });
  assert.equal(blockedActive.json.data.subjects.length, 0);
  await api(baseUrl, "/api/v2/subject-access/1/SIMULASI-01/SISWA02", {
    method: "DELETE",
    token: adminToken
  });

  // Answer rows expose the fields the 15.x monitoring page needs
  const examAnswers = await api(baseUrl, "/api/v2/answers/1?mapel=SIMULASI-01", { token: adminToken });
  assert.equal(examAnswers.status, 200);
  const answerRow = examAnswers.json.data.find((a) => a.username === "SISWA01");
  assert.ok(answerRow);
  assert.equal(typeof answerRow.sisawaktu, "number");
  assert.equal(answerRow.resetVersion, 0);

  // Progress sync writes the countdown that the monitoring page and resume flow read
  const progress = await api(baseUrl, "/api/v2/students/1/progress", {
    method: "PUT",
    token: modernToken,
    body: { sisawaktu: 42, mapel: "SIMULASI-01", resetVersion: 0 }
  });
  assert.equal(progress.status, 200);
  assert.equal(progress.json.data.sisawaktu, 42);
  const answerAfterProgress = await api(baseUrl, "/api/v2/answers/1?mapel=SIMULASI-01", { token: adminToken });
  assert.equal(answerAfterProgress.json.data.find((a) => a.username === "SISWA01").sisawaktu, 42);

  // Real-time exam control socket receives force-finish, then reset-login
  const ws = new WebSocket(
    `ws://127.0.0.1:${instance.port}/api/v2/exam-control/1/SIMULASI-01/SISWA01`,
    ["exam-control", `bearer.${modernToken}`]
  );
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(new Error("WebSocket connection failed")), { once: true });
  });
  const controlMessage = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("WebSocket message timed out")), 3000);
    ws.addEventListener("message", (event) => {
      clearTimeout(timer);
      resolve(JSON.parse(event.data));
    }, { once: true });
  });
  const forceFinish = await api(baseUrl, "/api/v2/exam-control/1/SIMULASI-01/SISWA01", {
    method: "POST",
    token: adminToken,
    body: { action: "force-finish" }
  });
  assert.equal(forceFinish.status, 200);
  assert.equal(forceFinish.json.delivered, 1);
  assert.equal(forceFinish.json.forcedOffline, false);
  const control = await controlMessage;
  assert.equal(control.type, "exam-control");
  assert.equal(control.action, "force-finish");
  await new Promise((resolve) => {
    ws.addEventListener("close", resolve, { once: true });
    ws.close();
  });

  const resetLogin = await api(baseUrl, "/api/v2/exam-control/1/SIMULASI-01/SISWA01", {
    method: "POST",
    token: adminToken,
    body: { action: "reset-login" }
  });
  assert.equal(resetLogin.status, 200);
  assert.equal(resetLogin.json.delivered, 0);
  assert.match(resetLogin.json.warning, /tidak terhubung/);
  assert.equal(resetLogin.json.resetVersion, 1);
  assert.equal(resetLogin.json.sisawaktu, 42);
  const staleProgress = await api(baseUrl, "/api/v2/students/1/progress", {
    method: "PUT",
    token: modernToken,
    body: { sisawaktu: 10, mapel: "SIMULASI-01", resetVersion: 0 }
  });
  assert.equal(staleProgress.status, 409);

  // Utility endpoints & traversal rejection
  const ipRes = await api(baseUrl, "/api/ip");
  assert.equal(ipRes.status, 200);
  assert.ok(ipRes.json.ip);
  const timeRes = await api(baseUrl, "/api/time");
  assert.equal(timeRes.status, 200);
  assert.equal(timeRes.json.reference.synced, true);
  assert.equal(typeof timeRes.json.unixtime_ms, "number");
  assert.ok(timeRes.json.utc.endsWith("Z"));
  assert.ok(Math.abs(timeRes.json.unixtime_ms - Date.parse(timeRes.json.utc)) <= 1000);
  const avatarRes = await api(baseUrl, "/api/avatar?seed=Peserta");
  assert.equal(avatarRes.status, 200);
  assert.match(avatarRes.text, /<svg/);
  const verRes = await api(baseUrl, "/api/cdn-keys/reactmandiri-version.json");
  assert.equal(verRes.status, 200);
  assert.match(verRes.json, /^15\.2\.0\./);
  const archiveRes = await api(baseUrl, "/archives/soalujian---WP-DEMO");
  assert.equal(archiveRes.status, 200);
  assert.match(archiveRes.text, /Arsip Soal/);

  const traversalRes = await api(baseUrl, "/uploads/..%2F..%2Fpackage.json");
  assert.notEqual(traversalRes.status, 200);

  // 10. Custom security rules (multi-UA, examkey, appsignature) dynamically gate welcome
  const secPentest = await api(baseUrl, "/api/v2/pentest/1", {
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

  const partialMatch = await api(baseUrl, "/api/v2/tenant/1/datatest", {
    method: "POST",
    body: { useragent: "Custom ua-dua", examkey: "WRONG", appsignature: "" }
  });
  assert.match(partialMatch.json.data.pentest.welcome, /Silakan Menggunakan Aplikasi Exam Client/);

  const fullMatch = await api(baseUrl, "/api/v2/tenant/1/datatest", {
    method: "POST",
    body: {
      useragent: "Custom ua-dua",
      examkey: "KEY123",
      appsignature: "13D1B9AB06054AFF7BE29D449869F9A59C1ED9EECF7565A3C508FF72E87146CD"
    }
  });
  assert.equal(fullMatch.json.data.pentest.welcome, "");

  // 11. Database reset clears soal/students/answers but preserves pentest and subjects
  const resetRes = await api(baseUrl, "/api/v2/reset/1", {
    method: "POST",
    token: adminToken
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.json.data.soal, 1);
  assert.equal(resetRes.json.data.siswa, 5);
  assert.equal(resetRes.json.data.jawaban, 2);
  const subjectsAfterReset = await api(baseUrl, "/api/v2/subjects/1", { token: adminToken });
  assert.ok(subjectsAfterReset.json.data["SIMULASI-01"]);

  // 12. 15.x reset also removes imported student accounts, not the schedule
  const resetStudent = await api(baseUrl, "/api/v2/modern-students/1/SISWA05", {
    method: "POST",
    token: adminToken,
    body: { username: "SISWA05", password: "PASS123", nama: "Peserta Lima", kelas: "XII IPA 1" }
  });
  assert.equal(resetStudent.status, 200);
  const modernReset = await api(baseUrl, "/api/v2/modern-reset/1", {
    method: "POST",
    token: adminToken
  });
  assert.equal(modernReset.status, 200);
  assert.equal(modernReset.json.data.siswa, 1);
  assert.equal(modernReset.json.data.soal, 0);
  assert.equal(modernReset.json.data.jawaban, 0);
  const modernListAfterReset = await api(baseUrl, "/api/v2/modern-students/1", { token: adminToken });
  assert.equal(modernListAfterReset.json.data.length, 0);
  const subjectsAfterModernReset = await api(baseUrl, "/api/v2/exam-subjects/1", { token: adminToken });
  assert.ok(subjectsAfterModernReset.json.data.some((s) => s.kode === "SIMULASI-01"));
});
