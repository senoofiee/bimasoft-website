import test from "node:test";
import assert from "node:assert/strict";
import { calculateScore, extractNumber, hitungNilai } from "../src/scoring.js";

test("extractNumber parses positive, negative, and decimal values", () => {
  assert.equal(extractNumber("42"), 42);
  assert.equal(extractNumber("-12.5 cm"), -12.5);
  assert.equal(extractNumber("abc"), 0);
});

test("calculateScore handles AISCORE and pipe-separated keyword alternatives", () => {
  assert.equal(calculateScore("[AISCORE:85]", "anything"), 0.85);
  assert.equal(calculateScore("jakarta,indonesia|dki jakarta", "ibu kota dki jakarta"), 1);
  assert.equal(calculateScore("merah,putih", "warna merah"), 0.5);
});

test("hitungNilai grades PG, penalties, bonus, CHECK/-CHECK, numeric, and dikerjakan subsets", () => {
  const kunci = {
    1: "A",
    2: "B",
    3: "X",
    4: "CHECK",
    5: "-CHECK",
    6: "12.5"
  };
  const bobot = {
    1: "10;-2",
    2: "10;-2",
    3: "5",
    4: "10",
    5: "10",
    6: "15"
  };
  const jawaban = {
    1: "A",
    2: "C",
    3: "D",
    4: "CHECK",
    5: "",
    6: "12,5"
  };

  const result = hitungNilai(jawaban, kunci, bobot, 0);
  // 10 (Q1) - 2 (Q2) + 5 (Q3 bonus) + 10 (Q4 CHECK) + 10 (Q5 -CHECK) + 15 (Q6 numeric) = 48.00
  assert.equal(result.nilai, "48.00");
  assert.equal(result.benar, "5.00");
  assert.equal(result.salah, "1.00");
  assert.equal(result.detail[1], "correct");
  assert.equal(result.detail[2], "wrong");
  assert.equal(result.detail[3], "correct");
  assert.equal(result.detail[6], "correct");
});

test("hitungNilai respects dikerjakan limit and sub-question mapping", () => {
  const kunci = { 1: "A", 1001: "B", 2: "C", 3: "D" };
  const bobot = { 1: "10", 1001: "5", 2: "10", 3: "10" };
  const jawaban = { 1: "A", 1001: "B", 2: "C", 3: "D" };

  const subset = hitungNilai(jawaban, kunci, bobot, 2);
  // Only base questions 1 (plus sub-question 1001) and 2 are included
  assert.equal(subset.nilai, "25.00");
  assert.equal(subset.benar, "3.00");
});
