import { MODE_LABEL, MODES, cleanNickname, EXTEND_MAX, BONUS_MAX, BONUS_DUCKS, neededToPass } from './core.js?v=20261202230220';
import { h, extLink } from './dom.js?v=20261202230220';
import { renderScoreboard, renderPhoto, preloadPhoto } from './scoreboard.js?v=20261202230220';
import { createMascot } from './mascot.js?v=20261202230220';
import { sfx } from './audio.js?v=20261202230220';
import { setupCheer } from './cheer.js?v=20261202230220';
import { createDucks } from './ducks.js?v=20261202230220';
import { createStore, settingsOf, saveSettings, historyOf, clearHistory, LocalDriver, RemoteDriver, detectServer } from './drivers.js?v=20261202230220';

const app = document.getElementById('app');
const livePolite = document.getElementById('live-polite');
const liveAlert = document.getElementById('live-alert');
const store = createStore();
const settings = settingsOf(store);
const mascot = createMascot(document.getElementById('swan-host'), document.getElementById('swan-status'));
const reducedMotionNow = () => settings.reduce || matchMedia('(prefers-reduced-motion: reduce)').matches;
const ducks = createDucks({ store, isReduced: reducedMotionNow, isMuted: () => settings.duckMute === true, mascot });

let driver = null;
let view = null;
let busy = false;
let timerId = null;
let deadlineAt = null; // เวลาท้องถิ่น (performance.now) ที่คำนวณจากเวลาคงเหลือของแหล่งข้อมูลจริง
let warned = false;
let lastLockKey = null;

const OUTCOME = {
  correct: { icon: '✓', text: 'ถูกต้อง' },
  wrong: { icon: '✗', text: 'ยังไม่ถูก' },
  skip: { icon: '↷', text: 'ข้ามข้อนี้' },
  timeout: { icon: '⏱', text: 'หมดเวลา' },
};
let PASS = 70; // อัปเดตจากคลังเมื่อโหลดเสร็จ
const TIMING_LABEL = { standard: 'เวลามาตรฐาน', extended: 'ขยายเวลา 2 เท่า', untimed: 'ไม่จับเวลา' };
const DIFF_LABEL = { hard: 'ยาก', expert: 'ยากมาก' };

const say = (text) => { livePolite.textContent = ''; setTimeout(() => { livePolite.textContent = text; }, 30); };
const alertOnce = (text) => { liveAlert.textContent = ''; setTimeout(() => { liveAlert.textContent = text; }, 30); };
const fmtDuration = (ms) => {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)} นาที ${s % 60} วินาที` : `${s} วินาที`;
};
const fmtDate = (t) => new Date(t).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
const reducedMotion = () => settings.reduce || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** screen: 'home' = แผงเพลงอยู่เหนือเนื้อหา, 'play' = แผงเพลงอยู่ใต้การ์ดโจทย์ (จอแคบ) */
function mount(screen, ...nodes) {
  document.body.dataset.screen = screen;
  app.replaceChildren(...nodes);
}
function focusFirst(el) {
  (el || app).focus({ preventScroll: false });
}

/** กันการกดรัว: หนึ่งการกดทำงานได้หนึ่งครั้งจนกว่าจะประมวลผลเสร็จ */
async function guard(fn) {
  if (busy) return;
  busy = true;
  document.body.dataset.busy = '1';
  try { await fn(); } catch (err) {
    console.error(err);
    say('เกิดข้อผิดพลาดในการเชื่อมต่อ ลองอีกครั้ง');
  } finally {
    busy = false;
    delete document.body.dataset.busy;
  }
}

// ---------- ตั้งค่า ----------
function applySettings() {
  document.documentElement.dataset.motion = settings.reduce ? 'reduced' : 'auto';
  mascot.setReduced(reducedMotion());
}
function setupSettings() {
  const dialog = document.getElementById('settings');
  const reduce = document.getElementById('set-reduce');
  const sfxBox = document.getElementById('set-sfx');
  reduce.checked = settings.reduce;
  sfxBox.checked = settings.sfx;
  document.getElementById('open-settings').addEventListener('click', () => dialog.showModal());
  reduce.addEventListener('change', () => { settings.reduce = reduce.checked; saveSettings(store, settings); applySettings(); });
  sfxBox.addEventListener('change', () => { settings.sfx = sfxBox.checked; saveSettings(store, settings); });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', applySettings);
  setupCheer();
  const duckMute = document.getElementById('duck-mute');
  const paintDuckMute = () => {
    duckMute.textContent = settings.duckMute ? 'เปิดเสียงเป็ด' : 'ปิดเสียงเป็ด';
    duckMute.setAttribute('aria-pressed', String(settings.duckMute === true));
  };
  duckMute.addEventListener('click', () => { settings.duckMute = !settings.duckMute; saveSettings(store, settings); paintDuckMute(); say(settings.duckMute ? 'ปิดเสียงเป็ดแล้ว' : 'เปิดเสียงเป็ดแล้ว'); });
  paintDuckMute();
  applySettings();
}

// ---------- หน้าแรก ----------
function renderHome() {
  stopTimer();
  view = null;
  mascot.react('idle');
  ducks.reset();
  const nick = h('input', { id: 'nick', type: 'text', maxlength: 24, autocomplete: 'off', value: settings.nickname || '', placeholder: 'เว้นว่างได้' });
  const start = (opts) => guard(async () => {
    settings.nickname = cleanNickname(nick.value);
    saveSettings(store, settings);
    show(await driver.start({ ...opts, nickname: settings.nickname }));
  });
  mount('home',
    h('section', { class: 'card', 'aria-labelledby': 'rules-title' },
      h('h2', { id: 'rules-title' }, 'กติกาคืนสอบ'),
      h('ul', { class: 'rules' },
        h('li', {}, 'คำถามยุค 2003–ปัจจุบัน แมตช์หลัก 30 ข้อ สุ่มจากคลังไม่ซ้ำ เรียง 4 ช่วง: แฟ้มนักเตะ 10 · คืนที่แอนฟิลด์จำได้ 7 · ห้องภาพปริศนา 7 · วัดใจสายฟ้าแลบ 6 · ข้อละ 90 วินาที'),
        h('li', {}, 'พิมพ์คำตอบเป็นไทยหรืออังกฤษ พิมพ์ไม่ครบหรือสะกดผิดเล็กน้อยก็นับ ถ้าชี้ไปที่คนเดียวกันชัดเจน ตอบได้ครั้งเดียวต่อข้อ ถูกได้ 1 คะแนน ผิด ข้าม หรือหมดเวลาได้ 0'),
        h('li', {}, 'ทุกข้อเปิดคำใบ้ได้ 3 ขั้นโดยไม่หักคะแนน แต่เวลาเดินต่อ'),
        h('li', {}, h('strong', {}, `คำใบ้พิเศษใช้ได้ ${BONUS_MAX} ข้อต่อแมตช์`), ` (เปิดได้หลังคำใบ้ปกติครบ 3) บอกตัวอักษรแรกและความยาวของเฉลย ไม่หักคะแนน แต่เป็ดจะล้มตายทีละ ${BONUS_DUCKS} ตัว 🦆💀`),
        h('li', {}, h('strong', {}, `เพิ่มเวลาได้ ${EXTEND_MAX} ครั้งต่อข้อ`), ' ครั้งละ +60 วินาที (ข้อละไม่เกิน 6 นาที 30 วินาที) ขึ้นข้อใหม่ได้สิทธิ์ใหม่ — แต่ถ้าเพิ่มเวลา ต้องตามใจเบญเพิ่มอีกนะ อิอิ 😉'),
        h('li', {}, h('strong', {}, `ต้องถูกอย่างน้อย ${neededToPass(30, PASS)} จาก 30 ข้อ (${PASS}%) จึงผ่าน`), ` — ${neededToPass(30, PASS) - 1} ข้อถือว่ายังไม่ผ่าน`),
        h('li', {}, 'เวลาเริ่มเดินเมื่อโจทย์ขึ้นจอ และเดินต่อแม้สลับแท็บ ถ้ารีเฟรชหรือปิดหน้า รอบนั้นจะถูกทิ้งและเริ่มใหม่ที่ข้อ 1'))),
    h('section', { class: 'card', 'aria-labelledby': 'start-title' },
      h('h2', { id: 'start-title' }, 'เริ่มเล่น'),
      h('label', { for: 'nick' }, 'ชื่อเล่น (ไม่บังคับ)'), nick,
      h('button', { type: 'button', class: 'btn primary big', onclick: () => start({ type: 'main' }) }, 'เริ่มแมตช์หลัก 30 ข้อ'),
      h('p', { class: 'small' }, driver.kind === 'server'
        ? 'โหมดเซิร์ฟเวอร์: คำถาม เวลา และคะแนนตรวจที่เซิร์ฟเวอร์'
        : 'โหมดในเครื่อง: ผลเก็บในเบราว์เซอร์นี้เท่านั้น ไม่มีการส่งข้อมูลออก')),
    h('section', { class: 'card' },
      h('button', { type: 'button', class: 'btn ghost', onclick: renderHistory }, `ดูผลย้อนหลัง (${historyOf(store).length} รอบ)`)));
}

// ---------- เวลา ----------
function stopTimer() {
  clearInterval(timerId);
  timerId = null;
  deadlineAt = null;
}
function startTimer() {
  stopTimer();
  if (view.remainingMs === null || view.remainingMs === undefined) return;
  deadlineAt = performance.now() + view.remainingMs;
  paintTimer();
  timerId = setInterval(paintTimer, 200);
}
function paintTimer() {
  const el = document.getElementById('timer');
  if (!el || deadlineAt === null) return;
  const left = Math.max(0, deadlineAt - performance.now());
  const secs = Math.ceil(left / 1000);
  const low = left <= 5000;
  el.querySelector('.timer-num').textContent = String(secs);
  el.querySelector('.timer-note').textContent = low ? 'ใกล้หมดเวลา' : 'วินาที';
  el.classList.toggle('low', low);
  const bar = document.getElementById('timer-bar');
  if (bar) bar.style.setProperty('--left', String(Math.min(1, left / view.question.limitMs)));
  // เป็ดแตกตื่น: แค่แสดงผล ไม่แตะเวลา/คะแนน และเล่นครั้งเดียวต่อข้อ
  const v = view;
  if (left > 0 && left <= 7000) ducks.beat(v, 'warn7', () => ducks.heckle(document.getElementById('duck-slot'), { canExtend: v.canExtend }));
  if (left > 0 && left <= 3000) ducks.beat(v, 'panic3', () => ducks.panic());
  if (low && !warned && left > 0) {
    warned = true; // ประกาศครั้งเดียว ไม่ประกาศทุกวินาที
    alertOnce(`เหลือเวลาอีก ${secs} วินาที`);
  }
  if (left <= 0) {
    stopTimer();
    sync();
  }
}
/** ดึงสถานะจริงจากแหล่งข้อมูล ใช้เมื่อหมดเวลา กลับจากแท็บอื่น หรือกู้หน้าจากแคช */
function sync() {
  if (!view || view.phase === 'done') return;
  guard(async () => show(await driver.refresh(), { keepInput: true }));
}

// ---------- เล่น ----------
function show(next, { keepInput = false } = {}) {
  const prevInput = keepInput ? document.getElementById('answer')?.value : null;
  const sameQuestion = view && view.id === next.id && view.index === next.index;
  view = next;
  if (view.phase === 'done') return renderSummary(view.summary, { fresh: true });
  if (!sameQuestion || view.phase !== 'active') warned = false;
  renderPlay(prevInput);
}

function header() {
  const q = view.question;
  const dots = view.modePlan.map((mode, i) => {
    const o = view.outcomes[i];
    const state = o ? o : i === view.index ? 'now' : 'todo';
    return h('li', { class: `dot dot-${state}`, title: MODE_LABEL[mode] }, o ? OUTCOME[o].icon : '');
  });
  return h('div', { class: 'play-head' },
    h('p', { class: 'kicker' }, `${view.type === 'main' ? 'แมตช์หลัก' : `ซ้อม · ${TIMING_LABEL[view.timing]}`} · ${MODE_LABEL[q.mode]}`),
    h('p', { class: 'progress-text' }, `ข้อ ${view.index + 1} จาก ${view.total} · ถูกแล้ว ${view.correct} ข้อ`),
    h('ol', { class: 'dots', 'aria-hidden': 'true' }, dots),
    h('p', { class: 'tags' }, h('span', { class: 'tag' }, `ยุค ${q.era}`), h('span', { class: 'tag' }, `ระดับ ${DIFF_LABEL[q.difficulty] || q.difficulty}`)));
}

function visualNode(answer = null) {
  const v = view.question.visual;
  if (!v) return null;
  return v.kind === 'scoreboard' ? renderScoreboard(v, answer) : renderPhoto(v);
}

function renderPlay(prevInput) {
  if (view.phase === 'prepare') return renderPrepare();
  if (view.phase === 'locked') return renderLocked();
  const q = view.question;
  const timed = view.remainingMs !== null;
  const hintsLeft = q.hintsTotal - q.hints.length;
  let composing = false;

  const input = h('input', {
    id: 'answer', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    enterkeyhint: 'send', maxlength: 80, 'aria-describedby': 'answer-help',
    oncompositionstart: () => { composing = true; },
    oncompositionend: () => { composing = false; },
    onkeydown: (e) => {
      // ระหว่างคีย์บอร์ดกำลังประกอบอักษร Enter เป็นของ IME ไม่ใช่การส่งคำตอบ
      if (e.key === 'Enter' && (composing || e.isComposing || e.keyCode === 229)) e.preventDefault();
    },
  });
  if (prevInput) input.value = prevInput;
  const help = h('p', { id: 'answer-help', class: 'small' }, 'พิมพ์ไทยหรืออังกฤษ ไม่ต้องสะกดเป๊ะ กด Enter เพื่อยืนยัน ตอบได้ครั้งเดียว');
  const form = h('form', {
    class: 'answer-form', novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      if (composing) return;
      const text = input.value;
      if (text.trim() === '') { help.textContent = 'ยังไม่ได้พิมพ์คำตอบ (ช่องว่างล้วนไม่นับเป็นการส่ง)'; input.focus(); return; }
      guard(async () => show(await driver.answer(text)));
    },
  },
    h('label', { for: 'answer' }, 'คำตอบของคุณ'), input, help,
    h('div', { class: 'row' },
      h('button', { type: 'submit', class: 'btn primary' }, 'ยืนยันคำตอบ'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => guard(async () => show(await driver.skip())) }, 'ข้ามข้อนี้ (0 คะแนน)')));

  const hintBtn = h('button', {
    type: 'button', class: 'btn', disabled: hintsLeft === 0,
    onclick: () => guard(async () => {
      const count = view.question.hints.length;
      show(await driver.hint(), { keepInput: true });
      if (view.phase === 'active' && view.question.hints.length > count) {
        say(`คำใบ้ ${view.question.hints.length}: ${view.question.hints.at(-1)}`);
      }
    }),
  }, hintsLeft === 0 ? 'เปิดคำใบ้ครบ 3/3 แล้ว' : `เปิดคำใบ้ ${q.hints.length + 1}/${q.hintsTotal}`);

  const carcasses = () => view.outcomes.filter((o) => o === 'wrong').length + BONUS_DUCKS * view.bonusUsed;
  ducks.setPile(carcasses());
  const bonusBtn = q.hints.length >= q.hintsTotal && !q.bonusHint ? h('button', {
    type: 'button', class: 'btn bonus-btn', disabled: !view.canBonus,
    onclick: () => guard(async () => {
      const before = view.bonusUsed;
      show(await driver.bonus(), { keepInput: true });
      if (view.bonusUsed > before) {
        ducks.sacrifice(view.outcomes.filter((o) => o === 'wrong').length + BONUS_DUCKS * view.bonusUsed);
        say(`คำใบ้พิเศษ: ${view.question.bonusHint} · เป็ดสังเวยไป ${BONUS_DUCKS} ตัว`);
      }
      document.getElementById('answer')?.focus({ preventScroll: true });
    }),
  }, view.bonusLeft > 0 ? `คำใบ้พิเศษ 🦆×${BONUS_DUCKS} (เหลือ ${view.bonusLeft}/${BONUS_MAX} ข้อในแมตช์)` : `ใช้คำใบ้พิเศษครบ ${BONUS_MAX} ข้อแล้ว`) : null;
  mount('play',
    h('section', { class: 'card play', 'aria-labelledby': 'prompt' },
      header(),
      timed
        ? h('div', { class: 'timer-wrap' },
            h('div', { id: 'timer', class: 'timer', role: 'timer', 'aria-live': 'off', 'aria-label': 'เวลาที่เหลือ' },
              h('span', { class: 'timer-icon', 'aria-hidden': 'true' }, '⏱'), h('span', { class: 'timer-num' }, ''), h('span', { class: 'timer-note' }, 'วินาที')),
            h('div', { id: 'timer-bar', class: 'timer-bar', 'aria-hidden': 'true' }),
            h('div', { class: 'extend-row' },
              h('button', {
                type: 'button', class: 'btn extend-btn', disabled: !view.canExtend,
                onclick: () => guard(async () => {
                  const before = view.extendsLeft;
                  show(await driver.extend(), { keepInput: true });
                  if (view.extendsLeft < before) say('เพิ่มเวลา 60 วินาทีแล้ว · ถ้าเพิ่มเวลา ต้องตามใจเบญเพิ่มอีกนะ อิอิ');
                  document.getElementById('answer')?.focus({ preventScroll: true });
                }),
              }, view.extendsLeft > 0 ? `เพิ่มเวลา +60 วิ (เหลือ ${view.extendsLeft}/${EXTEND_MAX} ครั้งในข้อนี้)` : `ใช้สิทธิ์เพิ่มเวลาครบ ${EXTEND_MAX} ครั้งในข้อนี้แล้ว`),
              view.extendsUsed ? h('p', { class: 'ben-note' }, `⏱ เพิ่มไปแล้ว ${view.extendsUsed} ครั้ง · ถ้าเพิ่มเวลา ต้องตามใจเบญเพิ่มอีกนะ อิอิ 💸`) : null),
            h('div', { id: 'duck-slot', class: 'duck-slot' }))
        : h('p', { class: 'timer untimed' }, 'ซ้อมแบบไม่จับเวลา'),
      h('h2', { id: 'prompt', class: 'prompt' }, q.prompt),
      visualNode(),
      h('div', { class: 'hints' },
        h('h3', {}, `คำใบ้ที่เปิดแล้ว ${q.hints.length}/${q.hintsTotal}`),
        q.hints.length
          ? h('ol', {}, q.hints.map((t) => h('li', {}, t)))
          : h('p', { class: 'small' }, 'ยังไม่ได้เปิดคำใบ้ เปิดได้โดยไม่หักคะแนน'),
        q.bonusHint ? h('p', { class: 'bonus-hint' }, `🦆 คำใบ้พิเศษ: ${q.bonusHint}`) : null,
        h('div', { class: 'row' }, hintBtn, bonusBtn),
        q.bonusHint ? h('p', { class: 'small bonus-note' }, `แลกมาด้วยเป็ด ${BONUS_DUCKS} ตัว · ซากเป็ดแมตช์นี้ ${carcasses()} ตัว`) : null),
      form));
  startTimer();
  input.focus({ preventScroll: prevInput !== null && prevInput !== undefined });
}

async function renderPrepare() {
  stopTimer();
  const v = view.question.visual;
  mount('play', h('section', { class: 'card play' }, header(), h('p', { class: 'loading', role: 'status' }, 'กำลังเตรียมภาพ เวลายังไม่เริ่ม…')));
  const ok = await preloadPhoto(v.assetPath);
  guard(async () => show(await driver.begin(ok)));
}

function renderLocked() {
  stopTimer();
  const q = view.question;
  const L = view.locked;
  const o = OUTCOME[L.outcome];
  const key = `${view.id}:${view.index}`;
  const fresh = lastLockKey !== key;
  const wrongCount = view.outcomes.filter((o) => o === 'wrong').length;
  ducks.setPile(wrongCount + BONUS_DUCKS * view.bonusUsed, fresh && L.outcome === 'wrong');
  const nearMiss = L.outcome === 'correct' && q.limitMs !== null && q.limitMs - L.ms <= 7000;
  const strip = ducks.lockedStrip({ outcome: L.outcome, nearMiss, wrongCount: wrongCount + BONUS_DUCKS * view.bonusUsed, fresh });
  if (fresh) {
    lastLockKey = key;
    mascot.react(L.outcome, { hold: reducedMotion() });
    if (settings.sfx) sfx(L.outcome === 'skip' ? 'wrong' : L.outcome);
    say(`${o.text} เฉลย ${L.answer}`);
  }
  const nextBtn = h('button', {
    type: 'button', class: 'btn primary big',
    onclick: () => guard(async () => { mascot.react('idle'); show(await driver.next()); }),
  }, L.isLast ? 'ดูสรุปผล' : 'ข้อต่อไป');

  mount('play',
    h('section', { class: 'card play', 'aria-labelledby': 'prompt' },
      header(),
      h('p', { class: `verdict verdict-${L.outcome}` }, h('span', { class: 'verdict-icon', 'aria-hidden': 'true' }, o.icon), o.text,
        L.outcome === 'correct' ? ' · +1 คะแนน' : ' · 0 คะแนน'),
      strip,
      h('h2', { id: 'prompt', class: 'prompt' }, q.prompt),
      visualNode(L.answer),
      h('dl', { class: 'reveal' },
        h('dt', {}, 'เฉลย'), h('dd', { class: 'answer' }, L.answer),
        L.given ? [h('dt', {}, 'คุณตอบ'), h('dd', {}, L.given)] : null,
        h('dt', {}, 'คำอธิบาย'), h('dd', {}, L.explanation),
        h('dt', {}, 'สถิติข้อนี้'), h('dd', {}, `ใช้เวลา ${fmtDuration(L.ms)} · เปิดคำใบ้ ${L.hints} ขั้น`),
        h('dt', {}, 'แหล่งอ้างอิง'),
        h('dd', {}, h('ul', { class: 'sources' }, L.sources.map((s) => h('li', {}, extLink(s.url, `${s.publisher}: ${s.title}`)))))),
      nextBtn));
  nextBtn.focus();
}

// ---------- สรุปผล ----------
function downloadJson(data, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function reportSection(summary) {
  const box = h('section', { class: 'card', 'aria-labelledby': 'report-title' }, h('h2', { id: 'report-title' }, 'ส่งผลให้ผู้จัดเกม'));
  const canReport = driver.kind === 'server' && summary.source === 'server' && summary.type === 'main' && driver.reporting !== 'disabled';
  if (!canReport) {
    box.append(h('p', {}, driver.kind === 'server' && driver.reporting === 'disabled'
      ? 'ระบบรายงานอีเมลปิดอยู่ ใช้ปุ่ม “บันทึกผล (JSON)” เพื่อเก็บหรือส่งผลเองได้'
      : summary.type !== 'main'
        ? 'ผลซ้อมไม่ส่งรายงาน ใช้ปุ่ม “บันทึกผล (JSON)” ได้'
        : 'ผลนี้เป็นผลในเครื่อง การส่งอีเมลปิดอยู่ในโหมดนี้ ใช้ปุ่ม “บันทึกผล (JSON)” เพื่อเก็บหรือส่งผลเองได้'));
    return box;
  }
  const status = h('p', { role: 'status', class: 'small' }, 'กำลังโหลดตัวอย่างข้อมูล…');
  const TEXT = {
    none: 'ยังไม่ได้ส่ง', sending: 'กำลังส่ง…', accepted: 'ผู้ให้บริการอีเมลรับคำขอแล้ว (ยังไม่ยืนยันว่าถึงกล่องจดหมาย)',
    mock: 'โหมดจำลอง: บันทึกไว้ที่เซิร์ฟเวอร์ ไม่ได้ส่งอีเมลจริง', failed: 'ส่งไม่สำเร็จ ลองอีกครั้งได้',
    unknown: 'ไม่แน่ใจว่าผู้ให้บริการรับแล้วหรือยัง รอตรวจสอบก่อนลองซ้ำ', disabled: 'ระบบรายงานปิดอยู่', limited: 'ส่งบ่อยเกินไป ลองใหม่ภายหลัง',
  };
  const btn = h('button', { type: 'button', class: 'btn primary', disabled: true }, 'ยืนยันส่งผล');
  const paint = (st) => {
    status.textContent = `สถานะ: ${TEXT[st] || st}`;
    btn.disabled = !['none', 'failed', 'unknown'].includes(st);
  };
  btn.addEventListener('click', () => guard(async () => {
    paint('sending');
    try { paint((await driver.reportSend(summary.id)).status); } catch { paint('failed'); }
  }));
  driver.reportPreview(summary.id).then((p) => {
    box.insertBefore(h('div', {},
      h('p', {}, 'ข้อมูลด้านล่างคือทั้งหมดที่จะส่งให้ผู้จัดเกมทางอีเมลเมื่อคุณกดยืนยัน ไม่มีคำตอบที่คุณพิมพ์ อีเมล ที่อยู่ไอพี หรือข้อมูลเครื่อง'),
      h('pre', { class: 'preview', tabindex: 0, 'aria-label': 'ตัวอย่างข้อมูลที่จะส่ง' }, p.text)), status);
    paint(p.status);
  }).catch(() => { status.textContent = 'โหลดตัวอย่างไม่สำเร็จ'; });
  box.append(status, btn, h('p', { class: 'small' }, 'ไม่ส่งก็ได้ ผลยังเก็บในเครื่องและกดบันทึกผลได้ตามปกติ'));
  return box;
}

function renderSummary(s, { fresh = false } = {}) {
  stopTimer();
  ducks.setPile(s.items.filter((i) => i.outcome === 'wrong').length + BONUS_DUCKS * (s.bonusUsed || 0));
  const cam = fresh && s.type === 'main' ? ducks.summaryCam(s.passed) : null;
  if (fresh) {
    mascot.react(s.passed ? 'pass' : 'fail', { hold: true });
    say(`${s.passed ? 'ผ่าน' : 'ยังไม่ผ่าน'} ได้ ${s.correct} จาก ${s.total} ข้อ`);
  }
  const missed = s.items.filter((i) => i.outcome !== 'correct');
  const title = h('h2', { id: 'sum-title', tabindex: -1 }, s.type === 'main' ? 'สรุปผลแมตช์หลัก' : `สรุปผลซ้อม · ${MODE_LABEL[s.practiceMode]}`);
  mount('home',
    h('section', { class: 'card', 'aria-labelledby': 'sum-title' },
      title,
      h('p', { class: `result ${s.passed ? 'pass' : 'fail'}` },
        h('span', { class: 'verdict-icon', 'aria-hidden': 'true' }, s.passed ? '★' : '✗'),
        s.passed ? 'ผ่าน — แฟนพันธุ์แท้ตัวจริง' : 'ยังไม่ผ่าน'),
      cam,
      h('p', { class: 'score' }, h('b', {}, `${s.correct}/${s.total}`), ` ข้อ · ${s.percent}%`),
      h('p', { class: 'small' }, `เกณฑ์ผ่าน ${s.passPercent}% คือต้องถูกอย่างน้อย ${s.needed} จาก ${s.total} ข้อ ตัดสินจากจำนวนข้อจริง ไม่ใช้เปอร์เซ็นต์ที่ปัดเศษ (ตัวเลข % ด้านบนตัดทศนิยมที่ 2 ไม่ปัดขึ้น)`),
      h('p', {}, `${s.nickname ? `ผู้เล่น ${s.nickname} · ` : ''}${fmtDate(s.finishedAt)} · เวลารวม ${fmtDuration(s.timeMs)} · เปิดคำใบ้รวม ${s.hints} ขั้น · เพิ่มเวลารวม ${s.extendsUsed ?? 0} ครั้ง · คำใบ้พิเศษ ${s.bonusUsed ?? 0}/${BONUS_MAX} ข้อ (เป็ดสังเวย ${BONUS_DUCKS * (s.bonusUsed ?? 0)} ตัว)${s.extendsUsed ? ' (อย่าลืมตามใจเบญ อิอิ)' : ''} · ${s.source === 'server' ? 'ผลจากเซิร์ฟเวอร์' : 'ผลในเครื่อง'}${s.type === 'practice' ? ` · ${TIMING_LABEL[s.timing]}` : ''}`),
      h('table', { class: 'table' },
        h('caption', {}, 'คะแนนแยกโหมด'),
        h('thead', {}, h('tr', {}, ['โหมด', 'ถูก', 'คำใบ้', 'เวลา'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, Object.entries(s.byMode).map(([m, v]) =>
          h('tr', {}, h('th', { scope: 'row' }, MODE_LABEL[m]), h('td', {}, `${v.correct}/${v.total}`), h('td', {}, v.hints), h('td', {}, fmtDuration(v.ms)))))),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary', onclick: () => guard(async () => { await driver.abandon(); store.remove('lfcq.duckbeats'); renderHome(); focusFirst(); }) }, 'เล่นใหม่'),
        h('button', { type: 'button', class: 'btn', onclick: renderHistory }, 'ดูผลย้อนหลัง'),
        h('button', { type: 'button', class: 'btn', onclick: () => downloadJson(s, `lfc-quiz-result-${new Date(s.finishedAt).toISOString().slice(0, 10)}.json`) }, 'บันทึกผล (JSON)'))),
    fresh ? reportSection(s) : null,
    h('section', { class: 'card', 'aria-labelledby': 'missed-title' },
      h('h2', { id: 'missed-title' }, `ข้อที่ผิด ข้าม หรือหมดเวลา (${missed.length})`),
      missed.length === 0 ? h('p', {}, 'ไม่มี — ถูกทุกข้อ') : h('ol', { class: 'review' }, missed.map((i) => reviewItem(i)))),
    h('details', { class: 'card' },
      h('summary', {}, `เฉลยทุกข้อพร้อมลิงก์อ้างอิง (${s.items.length})`),
      h('ol', { class: 'review' }, s.items.map((i) => reviewItem(i)))));
  title.focus();
}

function reviewItem(i) {
  const o = OUTCOME[i.outcome];
  return h('li', { value: i.no },
    h('p', {}, h('span', { class: `chip chip-${i.outcome}` }, `${o.icon} ${o.text}`), ` ${MODE_LABEL[i.mode]} · ${i.prompt}`),
    h('p', {}, h('strong', {}, `เฉลย: ${i.answer}`), i.given ? ` · คุณตอบ: ${i.given}` : '', ` · คำใบ้ ${i.hints} · ${fmtDuration(i.ms)}`,
      i.usedFallback ? ' · ใช้ข้อสำรองแทนรูปถ่าย' : ''),
    h('p', { class: 'small' }, i.explanation),
    h('p', { class: 'small' }, 'อ้างอิง: ', i.sources.flatMap((src, n) => [n ? ' · ' : '', extLink(src.url, `${src.publisher}: ${src.title}`)])));
}

// ---------- ผลย้อนหลัง ----------
function renderHistory() {
  stopTimer();
  const list = historyOf(store);
  const title = h('h2', { id: 'hist-title', tabindex: -1 }, 'ผลย้อนหลังในเครื่องนี้');
  const confirmBox = h('div', { class: 'row' });
  const askClear = () => {
    const yes = h('button', { type: 'button', class: 'btn danger', onclick: () => { clearHistory(store); say('ล้างประวัติแล้ว'); renderHistory(); } }, 'ยืนยันล้างประวัติทั้งหมด');
    confirmBox.replaceChildren(h('p', { role: 'alert' }, 'ล้างแล้วกู้คืนไม่ได้ ต้องการล้างจริงหรือไม่?'), yes,
      h('button', { type: 'button', class: 'btn ghost', onclick: () => confirmBox.replaceChildren() }, 'ยกเลิก'));
    yes.focus();
  };
  const section = (label, items) => h('div', {},
    h('h3', {}, `${label} (${items.length})`),
    items.length === 0 ? h('p', { class: 'small' }, 'ยังไม่มีผล') : h('ul', { class: 'history' }, items.map((s) =>
      h('li', {},
        h('button', { type: 'button', class: 'linklike', onclick: () => renderSummary(s) },
          `${s.passed ? '★ ผ่าน' : '✗ ไม่ผ่าน'} · ${s.correct}/${s.total} (${s.percent}%) · ${s.type === 'practice' ? `${MODE_LABEL[s.practiceMode]} · ` : ''}${fmtDate(s.finishedAt)}${s.nickname ? ` · ${s.nickname}` : ''}`)))));
  mount('home',
    h('section', { class: 'card', 'aria-labelledby': 'hist-title' },
      title,
      h('p', { class: 'small' }, `เก็บ ${list.length} จากสูงสุด 20 รอบล่าสุด ในเบราว์เซอร์นี้เท่านั้น`),
      section('แมตช์หลัก', list.filter((s) => s.type === 'main')),
      list.some((s) => s.type === 'practice') ? section('ผลซ้อม', list.filter((s) => s.type === 'practice')) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary', onclick: () => { renderHome(); focusFirst(); } }, 'กลับหน้าแรก'),
        h('button', { type: 'button', class: 'btn', disabled: list.length === 0, onclick: () => downloadJson(list, 'lfc-quiz-history.json') }, 'บันทึกผลทั้งหมด (JSON)'),
        h('button', { type: 'button', class: 'btn ghost', disabled: list.length === 0, onclick: askClear }, 'ล้างประวัติ')),
      confirmBox));
  title.focus();
}

// ---------- เริ่มระบบ ----------
async function boot() {
  setupSettings();
  if (!store.persistent) {
    const n = document.getElementById('storage-notice');
    n.hidden = false;
    n.textContent = 'เบราว์เซอร์นี้ไม่มีพื้นที่จัดเก็บ: เล่นได้ตามปกติ แต่ผลและความคืบหน้าจะหายเมื่อปิดหรือรีเฟรชหน้า';
  }
  const config = await detectServer();
  if (config) {
    driver = new RemoteDriver(store, config);
  } else {
    const bank = await (await fetch('data/question-bank.th.json?v=20261202230220')).json();
    driver = new LocalDriver(bank, store);
    PASS = bank.match.passPercent;
  }
  // เปิดเว็บใหม่ทุกครั้งเริ่มที่หน้าแรก รอบที่ค้างไว้ถูกทิ้ง กดเริ่มแล้วได้ข้อ 1 ของแมตช์ใหม่เสมอ
  await driver.abandon();
  store.remove('lfcq.duckbeats');
  renderHome();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && view && view.phase === 'active') sync(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) sync(); });
}

boot().catch((err) => {
  console.error(err);
  mount('home', h('section', { class: 'card' }, h('h2', {}, 'เปิดเกมไม่สำเร็จ'),
    h('p', {}, 'โหลดคลังคำถามไม่ได้ ตรวจว่าเปิดผ่านเว็บเซิร์ฟเวอร์ (ไม่ใช่เปิดไฟล์ตรง ๆ) แล้วลองรีเฟรช')));
});
