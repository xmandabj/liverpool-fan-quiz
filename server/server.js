// เซิร์ฟเวอร์เกม (ไม่มี dependency): เสิร์ฟหน้าเว็บ + เป็นแหล่งข้อมูลจริงของคำถาม เวลา ใบ้ คะแนน และการส่งรายงาน
// คลังเต็มอ่านจาก data/ ซึ่งอยู่นอกโฟลเดอร์สาธารณะ และเส้นทาง /data/ ถูกปิดในโหมดนี้
import http from 'node:http';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, appendFileSync, createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as core from '../docs/js/core.js';
import { mailConfig, createMailer, reportText } from './mailer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'docs');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif' };
const SESSION_TTL = 24 * 3600 * 1000;
const UNKNOWN_RETRY_MS = 60 * 1000;

export function loadEnvFile(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export function createApp({ env = {}, bank, stateFile = null, now = () => Date.now(), fetchImpl, log = () => {} } = {}) {
  bank ??= JSON.parse(readFileSync(path.join(ROOT, 'data/question-bank.th.json'), 'utf8'));
  const config = mailConfig(env);
  const outbox = [];
  const mailer = createMailer(config, {
    fetchImpl,
    mockSink: (m) => {
      outbox.push(m);
      if (stateFile) appendFileSync(path.join(path.dirname(stateFile), 'mock-outbox.jsonl'), `${JSON.stringify(m)}\n`);
    },
  });
  const reporting = !config.enabled ? 'disabled' : config.provider === 'mock' ? 'mock' : 'available';
  const perSessionLimit = Number(env.REPORT_ATTEMPTS_PER_HOUR || 5);
  const dailyCap = Number(env.REPORT_DAILY_CAP || 200);

  // ----- สถานะถาวร (ไฟล์ JSON) -----
  let state = { secret: randomBytes(32).toString('hex'), sessions: {}, reports: {}, daily: { day: '', count: 0 } };
  if (stateFile && existsSync(stateFile)) {
    try { state = { ...state, ...JSON.parse(readFileSync(stateFile, 'utf8')) }; } catch { log('state-file-unreadable'); }
  }
  if (env.SESSION_SECRET) state.secret = env.SESSION_SECRET;
  // รายงานที่ค้าง "กำลังส่ง" ตอนเซิร์ฟเวอร์ดับ ไม่รู้ผลจริง จึงเป็น "รอตรวจสอบ"
  for (const r of Object.values(state.reports)) if (r.status === 'sending') { r.status = 'unknown'; r.at = now(); }
  const persist = () => {
    if (!stateFile) return;
    mkdirSync(path.dirname(stateFile), { recursive: true });
    writeFileSync(`${stateFile}.tmp`, JSON.stringify(state));
    renameSync(`${stateFile}.tmp`, stateFile);
  };
  const purge = () => {
    const t = now();
    for (const [id, s] of Object.entries(state.sessions)) if (t - s.createdAt > SESSION_TTL && !state.reports[id]) delete state.sessions[id];
  };

  // ----- เซสชันเจ้าของรอบ (คุกกี้ลงลายเซ็น) + CSRF -----
  const sign = (v) => createHmac('sha256', state.secret).update(v).digest('hex');
  const safeEq = (a, b) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  };
  const ownerOf = (req) => {
    const m = /(?:^|;\s*)lfcq_sid=([a-f0-9]{32})\.([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
    return m && safeEq(sign(`sid:${m[1]}`), m[2]) ? m[1] : null;
  };
  const csrfFor = (sid) => sign(`csrf:${sid}`);
  const originOk = (req) => {
    const origin = req.headers.origin;
    if (!origin) return true; // ไคลเอนต์ที่ไม่ใช่เบราว์เซอร์: ยังต้องผ่าน CSRF token
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  };

  const send = (res, code, body, headers = {}) => {
    const raw = JSON.stringify(body);
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
    res.end(raw);
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 8192) { reject(new Error('too-large')); req.destroy(); } });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('bad-json')); } });
    req.on('error', reject);
  });

  const preview = (s) => core.reportPayload(core.summarize(bank, s));

  async function report(id, s, sid) {
    // ทุกขั้นก่อน await เป็น synchronous จึงเป็นการตรวจและจองสถานะแบบอะตอม คำขอพร้อมกันส่งได้ครั้งเดียว
    if (!config.enabled) return [409, { status: 'disabled' }];
    const t = now();
    const r = (state.reports[id] ??= { status: 'none', owner: sid, attempts: [], at: t });
    if (['sending', 'accepted', 'mock'].includes(r.status)) return [200, { status: r.status }];
    if (r.status === 'unknown' && t - r.at < UNKNOWN_RETRY_MS) return [200, { status: 'unknown' }];
    const day = new Date(t).toISOString().slice(0, 10);
    if (state.daily.day !== day) state.daily = { day, count: 0 };
    const recent = Object.values(state.reports).filter((x) => x.owner === sid).flatMap((x) => x.attempts).filter((a) => t - a < 3600 * 1000);
    if (recent.length >= perSessionLimit || state.daily.count >= dailyCap) return [429, { status: 'limited' }];
    r.status = 'sending';
    r.at = t;
    r.attempts.push(t);
    state.daily.count += 1;
    persist();
    let result;
    try {
      result = await mailer.send({ idempotencyKey: `lfcq-${id}`, text: reportText(preview(s)) });
    } catch {
      result = { state: 'unknown' };
    }
    r.status = result.state;
    r.at = now();
    persist();
    if (result.state === 'failed' || result.state === 'unknown') log(`report-${result.state} code=${result.code ?? 'n/a'}`); // ไม่บันทึกคีย์หรือข้อมูลผู้เล่น
    return [200, { status: r.status }];
  }

  async function api(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean).slice(1);
    let sid = ownerOf(req);

    if (req.method === 'GET' && parts.join('/') === 'config') {
      const headers = {};
      if (!sid) {
        sid = randomBytes(16).toString('hex');
        const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
        headers['set-cookie'] = `lfcq_sid=${sid}.${sign(`sid:${sid}`)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400${secure}`;
      }
      return send(res, 200, { serverMode: true, reporting, csrf: csrfFor(sid) }, headers);
    }
    if (!sid) return send(res, 401, { error: 'no-session' });

    let body = {};
    if (req.method === 'POST') {
      if (!originOk(req)) return send(res, 403, { error: 'bad-origin' });
      const token = String(req.headers['x-csrf-token'] || '');
      if (!safeEq(token, csrfFor(sid))) return send(res, 403, { error: 'bad-csrf' });
      try { body = await readBody(req); } catch (e) { return send(res, 400, { error: e.message }); }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'bad-json' });
    } else if (req.method !== 'GET') {
      return send(res, 405, { error: 'method' });
    }

    if (req.method === 'POST' && parts.length === 1 && parts[0] === 'sessions') {
      purge();
      const mine = Object.values(state.sessions).filter((s) => s.owner === sid);
      if (mine.length >= 30) return send(res, 429, { error: 'too-many-sessions' });
      let s;
      try {
        s = core.createSession(bank, {
          id: randomUUID(), source: 'server', storeGiven: false, // ไม่เก็บคำตอบที่ผู้เล่นพิมพ์ไว้ที่เซิร์ฟเวอร์
          type: body.type, mode: body.mode, timing: body.timing, nickname: body.nickname, recent: body.recent,
        }, now());
      } catch { return send(res, 400, { error: 'bad-options' }); }
      s.owner = sid;
      state.sessions[s.id] = s;
      persist();
      return send(res, 201, { view: core.view(bank, s, now()) });
    }

    const [kind, id, action] = parts;
    const s = /^[0-9a-f-]{36}$/.test(id || '') ? state.sessions[id] : null;
    // ผลที่ไม่ใช่ของผู้เล่นคนนี้ตอบเหมือนไม่มีอยู่ เพื่อไม่ให้เดาไอดีได้
    if (!s || s.owner !== sid) return send(res, 404, { error: 'not-found' });

    if (kind === 'sessions') {
      const t = now();
      if (req.method === 'POST') {
        if (action === 'begin') core.begin(bank, s, t, { assetOk: body.assetOk === true });
        else if (action === 'hint') core.openHint(bank, s, t);
        else if (action === 'extend') core.extendTime(bank, s, t);
        else if (action === 'bonus') core.openBonusHint(bank, s, t);
        else if (action === 'answer') core.submit(bank, s, typeof body.text === 'string' ? body.text.slice(0, 200) : '', t);
        else if (action === 'skip') core.skip(bank, s, t);
        else if (action === 'next') core.next(bank, s, t);
        else return send(res, 404, { error: 'not-found' });
      } else if (action) return send(res, 404, { error: 'not-found' });
      const v = core.view(bank, s, t);
      persist();
      return send(res, 200, { view: v });
    }

    if (kind === 'results') {
      core.tick(bank, s, now());
      if (s.phase !== 'done' || s.type !== 'main') return send(res, 409, { error: 'not-reportable' });
      const current = () => (config.enabled ? state.reports[id]?.status || 'none' : 'disabled');
      if (req.method === 'GET' && action === 'preview') return send(res, 200, { status: current(), payload: preview(s), text: reportText(preview(s)) });
      if (req.method === 'GET' && action === 'report') return send(res, 200, { status: current() });
      if (req.method === 'POST' && action === 'report') {
        // รับเฉพาะการยินยอม: ผู้รับ ผู้ส่ง หัวเรื่อง เนื้อหา และคะแนนจากไคลเอนต์ถูกเพิกเฉยทั้งหมด
        if (body.consent !== true) return send(res, 400, { error: 'consent-required', status: current() });
        const [code, out] = await report(id, s, sid);
        return send(res, code, out);
      }
    }
    return send(res, 404, { error: 'not-found' });
  }

  function staticFile(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(PUBLIC, rel);
    const blocked = !file.startsWith(PUBLIC + path.sep) || rel.startsWith('/data/') || rel.split('/').some((p) => p.startsWith('.'));
    if (blocked || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('not found');
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'self'; img-src 'self' data:; frame-src https://www.youtube-nocookie.com; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      api(req, res, url).catch((e) => { log(`api-error ${e.message}`); if (!res.headersSent) send(res, 500, { error: 'server' }); });
    } else staticFile(req, res, url);
  });
  return { server, reporting, configReason: config.reason || null, outbox, state };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = { ...loadEnvFile(path.join(ROOT, '.env')), ...process.env };
  const app = createApp({ env, stateFile: path.join(ROOT, 'var/state.json'), log: (m) => console.error(`[lfcq] ${m}`) });
  const port = Number(env.PORT || 8787);
  app.server.listen(port, () => {
    console.log(`เปิดเกมที่ http://localhost:${port}`);
    console.log(`รายงานอีเมล: ${app.reporting}${app.configReason ? ` (เหตุผล: ${app.configReason})` : ''}`);
  });
}
