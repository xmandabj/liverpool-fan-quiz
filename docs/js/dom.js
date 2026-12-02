// ตัวช่วยสร้าง DOM: ข้อความทุกชิ้นเข้าเป็น text node จึงไม่เกิด XSS จากข้อมูลคลังหรือชื่อเล่น
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** ลิงก์ออกนอกเกม: รับเฉพาะ https */
export function extLink(url, text) {
  if (!/^https:\/\//.test(url)) return document.createTextNode(text);
  return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text);
}
