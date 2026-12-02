// ตัวสร้างภาพสกอร์บอร์ดต้นฉบับจากข้อมูล `visual` ในคลัง (ไม่ใช้รูปภายนอก)
// กราฟิกซ่อนจากโปรแกรมอ่านหน้าจอ แล้วให้ข้อความ altTh ที่มีข้อมูลเท่ากันแทน
import { h } from './dom.js?v=20261202230220';

const plate = (text, answer) => {
  if (text !== '?') return h('div', { class: 'sb-team' }, text);
  return answer
    ? h('div', { class: 'sb-team sb-revealed' }, answer)
    : h('div', { class: 'sb-team sb-hidden' }, h('span', {}, '?'));
};

export function renderScoreboard(visual, answer = null) {
  const caption = answer ? visual.caption.replace('?', answer) : visual.caption;
  const [a, b] = visual.score.split(/[–-]/);
  return h('figure', { class: 'sb' },
    h('div', { class: 'sb-graphic', 'aria-hidden': 'true' },
      h('div', { class: 'sb-top' },
        h('span', { class: 'sb-comp' }, visual.competition),
        h('span', { class: 'sb-year' }, String(visual.year))),
      h('div', { class: 'sb-row' },
        plate(visual.left, answer),
        h('div', { class: 'sb-score' }, h('b', {}, a), h('i', {}, ':'), h('b', {}, b)),
        plate(visual.right, answer)),
      h('div', { class: 'sb-cap' }, caption)),
    h('figcaption', { class: 'sr-only' }, answer ? `${visual.altTh} เฉลย: ${answer}` : visual.altTh));
}

/** โหลดรูปถ่ายที่ผู้ดูแลเตรียมไว้ คืนค่า false เมื่อรูปหาย เพื่อให้เกมสลับข้อสำรองก่อนเริ่มเวลา */
export function preloadPhoto(assetPath, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const img = new Image();
    const done = (ok) => { clearTimeout(timer); resolve(ok); };
    const timer = setTimeout(() => done(false), timeoutMs);
    img.onload = () => done(img.naturalWidth > 0);
    img.onerror = () => done(false);
    img.src = assetPath;
  });
}

export function renderPhoto(visual) {
  return h('figure', { class: `photo${visual.cropAllowed ? ' photo-crop' : ''}` },
    h('img', { src: visual.assetPath, alt: visual.altTh }),
    visual.credit ? h('figcaption', {}, `เครดิตภาพ: ${visual.credit} · ${visual.rights}`) : null);
}
