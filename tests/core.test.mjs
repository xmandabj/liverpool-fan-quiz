import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../docs/js/core.js';
import { validateBank, loadJson } from '../scripts/validate-bank.mjs';

const bank = loadJson('data/question-bank.th.json');
const schema = loadJson('data/question-bank.schema.json');
const q = (id) => bank.questions.find((x) => x.id === id);
const T0 = 1_800_000_000_000;
const newSession = (opts = {}, seed = 7) => core.createSession(bank, { id: 'test', type: 'main', ...opts }, T0, core.mulberry32(seed));
const current = (s) => q(s.slots[s.index].qid);

/** เล่นจนจบโดยให้ถูกตามจำนวนที่กำหนด */
function playOut(s, correctCount) {
  let t = T0;
  let n = 0;
  while (s.phase !== 'done') {
    t += 1000;
    core.submit(bank, s, n < correctCount ? current(s).answer : 'ไม่รู้', t);
    n += 1;
    core.next(bank, s, t);
  }
  return core.summarize(bank, s);
}

test('คลัง: ผ่าน schema และกฎเพิ่มเติม ครบตามกติกาใหม่', () => {
  const r = validateBank(bank, schema);
  assert.deepEqual(r.errors, []);
  assert.ok(r.questions >= 48, `มี ${r.questions} ข้อ`);
  assert.equal(r.hints, r.questions * 3);
  for (const [m, need] of Object.entries(bank.match.questionsByMode)) assert.ok(r.counts[m] >= need, m);
  assert.deepEqual(r.duplicateAnswers, []);
  // เฉพาะเหตุการณ์ตั้งแต่ปี 2003 และกระจายครบ 4 ยุค
  const perEra = [0, 0, 0, 0];
  for (const x of bank.questions) {
    const years = (x.era.match(/\d{4}/g) || []).map(Number);
    assert.ok(Math.max(...years) >= 2003, `${x.id} ${x.era}`);
    perEra[core.eraBucket(x)] += 1;
  }
  assert.ok(perEra.every((n) => n >= 10), `ต่อยุค ${perEra}`);
  // แหล่งอ้างอิงเป็นของทางการเท่านั้น
  for (const src of Object.values(bank.sources)) assert.match(src.url, /^https:\/\/(www\.)?(liverpoolfc\.com|uefa\.com|premierleague\.com|thefa\.com)\//);
});

test('คลัง: ตัวตรวจจับ ID ซ้ำ แหล่งหาย และข้อสำรองผิด', () => {
  const bad = structuredClone(bank);
  bad.questions[1].id = bad.questions[0].id;
  bad.questions[2].sourceIds = ['no-such-source'];
  bad.questions.push({ ...structuredClone(q('I11')), id: 'I90', visual: { kind: 'licensed_photo', assetPath: 'assets/quiz/a.webp', altTh: 'ภาพ', credit: 'c', rights: 'r', sourceUrl: 'https://example.com/a', cropAllowed: true, fallbackQuestionId: 'P11' } });
  const r = validateBank(bad, schema);
  assert.ok(r.errors.some((e) => e.includes('ID ซ้ำ')));
  assert.ok(r.errors.some((e) => e.includes('no-such-source')));
  assert.ok(r.errors.some((e) => e.includes('ต้องเป็นข้อสกอร์บอร์ด')));
});

test('ตรวจคำตอบ: ไทย อังกฤษ ตัวพิมพ์ ช่องว่าง เครื่องหมายละติน', () => {
  assert.ok(core.isCorrect(q('I05'), 'Vladimír Šmicer'));
  assert.ok(core.isCorrect(q('I05'), 'vladimir smicer'));
  assert.ok(core.isCorrect(q('I05'), '  SMICER  '));
  assert.ok(core.isCorrect(q('I05'), 'วลาดิเมียร์ ชมิเซอร์'));
  assert.ok(core.isCorrect(q('M31'), 'Martin Skrtel'));
  assert.ok(core.isCorrect(q('M31'), 'martin   škrtel'));
  assert.ok(core.isCorrect(q('I14'), 'Besiktas'));
  assert.ok(core.isCorrect(q('P71'), 'darwin nunez'));
  assert.ok(core.isCorrect(q('P54'), 'Trent Alexander Arnold')); // ขีดกลางเป็นวรรค
  assert.ok(core.isCorrect(q('B05'), 'Adrian'));
  assert.ok(core.isCorrect(q('P34'), 'จอร์แดน  เฮนเดอร์สัน'));
  assert.ok(core.isCorrect(q('B08'), 'virgil van-dijk'));
  assert.ok(core.isCorrect(q('B51'), '99'));
});

test('ตรวจคำตอบ: คงสระและวรรณยุกต์ไทย ไม่รับค่าว่างหรือคำตอบใกล้เคียง', () => {
  assert.equal(core.normalizeAnswer('โรม่า'), 'โรม่า');
  assert.notEqual(core.normalizeAnswer('เคาท์'), core.normalizeAnswer('เคาท'));
  assert.ok(!core.isCorrect(q('M09'), ''));
  assert.ok(!core.isCorrect(q('M09'), '   '));
  assert.ok(!core.isCorrect(q('M09'), 'Du', bank));
  assert.ok(!core.isCorrect(q('M09'), 'Kuyt', bank));
  assert.ok(!core.isCorrect(q('B51'), '98', bank)); // ตัวเลขต้องตรง
});

test('ตรวจคำตอบแบบค้นหา: พิมพ์ไม่ครบหรือสะกดผิดเล็กน้อยก็นับ ถ้าชี้คนเดียวกันในคลัง', () => {
  const ok = (id, t) => assert.ok(core.isCorrect(q(id), t, bank), `${id} ควรรับ "${t}"`);
  const no = (id, t) => assert.ok(!core.isCorrect(q(id), t, bank), `${id} ไม่ควรรับ "${t}"`);
  ok('P31', 'Suares');            // สะกดผิด
  ok('P33', 'Coutinyo');
  ok('P74', 'Szobo');             // พิมพ์ไม่ครบ
  ok('B06', 'Firmno');
  ok('B06', 'Roberto');           // ชื่อต้นอย่างเดียว มีคนเดียวในคลัง
  no('P52', 'Roberto');           // ไม่ใช่ Robertson
  ok('M09', 'Dude');
  ok('M09', 'Jerzy Dudke');       // สลับตัวอักษร
  ok('P14', 'Fernando Torez');
  ok('B08', 'vandijk');           // ลืมเว้นวรรค
  ok('I51', 'Manchester');
  ok('I12', 'CSKA Moskow');
  ok('P35', 'คาราเกอร์');          // ไทยสะกดใกล้เคียง
  ok('M09', 'ดูเดค');
  no('P31', 'Luis');              // Luis Suárez / Luis García / Luis Díaz
  no('I73', 'United');            // Newcastle / West Ham
  no('B13', 'Madrid');            // Atlético / Real
  no('B14', 'Milan');             // Milan Baroš / AC Milan
  no('M09', 'Salah');             // คำตอบของอีกข้อ
  no('P11', 'Xa');                // สั้นเกินไป
  ok('P11', 'Xabi');
});

test('ตรวจคำตอบ: ชื่อพ้องหรือคนละคนที่นามสกุลคล้ายกัน', () => {
  assert.ok(core.isCorrect(q('M73'), 'Alexis Mac Allister', bank));
  assert.ok(!core.isCorrect(q('M73'), 'Kevin Mac Allister', bank)); // คนละคน
  assert.ok(!core.isCorrect(q('B11'), 'Rafael Nadal', bank));
  const gary = { answer: 'Gary McAllister', aliases: ['แกรี แม็คอัลลิสเตอร์'] };
  const alexis = { id: 'X02', answer: 'Alexis Mac Allister', aliases: ['อเล็กซิส แม็ค อัลลิสเตอร์'] };
  const both = { questions: [{ id: 'X01', ...gary }, alexis] };
  assert.ok(core.isCorrect(gary, 'gary mcallister'));
  assert.ok(!core.isCorrect(gary, 'Alexis Mac Allister'));
  assert.ok(core.isCorrect(both.questions[0], 'McAlister', both));
  assert.ok(!core.isCorrect(both.questions[0], 'Mac Allister', both));
  assert.ok(core.isCorrect(alexis, 'Alexis', both));
});

test('เกณฑ์ผ่าน 70%: 21/30 ผ่าน 20/30 แพ้ และไม่ใช้เปอร์เซ็นต์ปัดเศษ', () => {
  assert.equal(bank.match.passPercent, 70);
  assert.equal(core.passes(21, 30, 70), true);
  assert.equal(core.passes(20, 30, 70), false);
  assert.equal(core.passes(0, 0, 70), false);
  assert.equal(core.passes(5, 7, 70), true);   // 71.4%
  assert.equal(core.passes(4, 6, 70), false);  // 66.7%
  // 139/200 = 69.5% ปัดเป็น 70 ได้ แต่ค่าจริงต่ำกว่า 70 ต้องแพ้ และข้อความต้องไม่ขึ้น 70
  assert.equal(Math.round((139 / 200) * 100), 70);
  assert.equal(core.passes(139, 200, 70), false);
  assert.equal(core.percentText(139, 200), '69.50');
  assert.equal(core.percentText(699999, 1000000), '69.99'); // ตัดทศนิยม ไม่ปัดขึ้นเป็น 70.00
  assert.equal(core.percentText(20, 30), '66.66');
  assert.equal(core.neededToPass(30, 70), 21);
  assert.equal(core.neededToPass(7, 70), 5);
});

test('สุ่มแมตช์หลัก: 30 ข้อ ไม่ซ้ำ ตามโควตาและลำดับ ไม่มีคู่ที่เฉลยกัน', () => {
  const { conflicts } = core.indexBank(bank);
  for (let seed = 1; seed <= 300; seed++) {
    const ids = core.pickQuestions(bank, { type: 'main', rng: core.mulberry32(seed) });
    assert.equal(ids.length, 30);
    assert.equal(new Set(ids).size, 30);
    assert.deepEqual(ids.map((id) => q(id).mode), [...Array(10).fill('player'), ...Array(7).fill('match'), ...Array(7).fill('image'), ...Array(6).fill('blitz')]);
    for (const a of ids) for (const b of ids) assert.ok(!conflicts.get(a).has(b), `seed ${seed}: ${a} กับ ${b} เฉลยกัน`);
  }
});

test('สุ่ม: กระจายครบ 4 ยุค และสลับคลังเมื่อเล่นซ้ำ', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const ids = core.pickQuestions(bank, { type: 'main', rng: core.mulberry32(seed) });
    const perEra = [0, 0, 0, 0];
    ids.forEach((id) => { perEra[core.eraBucket(q(id))] += 1; });
    assert.ok(perEra.every((n) => n >= 4), `seed ${seed}: ${perEra}`);
  }
  const first = core.pickQuestions(bank, { type: 'main', rng: core.mulberry32(1) });
  const second = core.pickQuestions(bank, { type: 'main', rng: core.mulberry32(2), recent: first });
  const overlap = second.filter((id) => first.includes(id)).length;
  assert.ok(overlap <= 8, `ซ้ำกับรอบก่อน ${overlap} ข้อ`);
});

test('คำใบ้: เปิดทีละขั้น ไม่รั่วล่วงหน้า กดครั้งที่สี่ไม่มีผล ไม่รีเซ็ตเวลา ไม่หักคะแนน', () => {
  const s = newSession();
  const cur = current(s);
  let v = core.view(bank, s, T0);
  assert.deepEqual(v.question.hints, []);
  assert.ok(!JSON.stringify(v).includes(cur.hints[0]));
  assert.ok(!JSON.stringify(v).includes(cur.answer));
  const deadline = s.deadline;
  assert.equal(core.openHint(bank, s, T0 + 1000).ok, true);
  v = core.view(bank, s, T0 + 1000);
  assert.deepEqual(v.question.hints, [cur.hints[0]]);
  assert.ok(!JSON.stringify(v).includes(cur.hints[1]));
  core.openHint(bank, s, T0 + 2000);
  core.openHint(bank, s, T0 + 3000);
  assert.deepEqual(core.openHint(bank, s, T0 + 4000), { ok: false, reason: 'max' });
  assert.equal(s.hints, 3);
  assert.equal(s.deadline, deadline);
  core.submit(bank, s, cur.answer, T0 + 5000);
  assert.equal(s.results[0].outcome, 'correct');
  assert.equal(s.results[0].hints, 3);
  assert.equal(core.openHint(bank, s, T0 + 6000).ok, false); // ปิดหลังล็อกคำตอบ
});

test('ตอบได้ครั้งเดียว: ส่งรัว ช่องว่างล้วน และข้าม', () => {
  const s = newSession();
  const cur = current(s);
  assert.deepEqual(core.submit(bank, s, '   ', T0 + 500), { ok: false, reason: 'empty' });
  assert.equal(s.phase, 'active');
  assert.equal(core.submit(bank, s, 'ผิดแน่นอน', T0 + 1000).ok, true);
  assert.equal(core.submit(bank, s, cur.answer, T0 + 1001).ok, false);
  assert.equal(core.skip(bank, s, T0 + 1002).ok, false);
  assert.equal(s.results.length, 1);
  assert.equal(s.results[0].outcome, 'wrong');
  const v = core.view(bank, s, T0 + 1100);
  assert.equal(v.locked.answer, cur.answer);
  assert.ok(v.locked.sources.length >= 1 && v.locked.sources.every((x) => x.url.startsWith('https://')));
  core.next(bank, s, T0 + 2000);
  assert.equal(s.deadline, T0 + 2000 + 90000); // ข้อต่อไปเริ่มเวลาใหม่
  core.skip(bank, s, T0 + 3000);
  assert.equal(s.results[1].outcome, 'skip');
});

test('เวลา: ถึงเส้นตายพอดีถือว่าหมดเวลา และบันทึกครั้งเดียว', () => {
  const s = newSession();
  const cur = current(s);
  assert.equal(s.deadline, T0 + 90000);
  assert.equal(core.submit(bank, s, cur.answer, T0 + 90000).ok, false);
  assert.equal(s.results[0].outcome, 'timeout');
  assert.equal(s.results[0].ms, 90000);
  core.tick(bank, s, T0 + 99000);
  core.view(bank, s, T0 + 99000);
  assert.equal(s.results.length, 1);
  // ก่อนเส้นตาย 1 ms ยังส่งได้
  const s2 = newSession();
  assert.equal(core.submit(bank, s2, current(s2).answer, T0 + 89999).ok, true);
  assert.equal(s2.results[0].outcome, 'correct');
});

test('กู้สถานะ: รีเฟรช/กลับจากแท็บอื่น เวลาเดินต่อจากเส้นตายเดิม', () => {
  const s = newSession();
  core.submit(bank, s, current(s).answer, T0 + 1000);
  core.next(bank, s, T0 + 2000);
  core.openHint(bank, s, T0 + 3000);
  const restored = JSON.parse(JSON.stringify(s)); // เหมือนอ่านกลับจาก localStorage
  let v = core.view(bank, restored, T0 + 12000);
  assert.equal(v.index, 1);
  assert.equal(v.question.hints.length, 1);
  assert.equal(v.remainingMs, 90000 - 10000);
  assert.deepEqual(v.outcomes, ['correct']);
  const late = JSON.parse(JSON.stringify(restored));
  v = core.view(bank, late, T0 + 500000); // กลับมาหลังเลยเส้นตาย
  assert.equal(v.phase, 'locked');
  assert.equal(v.locked.outcome, 'timeout');
  core.view(bank, late, T0 + 600000);
  assert.equal(late.results.length, 2);
});

test('เวลาตามโหมด และตัวเลือกเวลาในโหมดซ้อม', () => {
  for (const [mode, secs] of Object.entries(bank.match.secondsByMode)) {
    const s = newSession({ type: 'practice', mode });
    assert.equal(s.slots.length, bank.match.questionsByMode[mode]);
    assert.equal(s.deadline, T0 + secs * 1000);
    assert.equal(newSession({ type: 'practice', mode, timing: 'extended' }).deadline, T0 + secs * 2000);
    const un = newSession({ type: 'practice', mode, timing: 'untimed' });
    assert.equal(un.deadline, null);
    assert.equal(core.view(bank, un, T0 + 9e9).phase, 'active');
  }
  assert.equal(newSession({ type: 'main', timing: 'untimed' }).timing, 'standard'); // แมตช์หลักใช้เวลามาตรฐานเสมอ
  assert.throws(() => newSession({ type: 'practice', mode: 'nope' }));
});

test('สรุปผล: 21/30 ผ่าน 20/30 แพ้ นับข้ามและหมดเวลาเป็นตัวหาร', () => {
  const pass = playOut(newSession(), 21);
  assert.equal(pass.correct, 21);
  assert.equal(pass.total, 30);
  assert.equal(pass.passed, true);
  assert.equal(pass.percent, '70.00');
  assert.equal(pass.needed, 21);
  const fail = playOut(newSession(), 20);
  assert.equal(fail.passed, false);
  assert.equal(fail.items.filter((i) => i.outcome !== 'correct').length, 10);
  assert.deepEqual(Object.fromEntries(Object.entries(fail.byMode).map(([m, v]) => [m, v.total])), { player: 10, match: 7, image: 7, blitz: 6 });

  const s = newSession();
  let t = T0;
  while (s.phase !== 'done') { // 21 ถูก + ข้าม 1 + หมดเวลา 8
    t += 1000;
    if (s.index < 21) core.submit(bank, s, current(s).answer, t);
    else if (s.index === 21) core.skip(bank, s, t);
    else t = s.deadline + 5;
    core.next(bank, s, t);
  }
  const sum = core.summarize(bank, s);
  assert.equal(sum.total, 30);
  assert.equal(sum.correct, 21);
  assert.equal(sum.passed, true);
  assert.deepEqual(sum.items.slice(21).map((i) => i.outcome), ['skip', ...Array(8).fill('timeout')]);
});

test('รายงาน: ข้อมูลที่ส่งไม่มีคำตอบที่ผู้เล่นพิมพ์', () => {
  const s = newSession({ nickname: '  <b>เบน</b>\n ' });
  assert.equal(s.nickname, 'bเบน/b');
  const sum = playOut(s, 5);
  const p = core.reportPayload(sum);
  assert.deepEqual(Object.keys(p).sort(), ['byMode', 'correct', 'extends', 'finishedAt', 'hints', 'nickname', 'passed', 'percent', 'total']);
  assert.ok(!JSON.stringify(p).includes('ไม่รู้'));
});

// ----- รูปถ่ายที่มีสิทธิ์ใช้ + ข้อสำรอง -----
function bankWithPhoto() {
  const b = structuredClone(bank);
  b.questions.push({
    id: 'I99', mode: 'image', era: '2010', difficulty: 'hard', prompt: 'นักเตะในภาพคือใคร?',
    hints: ['ใบ้หนึ่ง', 'ใบ้สอง', 'ใบ้สาม'], answer: 'Test Player', aliases: ['ผู้เล่นทดสอบ'],
    explanation: 'คำอธิบายทดสอบ', sourceIds: [Object.keys(bank.sources)[0]],
    visual: { kind: 'licensed_photo', assetPath: 'assets/quiz/photo-99.webp', altTh: 'ภาพครอปนักเตะเสื้อแดง', credit: 'ช่างภาพทดสอบ', rights: 'ได้รับอนุญาต', sourceUrl: 'https://example.com/p', cropAllowed: true, fallbackQuestionId: 'I11' },
  });
  return b;
}

test('รูปถ่าย: schema ผ่าน จองข้อสำรอง ไม่สุ่มซ้ำ', () => {
  const b = bankWithPhoto();
  assert.deepEqual(validateBank(b, schema).errors, []);
  let withPhoto = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const ids = core.pickQuestions(b, { type: 'main', rng: core.mulberry32(seed) });
    assert.equal(ids.filter((id) => b.questions.find((x) => x.id === id).mode === 'image').length, 7);
    if (ids.includes('I99')) { withPhoto++; assert.ok(!ids.includes('I11'), 'ข้อสำรองต้องไม่ถูกสุ่มซ้ำ'); }
  }
  assert.ok(withPhoto > 0);
});

test('รูปถ่าย: รอรูปก่อนเริ่มเวลา รูปหายสลับข้อสำรองก่อนเริ่มเวลาและนับเป็นช่องเดียว', () => {
  const b = bankWithPhoto();
  const only = { ...b, questions: b.questions.filter((x) => x.mode !== 'image' || ['I99', 'I11'].includes(x.id)) };
  const s = core.createSession(only, { id: 'p', type: 'practice', mode: 'image', recent: ['I11'] }, T0, core.mulberry32(3));
  assert.equal(s.slots.length, 1); // I99 จอง I11 ไว้ จึงเหลือช่องเดียว
  assert.equal(s.phase, 'prepare');
  assert.equal(s.deadline, null);
  let v = core.view(only, s, T0 + 60000); // รอนานแค่ไหนเวลาก็ยังไม่เริ่ม
  assert.equal(v.phase, 'prepare');
  assert.ok(!('prompt' in v.question));
  assert.ok(!JSON.stringify(v).includes('example.com'));
  assert.equal(core.submit(only, s, 'x', T0 + 60000).ok, false);

  const missing = JSON.parse(JSON.stringify(s));
  core.begin(only, missing, T0 + 61000, { assetOk: false });
  v = core.view(only, missing, T0 + 61000);
  assert.equal(v.phase, 'active');
  assert.equal(v.question.visual.kind, 'scoreboard');
  assert.equal(v.remainingMs, 90000);
  assert.equal(core.begin(only, missing, T0 + 62000, { assetOk: true }).ok, false); // สลับได้ก่อนเริ่มเวลาเท่านั้น
  core.submit(only, missing, 'AC Milan', T0 + 63000);
  core.next(only, missing, T0 + 64000);
  const sum = core.summarize(only, missing);
  assert.equal(sum.total, 1);
  assert.equal(sum.correct, 1);
  assert.deepEqual([sum.items[0].qid, sum.items[0].plannedQid, sum.items[0].usedFallback], ['I11', 'I99', true]);

  core.begin(only, s, T0 + 61000, { assetOk: true });
  v = core.view(only, s, T0 + 61000);
  assert.equal(v.question.visual.kind, 'licensed_photo');
  assert.equal(v.question.prompt, 'นักเตะในภาพคือใคร?');
});

test('เพิ่มเวลา: +60 วิ สูงสุด 5 ครั้งต่อข้อ ครั้งที่ 6 ถูกปฏิเสธ ขึ้นข้อใหม่ได้สิทธิ์ใหม่ ไม่กระทบคะแนน', () => {
  const s = newSession();
  let t = T0;
  assert.equal(s.deadline, T0 + 90000); // ทุกข้อเริ่ม 90 วิ
  for (let i = 1; i <= 5; i++) {
    const d = s.deadline;
    assert.equal(core.extendTime(bank, s, t + i * 1000).ok, true, `ครั้งที่ ${i}`);
    assert.equal(s.deadline, d + 60000); // บวกจากเวลาที่เหลือ
    const v = core.view(bank, s, t + i * 1000);
    assert.equal(v.extendsUsed, i);
    assert.equal(v.extendsLeft, 5 - i);
  }
  assert.deepEqual(core.extendTime(bank, s, t + 6000), { ok: false, reason: 'max' }); // ครั้งที่ 6
  assert.equal(s.deadline, T0 + 390000); // สูงสุด 6 นาที 30 วิ ต่อข้อ
  let v = core.view(bank, s, t + 6000);
  assert.equal(v.question.limitMs, 390000);
  assert.equal(v.canExtend, false);
  const restored = JSON.parse(JSON.stringify(s)); // รีเฟรชแล้วยังกดเกิน 5 ไม่ได้
  assert.equal(core.extendTime(bank, restored, t + 7000).ok, false);
  assert.equal(core.submit(bank, s, current(s).answer, t + 380000).ok, true); // หลังเส้นตายเดิมแต่ก่อนเส้นตายใหม่
  assert.equal(s.results[0].outcome, 'correct');
  assert.equal(s.results[0].ms, 380000);
  assert.equal(s.results[0].extends, 5);
  assert.equal(core.extendTime(bank, s, t + 380001).ok, false); // หลังล็อกคำตอบเพิ่มไม่ได้
  t += 500000;
  core.next(bank, s, t);
  v = core.view(bank, s, t);
  assert.equal(v.extendsLeft, 5);
  assert.equal(v.remainingMs, 90000);
  assert.equal(core.extendTime(bank, s, t + 90000).ok, false); // หลังหมดเวลาเพิ่มไม่ได้
  assert.equal(s.results[1].outcome, 'timeout');
  const sum = playOut(s, 0);
  assert.equal(sum.extendsUsed, 5);
  assert.equal(sum.correct, 1);
});

test('คำใบ้พิเศษ: ต้องเปิดคำใบ้ปกติครบ 3 ก่อน ข้อละครั้ง รวม 5 ข้อต่อแมตช์ ข้อที่ 6 ถูกปฏิเสธ ไม่หักคะแนน', () => {
  assert.equal(core.bonusHintText('Xabi Alonso'), 'X··· A····· (2 คำ: 4 + 6 ตัวอักษร)');
  assert.equal(core.bonusHintText('Trent Alexander-Arnold'), 'T···· A·············· (2 คำ: 5 + 15 ตัวอักษร)');
  assert.equal(core.bonusHintText('99'), 'เป็นตัวเลข 2 หลัก ขึ้นต้นด้วย 9');
  const s = newSession();
  let t = T0;
  for (let i = 1; i <= 6; i++) {
    const cur = current(s);
    assert.deepEqual(core.openBonusHint(bank, s, t + 100), { ok: false, reason: 'hints-first' });
    core.openHint(bank, s, t + 200); core.openHint(bank, s, t + 300); core.openHint(bank, s, t + 400);
    const r = core.openBonusHint(bank, s, t + 500);
    if (i <= 5) {
      assert.equal(r.ok, true, `ข้อที่ ${i}`);
      const v = core.view(bank, s, t + 600);
      assert.equal(v.question.bonusHint, core.bonusHintText(cur.answer));
      assert.ok(!JSON.stringify(v).includes(`"${cur.answer}"`)); // ยังไม่เผยเฉลยเต็ม
      assert.equal(v.bonusUsed, i);
      assert.deepEqual(core.openBonusHint(bank, s, t + 700), { ok: false, reason: 'already' });
    } else {
      assert.deepEqual(r, { ok: false, reason: 'max' }); // ข้อที่ 6
      assert.equal(core.view(bank, s, t + 600).canBonus, false);
    }
    core.submit(bank, s, cur.answer, t + 1000);
    assert.equal(s.results.at(-1).outcome, 'correct'); // ไม่หักคะแนน
    t += 2000;
    core.next(bank, s, t);
  }
  const restored = JSON.parse(JSON.stringify(s)); // รีเฟรชแล้วยังใช้เกิน 5 ไม่ได้
  core.openHint(bank, restored, t + 1); core.openHint(bank, restored, t + 2); core.openHint(bank, restored, t + 3);
  assert.equal(core.openBonusHint(bank, restored, t + 4).ok, false);
  const sum = playOut(s, 0);
  assert.equal(sum.bonusUsed, 5);
  assert.equal(sum.correct, 6);
});
