// ตรรกะเกมกลาง ใช้ร่วมกันทั้งเบราว์เซอร์ (โหมดในเครื่อง) และเซิร์ฟเวอร์ (โหมดรายงาน)
// ทุกฟังก์ชันรับเวลา `now` จากผู้เรียก เพื่อให้ทดสอบเส้นตายได้แน่นอน

export const MODE_LABEL = {
  player: 'แฟ้มนักเตะ',
  match: 'คืนที่แอนฟิลด์จำได้',
  image: 'ห้องภาพปริศนา',
  blitz: 'วัดใจสายฟ้าแลบ',
};
export const MODES = ['player', 'match', 'image', 'blitz'];
export const TIMINGS = ['standard', 'extended', 'untimed'];
export const HISTORY_LIMIT = 20;
export const EXTEND_MAX = 5;      // เพิ่มเวลาได้สูงสุด 5 ครั้งต่อข้อ (90 วิ + 5×60 วิ = สูงสุด 6 นาที 30 วิ ต่อข้อ)
export const EXTEND_MS = 60000;   // ครั้งละ 60 วินาที บวกจากเวลาที่เหลือ
export const BONUS_MAX = 5;       // คำใบ้พิเศษใช้ได้ 5 ข้อต่อแมตช์ (ข้อละครั้ง หลังเปิดคำใบ้ปกติครบ 3)
export const BONUS_DUCKS = 5;     // ใช้คำใบ้พิเศษหนึ่งครั้ง เป็ดล้มตาย 5 ตัว (แค่เอฟเฟกต์ ไม่หักคะแนน)

const LATIN_FOLD = { ø: 'o', đ: 'd', ł: 'l', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', þ: 'th', ð: 'd' };

/** ปรับรูปคำตอบ: ใช้กฎเดียวกันทั้งฝั่งผู้เล่นและคลัง */
export function normalizeAnswer(input) {
  if (typeof input !== 'string') return '';
  return input
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // เครื่องหมายกำกับเสียงละติน (สระ/วรรณยุกต์ไทยอยู่ช่วง U+0E00 จึงไม่ถูกลบ)
    .replace(/[øđłßæœıþð]/g, (c) => LATIN_FOLD[c])
    .replace(/[​-‍﻿­]/g, '')
    .replace(/[.'’‘`´ʼ"“”]/g, '')
    .replace(/[-‐-―_/,·]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const keyCache = new WeakMap();
export function answerKeys(q) {
  let keys = keyCache.get(q);
  if (!keys) {
    keys = new Set([q.answer, ...q.aliases].map(normalizeAnswer).filter(Boolean));
    keyCache.set(q, keys);
  }
  return keys;
}

/** ระยะแก้ไข (Damerau แบบสลับตัวติดกัน) หยุดเร็วเมื่อเกิน max */
export function editDistance(a, b, max = Infinity) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

// จำนวนตัวอักษรที่สะกดผิดได้ ตามความยาวคำ (คำสั้นต้องตรงเป๊ะ)
const typoAllowance = (len) => (len <= 4 ? 0 : len <= 7 ? 1 : len <= 11 ? 2 : 3);

function tokenQuality(a, b) {
  if (a === b) return 1;
  if (a.length >= 3 && b.startsWith(a)) return 0.8; // พิมพ์ไม่ครบ เช่น "dalg" → dalglish
  const max = typoAllowance(b.length);
  if (max && editDistance(a, b, max) <= max) return 0.7; // สะกดผิดเล็กน้อย
  const pmax = typoAllowance(a.length);
  if (pmax && a.length < b.length && editDistance(a, b.slice(0, a.length), pmax) <= pmax) return 0.6; // ไม่ครบ + ผิดนิดหน่อย
  return 0;
}

function keyScore(n, key) {
  if (n === key) return 2;
  // เว้นวรรคต่างกัน เช่น "vandijk" กับ "van dijk": เทียบแบบไม่สนวรรค (ใช้เฉพาะชื่อหลายคำ)
  if (n.includes(' ') || key.includes(' ')) {
    const a = n.replace(/ /g, '');
    const b = key.replace(/ /g, '');
    const max = typoAllowance(b.length);
    if (a === b) return 1.5;
    // ต้องขึ้นต้นด้วยตัวเดียวกัน กัน "Ray Kennedy" ≈ "Alan Kennedy"
    if (max && a[0] === b[0] && Math.abs(a.length - b.length) <= 1 && editDistance(a, b, max) <= max) return 1.4;
  }
  const it = n.split(' ');
  const kt = key.split(' ');
  if (it.join('').length < 3) return 0;
  const used = new Set();
  let sum = 0;
  for (const a of it) {
    let best = 0;
    let bi = -1;
    kt.forEach((b, i) => {
      if (used.has(i)) return;
      const v = tokenQuality(a, b);
      if (v > best) { best = v; bi = i; }
    });
    if (!best) return 0; // ทุกคำที่พิมพ์ต้องเข้ากับชื่อ จึงกัน "Ray Kennedy" ไม่ให้ตรงกับ "Alan Kennedy"
    used.add(bi);
    sum += best;
  }
  return (sum / it.length) * (0.8 + (0.2 * used.size) / kt.length);
}

/** คะแนนความใกล้ของข้อความกับคำตอบของข้อ (0 = ไม่เข้า, 2 = ตรงเป๊ะ) */
export function matchScore(q, normalized) {
  let best = 0;
  for (const key of answerKeys(q)) best = Math.max(best, keyScore(normalized, key));
  return best;
}

/**
 * ตรวจคำตอบแบบค้นหา: ตรงเป๊ะ พิมพ์ไม่ครบ หรือสะกดผิดเล็กน้อยก็ได้
 * ถ้าส่ง bank มาด้วย คำตอบต้องชี้ไปที่ข้อนี้ชัดเจนกว่าคำตอบอื่นในคลัง (เช่น "Ian" หรือ "United" ชี้ได้หลายคน จึงไม่นับ)
 */
export function isCorrect(q, text, bank = null) {
  const n = normalizeAnswer(text);
  if (!n) return false;
  if (answerKeys(q).has(n)) return true;
  const mine = matchScore(q, n);
  if (mine <= 0) return false;
  if (bank) {
    for (const other of bank.questions) {
      // ข้ออื่นเข้าใกล้พอ ๆ กัน (ภายใน 10%) ถือว่ากำกวม ไม่นับ
      if (other.id !== q.id && matchScore(other, n) >= mine * 0.9) return false;
    }
  }
  return true;
}

/** เกณฑ์ผ่าน: เทียบจำนวนเต็ม ไม่ใช้เปอร์เซ็นต์ที่ปัดเศษ */
export function passes(correct, total, passPercent = 70) {
  return total > 0 && 100 * correct >= passPercent * total;
}
export function neededToPass(total, passPercent = 70) {
  return Math.ceil((passPercent * total) / 100);
}
/** เปอร์เซ็นต์สำหรับแสดงผล ตัดทศนิยม 2 ตำแหน่ง (ไม่ปัดขึ้น) จึงไม่มีทางเห็น 90.00 ทั้งที่ค่าจริงต่ำกว่า */
export function percentText(correct, total) {
  if (!(total > 0)) return '0.00';
  return (Math.floor((correct * 10000) / total) / 100).toFixed(2);
}

export function cleanNickname(input) {
  if (typeof input !== 'string') return '';
  return input.normalize('NFKC').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const indexCache = new WeakMap();
export function indexBank(bank) {
  let idx = indexCache.get(bank);
  if (!idx) {
    idx = { byId: new Map(bank.questions.map((q) => [q.id, q])), conflicts: findConflicts(bank.questions) };
    indexCache.set(bank, idx);
  }
  return idx;
}
const getQ = (bank, id) => indexBank(bank).byId.get(id);

function questionText(q) {
  const v = q.visual || {};
  const parts = [q.prompt, ...q.hints, q.explanation, v.competition, v.left, v.right, v.caption, v.altTh];
  return ` ${normalizeAnswer(parts.filter(Boolean).join(' | '))} `;
}

/** หาคู่คำถามที่เนื้อหาของข้อหนึ่งเปิดเผยคำตอบของอีกข้อ */
export function findConflicts(questions) {
  const texts = new Map(questions.map((q) => [q.id, questionText(q)]));
  const keys = new Map(questions.map((q) => [q.id, [...answerKeys(q)].filter((k) => k.length >= 4)]));
  const conflicts = new Map(questions.map((q) => [q.id, new Set()]));
  const reveals = (text, key) => (/^[\x00-\x7f]+$/.test(key) ? text.includes(` ${key} `) : text.includes(key));
  for (const a of questions) {
    for (const b of questions) {
      if (a.id === b.id) continue;
      if (keys.get(b.id).some((k) => reveals(texts.get(a.id), k))) {
        conflicts.get(a.id).add(b.id);
        conflicts.get(b.id).add(a.id);
      }
    }
  }
  return conflicts;
}

// ยุคตามกติกา: 2003–2009, 2010–2015, 2016–2020, 2021–ปัจจุบัน
export const eraBucket = (q) => {
  const m = /\d{4}/.exec(q.era);
  if (!m) return -1;
  const y = Number(m[0]);
  return y <= 2009 ? 0 : y <= 2015 ? 1 : y <= 2020 ? 2 : 3;
};
const isPhoto = (q) => q.visual && q.visual.kind === 'licensed_photo';
const isScoreboard = (q) => q.visual && q.visual.kind === 'scoreboard';

/**
 * สุ่มชุดคำถาม: ไม่ซ้ำ ตามโควตาและลำดับโหมด กระจายยุค เลี่ยงข้อที่เฉลยกัน
 * และให้ข้อที่เพิ่งเล่น (recent) มาทีหลังเพื่อสลับคลังระหว่างการเล่นซ้ำ
 */
export function pickQuestions(bank, { type = 'main', mode = null, rng = Math.random, recent = [] } = {}) {
  const { byId, conflicts } = indexBank(bank);
  const modes = type === 'main' ? bank.match.modeOrder : [mode];
  const recentSet = new Set(recent);
  const chosen = [];
  const picked = new Map(modes.map((m) => [m, []]));
  const blocked = new Set(); // ข้อที่เลือกแล้ว + ข้อสำรองที่จองไว้
  const bucketCount = new Map();
  const pools = new Map(modes.map((m) => [m, shuffle(bank.questions.filter((q) => q.mode === m), rng)]));
  const slack = (m) => pools.get(m).length - bank.match.questionsByMode[m];

  // เลือกโหมดที่คลังเหลือน้อยที่สุดก่อน เพื่อให้เลี่ยงคู่ที่เฉลยกันได้ครบทุกโหมด แล้วค่อยเรียงผลตามลำดับโหมดจริง
  for (const m of [...modes].sort((a, b) => slack(a) - slack(b))) {
    const pool = pools.get(m);
    const quota = Math.min(bank.match.questionsByMode[m], pool.length);
    for (let n = 0; n < quota; n++) {
      const usable = pool.filter((q) => {
        if (blocked.has(q.id)) return false;
        if (isPhoto(q)) {
          const fb = byId.get(q.visual.fallbackQuestionId);
          if (!fb || !isScoreboard(fb) || blocked.has(fb.id)) return false;
        }
        return true;
      });
      if (!usable.length) break;
      const clean = usable.filter((q) => !chosen.some((id) => conflicts.get(q.id).has(id)));
      const candidates = clean.length ? clean : usable;
      let best = null;
      let bestScore = Infinity;
      candidates.forEach((q, order) => {
        const score = (recentSet.has(q.id) ? 1e6 : 0) + (bucketCount.get(eraBucket(q)) || 0) * 1e3 + order;
        if (score < bestScore) { best = q; bestScore = score; }
      });
      chosen.push(best.id);
      picked.get(m).push(best.id);
      blocked.add(best.id);
      if (isPhoto(best)) blocked.add(best.visual.fallbackQuestionId);
      bucketCount.set(eraBucket(best), (bucketCount.get(eraBucket(best)) || 0) + 1);
    }
  }
  return modes.flatMap((m) => picked.get(m));
}

export function createSession(bank, opts, now, rng = Math.random) {
  const type = opts.type === 'practice' ? 'practice' : 'main';
  const mode = type === 'practice' && MODES.includes(opts.mode) ? opts.mode : null;
  if (type === 'practice' && !mode) throw new Error('practice mode required');
  const timing = type === 'practice' && TIMINGS.includes(opts.timing) ? opts.timing : 'standard';
  const recent = Array.isArray(opts.recent) ? opts.recent.filter((x) => typeof x === 'string').slice(0, 200) : [];
  const ids = pickQuestions(bank, { type, mode, rng, recent });
  const s = {
    v: 1,
    id: String(opts.id),
    source: opts.source === 'server' ? 'server' : 'local',
    type,
    practiceMode: mode,
    timing,
    nickname: cleanNickname(opts.nickname),
    storeGiven: opts.storeGiven !== false,
    createdAt: now,
    finishedAt: null,
    slots: ids.map((qid) => ({ qid, plannedQid: qid, usedFallback: false })),
    index: 0,
    phase: 'locked',
    startedAt: null,
    deadline: null,
    hints: 0,
    extends: 0,
    bonus: false,
    bonusUsed: 0,
    results: [],
  };
  s.index = -1;
  advance(bank, s, now);
  return s;
}

function limitMs(bank, s, q) {
  if (s.timing === 'untimed') return null;
  return bank.match.secondsByMode[q.mode] * 1000 * (s.timing === 'extended' ? 2 : 1);
}

function activate(bank, s, now) {
  const q = getQ(bank, s.slots[s.index].qid);
  const limit = limitMs(bank, s, q);
  s.phase = 'active';
  s.startedAt = now;
  s.hints = 0;
  s.extends = 0;
  s.bonus = false;
  s.deadline = limit === null ? null : now + limit;
}

function advance(bank, s, now) {
  s.index += 1;
  if (s.index >= s.slots.length) {
    s.phase = 'done';
    s.finishedAt = now;
    s.deadline = null;
    return;
  }
  const q = getQ(bank, s.slots[s.index].qid);
  if (isPhoto(q)) {
    // รูปถ่ายต้องพร้อมก่อนเริ่มเวลา: รอให้ไคลเอนต์ยืนยันผ่าน begin()
    s.phase = 'prepare';
    s.startedAt = null;
    s.deadline = null;
    s.hints = 0;
    s.extends = 0;
    s.bonus = false;
  } else {
    activate(bank, s, now);
  }
}

function lock(bank, s, outcome, now, given) {
  const slot = s.slots[s.index];
  const q = getQ(bank, slot.qid);
  const limit = limitMs(bank, s, q);
  let ms = Math.max(0, now - s.startedAt);
  if (limit !== null) ms = Math.min(ms, limit + (s.extends || 0) * EXTEND_MS);
  const r = { qid: slot.qid, mode: q.mode, outcome, hints: s.hints, ms };
  if (s.extends) r.extends = s.extends;
  if (s.bonus) r.bonus = true;
  if (s.storeGiven && typeof given === 'string') r.given = given.slice(0, 80);
  s.results.push(r);
  s.phase = 'locked';
  s.deadline = null;
}

/** บันทึกหมดเวลาเมื่อเลยเส้นตาย (เกิดได้ครั้งเดียวเพราะตรวจ phase) */
export function tick(bank, s, now) {
  if (s.phase === 'active' && s.deadline !== null && now >= s.deadline) {
    lock(bank, s, 'timeout', s.deadline);
    return true;
  }
  return false;
}

/** เริ่มเวลาของข้อรูปถ่ายหลังไคลเอนต์โหลดรูปเสร็จ ถ้ารูปไม่พร้อมให้สลับข้อสำรองก่อนเริ่มเวลา */
export function begin(bank, s, now, { assetOk = true } = {}) {
  if (s.phase !== 'prepare') return { ok: false, reason: 'phase' };
  const slot = s.slots[s.index];
  if (!assetOk) {
    slot.qid = getQ(bank, slot.qid).visual.fallbackQuestionId;
    slot.usedFallback = true;
  }
  activate(bank, s, now);
  return { ok: true };
}

/** เพิ่มเวลา 60 วินาทีให้ข้อที่กำลังเล่น: สูงสุด 5 ครั้งต่อข้อ ต้องกดก่อนหมดเวลาและก่อนล็อกคำตอบ */
export function extendTime(bank, s, now) {
  tick(bank, s, now);
  if (s.phase !== 'active' || s.deadline === null) return { ok: false, reason: 'phase' };
  if ((s.extends || 0) >= EXTEND_MAX) return { ok: false, reason: 'max' };
  s.extends = (s.extends || 0) + 1;
  s.deadline += EXTEND_MS;
  return { ok: true };
}

/** คำใบ้พิเศษสร้างจากเฉลย: บอกตัวอักษรแรกของแต่ละคำและจำนวนตัวอักษร (ไม่บอกชื่อเต็ม) */
export function bonusHintText(answer) {
  const text = String(answer).trim();
  if (/^\d+$/.test(text)) return `เป็นตัวเลข ${text.length} หลัก ขึ้นต้นด้วย ${text[0]}`;
  const words = text.split(/\s+/);
  const letters = (w) => [...w.replace(/[^\p{L}\p{N}]/gu, '')];
  const masked = words.map((w) => { const l = letters(w); return l.length ? l[0] + '·'.repeat(l.length - 1) : w; }).join(' ');
  return `${masked} (${words.length} คำ: ${words.map((w) => letters(w).length).join(' + ')} ตัวอักษร)`;
}

/** เปิดคำใบ้พิเศษ: ต้องเปิดคำใบ้ปกติครบ 3 ก่อน ใช้ได้ข้อละครั้ง รวม 5 ครั้งต่อแมตช์ */
export function openBonusHint(bank, s, now) {
  tick(bank, s, now);
  if (s.phase !== 'active') return { ok: false, reason: 'phase' };
  if (s.hints < 3) return { ok: false, reason: 'hints-first' };
  if (s.bonus) return { ok: false, reason: 'already' };
  if ((s.bonusUsed || 0) >= BONUS_MAX) return { ok: false, reason: 'max' };
  s.bonus = true;
  s.bonusUsed = (s.bonusUsed || 0) + 1;
  return { ok: true };
}

export function openHint(bank, s, now) {
  tick(bank, s, now);
  if (s.phase !== 'active') return { ok: false, reason: 'phase' };
  if (s.hints >= 3) return { ok: false, reason: 'max' };
  s.hints += 1;
  return { ok: true };
}

export function submit(bank, s, text, now) {
  tick(bank, s, now); // คำตอบที่มาถึงเส้นตายหรือหลังเส้นตายถือว่าหมดเวลา
  if (s.phase !== 'active') return { ok: false, reason: 'phase' };
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, reason: 'empty' };
  const q = getQ(bank, s.slots[s.index].qid);
  lock(bank, s, isCorrect(q, text, bank) ? 'correct' : 'wrong', now, text.trim());
  return { ok: true };
}

export function skip(bank, s, now) {
  tick(bank, s, now);
  if (s.phase !== 'active') return { ok: false, reason: 'phase' };
  lock(bank, s, 'skip', now);
  return { ok: true };
}

export function next(bank, s, now) {
  tick(bank, s, now);
  if (s.phase !== 'locked') return { ok: false, reason: 'phase' };
  advance(bank, s, now);
  return { ok: true };
}

const sourcesOf = (bank, q) => q.sourceIds.map((id) => bank.sources[id]).filter(Boolean)
  .map(({ publisher, title, url }) => ({ publisher, title, url }));

function publicVisual(q, revealed) {
  const v = q.visual;
  if (!v) return null;
  if (v.kind === 'scoreboard') {
    const { kind, competition, year, left, score, right, caption, altTh } = v;
    return { kind, competition, year, left, score, right, caption, altTh };
  }
  // รูปถ่าย: ไม่ส่ง sourceUrl/rights ก่อนเฉลย เพราะอาจบอกใบ้ตัวบุคคล
  const out = { kind: v.kind, assetPath: v.assetPath, altTh: v.altTh, cropAllowed: v.cropAllowed };
  if (revealed) Object.assign(out, { credit: v.credit, rights: v.rights, sourceUrl: v.sourceUrl });
  return out;
}

/** มุมมองที่ผู้เล่นควรเห็นในสถานะปัจจุบันเท่านั้น (ไม่มีเฉลยหรือใบ้ที่ยังไม่เปิด) */
export function view(bank, s, now) {
  tick(bank, s, now);
  const total = s.slots.length;
  const correct = s.results.filter((r) => r.outcome === 'correct').length;
  const base = {
    id: s.id, source: s.source, type: s.type, practiceMode: s.practiceMode, timing: s.timing,
    nickname: s.nickname, phase: s.phase, index: Math.min(s.index, total - 1), total, correct,
    outcomes: s.results.map((r) => r.outcome),
    bonusUsed: s.bonusUsed || 0, bonusLeft: BONUS_MAX - (s.bonusUsed || 0),
    modePlan: s.slots.map((slot) => getQ(bank, slot.qid).mode),
  };
  if (s.phase === 'done') return { ...base, summary: summarize(bank, s) };
  const q = getQ(bank, s.slots[s.index].qid);
  const limit = limitMs(bank, s, q);
  const question = { mode: q.mode, era: q.era, difficulty: q.difficulty, limitMs: limit === null ? null : limit + (s.extends || 0) * EXTEND_MS };
  if (s.phase === 'prepare') {
    return { ...base, question: { ...question, visual: publicVisual(q, false) } };
  }
  Object.assign(question, {
    prompt: q.prompt,
    visual: publicVisual(q, s.phase === 'locked'),
    hints: q.hints.slice(0, s.hints),
    bonusHint: s.bonus ? bonusHintText(q.answer) : null,
    hintsTotal: q.hints.length,
  });
  if (s.phase === 'active') {
    return {
      ...base, question, remainingMs: s.deadline === null ? null : Math.max(0, s.deadline - now),
      extendsUsed: s.extends || 0, extendsLeft: EXTEND_MAX - (s.extends || 0),
      canExtend: s.deadline !== null && (s.extends || 0) < EXTEND_MAX,
      canBonus: s.hints >= 3 && !s.bonus && (s.bonusUsed || 0) < BONUS_MAX,
    };
  }
  const r = s.results[s.results.length - 1];
  return {
    ...base,
    question,
    locked: {
      outcome: r.outcome, ms: r.ms, hints: r.hints, given: r.given ?? null,
      answer: q.answer, explanation: q.explanation, sources: sourcesOf(bank, q),
      isLast: s.index === total - 1,
    },
  };
}

export function summarize(bank, s) {
  const total = s.slots.length; // ตัวหารคือจำนวนข้อที่กำหนดทั้งรอบ รวมข้ามและหมดเวลา
  const correct = s.results.filter((r) => r.outcome === 'correct').length;
  const byMode = {};
  for (const slot of s.slots) {
    const m = getQ(bank, slot.qid).mode;
    byMode[m] ??= { correct: 0, total: 0, hints: 0, ms: 0 };
    byMode[m].total += 1;
  }
  for (const r of s.results) {
    byMode[r.mode].hints += r.hints;
    byMode[r.mode].ms += r.ms;
    if (r.outcome === 'correct') byMode[r.mode].correct += 1;
  }
  const passPercent = bank.match.passPercent;
  return {
    id: s.id, source: s.source, type: s.type, practiceMode: s.practiceMode, timing: s.timing,
    nickname: s.nickname, startedAt: s.createdAt, finishedAt: s.finishedAt,
    correct, total, passPercent,
    passed: passes(correct, total, passPercent),
    needed: neededToPass(total, passPercent),
    percent: percentText(correct, total),
    hints: s.results.reduce((n, r) => n + r.hints, 0),
    extendsUsed: s.results.reduce((n, r) => n + (r.extends || 0), 0),
    bonusUsed: s.bonusUsed || 0,
    timeMs: s.results.reduce((n, r) => n + r.ms, 0),
    byMode,
    items: s.results.map((r, i) => {
      const q = getQ(bank, r.qid);
      return {
        no: i + 1, qid: r.qid, mode: r.mode, era: q.era, prompt: q.prompt, outcome: r.outcome,
        hints: r.hints, ms: r.ms, given: r.given ?? null, answer: q.answer, explanation: q.explanation,
        usedFallback: s.slots[i].usedFallback, plannedQid: s.slots[i].plannedQid,
        sources: sourcesOf(bank, q),
      };
    }),
  };
}

/** ข้อมูลที่จะส่งให้ผู้จัดเกม: ไม่มีคำตอบที่พิมพ์ อีเมล ไอพี หรือข้อมูลเครื่อง */
export function reportPayload(summary) {
  const out = {
    finishedAt: new Date(summary.finishedAt).toISOString(),
    correct: summary.correct, total: summary.total, percent: summary.percent,
    passed: summary.passed, hints: summary.hints, extends: summary.extendsUsed ?? 0,
    byMode: Object.fromEntries(Object.entries(summary.byMode).map(([m, v]) => [m, { correct: v.correct, total: v.total }])),
  };
  if (summary.nickname) out.nickname = summary.nickname;
  return out;
}
