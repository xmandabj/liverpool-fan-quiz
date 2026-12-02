// คัดลอกคลังคำถามจาก data/ ไปยัง docs/data/ สำหรับโหมดในเครื่อง (เว็บสถิต เช่น GitHub Pages)
// โหมดเซิร์ฟเวอร์ไม่เสิร์ฟ docs/data/ และอ่านคลังจาก data/ โดยตรง
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const p = (rel) => fileURLToPath(new URL(`../${rel}`, import.meta.url));
mkdirSync(p('docs/data'), { recursive: true });
copyFileSync(p('data/question-bank.th.json'), p('docs/data/question-bank.th.json'));
console.log('คัดลอกคลังไปยัง docs/data/question-bank.th.json แล้ว');
