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

test('คลัง: ผ่าน schema และกฎเพิ่มเติม', () => {
  const r = validateBank(bank, schema);
  assert.deepEqual(r.errors, []);
  assert.equal(r.questions, 48);
  assert.equal(r.hints, 144);
  assert.deepEqual(r.counts, { player: 18, match: 10, image: 12, blitz: 8 });
  assert.deepEqual(r.duplicateAnswers, []);
});

test('คลัง: ตัวตรวจจับ ID ซ้ำ แหล่งหาย และข้อสำรองผิด', () => {
  const bad = structuredClone(bank);
  bad.questions[1].id = bad.questions[0].id;
  bad.questions[2].sourceIds = ['no-such-source'];
  bad.questions.push({ ...structuredClone(q('I01')), id: 'I90', visual: { kind: 'licensed_photo', assetPath: 'assets/quiz/a.webp', altTh: 'ภาพ', credit: 'c', rights: 'r', sourceUrl: 'https://example.com/a', cropAllowed: true, fallbackQuestionId: 'P01' } });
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
  assert.ok(core.isCorrect(q('P12'), 'Jan Molby'));
  assert.ok(core.isCorrect(q('P12'), 'jan   mølby'));
  assert.ok(core.isCorrect(q('P16'), 'Djimi Traore'));
  assert.ok(core.isCorrect(q('M04'), 'Ian St. John'));
  assert.ok(core.isCorrect(q('M04'), 'ian st john'));
  assert.ok(core.isCorrect(q('I01'), 'Borussia Monchengladbach'));
  assert.ok(core.isCorrect(q('I01'), 'Borussia Mönchengladbach'));
  assert.ok(core.isCorrect(q('B05'), 'Adrian'));
  assert.ok(core.isCorrect(q('P06'), 'บิลลี่  ลิดเดลล์'));
  assert.ok(core.isCorrect(q('B08'), 'virgil van-dijk'));
});

test('ตรวจคำตอบ: คงสระและวรรณยุกต์ไทย ไม่รับค่าว่างหรือคำตอบใกล้เคียง', () => {
  assert.equal(core.normalizeAnswer('โรม่า'), 'โรม่า');
  assert.notEqual(core.normalizeAnswer('เคาท์'), core.normalizeAnswer('เคาท'));
  assert.ok(!core.isCorrect(q('M09'), ''));
  assert.ok(!core.isCorrect(q('M09'), '   '));
  assert.ok(!core.isCorrect(q('M09'), 'Du', bank));
  assert.ok(!core.isCorrect(q('M09'), 'Kuyt', bank));
});

test('ตรวจคำตอบแบบค้นหา: พิมพ์ไม่ครบหรือสะกดผิดเล็กน้อยก็นับ ถ้าชี้คนเดียวกันในคลัง', () => {
  const ok = (id, t) => assert.ok(core.isCorrect(q(id), t, bank), `${id} ควรรับ "${t}"`);
  const no = (id, t) => assert.ok(!core.isCorrect(q(id), t, bank), `${id} ไม่ควรรับ "${t}"`);
  ok('I02', 'Dalglsh');           // สะกดตก
  ok('I02', 'Kenny Dalgish');
  ok('I02', 'dalg');              // พิมพ์ไม่ครบ
  ok('B06', 'Firmno');
  ok('B06', 'Roberto');           // ชื่อต้นอย่างเดียว มีคนเดียวในคลัง
  ok('M09', 'Dude');
  ok('M09', 'Jerzy Dudke');       // สลับตัวอักษร
  ok('P15', 'Biscan');
  ok('P14', 'Westerfeld');
  ok('B08', 'vandijk');           // ลืมเว้นวรรค
  ok('B08', 'Virgil van Dijck');
  ok('I12', 'Manchester');
  ok('I01', 'Gladbch');
  ok('P06', 'ลิดเดล');            // ไทยสะกดใกล้เคียง
  ok('B06', 'ฟีร์มีโน');
  ok('M09', 'ดูเดค');
  no('P07', 'Ian');               // Ian Callaghan กับ Ian St John
  no('I12', 'United');            // Newcastle / West Ham / Manchester United
  no('I03', 'Ray Kennedy');       // คนละคน
  no('M09', 'Dalglish');          // คำตอบของอีกข้อ
  no('P01', 'Al');                // สั้นเกินไป
  no('M02', 'Ca');                // น้อยกว่า 3 ตัวอักษรต้องตรงเป๊ะ
  ok('M02', 'Cas');               // ต้นคำของ Case มีคนเดียวในคลัง
});

test('ตรวจคำตอบ: ชื่อพ้อง Kennedy และ McAllister / Mac Allister', () => {
  assert.ok(core.isCorrect(q('I03'), 'Alan Kennedy'));
  assert.ok(!core.isCorrect(q('I03'), 'Ray Kennedy', bank));
  assert.ok(core.isCorrect(q('I03'), 'Kennedy', bank)); // มี Kennedy คนเดียวในคลัง
  const gary = { answer: 'Gary McAllister', aliases: ['แกรี แม็คอัลลิสเตอร์'] };
  const alexis = { id: 'X02', answer: 'Alexis Mac Allister', aliases: ['อเล็กซิส แม็ค อัลลิสเตอร์'] };
  const both = { questions: [{ id: 'X01', ...gary }, alexis] };
  assert.ok(core.isCorrect(gary, 'gary mcallister'));
  assert.ok(!core.isCorrect(gary, 'Alexis Mac Allister'));
  assert.ok(!core.isCorrect(gary, 'Mac Allister'));
  assert.ok(core.isCorrect(both.questions[0], 'McAlister', both));      // สะกดผิดแต่ใกล้ Gary ที่สุด
  assert.ok(!core.isCorrect(both.questions[0], 'Mac Allister', both));  // ตรง Alexis มากกว่า
  assert.ok(core.isCorrect(alexis, 'Alexis', both));
});

test('เกณฑ์ผ่าน: 27/30 ผ่าน 26/30 แพ้ และไม่ใช้เปอร์เซ็นต์ปัดเศษ', () => {
  assert.equal(core.passes(27, 30), true);
  assert.equal(core.passes(26, 30), false);
  assert.equal(core.passes(0, 0), false);
  assert.equal(core.passes(6, 6), true);
  assert.equal(core.passes(9, 10), true);
  assert.equal(core.passes(6, 7), false);
  // 179/200 = 89.5% ปัดเป็น 90 ได้ แต่ค่าจริงต่ำกว่า 90 ต้องแพ้ และข้อความต้องไม่ขึ้น 90
  assert.equal(Math.round((179 / 200) * 100), 90);
  assert.equal(core.passes(179, 200), false);
  assert.equal(core.percentText(179, 200), '89.50');
  assert.equal(core.passes(8999, 10000), false);
  assert.equal(core.percentText(8999, 10000), '89.99');
  assert.equal(core.percentText(899999, 1000000), '89.99'); // ตัดทศนิยม ไม่ปัดขึ้นเป็น 90.00
  assert.equal(core.percentText(26, 30), '86.66');
  assert.equal(core.neededToPass(30), 27);
  assert.equal(core.neededToPass(7), 7);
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

test('สุ่ม: กระจายยุค และสลับคลังเมื่อเล่นซ้ำ', () => {
  const first = core.pickQuestions(bank, { type: 'main', rng: core.mulberry32(1) });
  const decades = new Set(first.filter((id) => q(id).mode === 'player').map((id) => Math.floor(Number(/\d{4}/.exec(q(id).era)[0]) / 10)));
  assert.ok(decades.size >= 8, `กระจายได้ ${decades.size} ทศวรรษ`);
  const second = core.pickQuestions(bank, { type: 'main', rng: core.mulberry32(2), recent: first });
  const unseenPlayers = bank.questions.filter((x) => x.mode === 'player' && !first.includes(x.id)).map((x) => x.id);
  // ข้อที่ยังไม่เคยเล่นถูกใช้ก่อน ยกเว้นข้อที่จะเฉลยข้ออื่นในแมตช์เดียวกัน (การเลี่ยงเฉลยสำคัญกว่า)
  const { conflicts } = core.indexBank(bank);
  for (const id of unseenPlayers) {
    assert.ok(second.includes(id) || second.some((x) => conflicts.get(id).has(x)), `${id} ควรถูกใช้ก่อนข้อที่เพิ่งเล่น`);
  }
  assert.ok(unseenPlayers.some((id) => second.includes(id)));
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
  assert.equal(s.deadline, T0 + 2000 + 60000); // ข้อต่อไปเริ่มเวลาใหม่
  core.skip(bank, s, T0 + 3000);
  assert.equal(s.results[1].outcome, 'skip');
});

test('เวลา: ถึงเส้นตายพอดีถือว่าหมดเวลา และบันทึกครั้งเดียว', () => {
  const s = newSession();
  const cur = current(s);
  assert.equal(s.deadline, T0 + 60000);
  assert.equal(core.submit(bank, s, cur.answer, T0 + 60000).ok, false);
  assert.equal(s.results[0].outcome, 'timeout');
  assert.equal(s.results[0].ms, 60000);
  core.tick(bank, s, T0 + 99000);
  core.view(bank, s, T0 + 99000);
  assert.equal(s.results.length, 1);
  // ก่อนเส้นตาย 1 ms ยังส่งได้
  const s2 = newSession();
  assert.equal(core.submit(bank, s2, current(s2).answer, T0 + 59999).ok, true);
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
  assert.equal(v.remainingMs, 60000 - 10000);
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

test('สรุปผล: 27/30 ผ่าน 26/30 แพ้ นับข้ามและหมดเวลาเป็นตัวหาร', () => {
  const pass = playOut(newSession(), 27);
  assert.equal(pass.correct, 27);
  assert.equal(pass.total, 30);
  assert.equal(pass.passed, true);
  assert.equal(pass.percent, '90.00');
  const fail = playOut(newSession(), 26);
  assert.equal(fail.passed, false);
  assert.equal(fail.items.filter((i) => i.outcome !== 'correct').length, 4);
  assert.deepEqual(Object.fromEntries(Object.entries(fail.byMode).map(([m, v]) => [m, v.total])), { player: 10, match: 7, image: 7, blitz: 6 });

  const s = newSession();
  let t = T0;
  while (s.phase !== 'done') { // 27 ถูก + ข้าม 1 + หมดเวลา 2
    t += 1000;
    if (s.index < 27) core.submit(bank, s, current(s).answer, t);
    else if (s.index === 27) core.skip(bank, s, t);
    else t = s.deadline + 5;
    core.next(bank, s, t);
  }
  const sum = core.summarize(bank, s);
  assert.equal(sum.total, 30);
  assert.equal(sum.correct, 27);
  assert.equal(sum.passed, true);
  assert.deepEqual(sum.items.slice(27).map((i) => i.outcome), ['skip', 'timeout', 'timeout']);

  const practice = playOut(newSession({ type: 'practice', mode: 'match' }), 6); // 6/7 = 85.71% แพ้
  assert.equal(practice.passed, false);
  assert.equal(practice.type, 'practice');
});

test('รายงาน: ข้อมูลที่ส่งไม่มีคำตอบที่ผู้เล่นพิมพ์', () => {
  const s = newSession({ nickname: '  <b>เบน</b>\n ' });
  assert.equal(s.nickname, 'bเบน/b');
  const sum = playOut(s, 5);
  const p = core.reportPayload(sum);
  assert.deepEqual(Object.keys(p).sort(), ['byMode', 'correct', 'finishedAt', 'hints', 'nickname', 'passed', 'percent', 'total']);
  assert.ok(!JSON.stringify(p).includes('ไม่รู้'));
});

// ----- รูปถ่ายที่มีสิทธิ์ใช้ + ข้อสำรอง -----
function bankWithPhoto() {
  const b = structuredClone(bank);
  b.questions.push({
    id: 'I13', mode: 'image', era: '1990', difficulty: 'hard', prompt: 'นักเตะในภาพคือใคร?',
    hints: ['ใบ้หนึ่ง', 'ใบ้สอง', 'ใบ้สาม'], answer: 'Test Player', aliases: ['ผู้เล่นทดสอบ'],
    explanation: 'คำอธิบายทดสอบ', sourceIds: ['honours'],
    visual: { kind: 'licensed_photo', assetPath: 'assets/quiz/photo-13.webp', altTh: 'ภาพครอปนักเตะเสื้อแดง', credit: 'ช่างภาพทดสอบ', rights: 'ได้รับอนุญาต', sourceUrl: 'https://example.com/p', cropAllowed: true, fallbackQuestionId: 'I01' },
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
    if (ids.includes('I13')) { withPhoto++; assert.ok(!ids.includes('I01'), 'ข้อสำรองต้องไม่ถูกสุ่มซ้ำ'); }
  }
  assert.ok(withPhoto > 0);
});

test('รูปถ่าย: รอรูปก่อนเริ่มเวลา รูปหายสลับข้อสำรองก่อนเริ่มเวลาและนับเป็นช่องเดียว', () => {
  const b = bankWithPhoto();
  const only = { ...b, questions: b.questions.filter((x) => x.mode !== 'image' || ['I13', 'I01'].includes(x.id)) };
  const s = core.createSession(only, { id: 'p', type: 'practice', mode: 'image', recent: ['I01'] }, T0, core.mulberry32(3));
  assert.equal(s.slots.length, 1); // I13 จอง I01 ไว้ จึงเหลือช่องเดียว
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
  assert.equal(v.remainingMs, 60000);
  assert.equal(core.begin(only, missing, T0 + 62000, { assetOk: true }).ok, false); // สลับได้ก่อนเริ่มเวลาเท่านั้น
  core.submit(only, missing, 'Gladbach', T0 + 63000);
  core.next(only, missing, T0 + 64000);
  const sum = core.summarize(only, missing);
  assert.equal(sum.total, 1);
  assert.equal(sum.correct, 1);
  assert.deepEqual([sum.items[0].qid, sum.items[0].plannedQid, sum.items[0].usedFallback], ['I01', 'I13', true]);

  core.begin(only, s, T0 + 61000, { assetOk: true });
  v = core.view(only, s, T0 + 61000);
  assert.equal(v.question.visual.kind, 'licensed_photo');
  assert.equal(v.question.prompt, 'นักเตะในภาพคือใคร?');
});

test('เพิ่มเวลา: +30 วิ ข้อละครั้ง รวม 3 ครั้งต่อแมตช์ ไม่กระทบคะแนน', () => {
  const s = newSession();
  let t = T0;
  assert.equal(core.view(bank, s, t).canExtend, true);
  for (let i = 0; i < 4; i++) {
    const d = s.deadline;
    const r = core.extendTime(bank, s, t + 1000);
    if (i < 3) {
      assert.equal(r.ok, true);
      assert.equal(s.deadline, d + 30000);
      assert.deepEqual(core.extendTime(bank, s, t + 1100), { ok: false, reason: 'already' }); // ข้อละครั้ง
      const v = core.view(bank, s, t + 1200);
      assert.equal(v.question.limitMs, 90000);
      assert.equal(v.extendsLeft, 2 - i);
      // ตอบหลังเส้นตายเดิมแต่ก่อนเส้นตายใหม่ยังนับ
      assert.equal(core.submit(bank, s, current(s).answer, t + 75000).ok, true);
      assert.equal(s.results.at(-1).outcome, 'correct');
      assert.equal(s.results.at(-1).ms, 75000);
      assert.equal(s.results.at(-1).extended, true);
    } else {
      assert.deepEqual(r, { ok: false, reason: 'max' });
      assert.equal(core.view(bank, s, t + 1200).canExtend, false);
      core.submit(bank, s, current(s).answer, t + 2000);
    }
    t += 100000;
    core.next(bank, s, t);
  }
  assert.equal(core.extendTime(bank, s, t + 60000).ok, false); // หลังเส้นตายเพิ่มไม่ได้
  assert.equal(s.extendsUsed, 3);
  const sum = playOut(s, 0);
  assert.equal(sum.extendsUsed, 3);
  assert.equal(sum.correct, 4);
});
