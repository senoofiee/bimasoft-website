import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DB_PATH, UPLOADS_DIR } from "./config.js";
import { hashPassword } from "./auth.js";
import { hitungNilai } from "./scoring.js";

export function createDatabase(dbPath = DB_PATH) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS tenants (
      cbtindex INTEGER PRIMARY KEY,
      domain TEXT NOT NULL,
      pentest_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff_users (
      cbtindex INTEGER NOT NULL,
      role TEXT NOT NULL,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      nama TEXT NOT NULL,
      server TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      PRIMARY KEY (cbtindex, role, username)
    );

    CREATE TABLE IF NOT EXISTS subjects (
      cbtindex INTEGER NOT NULL,
      kode TEXT NOT NULL,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cbtindex, kode)
    );

    CREATE TABLE IF NOT EXISTS soal (
      cbtindex INTEGER NOT NULL,
      kode TEXT NOT NULL,
      soal_json TEXT NOT NULL,
      locking_json TEXT NOT NULL DEFAULT '{}',
      grouping_json TEXT NOT NULL DEFAULT '{}',
      jumlah_soal INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cbtindex, kode)
    );

    CREATE TABLE IF NOT EXISTS wp_soal (
      kode TEXT PRIMARY KEY,
      html TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS datakunci (
      cbtindex INTEGER NOT NULL,
      kode TEXT NOT NULL,
      kunci_json TEXT NOT NULL DEFAULT '{}',
      bobot_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cbtindex, kode)
    );

    CREATE TABLE IF NOT EXISTS students (
      cbtindex INTEGER NOT NULL,
      mapel TEXT NOT NULL,
      user TEXT NOT NULL,
      nis TEXT NOT NULL DEFAULT '',
      nama TEXT NOT NULL DEFAULT '',
      pass TEXT NOT NULL DEFAULT '',
      nik TEXT NOT NULL DEFAULT '',
      nik2 TEXT NOT NULL DEFAULT '',
      server TEXT NOT NULL DEFAULT '',
      sesi TEXT NOT NULL DEFAULT '1',
      sisawaktu INTEGER NOT NULL DEFAULT 0,
      nilai REAL NOT NULL DEFAULT 0,
      timestamp TEXT NOT NULL DEFAULT '',
      waktu_selesai TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cbtindex, mapel, user)
    );

    CREATE TABLE IF NOT EXISTS answers (
      cbtindex INTEGER NOT NULL,
      mapel TEXT NOT NULL,
      username TEXT NOT NULL,
      key_str TEXT NOT NULL,
      jawaban_json TEXT NOT NULL DEFAULT '{}',
      server TEXT NOT NULL DEFAULT '',
      status INTEGER NOT NULL DEFAULT 0,
      log TEXT NOT NULL DEFAULT '',
      mulai TEXT NOT NULL DEFAULT '',
      selesai TEXT NOT NULL DEFAULT '',
      sisawaktu INTEGER,
      reset_version INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cbtindex, mapel, username)
    );

    CREATE TABLE IF NOT EXISTS modern_students (
      cbtindex INTEGER NOT NULL,
      username TEXT NOT NULL,
      password TEXT NOT NULL DEFAULT '',
      nama TEXT NOT NULL DEFAULT '',
      tingkat TEXT NOT NULL DEFAULT '',
      kelas TEXT NOT NULL DEFAULT '',
      keterangan1 TEXT NOT NULL DEFAULT '',
      keterangan2 TEXT NOT NULL DEFAULT '',
      server TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cbtindex, username)
    );

    CREATE TABLE IF NOT EXISTS subject_access (
      cbtindex INTEGER NOT NULL,
      mapel TEXT NOT NULL,
      username TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (cbtindex, mapel, username)
    );

    CREATE TABLE IF NOT EXISTS cdn_keys (
      key_name TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Lightweight migrations for databases created by the 14.x clone.
  const answerColumns = db.prepare("PRAGMA table_info(answers)").all();
  if (!answerColumns.some((column) => column.name === "reset_version")) {
    db.exec("ALTER TABLE answers ADD COLUMN reset_version INTEGER NOT NULL DEFAULT 0");
  }
  if (!answerColumns.some((column) => column.name === "sisawaktu")) {
    db.exec("ALTER TABLE answers ADD COLUMN sisawaktu INTEGER");
  }
  // 14.x stored the remaining time on `students`. Seed the new answer column
  // from it so resumed exams keep their countdown.
  db.exec(`
    UPDATE answers
    SET sisawaktu = (
      SELECT s.sisawaktu FROM students s
      WHERE s.cbtindex = answers.cbtindex
        AND s.mapel = answers.mapel
        AND UPPER(s.user) = UPPER(answers.username)
    )
    WHERE sisawaktu IS NULL
      AND EXISTS (
        SELECT 1 FROM students s
        WHERE s.cbtindex = answers.cbtindex
          AND s.mapel = answers.mapel
          AND UPPER(s.user) = UPPER(answers.username)
      )
  `);

  const now = () => new Date().toISOString();

  // Existing 14.x databases keep student accounts in `students` (one row per
  // subject). The 15.x flow needs one account per student, so mirror them into
  // `modern_students` once. `INSERT OR IGNORE` keeps this idempotent.
  db.prepare(`
    INSERT OR IGNORE INTO modern_students (
      cbtindex, username, password, nama, tingkat, kelas, keterangan1, keterangan2, server, created_at, updated_at
    )
    SELECT
      cbtindex, UPPER(user), MAX(pass), MAX(nama), '', MAX(nik), MAX(nis), MAX(nik2), MAX(server), ?, ?
    FROM students
    GROUP BY cbtindex, UPPER(user)
  `).run(now(), now());

  function safeParse(str, fallback) {
    try {
      return JSON.parse(str);
    } catch {
      return fallback;
    }
  }

  function formatModernStudent(row) {
    if (!row) return null;
    return {
      id: row.username,
      username: row.username,
      nama: row.nama,
      tingkat: row.tingkat,
      kelas: row.kelas,
      keterangan1: row.keterangan1,
      keterangan2: row.keterangan2,
      server: row.server
    };
  }

  function formatAnswer(row) {
    if (!row) return null;
    return {
      id: row.username,
      key: row.key_str,
      mapel: row.mapel,
      username: row.username,
      nama: row.student_nama || "",
      server: row.server,
      status: row.status,
      jawaban: row.jawaban_json,
      log: row.log,
      mulai: row.mulai,
      selesai: row.selesai,
      sisawaktu: row.sisawaktu ?? row.student_sisawaktu ?? null,
      resetVersion: row.reset_version ?? 0
    };
  }

  function formatStudentRow(row) {
    if (!row) return null;
    return {
      id: row.user,
      indexkey: `${row.cbtindex}:${row.mapel}:${row.user}`,
      indexmapel: `${row.cbtindex}:${row.mapel}`,
      mapel: row.mapel,
      user: row.user,
      username: row.user,
      nis: row.nis,
      nama: row.nama,
      pass: row.pass,
      password: row.pass,
      nik: row.nik,
      nik2: row.nik2,
      server: row.server,
      sesi: row.sesi,
      sisawaktu: row.sisawaktu,
      nilai: row.nilai,
      timestamp: row.timestamp,
      waktuSelesai: row.waktu_selesai
    };
  }

  function recalculateStudentScore(cbtindex, mapel, username, jawabanObj) {
    const keyRow = db.prepare("SELECT kunci_json, bobot_json FROM datakunci WHERE cbtindex = ? AND kode = ?").get(cbtindex, mapel);
    if (!keyRow) return null;
    const subjRow = db.prepare("SELECT data_json FROM subjects WHERE cbtindex = ? AND kode = ?").get(cbtindex, mapel);
    const subj = subjRow ? safeParse(subjRow.data_json, {}) : {};
    const dikerjakan = Number.parseInt(String(subj.dikerjakan || "0"), 10) || 0;
    const kunci = safeParse(keyRow.kunci_json, {});
    const bobot = safeParse(keyRow.bobot_json, {});
    const result = hitungNilai(jawabanObj, kunci, bobot, dikerjakan);
    const numericScore = Number.parseFloat(result.nilai) || 0;
    db.prepare("UPDATE students SET nilai = ?, updated_at = ? WHERE cbtindex = ? AND mapel = ? AND UPPER(user) = UPPER(?)")
      .run(numericScore, now(), cbtindex, mapel, username);
    return result;
  }

  return {
    raw: db,
    close() {
      db.close();
    },

    getTenant(cbtindex) {
      const row = db.prepare("SELECT * FROM tenants WHERE cbtindex = ?").get(cbtindex);
      if (!row) return null;
      return {
        cbtindex: row.cbtindex,
        domain: row.domain,
        pentest: safeParse(row.pentest_json, {}),
        updated_at: row.updated_at
      };
    },

    upsertTenant(cbtindex, domain, pentest) {
      const ts = now();
      db.prepare(`
        INSERT INTO tenants (cbtindex, domain, pentest_json, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(cbtindex) DO UPDATE SET
          domain = excluded.domain,
          pentest_json = excluded.pentest_json,
          updated_at = excluded.updated_at
      `).run(cbtindex, domain, JSON.stringify(pentest), ts);
      return this.getTenant(cbtindex);
    },

    setPentest(cbtindex, pentest) {
      const existing = this.getTenant(cbtindex);
      const domain = existing ? existing.domain : "cbt.local";
      return this.upsertTenant(cbtindex, domain, pentest).pentest;
    },

    listStaff(cbtindex, role) {
      return db.prepare("SELECT username, nama, server, created_at FROM staff_users WHERE cbtindex = ? AND role = ? ORDER BY username ASC")
        .all(cbtindex, role)
        .map((row) => role === "pengawas"
          ? { username: row.username, nama: row.nama, server: row.server }
          : { username: row.username, nama: row.nama });
    },

    getStaffAuth(cbtindex, role, username) {
      return db.prepare("SELECT * FROM staff_users WHERE cbtindex = ? AND role = ? AND LOWER(username) = LOWER(?)")
        .get(cbtindex, role, username) || null;
    },

    createStaff(cbtindex, role, { username, password, nama, server = "" }, overwrite = false) {
      const existing = db.prepare("SELECT username FROM staff_users WHERE cbtindex = ? AND role = ? AND username = ?")
        .get(cbtindex, role, username);
      if (existing && !overwrite) {
        return { conflict: true };
      }
      const ts = now();
      const hashed = hashPassword(password);
      db.prepare(`
        INSERT INTO staff_users (cbtindex, role, username, password_hash, nama, server, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(cbtindex, role, username) DO UPDATE SET
          password_hash = excluded.password_hash,
          nama = excluded.nama,
          server = excluded.server
      `).run(cbtindex, role, username, hashed, nama, server, ts);
      return {
        conflict: false,
        user: role === "pengawas" ? { username, nama, server } : { username, nama }
      };
    },

    updateStaff(cbtindex, role, username, { nama, password, server }) {
      const existing = db.prepare("SELECT * FROM staff_users WHERE cbtindex = ? AND role = ? AND username = ?")
        .get(cbtindex, role, username);
      if (!existing) return null;
      const nextNama = nama !== undefined ? nama : existing.nama;
      const nextServer = server !== undefined ? server : existing.server;
      const nextHash = password ? hashPassword(password) : existing.password_hash;
      db.prepare("UPDATE staff_users SET nama = ?, server = ?, password_hash = ? WHERE cbtindex = ? AND role = ? AND username = ?")
        .run(nextNama, nextServer, nextHash, cbtindex, role, username);
      return role === "pengawas"
        ? { username, nama: nextNama, server: nextServer }
        : { username, nama: nextNama };
    },

    deleteStaff(cbtindex, role, username) {
      const info = db.prepare("DELETE FROM staff_users WHERE cbtindex = ? AND role = ? AND username = ?")
        .run(cbtindex, role, username);
      return info.changes > 0;
    },

    listModernStudents(cbtindex) {
      return db.prepare("SELECT * FROM modern_students WHERE cbtindex = ? ORDER BY username ASC")
        .all(cbtindex)
        .map(formatModernStudent);
    },

    getModernStudent(cbtindex, username) {
      const row = db.prepare("SELECT * FROM modern_students WHERE cbtindex = ? AND UPPER(username) = UPPER(?)")
        .get(cbtindex, username);
      return formatModernStudent(row);
    },

    getModernStudentAuth(cbtindex, username) {
      return db.prepare("SELECT * FROM modern_students WHERE cbtindex = ? AND UPPER(username) = UPPER(?)")
        .get(cbtindex, username) || null;
    },

    upsertModernStudents(cbtindex, students) {
      const ts = now();
      const stmt = db.prepare(`
        INSERT INTO modern_students (
          cbtindex, username, password, nama, tingkat, kelas, keterangan1, keterangan2, server, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(cbtindex, username) DO UPDATE SET
          password = CASE WHEN excluded.password <> '' THEN excluded.password ELSE modern_students.password END,
          nama = excluded.nama,
          tingkat = excluded.tingkat,
          kelas = excluded.kelas,
          keterangan1 = excluded.keterangan1,
          keterangan2 = excluded.keterangan2,
          server = excluded.server,
          updated_at = excluded.updated_at
      `);
      const saved = [];
      for (const student of Array.isArray(students) ? students : []) {
        const username = String(student.username || student.user || "").trim().toUpperCase();
        if (!username) continue;
        stmt.run(
          cbtindex,
          username,
          String(student.password ?? student.pass ?? ""),
          String(student.nama || ""),
          String(student.tingkat || ""),
          String(student.kelas || ""),
          String(student.keterangan1 || ""),
          String(student.keterangan2 || ""),
          String(student.server || ""),
          ts,
          ts
        );
        saved.push(this.getModernStudent(cbtindex, username));
      }
      return saved;
    },

    updateModernStudent(cbtindex, username, patch) {
      const existing = db.prepare("SELECT * FROM modern_students WHERE cbtindex = ? AND UPPER(username) = UPPER(?)")
        .get(cbtindex, username);
      if (!existing) return null;
      db.prepare(`
        UPDATE modern_students SET
          password = ?, nama = ?, tingkat = ?, kelas = ?, keterangan1 = ?, keterangan2 = ?, server = ?, updated_at = ?
        WHERE cbtindex = ? AND username = ?
      `).run(
        patch.password !== undefined && String(patch.password) !== "" ? String(patch.password) : existing.password,
        patch.nama !== undefined ? String(patch.nama) : existing.nama,
        patch.tingkat !== undefined ? String(patch.tingkat) : existing.tingkat,
        patch.kelas !== undefined ? String(patch.kelas) : existing.kelas,
        patch.keterangan1 !== undefined ? String(patch.keterangan1) : existing.keterangan1,
        patch.keterangan2 !== undefined ? String(patch.keterangan2) : existing.keterangan2,
        patch.server !== undefined ? String(patch.server) : existing.server,
        now(),
        cbtindex,
        existing.username
      );
      return this.getModernStudent(cbtindex, existing.username);
    },

    deleteModernStudents(cbtindex, usernames) {
      const stmt = db.prepare("DELETE FROM modern_students WHERE cbtindex = ? AND UPPER(username) = UPPER(?)");
      let deleted = 0;
      for (const username of Array.isArray(usernames) ? usernames : []) {
        deleted += stmt.run(cbtindex, String(username || "").trim()).changes;
      }
      return deleted;
    },

    listSubjects(cbtindex) {
      const rows = db.prepare("SELECT kode, data_json FROM subjects WHERE cbtindex = ? ORDER BY kode ASC").all(cbtindex);
      const mapel = {};
      for (const row of rows) {
        mapel[row.kode] = safeParse(row.data_json, { kode: row.kode });
      }
      return mapel;
    },

    getSubject(cbtindex, kode) {
      const row = db.prepare("SELECT data_json FROM subjects WHERE cbtindex = ? AND kode = ?").get(cbtindex, kode);
      return row ? safeParse(row.data_json, null) : null;
    },

    upsertSubject(cbtindex, kode, data) {
      const payload = { ...data, kode };
      db.prepare(`
        INSERT INTO subjects (cbtindex, kode, data_json, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(cbtindex, kode) DO UPDATE SET
          data_json = excluded.data_json,
          updated_at = excluded.updated_at
      `).run(cbtindex, kode, JSON.stringify(payload), now());
      return payload;
    },

    deleteSubject(cbtindex, kode) {
      const info = db.prepare("DELETE FROM subjects WHERE cbtindex = ? AND kode = ?").run(cbtindex, kode);
      return info.changes > 0;
    },

    listExamSubjects(cbtindex) {
      return Object.values(this.listSubjects(cbtindex))
        .map((subject) => ({
          ...subject,
          kode: subject.kode,
          nama: subject.nama || "",
          subtest: subject.subtest || "",
          tanggal: subject.tanggal || "",
          waktu: subject.waktu || "",
          class: subject.class || "",
          alokasi: Number.parseInt(String(subject.alokasi ?? 0), 10) || 0,
          jumlahsoal: Number.parseInt(String(subject.jumlahsoal ?? 0), 10) || 0,
          dikerjakan: Number.parseInt(String(subject.dikerjakan ?? 0), 10) || 0,
          acaksoal: Number.parseInt(String(subject.acaksoal ?? subject.shuffle ?? 0), 10) || 0,
          acakoption: Number.parseInt(String(subject.acakoption ?? subject.shuffle2 ?? 0), 10) || 0,
          guru: subject.guru || ""
        }))
        .sort((a, b) => String(a.kode).localeCompare(String(b.kode)));
    },

    upsertExamSubject(cbtindex, kode, data) {
      const normalized = {
        ...data,
        kode,
        class: data.class !== undefined ? String(data.class) : "",
        alokasi: Number.parseInt(String(data.alokasi ?? 0), 10) || 0,
        jumlahsoal: Number.parseInt(String(data.jumlahsoal ?? 0), 10) || 0,
        dikerjakan: Number.parseInt(String(data.dikerjakan ?? 0), 10) || 0,
        acaksoal: Number.parseInt(String(data.acaksoal ?? data.shuffle ?? 0), 10) || 0,
        acakoption: Number.parseInt(String(data.acakoption ?? data.shuffle2 ?? 0), 10) || 0,
        shuffle: String(data.acaksoal ?? data.shuffle ?? 0),
        shuffle2: String(data.acakoption ?? data.shuffle2 ?? 0)
      };
      return this.upsertSubject(cbtindex, kode, normalized);
    },

    deleteExamSubject(cbtindex, kode) {
      db.prepare("DELETE FROM soal WHERE cbtindex = ? AND kode = ?").run(cbtindex, kode);
      db.prepare("DELETE FROM datakunci WHERE cbtindex = ? AND kode = ?").run(cbtindex, kode);
      db.prepare("DELETE FROM subject_access WHERE cbtindex = ? AND mapel = ?").run(cbtindex, kode);
      const info = db.prepare("DELETE FROM subjects WHERE cbtindex = ? AND kode = ?").run(cbtindex, kode);
      return info.changes > 0;
    },

    listSubjectAccess(cbtindex, mapel) {
      return db.prepare("SELECT username FROM subject_access WHERE cbtindex = ? AND UPPER(mapel) = UPPER(?) ORDER BY username ASC")
        .all(cbtindex, mapel)
        .map((row) => ({ username: row.username }));
    },

    blockSubjectAccess(cbtindex, mapel, username) {
      db.prepare(`
        INSERT OR IGNORE INTO subject_access (cbtindex, mapel, username, created_at)
        VALUES (?, ?, UPPER(?), ?)
      `).run(cbtindex, mapel, String(username || "").trim(), now());
      return { username: String(username || "").trim().toUpperCase(), mapel };
    },

    unblockSubjectAccess(cbtindex, mapel, username) {
      const info = db.prepare("DELETE FROM subject_access WHERE cbtindex = ? AND UPPER(mapel) = UPPER(?) AND UPPER(username) = UPPER(?)")
        .run(cbtindex, mapel, username);
      return info.changes > 0;
    },

    isSubjectBlocked(cbtindex, mapel, username) {
      const row = db.prepare("SELECT 1 AS blocked FROM subject_access WHERE cbtindex = ? AND UPPER(mapel) = UPPER(?) AND UPPER(username) = UPPER(?)")
        .get(cbtindex, mapel, username);
      return Boolean(row);
    },

    setExamKey(cbtindex, kode, data) {
      const saved = this.upsertKeys(cbtindex, kode, data.kunci || {}, data.bobot || {});
      if (data.grouping !== undefined || data.locking !== undefined) {
        const row = db.prepare("SELECT * FROM soal WHERE cbtindex = ? AND kode = ?").get(cbtindex, kode);
        if (row) {
          db.prepare("UPDATE soal SET locking_json = ?, grouping_json = ?, updated_at = ? WHERE cbtindex = ? AND kode = ?")
            .run(
              JSON.stringify(data.locking !== undefined ? data.locking : safeParse(row.locking_json, {})),
              JSON.stringify(data.grouping !== undefined ? data.grouping : safeParse(row.grouping_json, {})),
              now(),
              cbtindex,
              kode
            );
        }
      }
      return { ...saved, grouping: data.grouping || {}, locking: data.locking || {} };
    },

    listSoal(cbtindex) {
      return db.prepare("SELECT kode, jumlah_soal FROM soal WHERE cbtindex = ? ORDER BY kode ASC")
        .all(cbtindex)
        .map((row) => ({ id: row.kode, kode: row.kode, jumlah_soal: row.jumlah_soal }));
    },

    getSoal(cbtindex, kode) {
      const row = db.prepare("SELECT * FROM soal WHERE cbtindex = ? AND kode = ?").get(cbtindex, kode);
      if (!row) return null;
      return {
        kode: row.kode,
        soal: row.soal_json,
        locking: safeParse(row.locking_json, {}),
        grouping: safeParse(row.grouping_json, {}),
        jumlah_soal: row.jumlah_soal
      };
    },

    upsertSoal(cbtindex, kode, soalJsonStr, jumlahSoal, locking = {}, grouping = {}) {
      const parsedCount = Number.isFinite(jumlahSoal)
        ? jumlahSoal
        : (safeParse(soalJsonStr, []).length || 0);
      db.prepare(`
        INSERT INTO soal (cbtindex, kode, soal_json, locking_json, grouping_json, jumlah_soal, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(cbtindex, kode) DO UPDATE SET
          soal_json = excluded.soal_json,
          locking_json = excluded.locking_json,
          grouping_json = excluded.grouping_json,
          jumlah_soal = excluded.jumlah_soal,
          updated_at = excluded.updated_at
      `).run(cbtindex, kode, soalJsonStr, JSON.stringify(locking), JSON.stringify(grouping), parsedCount, now());
      return { kode, jumlah_soal: parsedCount };
    },

    deleteSoal(cbtindex, kode) {
      const info = db.prepare("DELETE FROM soal WHERE cbtindex = ? AND kode = ?").run(cbtindex, kode);
      return info.changes > 0;
    },

    getWpSoal(kode) {
      return db.prepare("SELECT kode, html, updated_at FROM wp_soal WHERE kode = ?").get(kode) || null;
    },

    upsertWpSoal(kode, html) {
      db.prepare(`
        INSERT INTO wp_soal (kode, html, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(kode) DO UPDATE SET
          html = excluded.html,
          updated_at = excluded.updated_at
      `).run(kode, html, now());
    },

    getKeys(cbtindex, kode) {
      const row = db.prepare("SELECT kunci_json, bobot_json FROM datakunci WHERE cbtindex = ? AND kode = ?").get(cbtindex, kode);
      if (!row) return null;
      return {
        id: kode,
        kunci: safeParse(row.kunci_json, {}),
        bobot: safeParse(row.bobot_json, {})
      };
    },

    upsertKeys(cbtindex, kode, kunci, bobot) {
      db.prepare(`
        INSERT INTO datakunci (cbtindex, kode, kunci_json, bobot_json, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(cbtindex, kode) DO UPDATE SET
          kunci_json = excluded.kunci_json,
          bobot_json = excluded.bobot_json,
          updated_at = excluded.updated_at
      `).run(cbtindex, kode, JSON.stringify(kunci || {}), JSON.stringify(bobot || {}), now());
      return { id: kode, kunci: kunci || {}, bobot: bobot || {} };
    },

    listStudents(cbtindex, mapel, server = "ALL", sesi = "ALL") {
      let sql = "SELECT * FROM students WHERE cbtindex = ? AND mapel = ?";
      const params = [cbtindex, mapel];
      if (server && server !== "ALL") {
        sql += " AND UPPER(server) = UPPER(?)";
        params.push(server);
      }
      if (sesi && sesi !== "ALL") {
        sql += " AND sesi = ?";
        params.push(sesi);
      }
      sql += " ORDER BY user ASC";
      return db.prepare(sql).all(...params).map(formatStudentRow);
    },

    getStudent(cbtindex, mapel, user) {
      const row = db.prepare("SELECT * FROM students WHERE cbtindex = ? AND mapel = ? AND UPPER(user) = UPPER(?)")
        .get(cbtindex, mapel, user);
      return formatStudentRow(row);
    },

    upsertStudents(cbtindex, mapel, students) {
      const ts = now();
      const stmt = db.prepare(`
        INSERT INTO students (
          cbtindex, mapel, user, nis, nama, pass, nik, nik2, server, sesi, sisawaktu, nilai, timestamp, waktu_selesai, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(cbtindex, mapel, user) DO UPDATE SET
          nis = excluded.nis,
          nama = excluded.nama,
          pass = excluded.pass,
          nik = excluded.nik,
          nik2 = excluded.nik2,
          server = excluded.server,
          sesi = excluded.sesi,
          updated_at = excluded.updated_at
      `);
      const saved = [];
      for (const s of students) {
        const user = String(s.user || s.username || "").trim().toUpperCase();
        if (!user) continue;
        const pass = String(s.pass || s.password || "").trim();
        stmt.run(
          cbtindex,
          mapel,
          user,
          String(s.nis || ""),
          String(s.nama || ""),
          pass,
          String(s.nik || ""),
          String(s.nik2 || ""),
          String(s.server || "SERVER-A"),
          String(s.sesi || "1"),
          Number.parseInt(String(s.sisawaktu || 0), 10) || 0,
          Number.parseFloat(String(s.nilai || 0)) || 0,
          String(s.timestamp || ""),
          String(s.waktuSelesai || ""),
          ts
        );
        saved.push(this.getStudent(cbtindex, mapel, user));
      }
      return saved;
    },

    updateStudent(cbtindex, mapel, user, patch) {
      const existing = db.prepare("SELECT * FROM students WHERE cbtindex = ? AND mapel = ? AND UPPER(user) = UPPER(?)")
        .get(cbtindex, mapel, user);
      if (!existing) return null;
      const next = {
        nis: patch.nis !== undefined ? String(patch.nis) : existing.nis,
        nama: patch.nama !== undefined ? String(patch.nama) : existing.nama,
        pass: patch.pass !== undefined ? String(patch.pass) : existing.pass,
        nik: patch.nik !== undefined ? String(patch.nik) : existing.nik,
        nik2: patch.nik2 !== undefined ? String(patch.nik2) : existing.nik2,
        server: patch.server !== undefined ? String(patch.server) : existing.server,
        sesi: patch.sesi !== undefined ? String(patch.sesi) : existing.sesi,
        sisawaktu: patch.sisawaktu !== undefined ? (Number.parseInt(String(patch.sisawaktu), 10) || 0) : existing.sisawaktu,
        nilai: patch.nilai !== undefined ? (Number.parseFloat(String(patch.nilai)) || 0) : existing.nilai,
        timestamp: patch.timestamp !== undefined ? String(patch.timestamp) : existing.timestamp,
        waktu_selesai: patch.waktuSelesai !== undefined ? String(patch.waktuSelesai) : existing.waktu_selesai
      };
      db.prepare(`
        UPDATE students SET
          nis = ?, nama = ?, pass = ?, nik = ?, nik2 = ?, server = ?, sesi = ?,
          sisawaktu = ?, nilai = ?, timestamp = ?, waktu_selesai = ?, updated_at = ?
        WHERE cbtindex = ? AND mapel = ? AND user = ?
      `).run(
        next.nis, next.nama, next.pass, next.nik, next.nik2, next.server, next.sesi,
        next.sisawaktu, next.nilai, next.timestamp, next.waktu_selesai, now(),
        cbtindex, mapel, existing.user
      );
      return this.getStudent(cbtindex, mapel, existing.user);
    },

    updateStudentProgress(cbtindex, mapel, user, sisawaktu, expectedResetVersion) {
      const answer = this.getAnswer(cbtindex, mapel, user);
      const currentResetVersion = answer ? Number(answer.resetVersion) || 0 : 0;
      if (expectedResetVersion !== undefined && expectedResetVersion !== null && expectedResetVersion !== ""
        && Number(expectedResetVersion) < currentResetVersion) {
        return { conflict: true, resetVersion: currentResetVersion };
      }
      const remaining = Math.max(0, Number.parseInt(String(sisawaktu), 10) || 0);
      const ts = now();
      if (answer) {
        db.prepare("UPDATE answers SET sisawaktu = ?, updated_at = ? WHERE cbtindex = ? AND mapel = ? AND UPPER(username) = UPPER(?)")
          .run(remaining, ts, cbtindex, mapel, user);
      } else {
        db.prepare(`
          INSERT INTO answers (
            cbtindex, mapel, username, key_str, jawaban_json, server, status, log, mulai, selesai, sisawaktu, reset_version, updated_at
          ) VALUES (?, ?, UPPER(?), ?, '{}', '', 0, '', '', '', ?, ?, ?)
        `).run(cbtindex, mapel, user, `${mapel}-${String(user).toUpperCase()}`, remaining, currentResetVersion, ts);
      }
      db.prepare("UPDATE students SET sisawaktu = ?, updated_at = ? WHERE cbtindex = ? AND mapel = ? AND UPPER(user) = UPPER(?)")
        .run(remaining, ts, cbtindex, mapel, user);
      return { updated: true, sisawaktu: remaining, resetVersion: currentResetVersion };
    },

    deleteStudent(cbtindex, mapel, user) {
      db.prepare("DELETE FROM answers WHERE cbtindex = ? AND mapel = ? AND UPPER(username) = UPPER(?)").run(cbtindex, mapel, user);
      const info = db.prepare("DELETE FROM students WHERE cbtindex = ? AND mapel = ? AND UPPER(user) = UPPER(?)").run(cbtindex, mapel, user);
      return info.changes > 0;
    },

    listAnswers(cbtindex, mapel) {
      return db.prepare(`
        SELECT a.*, s.sisawaktu AS student_sisawaktu, COALESCE(ms.nama, s.nama, a.username) AS student_nama
        FROM answers a
        LEFT JOIN students s
          ON s.cbtindex = a.cbtindex AND s.mapel = a.mapel AND UPPER(s.user) = UPPER(a.username)
        LEFT JOIN modern_students ms
          ON ms.cbtindex = a.cbtindex AND UPPER(ms.username) = UPPER(a.username)
        WHERE a.cbtindex = ? AND a.mapel = ?
        ORDER BY a.username ASC
      `).all(cbtindex, mapel)
        .map((row) => formatAnswer(row));
    },

    getAnswer(cbtindex, mapel, username) {
      const row = db.prepare(`
        SELECT a.*, s.sisawaktu AS student_sisawaktu, COALESCE(ms.nama, s.nama, a.username) AS student_nama
        FROM answers a
        LEFT JOIN students s
          ON s.cbtindex = a.cbtindex AND s.mapel = a.mapel AND UPPER(s.user) = UPPER(a.username)
        LEFT JOIN modern_students ms
          ON ms.cbtindex = a.cbtindex AND UPPER(ms.username) = UPPER(a.username)
        WHERE a.cbtindex = ? AND a.mapel = ? AND UPPER(a.username) = UPPER(?)
      `).get(cbtindex, mapel, username);
      return formatAnswer(row);
    },

    upsertAnswer(cbtindex, body) {
      const mapel = String(body.mapel || "").trim();
      const username = String(body.username || "").trim().toUpperCase();
      const existing = db.prepare("SELECT * FROM answers WHERE cbtindex = ? AND mapel = ? AND UPPER(username) = UPPER(?)")
        .get(cbtindex, mapel, username);
      const existingResetVersion = existing ? Number(existing.reset_version) || 0 : 0;
      const requestedResetVersion = body.resetVersion !== undefined && body.resetVersion !== null && body.resetVersion !== ""
        ? Number.parseInt(String(body.resetVersion), 10)
        : existingResetVersion;
      if (existing && Number.isFinite(requestedResetVersion) && requestedResetVersion < existingResetVersion) {
        return { conflict: true, resetVersion: existingResetVersion };
      }
      const resetVersion = Number.isFinite(requestedResetVersion) ? requestedResetVersion : existingResetVersion;
      const keyStr = String(body.key || (existing ? existing.key_str : `${mapel}-${username}`));
      const jawabanJson = body.jawaban !== undefined
        ? (typeof body.jawaban === "string" ? body.jawaban : JSON.stringify(body.jawaban))
        : (existing ? existing.jawaban_json : "{}");
      const server = body.server !== undefined ? String(body.server) : (existing ? existing.server : "");
      const status = body.status !== undefined ? Number.parseInt(String(body.status), 10) : (existing ? existing.status : 2);
      const log = body.log !== undefined ? String(body.log) : (existing ? existing.log : "");
      const mulai = body.mulai !== undefined ? String(body.mulai) : (existing ? existing.mulai : "");
      const selesai = body.selesai !== undefined ? String(body.selesai) : (existing ? existing.selesai : "");
      const requestedRemaining = body.sisawaktu !== undefined && body.sisawaktu !== null && body.sisawaktu !== ""
        ? Number.parseInt(String(body.sisawaktu), 10)
        : NaN;
      const sisawaktu = Number.isFinite(requestedRemaining)
        ? Math.max(0, requestedRemaining)
        : (existing ? existing.sisawaktu : null);

      db.prepare(`
        INSERT INTO answers (cbtindex, mapel, username, key_str, jawaban_json, server, status, log, mulai, selesai, sisawaktu, reset_version, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(cbtindex, mapel, username) DO UPDATE SET
          key_str = excluded.key_str,
          jawaban_json = excluded.jawaban_json,
          server = excluded.server,
          status = excluded.status,
          log = excluded.log,
          mulai = excluded.mulai,
          selesai = excluded.selesai,
          sisawaktu = excluded.sisawaktu,
          reset_version = excluded.reset_version,
          updated_at = excluded.updated_at
      `).run(cbtindex, mapel, username, keyStr, jawabanJson, server, status, log, mulai, selesai, sisawaktu, resetVersion, now());

      if (sisawaktu !== null && sisawaktu !== undefined) {
        db.prepare("UPDATE students SET sisawaktu = ?, updated_at = ? WHERE cbtindex = ? AND mapel = ? AND UPPER(user) = UPPER(?)")
          .run(sisawaktu, now(), cbtindex, mapel, username);
      }

      if (status === 1 && !selesai) {
        const finishedAt = now();
        db.prepare("UPDATE answers SET selesai = ? WHERE cbtindex = ? AND mapel = ? AND UPPER(username) = UPPER(?)")
          .run(finishedAt, cbtindex, mapel, username);
        db.prepare("UPDATE students SET waktu_selesai = ? WHERE cbtindex = ? AND mapel = ? AND UPPER(user) = UPPER(?)")
          .run(finishedAt, cbtindex, mapel, username);
      } else if (selesai) {
        db.prepare("UPDATE students SET waktu_selesai = ? WHERE cbtindex = ? AND mapel = ? AND UPPER(user) = UPPER(?)")
          .run(selesai, cbtindex, mapel, username);
      }

      const jawabanObj = safeParse(jawabanJson, {});
      recalculateStudentScore(cbtindex, mapel, username, jawabanObj);

      return this.getAnswer(cbtindex, mapel, username);
    },

    resetExamAccess(cbtindex, mapel, username, { reopen = false } = {}) {
      const subject = this.getSubject(cbtindex, mapel) || {};
      const student = this.getStudent(cbtindex, mapel, username) || this.getModernStudent(cbtindex, username);
      const existing = this.getAnswer(cbtindex, mapel, username);
      const alokasi = Number.parseInt(String(subject.alokasi ?? 0), 10) || 0;
      const currentRemaining = existing && existing.sisawaktu !== null && existing.sisawaktu !== undefined
        ? Number(existing.sisawaktu) || 0
        : (student && student.sisawaktu !== null && student.sisawaktu !== undefined
          ? Number(student.sisawaktu) || 0
          : alokasi);
      const nextRemaining = reopen && alokasi > 0 ? alokasi : currentRemaining;
      const nextResetVersion = (existing ? Number(existing.resetVersion) || 0 : 0) + 1;
      const finishedAt = "";

      this.upsertAnswer(cbtindex, {
        key: existing ? existing.key : `${mapel}-${username}`,
        mapel,
        username,
        jawaban: existing ? existing.jawaban : {},
        server: existing ? existing.server : (student ? student.server : ""),
        status: 0,
        log: existing ? existing.log : "",
        mulai: existing ? existing.mulai : "",
        selesai: finishedAt,
        resetVersion: nextResetVersion,
        sisawaktu: nextRemaining
      });
      db.prepare("UPDATE answers SET selesai = '' WHERE cbtindex = ? AND mapel = ? AND UPPER(username) = UPPER(?)")
        .run(cbtindex, mapel, username);
      db.prepare("UPDATE students SET sisawaktu = ?, waktu_selesai = '', updated_at = ? WHERE cbtindex = ? AND mapel = ? AND UPPER(user) = UPPER(?)")
        .run(nextRemaining, now(), cbtindex, mapel, username);

      return { sisawaktu: nextRemaining, resetVersion: nextResetVersion };
    },

    forceFinishExam(cbtindex, mapel, username) {
      const existing = this.getAnswer(cbtindex, mapel, username);
      const student = this.getStudent(cbtindex, mapel, username) || this.getModernStudent(cbtindex, username);
      const finishedAt = now();
      const saved = this.upsertAnswer(cbtindex, {
        key: existing ? existing.key : `${mapel}-${username}`,
        mapel,
        username,
        jawaban: existing ? existing.jawaban : {},
        server: existing ? existing.server : (student ? student.server : ""),
        status: 1,
        log: existing ? existing.log : "",
        mulai: existing ? existing.mulai : "",
        selesai: finishedAt,
        resetVersion: existing ? existing.resetVersion : 0
      });
      return saved;
    },

    deleteAnswer(cbtindex, mapel, username) {
      const info = db.prepare("DELETE FROM answers WHERE cbtindex = ? AND mapel = ? AND UPPER(username) = UPPER(?)")
        .run(cbtindex, mapel, username);
      db.prepare("UPDATE students SET nilai = 0, waktu_selesai = '' WHERE cbtindex = ? AND mapel = ? AND UPPER(user) = UPPER(?)")
        .run(cbtindex, mapel, username);
      return info.changes > 0;
    },

    computeStudentScore(cbtindex, mapel, username) {
      const ansRow = this.getAnswer(cbtindex, mapel, username);
      const jawabanObj = ansRow ? safeParse(ansRow.jawaban, {}) : {};
      const res = recalculateStudentScore(cbtindex, mapel, username, jawabanObj);
      if (res) return res;
      return { nilai: "0.00", benar: "0.00", salah: "0.00", detail: {} };
    },

    getLiveScores(cbtindex, mapel, server = "") {
      const filterServer = server && server !== "ALL" ? server.toUpperCase() : "";
      const keyRow = db.prepare("SELECT kunci_json, bobot_json FROM datakunci WHERE cbtindex = ? AND kode = ?").get(cbtindex, mapel);
      const subj = this.getSubject(cbtindex, mapel) || {};
      const dikerjakan = Number.parseInt(String(subj.dikerjakan || "0"), 10) || 0;
      const kunci = keyRow ? safeParse(keyRow.kunci_json, null) : null;
      const bobot = keyRow ? safeParse(keyRow.bobot_json, null) : null;

      const byUser = new Map();
      const legacyRows = db.prepare(`
        SELECT s.user, s.nama, s.server, s.nilai, s.waktu_selesai, s.sisawaktu,
               COALESCE(a.status, 4) AS status, a.selesai AS ans_selesai, a.jawaban_json, a.sisawaktu AS ans_sisawaktu, a.reset_version
        FROM students s
        LEFT JOIN answers a
          ON a.cbtindex = s.cbtindex AND a.mapel = s.mapel AND UPPER(a.username) = UPPER(s.user)
        WHERE s.cbtindex = ? AND s.mapel = ?
      `).all(cbtindex, mapel);

      for (const row of legacyRows) {
        const key = String(row.user || "").toUpperCase();
        byUser.set(key, {
          user: row.user,
          nama: row.nama,
          server: row.server || "",
          nilai: row.nilai,
          status: row.status === 4 ? null : row.status,
          waktuSelesai: row.ans_selesai || row.waktu_selesai || "",
          sisawaktu: row.ans_sisawaktu ?? row.sisawaktu ?? 0,
          resetVersion: row.reset_version ?? 0,
          jawabanJson: row.jawaban_json || null
        });
      }

      const answerRows = db.prepare(`
        SELECT a.username, a.server, a.status, a.selesai, a.jawaban_json, a.sisawaktu, a.reset_version,
               COALESCE(ms.nama, a.username) AS modern_nama, COALESCE(ms.server, '') AS modern_server
        FROM answers a
        LEFT JOIN modern_students ms
          ON ms.cbtindex = a.cbtindex AND UPPER(ms.username) = UPPER(a.username)
        WHERE a.cbtindex = ? AND a.mapel = ?
      `).all(cbtindex, mapel);

      for (const row of answerRows) {
        const key = String(row.username || "").toUpperCase();
        if (byUser.has(key)) continue;
        byUser.set(key, {
          user: row.username,
          nama: row.modern_nama || row.username,
          server: row.server || row.modern_server || "",
          nilai: 0,
          status: row.status,
          waktuSelesai: row.selesai || "",
          sisawaktu: row.sisawaktu ?? 0,
          resetVersion: row.reset_version ?? 0,
          jawabanJson: row.jawaban_json || null
        });
      }

      const results = [];
      for (const row of byUser.values()) {
        if (filterServer && String(row.server || "").toUpperCase() !== filterServer) continue;
        let nilaiNum = Number(row.nilai) || 0;
        if (kunci && bobot && row.jawabanJson) {
          const calc = hitungNilai(safeParse(row.jawabanJson, {}), kunci, bobot, dikerjakan);
          nilaiNum = Number.parseFloat(calc.nilai) || 0;
        }
        results.push({
          user: row.user,
          username: row.user,
          nama: row.nama,
          server: row.server,
          status: row.status,
          waktuSelesai: row.waktuSelesai,
          sisawaktu: row.sisawaktu,
          resetVersion: row.resetVersion,
          nilai: nilaiNum
        });
      }
      return results;
    },

    resetTenantData(cbtindex) {
      const soalChanges = db.prepare("DELETE FROM soal WHERE cbtindex = ?").run(cbtindex).changes;
      db.prepare("DELETE FROM datakunci WHERE cbtindex = ?").run(cbtindex);
      db.prepare("DELETE FROM subject_access WHERE cbtindex = ?").run(cbtindex);
      const siswaChanges = db.prepare("DELETE FROM students WHERE cbtindex = ?").run(cbtindex).changes;
      const modernSiswaChanges = db.prepare("DELETE FROM modern_students WHERE cbtindex = ?").run(cbtindex).changes;
      const jawabanChanges = db.prepare("DELETE FROM answers WHERE cbtindex = ?").run(cbtindex).changes;
      return {
        soal: soalChanges,
        siswa: siswaChanges,
        modernSiswa: modernSiswaChanges,
        jawaban: jawabanChanges
      };
    },

    getCdnKey(keyName) {
      const row = db.prepare("SELECT value_json FROM cdn_keys WHERE key_name = ?").get(keyName);
      return row ? safeParse(row.value_json, null) : null;
    },

    setCdnKey(keyName, value) {
      db.prepare(`
        INSERT INTO cdn_keys (key_name, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key_name) DO UPDATE SET
          value_json = excluded.value_json,
          updated_at = excluded.updated_at
      `).run(keyName, JSON.stringify(value), now());
    }
  };
}
