import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server/server.js';
import { checkRecipient, mailConfig } from '../server/mailer.js';
import { loadJson } from '../scripts/validate-bank.mjs';

const bank = loadJson('data/question-bank.th.json');
const byPrompt = new Map(bank.questions.map((q) => [q.prompt + JSON.stringify(q.visual ?? ''), q]));
const MOCK = { EMAIL_REPORTING_ENABLED: 'true', EMAIL_PROVIDER: 'mock', REPORT_TO: 'quiz-owner@example.com' };
const REAL = { EMAIL_REPORTING_ENABLED: 'true', REPORT_TO: 'quiz-owner@example.com', REPORT_FROM: 'quiz@example.com', EMAIL_API_KEY: 'test-key-not-real' };

async function boot(opts = {}) {
  const clock = { t: 1_800_000_000_000 };
  const app = createApp({ bank, now: () => clock.t, ...opts });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const client = async () => {
    const res = await fetch(`${base}/api/config`);
    const cfg = await res.json();
    const cookie = res.headers.get('set-cookie').split(';')[0];
    const call = async (p, method = 'GET', body, extra = {}) => {
      const r = await fetch(`${base}/api/${p}`, {
        method,
        headers: { cookie, ...(method === 'POST' ? { 'content-type': 'application/json', 'x-csrf-token': cfg.csrf } : {}), ...extra },
        body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      });
      return { status: r.status, body: await r.json() };
    };
    return { cfg, cookie, call };
  };
  return { app, base, clock, client, close: () => new Promise((r) => app.server.close(r)) };
}

/** เล่นแมตช์หลักจนจบผ่าน API โดยตอบถูก `correct` ข้อแรก (ชุดทดสอบรู้เฉลยจากคลัง เซิร์ฟเวอร์ไม่ได้บอก) */
async function playMain(c, clock, correct) {
  let { body } = await c.call('sessions', 'POST', { type: 'main', nickname: 'ผู้ทดสอบ' });
  const id = body.view.id;
  let n = 0;
  while (body.view.phase !== 'done') {
    const q = byPrompt.get(body.view.question.prompt + JSON.stringify(bank.questions.find((x) => x.prompt === body.view.question.prompt && JSON.stringify(x.visual?.altTh) === JSON.stringify(body.view.question.visual?.altTh))?.visual ?? ''));
    clock.t += 1000;
    await c.call(`sessions/${id}/answer`, 'POST', { text: n < correct ? q.answer : 'ไม่รู้' });
    n += 1;
    ({ body } = await c.call(`sessions/${id}/next`, 'POST'));
  }
  return { id, summary: body.view.summary };
}

test('ผู้รับ: ยังไม่ตั้ง รูปแบบผิด และโดเมนที่ถูกตั้งธงถูกปฏิเสธ', () => {
  assert.equal(checkRecipient('').reason, 'recipient-missing');
  assert.equal(checkRecipient(undefined).reason, 'recipient-missing');
  assert.equal(checkRecipient('not-an-email').reason, 'recipient-invalid');
  assert.equal(checkRecipient('someone@gmail.com.com').reason, 'recipient-flagged-domain');
  assert.equal(checkRecipient('someone@example.co.co').reason, 'recipient-flagged-domain');
  assert.equal(checkRecipient('quiz-owner@example.com').ok, true);
  assert.equal(checkRecipient('a@mail.example.co.uk').ok, true);
  assert.deepEqual(mailConfig({}), { enabled: false, reason: 'flag-off' });
  assert.equal(mailConfig({ EMAIL_REPORTING_ENABLED: 'true' }).reason, 'recipient-missing');
  assert.equal(mailConfig({ ...REAL, REPORT_TO: 'someone@gmail.com.com' }).reason, 'recipient-flagged-domain');
  assert.equal(mailConfig({ ...REAL, EMAIL_API_KEY: '' }).reason, 'key-missing');
  assert.equal(mailConfig({ ...REAL, REPORT_FROM: '' }).reason, 'sender-missing');
  assert.equal(mailConfig(REAL).enabled, true);
});

test('เซิร์ฟเวอร์: ไม่เสิร์ฟคลังเต็ม ไม่รั่วเฉลยหรือใบ้ที่ยังไม่เปิด ไม่เผยผู้รับ', async () => {
  const s = await boot({ env: MOCK });
  try {
    assert.equal((await fetch(`${s.base}/data/question-bank.th.json`)).status, 404);
    assert.equal((await fetch(`${s.base}/../data/question-bank.th.json`)).status, 404);
    assert.equal((await fetch(`${s.base}/`)).status, 200);
    const c = await s.client();
    assert.ok(!JSON.stringify(c.cfg).includes('example.com'));
    assert.equal(c.cfg.reporting, 'mock');
    let { body } = await c.call('sessions', 'POST', { type: 'main' });
    const id = body.view.id;
    const q = bank.questions.find((x) => x.prompt === body.view.question.prompt);
    const leak = (v) => { const raw = JSON.stringify(v); return raw.includes(q.answer) || q.aliases.some((a) => raw.includes(a)) || raw.includes(q.explanation); };
    assert.ok(!leak(body));
    assert.ok(!JSON.stringify(body).includes(q.hints[0]));
    ({ body } = await c.call(`sessions/${id}/hint`, 'POST'));
    assert.deepEqual(body.view.question.hints, [q.hints[0]]);
    assert.ok(!JSON.stringify(body).includes(q.hints[1]));
    assert.ok(!leak(body));
    // กดคำใบ้รัวพร้อมกัน 6 ครั้ง เปิดได้สูงสุด 3
    await Promise.all(Array.from({ length: 6 }, () => c.call(`sessions/${id}/hint`, 'POST')));
    ({ body } = await c.call(`sessions/${id}`));
    assert.equal(body.view.question.hints.length, 3);
    // ส่งคำตอบรัวพร้อมกัน บันทึกได้ครั้งเดียว
    await Promise.all([q.answer, 'ผิด', 'ผิดอีก'].map((text) => c.call(`sessions/${id}/answer`, 'POST', { text })));
    ({ body } = await c.call(`sessions/${id}`));
    assert.equal(body.view.outcomes.length, 1);
    assert.equal(body.view.locked.answer, q.answer);
    assert.equal(body.view.locked.given, null); // เซิร์ฟเวอร์ไม่เก็บคำตอบที่พิมพ์
  } finally { await s.close(); }
});

test('เซิร์ฟเวอร์: เวลาเป็นของเซิร์ฟเวอร์ ส่งหลังเส้นตายถือว่าหมดเวลา', async () => {
  const s = await boot({ env: MOCK });
  try {
    const c = await s.client();
    let { body } = await c.call('sessions', 'POST', { type: 'practice', mode: 'blitz' });
    const id = body.view.id;
    assert.equal(body.view.remainingMs, 60000);
    const q = bank.questions.find((x) => x.prompt === body.view.question.prompt);
    s.clock.t += 60000;
    ({ body } = await c.call(`sessions/${id}/answer`, 'POST', { text: q.answer }));
    assert.equal(body.view.locked.outcome, 'timeout');
    assert.equal((await c.call(`results/${id}/preview`)).status, 409); // ยังไม่จบ และผลซ้อมไม่ส่งรายงาน
  } finally { await s.close(); }
});

test('เซิร์ฟเวอร์: CSRF แหล่งที่มา และความเป็นเจ้าของผล', async () => {
  const s = await boot({ env: MOCK });
  try {
    const alice = await s.client();
    const bob = await s.client();
    const { id } = await playMain(alice, s.clock, 30);
    assert.equal((await bob.call(`sessions/${id}`)).status, 404);
    assert.equal((await bob.call(`results/${id}/preview`)).status, 404);
    assert.equal((await bob.call(`results/${id}/report`, 'POST', { consent: true })).status, 404);
    assert.equal((await alice.call(`results/${id}/report`, 'POST', { consent: true }, { 'x-csrf-token': 'x'.repeat(64) })).status, 403);
    assert.equal((await alice.call(`results/${id}/report`, 'POST', { consent: true }, { 'x-csrf-token': bob.cfg.csrf })).status, 403);
    assert.equal((await alice.call(`results/${id}/report`, 'POST', { consent: true }, { origin: 'https://evil.example' })).status, 403);
    const noCookie = await fetch(`${s.base}/api/sessions/${id}`);
    assert.equal(noCookie.status, 401);
    assert.equal(s.app.outbox.length, 0);
  } finally { await s.close(); }
});

test('รายงานจำลอง: ต้องยินยอม ใช้ผลของเซิร์ฟเวอร์ ไม่รับค่าจากเบราว์เซอร์ ส่งซ้ำและคำขอพร้อมกันได้ครั้งเดียว', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lfcq-'));
  const stateFile = path.join(dir, 'state.json');
  const s = await boot({ env: MOCK, stateFile });
  try {
    const c = await s.client();
    const { id, summary } = await playMain(c, s.clock, 20);
    assert.equal(summary.passed, false);
    const prev = await c.call(`results/${id}/preview`);
    assert.equal(prev.body.status, 'none');
    assert.deepEqual(Object.keys(prev.body.payload).sort(), ['byMode', 'correct', 'extends', 'finishedAt', 'hints', 'nickname', 'passed', 'percent', 'total']);

    assert.equal((await c.call(`results/${id}/report`, 'POST', {})).status, 400);
    assert.equal((await c.call(`results/${id}/report`, 'POST', { consent: 'yes' })).status, 400);
    assert.equal(s.app.outbox.length, 0);

    // เบราว์เซอร์พยายามแก้คะแนน ผู้รับ หัวเรื่อง เนื้อหา: ถูกเพิกเฉยทั้งหมด
    const tampered = { consent: true, correct: 30, passed: true, to: 'attacker@evil.example', subject: 'HACK', text: 'ผ่าน 30/30', from: 'x@evil.example' };
    const results = await Promise.all(Array.from({ length: 5 }, () => c.call(`results/${id}/report`, 'POST', tampered)));
    assert.ok(results.every((r) => r.status === 200));
    assert.equal(s.app.outbox.length, 1);
    const mail = s.app.outbox[0];
    assert.equal(mail.idempotencyKey, `lfcq-${id}`);
    assert.equal(mail.subject, 'ผลเกมลิเวอร์พูลแฟนพันธุ์แท้');
    assert.match(mail.text, /คะแนนรวม: 20\/30 \(66\.66%\)/);
    assert.match(mail.text, /ผล: ไม่ผ่าน/);
    assert.ok(!mail.text.includes('HACK') && !mail.text.includes('evil') && !mail.text.includes('ไม่รู้'));

    assert.deepEqual((await c.call(`results/${id}/report`, 'POST', { consent: true })).body, { status: 'mock' });
    assert.equal(s.app.outbox.length, 1);
    await s.close();

    // เปิดเซิร์ฟเวอร์ใหม่จากไฟล์สถานะ (เหมือนรีสตาร์ต/รีเฟรช): ยังจำได้ว่าส่งแล้ว
    assert.ok(readFileSync(stateFile, 'utf8').includes(id));
    const s2 = await boot({ env: MOCK, stateFile });
    const r = await fetch(`${s2.base}/api/results/${id}/report`, { method: 'POST', headers: { cookie: c.cookie, 'x-csrf-token': c.cfg.csrf, 'content-type': 'application/json' }, body: '{"consent":true}' });
    assert.deepEqual(await r.json(), { status: 'mock' });
    assert.equal(s2.app.outbox.length, 0);
    await s2.close();
  } finally { if (s.app.server.listening) await s.close(); }
});

test('รายงาน: ปิดใช้งานโดยปริยาย และเมื่อผู้รับเป็นโดเมนที่ถูกตั้งธง', async () => {
  for (const env of [{}, { ...REAL, REPORT_TO: 'someone@gmail.com.com' }, { EMAIL_REPORTING_ENABLED: 'true' }]) {
    let called = 0;
    const s = await boot({ env, fetchImpl: async () => { called++; return new Response('{}'); } });
    try {
      const c = await s.client();
      assert.equal(c.cfg.reporting, 'disabled');
      const { id } = await playMain(c, s.clock, 27);
      const r = await c.call(`results/${id}/report`, 'POST', { consent: true });
      assert.equal(r.status, 409);
      assert.deepEqual(r.body, { status: 'disabled' });
      assert.equal(called, 0);
    } finally { await s.close(); }
  }
});

test('ผู้ให้บริการจริง (จำลอง HTTP): รับแล้ว ปฏิเสธ ไม่ทราบผล และจำกัดความถี่', async () => {
  const calls = [];
  let mode = 'reject';
  const fetchImpl = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    if (mode === 'reject') return new Response('{"message":"invalid"}', { status: 422 });
    if (mode === 'network') throw new Error('socket hang up');
    return new Response('{"id":"abc"}', { status: 200 });
  };
  const s = await boot({ env: { ...REAL, REPORT_ATTEMPTS_PER_HOUR: '4' }, fetchImpl });
  try {
    const c = await s.client();
    assert.equal(c.cfg.reporting, 'available');
    assert.ok(!JSON.stringify(c.cfg).includes('test-key'));
    const { id } = await playMain(c, s.clock, 27);
    const post = () => c.call(`results/${id}/report`, 'POST', { consent: true });

    assert.deepEqual((await post()).body, { status: 'failed' }); // ผู้ให้บริการล้มเหลว: บอกตามจริง
    mode = 'network';
    assert.deepEqual((await post()).body, { status: 'unknown' }); // ไม่แน่ใจ: รอตรวจสอบ
    mode = 'ok';
    assert.deepEqual((await post()).body, { status: 'unknown' }); // ยังไม่ครบเวลารอ จึงไม่ลองซ้ำ
    assert.equal(calls.length, 2);
    s.clock.t += 61_000;
    assert.deepEqual((await post()).body, { status: 'accepted' });
    assert.deepEqual((await post()).body, { status: 'accepted' });
    assert.equal(calls.length, 3);

    assert.equal(calls[0].url, 'https://api.resend.com/emails');
    assert.ok(calls.every((x) => x.headers['idempotency-key'] === `lfcq-${id}`)); // ไอดีเดิมทุกครั้ง
    assert.deepEqual(calls[2].body.to, ['quiz-owner@example.com']);
    assert.equal(calls[2].body.from, 'quiz@example.com');
    assert.match(calls[2].body.text, /คะแนนรวม: 27\/30 \(90\.00%\)/);

    // จำกัดความถี่ต่อเซสชัน: ผลที่สองของผู้เล่นเดิมถูกจำกัดเมื่อครบเพดานรายชั่วโมง
    mode = 'reject';
    const second = await playMain(c, s.clock, 27);
    const p2 = () => c.call(`results/${second.id}/report`, 'POST', { consent: true });
    assert.deepEqual((await p2()).body, { status: 'failed' });
    const limited = await p2();
    assert.equal(limited.status, 429);
    assert.deepEqual(limited.body, { status: 'limited' });
  } finally { await s.close(); }
});
