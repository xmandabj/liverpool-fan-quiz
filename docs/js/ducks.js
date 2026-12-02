// เอฟเฟกต์ “เป็ดแตกตื่น”: ฝูงเป็ดกรรมการสติแตกประจำสนาม (หงส์แดงยังเป็นมาสคอตหลัก)
// - เป็นการแสดงผลล้วน ไม่เรียกตัวขับเกม ไม่แตะเวลา คำใบ้ หรือคะแนน
// - ฝูงเป็ดอยู่ในชั้นหลังการ์ดและไม่รับการคลิก โจทย์ ตัวเลขเวลา คำใบ้ และช่องตอบจึงเห็นและกดได้ตลอด
// - แต่ละจังหวะเล่นครั้งเดียวต่อข้อ (จำไว้ในที่จัดเก็บ จึงไม่เล่นซ้ำหลังรีเฟรช)
// - ซากเป็ดเป็นการ์ตูน: นอนหงาย ตากากบาท เท้าชี้ฟ้า ไม่มีเลือดหรือแผล
import { h } from './dom.js?v=20261202230220';

export const DUCK_SIGN = 'แกตายแน่ 555 …คะแนนแกอะ!';
export const DUCK_JOKES = [
  'เหลือเจ็ดวิ ยังจะสะกดชื่อเต็มอีกเหรอ!',
  'ขอคำใบ้ได้ แต่ขอเวลาเพิ่มไม่ได้ ก๊าบ!',
  'กรรมการเป็ดเห็นคะแนนแกแล้ว ก๊าบบบ!',
  'นามสกุลอย่างเดียวก็รับนะ รีบพิมพ์!',
];

// รูปเป็ดต้นฉบับ (สตริงคงที่ในซอร์ส ไม่มีข้อมูลจากผู้ใช้)
const DUCK_SVG = `<svg class="duck" viewBox="0 0 64 56" focusable="false" aria-hidden="true"><g class="duck-body">
<path class="duck-feet" d="M25 43v8h-6M37 43v8h-6" fill="none" stroke="#e8820c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M13 31l-9-6 4 11z" fill="#ffd23f" stroke="#2a1a14" stroke-width="2" stroke-linejoin="round"/>
<ellipse cx="30" cy="33" rx="19" ry="12" fill="#ffd23f" stroke="#2a1a14" stroke-width="2"/>
<circle cx="46" cy="17" r="10" fill="#ffd23f" stroke="#2a1a14" stroke-width="2"/>
<path class="duck-beak" d="M54 14l9 3-9 4z" fill="#f28c18" stroke="#2a1a14" stroke-width="1.5" stroke-linejoin="round"/>
<path class="duck-scream" d="M54 19l8 5-9 1z" fill="#c8102e" stroke="#2a1a14" stroke-width="1.2" stroke-linejoin="round"/>
<circle class="duck-eye" cx="48" cy="14" r="2.1" fill="#1b1210"/>
<path class="duck-x" d="M45 11l5 5M50 11l-5 5" stroke="#1b1210" stroke-width="1.8" stroke-linecap="round"/>
<path class="duck-wing" d="M19 31c6-11 19-9 21 2-8-3-14-2-21-2z" fill="#f5b800" stroke="#2a1a14" stroke-width="1.5"/>
</g></svg>`;

const SWAN_SVG = `<svg class="calm-swan" viewBox="0 0 120 70" focusable="false" aria-hidden="true">
<path d="M32 40L14 30l10 18z" fill="#8f0f18"/><ellipse cx="54" cy="42" rx="26" ry="13" fill="#c8102e"/>
<path d="M74 38c12-3 14-19 5-24" fill="none" stroke="#c8102e" stroke-width="8" stroke-linecap="round"/>
<circle cx="78" cy="13" r="7" fill="#c8102e"/><path d="M84 11l13 4-13 3z" fill="#f2a900"/>
<path d="M76 11h5" stroke="#1b1210" stroke-width="1.6" stroke-linecap="round"/>
<path d="M38 40c5-20 26-19 28-1-9-6-18-5-28 1z" fill="#8f0f18"/></svg>`;

const STANDS_SVG = `<svg class="stands" viewBox="0 0 120 44" focusable="false" aria-hidden="true">
<path d="M0 44V30h120v14zM8 30V20h104v10zM16 20V10h88v10z" fill="#4a1016" stroke="#f6ecd6" stroke-opacity=".35"/>
<path d="M2 10h116" stroke="#f6ecd6" stroke-opacity=".5" stroke-width="2"/><path d="M10 2v8M110 2v8" stroke="#f6ecd6" stroke-opacity=".5" stroke-width="2"/></svg>`;

const BOARD_SVG = `<svg class="mini-board" viewBox="0 0 70 40" focusable="false" aria-hidden="true">
<rect x="2" y="2" width="66" height="26" rx="3" fill="#0f0607" stroke="#f2a900" stroke-width="2"/>
<text x="35" y="20" text-anchor="middle" font-size="13" font-weight="700" fill="#ffd98a" font-family="sans-serif">?? – ??</text>
<path d="M20 28v12M50 28v12" stroke="#f6ecd6" stroke-opacity=".5" stroke-width="3"/></svg>`;

export function duck(cls = '', size = null) {
  const el = document.createElement('span');
  el.className = `duck-wrap ${cls}`.trim();
  if (size) el.style.setProperty('--d', `${size}px`);
  el.innerHTML = DUCK_SVG;
  return el;
}
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// ---------- เสียงเป็ด (สังเคราะห์เอง แยกจากเพลงเชียร์) ----------
let ctx = null;
function audio() {
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}
function quack(c, t, f0, f1, dur, vol = 0.08) {
  const o = c.createOscillator();
  const g = c.createGain();
  const bp = c.createBiquadFilter();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  bp.type = 'bandpass';
  bp.frequency.value = 1300;
  bp.Q.value = 2.2;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(bp).connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.03);
}
function thud(c, t, vol = 0.12) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(190, t);
  o.frequency.exponentialRampToValueAtTime(55, t + 0.14);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + 0.18);
}
const SOUNDS = {
  scream: (c, t) => { quack(c, t, 1200, 1900, 0.12, 0.09); quack(c, t + 0.12, 1900, 850, 0.26, 0.09); },
  chorus: (c, t) => { for (let i = 0; i < 9; i++) quack(c, t + rand(0, 0.75), rand(900, 1800), rand(380, 800), rand(0.12, 0.24), 0.045); },
  splat: (c, t) => thud(c, t),
  flop: (c, t) => { for (let i = 0; i < 5; i++) thud(c, t + rand(0, 0.06), 0.06); quack(c, t + 0.25, 700, 300, 0.3, 0.05); },
  survive: (c, t) => { quack(c, t, 600, 950, 0.12, 0.07); quack(c, t + 0.16, 700, 1100, 0.16, 0.07); },
  party: (c, t) => { for (let i = 0; i < 6; i++) quack(c, t + i * 0.12, 700 + i * 90, 1100 + i * 90, 0.1, 0.05); },
};

export function createDucks({ store, isReduced, isMuted, mascot }) {
  const sky = document.getElementById('sky');
  const flock = h('div', { id: 'duck-flock', class: 'duck-fx', 'aria-hidden': 'true' });
  const edge = h('div', { id: 'duck-edge', class: 'duck-fx', 'aria-hidden': 'true' },
    h('div', { class: 'edge-left' }, duck('dead', 40), duck('dead', 34)),
    h('div', { class: 'edge-right' }, duck('dead', 38), h('span', { class: 'mini-sign' }, 'รุ่นก่อนหน้า')));
  document.body.prepend(flock, edge);

  // ลานใต้อัฒจันทร์ในแถบท้องฟ้า: ซากรุ่นก่อนหน้า + ซากสะสมของแมตช์นี้
  const pile = h('div', { class: 'duck-pile' });
  const yard = h('div', { class: 'duck-yard duck-fx', 'aria-hidden': 'true' },
    h('div', { class: 'yard-stands' }, Object.assign(document.createElement('span'), { innerHTML: STANDS_SVG }), duck('dead base', 40), duck('dead base', 36)),
    h('div', { class: 'yard-board' }, Object.assign(document.createElement('span'), { innerHTML: BOARD_SVG }), duck('dead base', 40), h('span', { class: 'mini-sign' }, 'รุ่นก่อนหน้า')),
    pile);
  sky.append(yard);

  let flockTimer = null;
  const play = (name) => {
    if (isMuted()) return;
    const c = audio();
    if (c) SOUNDS[name](c, c.currentTime + 0.01);
  };

  /** เล่นจังหวะนี้ครั้งเดียวต่อข้อ */
  function beat(view, name, fn) {
    const mem = store.get('lfcq.duckbeats', null);
    const box = mem && mem.id === view.id ? mem : { id: view.id, keys: [] };
    const key = `${view.index}:${name}`;
    if (box.keys.includes(key)) return false;
    box.keys.push(key);
    store.set('lfcq.duckbeats', box);
    fn();
    return true;
  }

  let lastJoke = -1;
  function heckle(slot, { canExtend = false } = {}) {
    if (!slot) return;
    let i = Math.floor(Math.random() * DUCK_JOKES.length);
    if (i === lastJoke) i = (i + 1) % DUCK_JOKES.length;
    lastJoke = i;
    // ถ้ายังมีสิทธิ์เพิ่มเวลา มุกนี้ต้องไม่โกหกผู้เล่น
    const joke = i === 1 && canExtend ? 'ขอคำใบ้ได้ ขอเวลาเพิ่มก็ได้ แต่ต้องตามใจเบญนะ ก๊าบ!' : DUCK_JOKES[i];
    slot.replaceChildren(duck('heckler scream', 40), h('p', { class: 'duck-bubble' }, h('strong', {}, DUCK_SIGN), h('span', { class: 'duck-sub' }, joke)));
    slot.classList.add('on');
    play('scream');
  }

  function clearFlock() {
    clearTimeout(flockTimer);
    flock.replaceChildren();
    flock.className = 'duck-fx';
  }

  function panic() {
    clearFlock();
    const reduced = isReduced();
    const n = reduced ? 8 : 16;
    for (let i = 0; i < n; i++) {
      const side = i % 4; // ซ้าย ขวา บน ล่าง: บินมาจากทุกทิศ
      const along = rand(5, 95);
      const [x0, y0, x1, y1] = side === 0 ? [-15, along, 115, rand(0, 100)]
        : side === 1 ? [115, along, -15, rand(0, 100)]
          : side === 2 ? [along, -15, rand(0, 100), 115]
            : [along, 115, rand(0, 100), -15];
      const d = duck(`flyer scream${x1 < x0 ? ' flip' : ''}`, Math.round(rand(34, 56)));
      d.style.setProperty('--x0', `${x0}vw`);
      d.style.setProperty('--y0', `${y0}vh`);
      d.style.setProperty('--x1', `${x1}vw`);
      d.style.setProperty('--y1', `${y1}vh`);
      d.style.setProperty('--mx', `${(x0 + x1) / 2}vw`);
      d.style.setProperty('--my', `${(y0 + y1) / 2}vh`);
      d.style.setProperty('--dur', `${rand(1.4, 2.4).toFixed(2)}s`);
      d.style.setProperty('--delay', `${rand(0, 0.6).toFixed(2)}s`);
      flock.append(d);
    }
    for (let i = 0; i < (reduced ? 6 : 18); i++) {
      const f = h('span', { class: 'feather' });
      f.style.setProperty('--fx', `${rand(0, 100)}vw`);
      f.style.setProperty('--fy', `${rand(0, 80)}vh`);
      f.style.setProperty('--delay', `${rand(0, 1.2).toFixed(2)}s`);
      f.style.setProperty('--rot', `${rand(-160, 160)}deg`);
      flock.append(f);
    }
    // หงส์แดงบินสวนแบบนิ่ง ๆ เหมือนเจอเรื่องนี้ทุกวัน
    flock.append(Object.assign(document.createElement('span'), { className: 'calm-swan-wrap', innerHTML: SWAN_SVG }));
    flock.classList.add('panic');
    mascot.react('calm', { hold: true });
    play('chorus');
    flockTimer = setTimeout(clearFlock, 3200);
  }

  /** หมดเวลา: ทั้งฝูงร่วงแปะพร้อมกันที่ขอบล่างจอ */
  function dropAll() {
    clearFlock();
    for (let i = 0; i < 12; i++) {
      const d = duck('dead faller', Math.round(rand(32, 46)));
      d.style.setProperty('--fx', `${(i * 8.4 + rand(0, 4)).toFixed(1)}vw`);
      d.style.setProperty('--delay', `${rand(0, 0.08).toFixed(2)}s`);
      flock.append(d);
    }
    flock.classList.add('dropped');
    play('flop');
    flockTimer = setTimeout(clearFlock, 3200);
  }

  /** animate: true = ตัวสุดท้ายล้ม, ตัวเลข = จำนวนตัวท้ายที่ล้มพร้อมกัน (เช่น คำใบ้พิเศษ 5 ตัว) */
  function setPile(n, animate = 0) {
    const shown = Math.min(n, 12);
    const k = animate === true ? 1 : Number(animate) || 0;
    const items = [];
    for (let i = 0; i < shown; i++) {
      const d = duck(`dead${i >= shown - k ? ' fall' : ''}`, 32);
      if (i >= shown - k) d.style.setProperty('--i', String(i - (shown - k)));
      items.push(d);
    }
    if (n > shown) items.push(h('span', { class: 'pile-more' }, `+${n - shown}`));
    pile.replaceChildren(...items);
    pile.title = n ? `ซากเป็ดแมตช์นี้ ${n} ตัว` : '';
  }

  function reset() {
    clearFlock();
    yard.classList.remove('revive', 'slump');
    setPile(0);
  }

  /** แถบเป็ดในการ์ดหลังล็อกคำตอบ (คืน null ถ้าจังหวะนี้ไม่มีเป็ด) */
  function lockedStrip({ outcome, nearMiss, wrongCount, fresh }) {
    const mode = fresh ? 'play' : 'settled';
    if (outcome === 'timeout') {
      if (fresh) dropAll();
      return h('div', { class: `duck-strip strip-var ${mode}`, role: 'img', 'aria-label': 'เป็ดทั้งฝูงร่วงแปะ ป้าย VAR เช็กแล้ว หมดจริง' },
        [0, 1, 2, 3].map((i) => { const d = duck('dead drop', 34); d.style.setProperty('--i', i); return d; }),
        h('span', { class: 'var-holder' }, duck('', 38), h('span', { class: 'var-sign' }, 'VAR เช็กแล้ว หมดจริง')));
    }
    clearFlock();
    if (outcome === 'correct' && nearMiss) {
      if (fresh) play('survive');
      return h('div', { class: `duck-strip strip-survive ${mode}`, role: 'img', 'aria-label': 'เป็ดที่กำลังจะแกล้งตายลุกขึ้นตบปีก ตะโกนว่า อ้าว รอด!' },
        duck('riser', 42), h('span', { class: 'duck-bubble' }, 'อ้าว รอด!'));
    }
    if (outcome === 'wrong') {
      if (fresh) play('splat');
      return h('div', { class: `duck-strip strip-wrong ${mode}`, role: 'img', 'aria-label': `เป็ดล้มแปะไปอีกตัว ซากเป็ดแมตช์นี้ ${wrongCount} ตัว` },
        duck('dead collapse', 40), h('span', { class: 'strip-text' }, `แปะ! เป็ดล้มไปอีกตัว · ซากสะสมแมตช์นี้ ${wrongCount} ตัว`));
    }
    return null;
  }

  /** หน้าสรุป: ผ่าน = ซากเป็ดเด้งกลับมาฉลอง, ไม่ผ่าน = กล้องเลื่อนไปเจอเป็ดนอนเต็มอัฒจันทร์ */
  function summaryCam(passed) {
    clearFlock();
    yard.classList.toggle('revive', passed);
    yard.classList.toggle('slump', !passed);
    if (passed) {
      play('party');
      return h('div', { class: 'duck-cam cam-pass', role: 'img', 'aria-label': 'ซากเป็ดเด้งกลับมาฉลอง' },
        h('div', { class: 'cam-row' }, [0, 1, 2, 3, 4, 5].map((i) => { const d = duck('reviver', 40); d.style.setProperty('--i', i); return d; })),
        h('p', { class: 'cam-sign' }, 'รุ่นก่อนหน้าฟื้นแล้ว! ฉลองแฟนพันธุ์แท้ ก๊าบ!'));
    }
    play('flop');
    const rows = [0, 1, 2].map((r) => h('div', { class: 'cam-tier' },
      Array.from({ length: 14 }, (_, i) => duck('dead', 30 - r * 2)).map((d, i) => { d.style.setProperty('--i', i); return d; })));
    return h('div', { class: 'duck-cam cam-fail', role: 'img', 'aria-label': 'เป็ดนอนเต็มอัฒจันทร์ ป้าย กองเชียร์รับผลสอบไม่ไหว' },
      h('div', { class: 'cam-pan' }, rows),
      h('p', { class: 'cam-sign' }, 'กองเชียร์รับผลสอบไม่ไหว'));
  }

  /** คำใบ้พิเศษ: เป็ดล้มตายพร้อมกัน 5 ตัว */
  function sacrifice(total) {
    setPile(total, 5);
    play('flop');
  }

  return { beat, heckle, panic, clearFlock, setPile, reset, lockedStrip, summaryCam, sacrifice };
}
