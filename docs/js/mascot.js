// มาสคอตหงส์แดงต้นฉบับของเกม อยู่ในแถบท้องฟ้าด้านบนจึงไม่บังโจทย์
// ท่าทางเป็นการ์ตูนล้วน: ดาว เบาะ ขนกระดาษ ไม่มีการกระพริบถี่

const SVG = `
<svg class="swan" viewBox="0 0 150 90" width="150" height="90" focusable="false">
  <g class="fx fx-cushion"><ellipse cx="72" cy="80" rx="40" ry="8" fill="#f6ecd6" stroke="#2a1a14" stroke-width="2"/><path d="M44 80h56M58 74v12M86 74v12" stroke="#b5121b" stroke-width="2"/></g>
  <g class="bird">
    <path d="M40 50 L20 38 L34 60Z" fill="#8f0f18"/>
    <ellipse cx="68" cy="54" rx="32" ry="17" fill="#c8102e"/>
    <path d="M92 50 C108 46 110 26 98 20" fill="none" stroke="#c8102e" stroke-width="10" stroke-linecap="round"/>
    <path d="M94 47 L106 41" stroke="#f6ecd6" stroke-width="6" stroke-linecap="round"/>
    <circle cx="96" cy="18" r="9" fill="#c8102e"/>
    <path d="M103 15 L120 20 L103 24Z" fill="#f2a900"/>
    <circle class="eye" cx="99" cy="16" r="1.9" fill="#1b1210"/>
    <path class="eye-x" d="M96 13l6 6M102 13l-6 6" stroke="#1b1210" stroke-width="1.6" stroke-linecap="round"/>
    <path class="wing" d="M48 52 C54 24 82 26 84 50 C72 42 60 44 48 52Z" fill="#8f0f18"/>
  </g>
  <g class="fx fx-stars" fill="#f2a900"><path d="M24 14l2.4 5 5.4.6-4 3.8 1.1 5.4L24 26l-4.9 2.8 1.1-5.4-4-3.8 5.4-.6z"/><path d="M128 44l1.8 3.8 4.1.5-3 2.9.8 4.1-3.7-2.1-3.7 2.1.8-4.1-3-2.9 4.1-.5z"/><path d="M58 6l1.6 3.3 3.6.4-2.7 2.5.8 3.6L58 14l-3.3 1.8.8-3.6-2.7-2.5 3.6-.4z"/></g>
  <g class="fx fx-feathers" fill="#f6ecd6" stroke="#2a1a14" stroke-width="1"><rect x="30" y="58" width="9" height="4" rx="2" transform="rotate(-25 34 60)"/><rect x="104" y="60" width="9" height="4" rx="2" transform="rotate(30 108 62)"/><rect x="66" y="30" width="9" height="4" rx="2" transform="rotate(8 70 32)"/></g>
  <g class="fx fx-puff" fill="none" stroke="#f6ecd6" stroke-width="2" stroke-linecap="round"><path d="M122 28c5-2 8 0 10 3M124 36c4-1 7 0 9 2"/></g>
</svg>`;

const STATUS = {
  idle: 'หงส์แดงบินรออยู่ริมสนาม',
  calm: 'ฝูงเป็ดแตกตื่น · หงส์แดงบินสวนนิ่ง ๆ เจอแบบนี้ทุกวัน',
  correct: 'ตอบถูก · หงส์แดงบินวนพร้อมดาว',
  wrong: 'ตอบผิด · หงส์แดงหมุนตัวลงเบาะนุ่ม เดี๋ยวก็ลุก',
  skip: 'ข้ามข้อ · หงส์แดงพักปีกบนเบาะ',
  timeout: 'หมดเวลา · หงส์แดงแตะพื้นแล้วหอบแฮก',
  pass: 'ผ่านเกณฑ์ · หงส์แดงบินฉลอง',
  fail: 'ยังไม่ผ่าน · หงส์แดงพักเหนื่อย รอบหน้าเอาใหม่',
};
const POSE = { correct: 'correct', pass: 'correct', wrong: 'wrong', skip: 'wrong', timeout: 'timeout', fail: 'timeout', idle: 'idle', calm: 'calm' };
const DURATION = { correct: 2600, wrong: 3200, timeout: 3200 };

export function createMascot(host, statusEl) {
  host.innerHTML = SVG; // สตริงคงที่ในซอร์ส ไม่มีข้อมูลจากผู้ใช้
  const swan = host.querySelector('.swan');
  let timer = null;
  let reduced = false;

  function set(state, { hold = false } = {}) {
    clearTimeout(timer);
    const pose = POSE[state] || 'idle';
    swan.setAttribute('class', `swan pose-${pose}`);
    statusEl.textContent = STATUS[state] || STATUS.idle;
    statusEl.dataset.state = state;
    if (pose !== 'idle' && !hold && !reduced) timer = setTimeout(() => set('idle'), DURATION[pose]);
  }
  return {
    react: (state, opts) => set(state, opts),
    setReduced(v) { reduced = v; },
  };
}
