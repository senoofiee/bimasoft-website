import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

export const DEFAULT_CBTINDEX = 173;
export const DEFAULT_DOMAIN = "cbt-smanpa.sch.id";
export const APP_VERSION = "14.10.5. Last Update: 2026-11-26";

export const PORT = Number.parseInt(process.env.PORT || "3000", 10);
export const HOST = process.env.HOST || "0.0.0.0";

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, "data"));
export const DB_PATH = path.resolve(process.env.DB_PATH || path.join(DATA_DIR, "cbt.sqlite"));
export const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || path.join(DATA_DIR, "uploads"));
export const PUBLIC_DIR = path.resolve(ROOT_DIR, "public");

export const JWT_SECRET = process.env.JWT_SECRET || "cbt-smanpa-local-jwt-secret-change-in-prod";
export const TOKEN_BASE_SECRET = process.env.TOKEN_BASE_SECRET || "SMANPA173BIMASOFT";

export const EXAM_CLIENT_WARNING =
  "<p style='color:red; font-weight:bold'>Silakan Menggunakan Aplikasi Exam Client Yang Disediakan oleh Sekolah</p>";

// Baseline settings for cbt-smanpa.sch.id (cbtindex 173)
export const DEFAULT_PENTEST_173 = {
  allmapel: 1,
  allmapel_pengawas: 0,
  ataspassinggrade: "",
  autologin: 0,
  autotoken: 0,
  bawahpassinggrade: "",
  blogdescription: "Computer Based Test (CBT)",
  bolehdaftar: 0,
  bolehkumpul: null,
  bolehlogout: 0,
  examkey: "",
  examtimer: 1,
  excelkey: "",
  gdrive_parent: "",
  gdrive_token: "",
  iframe: 0,
  ifselesai: "Selesai",
  kartu_baris_1: "",
  kartu_baris_2: "",
  kartu_baris_3: "",
  logingoogle: false,
  logo: "/images/school-logo.png",
  minimalsisawaktu: 0,
  modetimer: "Dynamic",
  namasekolah: "SMA NEGERI 4 KOTA BENGKULU",
  nextrefresh: "",
  nilaipassinggrade: 0,
  nilai_pengawas: 1,
  passwordadmin: "",
  pttoken: "",
  shownamasekolah: 1,
  shownilai: 0,
  timezone: "Asia/Jakarta",
  token: "",
  wajibreset: 0,
  waktutoken: "360",
  welcome: "",
  pesangagallogin: "",
  pesanbanned: "Username anda telah di blokir.",
  tema: "theme4",
  headerBackground: "",
  appsignature: "",
  useragent: "dkg-cbt-sekolahkita.co.id",
  wajibexam: "Examkey",
  importsoal_pengawas: "1",
  forceselesai_pengawas: "1",
  wajibexam2: "Versi 5",
  wajibexam3: "Versi 5"
};

// Public subset returned by unauthenticated POST /api/v2/tenant/:cbtindex/datatest
export function sanitizePublicPentest(pentest) {
  const copy = { ...pentest };
  delete copy.passwordadmin;
  delete copy.excelkey;
  delete copy.gdrive_token;
  delete copy.pttoken;
  delete copy.examkey;
  delete copy.appsignature;
  delete copy.useragent;
  delete copy.token;
  return copy;
}
