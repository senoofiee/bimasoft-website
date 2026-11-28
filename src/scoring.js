// Port of the exact Bimasoft client scoring engine observed in plugin.js

export function extractNumber(value) {
  const match = String(value ?? "").match(/-?(\d+\.\d+)|(-?\d+)/);
  return match !== null ? Number.parseFloat(match[0]) : 0;
}

export function calculateScore(keyPattern, studentAnswer) {
  const upper = String(keyPattern ?? "").toUpperCase();
  if (upper.indexOf("[AISCORE:") !== -1) {
    const match = upper.match(/\[AISCORE:(\d+)\]/i);
    return match !== null ? Number.parseFloat(match[1]) / 100 : 0;
  }

  const alternatives = String(keyPattern ?? "").split("|");
  let best = 0;
  for (let i = 0; i < alternatives.length; i++) {
    const parts = alternatives[i].split(",");
    let matched = 0;
    for (let j = 0; j < parts.length; j++) {
      const normalizedAns = String(studentAnswer ?? "").replace(",", ".");
      const part = parts[j].trim();
      const num = Number.parseFloat(part);
      if (Number.isNaN(num) && normalizedAns.includes(part)) {
        matched++;
      }
    }
    const ratio = parts.length > 0 ? matched / parts.length : 0;
    if (ratio > best) {
      best = ratio;
    }
  }
  return best;
}

export function hitungNilai(jawaban, kunci, bobot, dikerjakan = 0) {
  let benar = 0;
  let salah = 0;
  let totalScore = 0;
  const detail = {};

  if (jawaban && kunci && bobot) {
    const allowedBases = new Set();
    if (dikerjakan > 0) {
      const keyBases = new Set();
      for (const key in kunci) {
        if (!Object.prototype.hasOwnProperty.call(kunci, key)) continue;
        const num = Number(key);
        if (Number.isFinite(num) && num < 1000) keyBases.add(num);
      }
      const answeredBases = new Set();
      for (const key in jawaban) {
        if (!Object.prototype.hasOwnProperty.call(jawaban, key)) continue;
        const num = Number(key);
        const val = jawaban[key] !== null && jawaban[key] !== undefined ? jawaban[key] : "";
        if (Number.isFinite(num) && num < 1000 && String(val).trim() !== "") {
          answeredBases.add(num);
        }
      }
      const picked = [...answeredBases].filter((k) => keyBases.has(k)).sort((a, b) => a - b);
      for (const base of picked.slice(0, dikerjakan)) {
        allowedBases.add(base);
      }
    }

    for (const key in kunci) {
      if (!Object.prototype.hasOwnProperty.call(kunci, key)) continue;
      if (dikerjakan > 0) {
        const num = Number(key);
        if (!Number.isFinite(num)) continue;
        const base = num >= 1000 ? Math.floor(num / 1000) : num;
        if (!allowedBases.has(base)) continue;
      }
      if (!kunci[key]) continue;

      const ansRaw = jawaban[key];
      const ans = (ansRaw === null || ansRaw === undefined ? "" : String(ansRaw)).toLowerCase().trim();
      const keyVal = String(kunci[key]).toLowerCase().trim();
      if (!ans && keyVal !== "-check") continue;

      const weightRaw = bobot && bobot[key] !== undefined && bobot[key] !== null ? String(bobot[key]) : "0";
      const weightParts = weightRaw.replace(",", ".").split(";");
      const rightWeight = Number.parseFloat(weightParts[0]) || 0;
      const wrongWeight = Number.parseFloat(weightParts[1] || "0") || 0;

      const ansNum = extractNumber(ans.replace(",", ".").replace(" ", ""));
      const keyNum = extractNumber(keyVal.replace(",", ".").replace(" ", ""));

      if (keyVal === "x" || (keyVal === "-check" && ans !== "check")) {
        benar++;
        totalScore += rightWeight;
        detail[key] = "correct";
        continue;
      }

      if (keyVal === "check" || keyVal === "-check") {
        if ((keyVal === "-check" && ans !== "check") || keyVal === ans) {
          benar++;
          totalScore += rightWeight;
          detail[key] = "correct";
        } else {
          salah++;
          totalScore += wrongWeight;
          detail[key] = "wrong";
        }
        continue;
      }

      if (/^[a-zA-Z]$/.test(keyVal)) {
        if (keyVal === ans) {
          benar++;
          totalScore += rightWeight;
          detail[key] = "correct";
        } else {
          salah++;
          totalScore += wrongWeight;
          detail[key] = "wrong";
        }
        continue;
      }

      if (ansNum !== 0 && ansNum === keyNum) {
        benar++;
        totalScore += rightWeight;
        detail[key] = "correct";
        continue;
      }

      const ratio = calculateScore(keyVal, ans);
      benar += ratio;
      totalScore += ratio * rightWeight;
      salah += 1 - ratio;
      detail[key] = ratio >= 1 ? "correct" : ratio <= 0 ? "wrong" : "partial";
    }
  }

  return {
    nilai: totalScore.toFixed(2),
    benar: benar.toFixed(2),
    salah: salah.toFixed(2),
    detail
  };
}
