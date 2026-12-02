// รวมคำถามที่ตรวจแล้วจากไฟล์แต่ละยุค + ข้อเดิมที่อยู่ในช่วง 2003–ปัจจุบัน เป็นคลังใหม่
// ใช้: node scripts/merge-eras.mjs <era1.json> <era2.json> ... [--write]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { normalizeAnswer } from '../docs/js/core.js';

const args = process.argv.slice(2);
const write = args.includes('--write');
const drop = new Set(args.filter((a) => a.startsWith('--drop=')).flatMap((a) => a.slice(7).split(',')));
const files = args.filter((a) => !a.startsWith('--') && existsSync(a));
const bankPath = new URL('../data/question-bank.th.json', import.meta.url);
const bank = JSON.parse(readFileSync(bankPath, 'utf8'));

// ข้อเดิมที่อยู่ในช่วงที่กำหนดและตรวจกับแหล่งทางการไว้แล้ว
const KEEP = ['M09', 'M10', 'I05', 'I06', 'I10', 'B04', 'B05', 'B06', 'B07', 'B08'];
const questions = bank.questions.filter((q) => KEEP.includes(q.id));
const sources = {};
for (const q of questions) for (const id of q.sourceIds) sources[id] = bank.sources[id];

for (const f of files) {
  const era = JSON.parse(readFileSync(f, 'utf8'));
  for (const [id, src] of Object.entries(era.sources || {})) {
    if (sources[id] && sources[id].url !== src.url) throw new Error(`source id ชนกัน: ${id}`);
    sources[id] = { publisher: src.publisher, title: src.title, url: src.url };
  }
  for (const q of era.questions || []) {
    const id = String(q.id).toUpperCase();
    if (!drop.has(id)) questions.push({ ...q, id });
  }
}

// ตรวจเฉลยซ้ำข้ามยุค
const owner = new Map();
const clashes = [];
for (const q of questions) {
  const k = normalizeAnswer(q.answer);
  if (owner.has(k)) clashes.push(`${k}: ${owner.get(k)} กับ ${q.id}`);
  else owner.set(k, q.id);
}
const used = new Set(questions.flatMap((q) => q.sourceIds));
for (const id of Object.keys(sources)) if (!used.has(id)) delete sources[id];

const counts = {};
for (const q of questions) counts[q.mode] = (counts[q.mode] || 0) + 1;
console.log(`รวม ${questions.length} ข้อ`, counts, `แหล่ง ${Object.keys(sources).length}`);
if (clashes.length) console.log('เฉลยซ้ำ:', clashes.join(' | '));

if (write) {
  if (clashes.length) { console.error('ยังมีเฉลยซ้ำ ไม่เขียนไฟล์'); process.exit(1); }
  const order = { player: 0, match: 1, image: 2, blitz: 3 };
  questions.sort((a, b) => order[a.mode] - order[b.mode] || a.id.localeCompare(b.id));
  const out = { ...bank, checkedOn: new Date().toISOString().slice(0, 10), sources, questions };
  writeFileSync(bankPath, `${JSON.stringify(out, null, 2)}\n`);
  console.log('เขียน data/question-bank.th.json แล้ว');
}
