// ตรวจคลังคำถามกับ schema และกฎเพิ่มเติม ใช้ได้ทั้งจากคำสั่ง `npm run validate` และจากชุดทดสอบ
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { normalizeAnswer, answerKeys, findConflicts, MODES } from '../docs/js/core.js';

const root = new URL('../', import.meta.url);
export const loadJson = (rel) => JSON.parse(readFileSync(new URL(rel, root), 'utf8'));

export function validateBank(bank, schema) {
  const errors = [];
  const warnings = [];
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const check = ajv.compile(schema);
  if (!check(bank)) for (const e of check.errors) errors.push(`schema ${e.instancePath} ${e.message}`);

  const qs = Array.isArray(bank.questions) ? bank.questions : [];
  const byId = new Map();
  for (const q of qs) {
    if (byId.has(q.id)) errors.push(`ID ซ้ำ: ${q.id}`);
    byId.set(q.id, q);
  }
  const usedSources = new Set();
  for (const q of qs) {
    for (const sid of q.sourceIds || []) {
      usedSources.add(sid);
      if (!bank.sources?.[sid]) errors.push(`${q.id}: ไม่พบแหล่งอ้างอิง ${sid}`);
    }
    if ((q.hints || []).length !== 3) errors.push(`${q.id}: คำใบ้ต้องมี 3 ข้อ`);
    const keys = [q.answer, ...(q.aliases || [])].map(normalizeAnswer);
    if (new Set(keys).size !== keys.length) warnings.push(`${q.id}: ชื่อสะกดทางเลือกซ้ำกันหลังปรับรูป`);
    const v = q.visual;
    if (v?.kind === 'licensed_photo') {
      const fb = byId.get(v.fallbackQuestionId);
      if (!fb) errors.push(`${q.id}: ไม่พบข้อสำรอง ${v.fallbackQuestionId}`);
      else if (fb.visual?.kind !== 'scoreboard') errors.push(`${q.id}: ข้อสำรอง ${fb.id} ต้องเป็นข้อสกอร์บอร์ด`);
      for (const f of ['assetPath', 'altTh']) {
        if ([...answerKeys(q)].some((k) => k.length >= 4 && normalizeAnswer(v[f]).includes(k))) {
          errors.push(`${q.id}: ${f} เปิดเผยคำตอบ`);
        }
      }
    }
    if (v?.kind === 'scoreboard') {
      const pre = normalizeAnswer([v.left, v.right, v.caption, v.altTh].join(' | '));
      if ([...answerKeys(q)].some((k) => k.length >= 4 && pre.includes(k))) errors.push(`${q.id}: ภาพสกอร์บอร์ดเปิดเผยคำตอบ`);
    }
  }
  for (const sid of Object.keys(bank.sources || {})) if (!usedSources.has(sid)) warnings.push(`แหล่ง ${sid} ไม่ถูกอ้างถึง`);

  const counts = Object.fromEntries(MODES.map((m) => [m, qs.filter((q) => q.mode === m).length]));
  const scoreboards = qs.filter((q) => q.visual?.kind === 'scoreboard').length;
  for (const m of MODES) {
    const need = bank.match?.questionsByMode?.[m] ?? 0;
    if (counts[m] < need) errors.push(`โหมด ${m}: มี ${counts[m]} ข้อ น้อยกว่าโควตา ${need}`);
  }
  if (scoreboards < (bank.match?.questionsByMode?.image ?? 0)) errors.push('ข้อสกอร์บอร์ดไม่พอสำหรับรอบภาพเมื่อรูปถ่ายไม่พร้อม');

  // คำตอบซ้ำ: ข้อที่รับคำตอบเดียวกัน (ไม่ผิด แต่รายงานไว้)
  const seen = new Map();
  for (const q of qs) for (const k of answerKeys(q)) seen.set(k, [...(seen.get(k) || []), q.id]);
  const duplicateAnswers = [...seen].filter(([, ids]) => ids.length > 1).map(([k, ids]) => `${k}: ${ids.join(', ')}`);

  const conflicts = findConflicts(qs);
  const pairs = new Set();
  for (const [a, set] of conflicts) for (const b of set) pairs.add([a, b].sort().join('~'));

  return {
    ok: errors.length === 0, errors, warnings, counts,
    questions: qs.length, hints: qs.reduce((n, q) => n + (q.hints || []).length, 0),
    sources: Object.keys(bank.sources || {}).length,
    duplicateAnswers, conflictPairs: [...pairs].sort(),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = validateBank(loadJson('data/question-bank.th.json'), loadJson('data/question-bank.schema.json'));
  console.log(`คำถาม ${r.questions} ข้อ · คำใบ้ ${r.hints} ขั้น · แหล่งอ้างอิง ${r.sources} รายการ`);
  console.log('จำนวนต่อโหมด:', r.counts);
  console.log(`คำตอบซ้ำข้ามข้อ: ${r.duplicateAnswers.length ? r.duplicateAnswers.join(' | ') : 'ไม่มี'}`);
  console.log(`คู่ที่เฉลยกัน (ตัวสุ่มจะเลี่ยงไม่ให้อยู่แมตช์เดียวกัน): ${r.conflictPairs.length ? r.conflictPairs.join(' ') : 'ไม่มี'}`);
  for (const w of r.warnings) console.log('คำเตือน:', w);
  for (const e of r.errors) console.error('ผิดพลาด:', e);
  console.log(r.ok ? 'ผ่านการตรวจ' : 'ไม่ผ่านการตรวจ');
  process.exit(r.ok ? 0 : 1);
}
