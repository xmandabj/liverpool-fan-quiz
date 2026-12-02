// ตัวขับเกมสองแบบที่มีหน้าตาเดียวกัน:
//  LocalDriver  — เล่นในเครื่อง เก็บสถานะใน localStorage (ใช้บน GitHub Pages)
//  RemoteDriver — เซิร์ฟเวอร์เป็นแหล่งข้อมูลของคำถาม เวลา ใบ้ และคะแนน (ใช้เมื่อเปิดรายงานอีเมล)
import * as core from './core.js?v=20261202230220';

const K = { session: 'lfcq.session', history: 'lfcq.history', recent: 'lfcq.recent', settings: 'lfcq.settings', remote: 'lfcq.remote' };

export function createStore() {
  const mem = new Map();
  let persistent = false;
  try {
    localStorage.setItem('lfcq.probe', '1');
    localStorage.removeItem('lfcq.probe');
    persistent = true;
  } catch { /* โหมดส่วนตัวหรือพื้นที่เต็ม: ใช้หน่วยความจำชั่วคราว */ }
  return {
    get persistent() { return persistent; },
    get(key, fallback = null) {
      try {
        const raw = persistent ? localStorage.getItem(key) : mem.get(key);
        return raw === null || raw === undefined ? fallback : JSON.parse(raw);
      } catch { return fallback; }
    },
    set(key, value) {
      const raw = JSON.stringify(value);
      if (persistent) {
        try { localStorage.setItem(key, raw); return true; } catch { persistent = false; }
      }
      mem.set(key, raw);
      return false;
    },
    remove(key) {
      mem.delete(key);
      try { localStorage.removeItem(key); } catch { /* ไม่มีพื้นที่จัดเก็บ */ }
    },
  };
}

export const settingsOf = (store) => ({ reduce: false, sfx: false, nickname: '', ...store.get(K.settings, {}) });
export const saveSettings = (store, s) => store.set(K.settings, s);
export const historyOf = (store) => {
  const list = store.get(K.history, []);
  return Array.isArray(list) ? list : [];
};
export const clearHistory = (store) => store.remove(K.history);

function archive(store, summary) {
  const list = historyOf(store).filter((x) => x.id !== summary.id);
  list.unshift(summary);
  store.set(K.history, list.slice(0, core.HISTORY_LIMIT));
  // จำข้อที่เพิ่งเล่นแยกตามโหมด เพื่อให้รอบถัดไปสลับไปใช้ข้ออื่นในคลังก่อน
  const recent = store.get(K.recent, {}) || {};
  for (const m of new Set(summary.items.map((i) => i.mode))) {
    recent[m] = summary.items.filter((i) => i.mode === m).flatMap((i) => [i.qid, i.plannedQid]);
  }
  store.set(K.recent, recent);
}
const recentIds = (store) => Object.values(store.get(K.recent, {}) || {}).flat().filter((x) => typeof x === 'string');
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export class LocalDriver {
  kind = 'local';
  reporting = 'local';
  constructor(bank, store) { this.bank = bank; this.store = store; this.s = null; }

  #out() {
    const v = core.view(this.bank, this.s, Date.now());
    if (this.s.phase === 'done' && !this.s.archived) {
      this.s.archived = true;
      archive(this.store, v.summary);
    }
    this.store.set(K.session, this.s);
    return v;
  }
  async resume() {
    const s = this.store.get(K.session);
    const ids = core.indexBank(this.bank).byId;
    if (!s || s.v !== 1 || !Array.isArray(s.slots) || !s.slots.every((x) => ids.has(x.qid))) return null;
    if (s.phase === 'done') return null;
    this.s = s;
    return this.#out();
  }
  async start(opts) {
    this.s = core.createSession(this.bank, { ...opts, id: newId(), source: 'local', recent: recentIds(this.store) }, Date.now());
    return this.#out();
  }
  async refresh() { return this.#out(); }
  async begin(assetOk) { core.begin(this.bank, this.s, Date.now(), { assetOk }); return this.#out(); }
  async hint() { core.openHint(this.bank, this.s, Date.now()); return this.#out(); }
  async extend() { core.extendTime(this.bank, this.s, Date.now()); return this.#out(); }
  async bonus() { core.openBonusHint(this.bank, this.s, Date.now()); return this.#out(); }
  async answer(text) { core.submit(this.bank, this.s, text, Date.now()); return this.#out(); }
  async skip() { core.skip(this.bank, this.s, Date.now()); return this.#out(); }
  async next() { core.next(this.bank, this.s, Date.now()); return this.#out(); }
  async abandon() { this.s = null; this.store.remove(K.session); }
}

export class RemoteDriver {
  kind = 'server';
  constructor(store, config) { this.store = store; this.csrf = config.csrf; this.reporting = config.reporting; this.id = null; }

  async #api(path, method = 'GET', body) {
    const res = await fetch(`api/${path}`, {
      method,
      credentials: 'same-origin',
      headers: method === 'GET' ? {} : { 'content-type': 'application/json', 'x-csrf-token': this.csrf },
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && !data.status) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
    return data;
  }
  #out(data) {
    const v = data.view;
    if (v.phase === 'done') { archive(this.store, v.summary); this.store.remove(K.remote); }
    return v;
  }
  async resume() {
    const id = this.store.get(K.remote);
    if (typeof id !== 'string') return null;
    try {
      const data = await this.#api(`sessions/${id}`);
      if (data.view.phase === 'done') { this.store.remove(K.remote); return null; }
      this.id = id;
      return this.#out(data);
    } catch { this.store.remove(K.remote); return null; }
  }
  async start(opts) {
    const data = await this.#api('sessions', 'POST', { ...opts, recent: recentIds(this.store) });
    this.id = data.view.id;
    this.store.set(K.remote, this.id);
    return this.#out(data);
  }
  async refresh() { return this.#out(await this.#api(`sessions/${this.id}`)); }
  async begin(assetOk) { return this.#out(await this.#api(`sessions/${this.id}/begin`, 'POST', { assetOk })); }
  async hint() { return this.#out(await this.#api(`sessions/${this.id}/hint`, 'POST')); }
  async extend() { return this.#out(await this.#api(`sessions/${this.id}/extend`, 'POST')); }
  async bonus() { return this.#out(await this.#api(`sessions/${this.id}/bonus`, 'POST')); }
  async answer(text) { return this.#out(await this.#api(`sessions/${this.id}/answer`, 'POST', { text })); }
  async skip() { return this.#out(await this.#api(`sessions/${this.id}/skip`, 'POST')); }
  async next() { return this.#out(await this.#api(`sessions/${this.id}/next`, 'POST')); }
  async abandon() { this.id = null; this.store.remove(K.remote); }

  reportPreview(id) { return this.#api(`results/${id}/preview`); }
  reportStatus(id) { return this.#api(`results/${id}/report`); }
  // ส่งเฉพาะไอดีผลและการยินยอม: ผู้รับ หัวเรื่อง เนื้อหา และคะแนนมาจากเซิร์ฟเวอร์ทั้งหมด
  reportSend(id) { return this.#api(`results/${id}/report`, 'POST', { consent: true }); }
}

/** ตรวจว่ามีเซิร์ฟเวอร์เกมอยู่หรือไม่ ถ้าไม่มี (เช่น GitHub Pages) จะใช้โหมดในเครื่อง */
export async function detectServer() {
  if (location.hostname.endsWith('.github.io')) return null; // เว็บสถิต: ไม่มีเซิร์ฟเวอร์เกม
  try {
    const res = await fetch('api/config', { credentials: 'same-origin', signal: AbortSignal.timeout(2500) });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('application/json')) return null;
    const cfg = await res.json();
    return cfg && cfg.serverMode === true ? cfg : null;
  } catch { return null; }
}
