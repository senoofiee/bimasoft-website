import { APP_VERSION, DEFAULT_CBTINDEX, DEFAULT_DOMAIN, DEFAULT_PENTEST } from "./config.js";

function buildSampleWordPressHtml(questions) {
  const rows = questions
    .map((q, idx) => {
      const optionRows = ["A", "B", "C", "D", "E"]
        .map((letter, optIdx) => {
          const opt = q.options[optIdx];
          const text = opt ? opt.answer : "&nbsp;";
          return `<tr><td></td><td>${letter}</td><td>${text}</td></tr>`;
        })
        .join("");
      return `<tr><td>${idx + 1}</td><td>${q.soal}</td></tr>${optionRows}`;
    })
    .join("");
  return `<div><table><tbody>${rows}</tbody></table></div>`;
}

export function seedDatabase(db) {
  // Seed CDN metadata keys
  if (db.getCdnKey("reactmandiri-version") !== APP_VERSION) {
    db.setCdnKey("reactmandiri-version", APP_VERSION);
  }
  if (db.getCdnKey("react-mandiri-pengumuman") === null) {
    db.setCdnKey(
      "react-mandiri-pengumuman",
      "Server CBT mandiri aktif. Gunakan akun default atau ubah melalui menu Users."
    );
  }

  // Seed default tenant if missing
  if (!db.getTenant(DEFAULT_CBTINDEX)) {
    db.upsertTenant(DEFAULT_CBTINDEX, DEFAULT_DOMAIN, DEFAULT_PENTEST);
  }

  // Seed default staff accounts only when no admin exists for default tenant
  const existingAdmins = db.listStaff(DEFAULT_CBTINDEX, "admin");
  if (existingAdmins.length === 0) {
    db.createStaff(DEFAULT_CBTINDEX, "admin", {
      username: process.env.ADMIN_USERNAME || "admin",
      password: process.env.ADMIN_PASSWORD || "admin123",
      nama: "Administrator CBT"
    });
    db.createStaff(DEFAULT_CBTINDEX, "operator", {
      username: "operator",
      password: process.env.OPERATOR_PASSWORD || "operator123",
      nama: "Operator Ujian"
    });
    db.createStaff(DEFAULT_CBTINDEX, "guru", {
      username: "guru01",
      password: process.env.GURU_PASSWORD || "guru123",
      nama: "Guru Mapel Demo"
    });
    db.createStaff(DEFAULT_CBTINDEX, "pengawas", {
      username: "pengawas01",
      password: process.env.PENGAWAS_PASSWORD || "pengawas123",
      nama: "Pengawas Ruang 1",
      server: "SERVER-A"
    });
  }

  // Seed sample subject, question bank, keys, and students when no subjects exist
  const subjects = db.listSubjects(DEFAULT_CBTINDEX);
  if (Object.keys(subjects).length === 0) {
    const todayWib = new Date(Date.now() + 7 * 3600 * 1000).toISOString().split("T")[0];
    const sampleKode = "SIMULASI-01";
    db.upsertSubject(DEFAULT_CBTINDEX, sampleKode, {
      kode: sampleKode,
      nama: "SIMULASI CBT ONLINE",
      subtest: "UMUM",
      tanggal: todayWib,
      waktu: "00:00",
      class: "XII IPA 1, XII IPA 2",
      alokasi: "60",
      jumlahsoal: "5",
      dikerjakan: "5",
      acaksoal: 0,
      acakoption: 0,
      shuffle: "0",
      shuffle2: "0",
      guru: "guru01"
    });

    const sampleQuestions = [
      {
        noasli: 1,
        soal: "<p>Sistem ujian berbasis komputer yang diakses melalui peramban web dikenal dengan istilah ...</p>",
        options: [
          { optionasli: "A", answer: "Computer Based Test (CBT)" },
          { optionasli: "B", answer: "Paper Based Test (PBT)" },
          { optionasli: "C", answer: "Oral Based Test" },
          { optionasli: "D", answer: "Physical Based Test" },
          { optionasli: "E", answer: "Manual Based Test" }
        ]
      },
      {
        noasli: 2,
        soal: "<p>Hasil dari 15 x 4 + 12 adalah ...</p>",
        options: [
          { optionasli: "A", answer: "60" },
          { optionasli: "B", answer: "72" },
          { optionasli: "C", answer: "68" },
          { optionasli: "D", answer: "74" },
          { optionasli: "E", answer: "82" }
        ]
      },
      {
        noasli: 3,
        soal: "<p>Perangkat lunak browser yang digunakan untuk mengakses aplikasi CBT berbasis web menggunakan protokol ...</p>",
        options: [
          { optionasli: "A", answer: "FTP" },
          { optionasli: "B", answer: "SMTP" },
          { optionasli: "C", answer: "HTTP / HTTPS" },
          { optionasli: "D", answer: "SSH" },
          { optionasli: "E", answer: "SNMP" }
        ]
      },
      {
        noasli: 4,
        soal: "<p>Manakah di bawah ini yang merupakan bahasa pemrograman untuk pengembangan web sisi klien?</p>",
        options: [
          { optionasli: "A", answer: "JavaScript" },
          { optionasli: "B", answer: "SQLite" },
          { optionasli: "C", answer: "Nginx" },
          { optionasli: "D", answer: "Linux" },
          { optionasli: "E", answer: "Docker" }
        ]
      },
      {
        noasli: 5,
        soal: "<p>Simbol kimia untuk unsur oksigen adalah ...</p>",
        options: [
          { optionasli: "A", answer: "H" },
          { optionasli: "B", answer: "N" },
          { optionasli: "C", answer: "C" },
          { optionasli: "D", answer: "O" },
          { optionasli: "E", answer: "Fe" }
        ]
      }
    ];

    db.upsertSoal(DEFAULT_CBTINDEX, sampleKode, JSON.stringify(sampleQuestions), sampleQuestions.length);
    db.upsertKeys(
      DEFAULT_CBTINDEX,
      sampleKode,
      { 1: "A", 2: "B", 3: "C", 4: "A", 5: "D" },
      { 1: 20, 2: 20, 3: 20, 4: 20, 5: 20 }
    );
    db.upsertWpSoal(sampleKode, buildSampleWordPressHtml(sampleQuestions));
    db.upsertWpSoal("WP-DEMO", buildSampleWordPressHtml(sampleQuestions));

    db.upsertStudents(DEFAULT_CBTINDEX, sampleKode, [
      {
        nis: "2026001",
        user: "SISWA01",
        nama: "Peserta Simulasi 01",
        pass: "PASS123",
        nik: "XII IPA 1",
        nik2: "R1",
        server: "SERVER-A",
        sesi: "1",
        sisawaktu: 60
      },
      {
        nis: "2026002",
        user: "SISWA02",
        nama: "Peserta Simulasi 02",
        pass: "PASS123",
        nik: "XII IPA 2",
        nik2: "R1",
        server: "SERVER-A",
        sesi: "1",
        sisawaktu: 60
      }
    ]);
  }

  // 15.x student accounts. Existing databases are mirrored automatically by
  // createDatabase(); this block covers a freshly-created database.
  if (db.listModernStudents(DEFAULT_CBTINDEX).length === 0) {
    const legacyStudents = db.listStudents(DEFAULT_CBTINDEX, "SIMULASI-01");
    if (legacyStudents.length > 0) {
      db.upsertModernStudents(
        DEFAULT_CBTINDEX,
        legacyStudents.map((student) => ({
          username: student.user,
          password: student.pass,
          nama: student.nama,
          tingkat: "XII",
          kelas: student.nik || "",
          keterangan1: student.nis || "",
          keterangan2: student.nik2 || "",
          server: student.server || "SERVER-A"
        }))
      );
    }
  }

  // Subjects created by 14.x do not have a target class yet. Fill it from the
  // student classes so the 15.x active-subject filter can match them.
  const modernStudents = db.listModernStudents(DEFAULT_CBTINDEX);
  const studentClasses = [...new Set(modernStudents.map((student) => student.kelas).filter(Boolean))].join(", ");
  if (studentClasses) {
    for (const subject of Object.values(db.listSubjects(DEFAULT_CBTINDEX))) {
      if (!subject.class) {
        db.upsertSubject(DEFAULT_CBTINDEX, subject.kode, { ...subject, class: studentClasses });
      }
    }
  }
}
