// เมนู “เปิดเพลงเชียร์แอนฟิลด์”: ฝังคลิปด้วยตัวเล่น YouTube ทางการ
// - เริ่มเงียบเสมอ: ไม่โหลด iframe จนกว่าผู้เล่นจะกดเล่นเอง
// - ตัวเล่นมองเห็นตลอดเวลาที่เล่น (ปิดแผง = ถอดตัวเล่นออก ไม่มีการซ่อนแล้วเล่นต่อ)
// - โมดูลนี้ไม่แตะสถานะเกม เวลา หรือคะแนน ถ้าคลิปโหลดไม่ขึ้น ควิซเล่นต่อได้ตามปกติ
import { h } from './dom.js?v=20261202221616';
import { RECOMMENDED, EMBED_ORIGIN, parseYouTubeId, watchUrl, embedUrl } from './cheer-util.js?v=20261202221616';

const READY_TIMEOUT_MS = 10000;
const YT_ERROR = {
  2: 'ลิงก์คลิปไม่ถูกต้อง', 5: 'เบราว์เซอร์นี้เล่นคลิปไม่ได้', 100: 'ไม่พบคลิปนี้',
  101: 'เจ้าของคลิปไม่อนุญาตให้ฝัง', 150: 'เจ้าของคลิปไม่อนุญาตให้ฝัง', 153: 'ตัวเล่นฝังถูกปฏิเสธ',
};

export function setupCheer(doc = document) {
  const $ = (id) => doc.getElementById(id);
  const panel = $('cheer'), toggle = $('open-cheer'), frame = $('yt-frame'), status = $('yt-status');
  const open = $('yt-open'), stop = $('yt-stop'), title = $('yt-title');
  const urlInput = $('yt-url'), useBtn = $('yt-use'), resetBtn = $('yt-reset'), urlHelp = $('yt-url-help');

  let video = { ...RECOMMENDED };
  let iframe = null;
  let readyTimer = null;
  let pingTimer = null;

  const say = (text, state = 'info') => { status.textContent = text; status.dataset.state = state; };
  const post = (msg) => {
    try { iframe?.contentWindow?.postMessage(JSON.stringify({ ...msg, id: 'cheer', channel: 'widget' }), EMBED_ORIGIN); } catch { /* ตัวเล่นยังไม่พร้อม */ }
  };

  function facade() {
    clearTimeout(readyTimer);
    clearInterval(pingTimer);
    iframe = null;
    const btn = h('button', { type: 'button', class: 'yt-start', onclick: load },
      h('span', { class: 'yt-play', 'aria-hidden': 'true' }, '▶'), 'กดเพื่อเล่นคลิปจาก YouTube');
    frame.replaceChildren(btn);
    stop.hidden = true;
    return btn;
  }

  function fail(reason) {
    clearTimeout(readyTimer);
    clearInterval(pingTimer);
    say(`${reason} · กด “เปิดบน YouTube” เพื่อฟังในแท็บใหม่ แล้วเล่นควิซต่อได้ตามปกติ`, 'error');
    open.classList.add('primary');
  }

  function load() {
    if (!navigator.onLine) { facade(); return fail('ออฟไลน์อยู่ โหลดคลิปไม่ได้'); }
    open.classList.remove('primary');
    iframe = h('iframe', {
      src: embedUrl(video.id, location.origin),
      title: `ตัวเล่น YouTube: ${video.title}`,
      allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
      allowfullscreen: true,
      referrerpolicy: 'strict-origin-when-cross-origin',
    });
    iframe.addEventListener('load', () => {
      // ขอให้ตัวเล่นแจ้งสถานะพร้อม/ผิดพลาดกลับมา (โปรโตคอลเดียวกับ YouTube IFrame API)
      const hello = () => {
        post({ event: 'listening' });
        post({ event: 'command', func: 'addEventListener', args: ['onReady'] });
        post({ event: 'command', func: 'addEventListener', args: ['onError'] });
      };
      hello();
      pingTimer = setInterval(hello, 500);
    });
    iframe.addEventListener('error', () => fail('คลิปโหลดไม่ขึ้น'));
    frame.replaceChildren(iframe);
    stop.hidden = false;
    say('กำลังโหลดตัวเล่น YouTube… ใช้ปุ่มควบคุมบนคลิปได้ตามปกติ');
    clearTimeout(readyTimer);
    readyTimer = setTimeout(() => fail('คลิปอาจโหลดไม่ขึ้น'), READY_TIMEOUT_MS);
    stop.focus({ preventScroll: true });
  }

  window.addEventListener('message', (e) => {
    if (!iframe || e.source !== iframe.contentWindow || e.origin !== EMBED_ORIGIN) return;
    let data;
    try { data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    if (!data || typeof data !== 'object') return;
    if (data.event === 'onError') return fail(YT_ERROR[data.info] || 'คลิปนี้ฝังไม่ได้');
    if (data.event === 'onReady' || data.event === 'initialDelivery' || data.event === 'infoDelivery') {
      clearTimeout(readyTimer);
      clearInterval(pingTimer);
      if (status.dataset.state !== 'error') say('ตัวเล่นพร้อมแล้ว · ควบคุมเสียงและการเล่นจากปุ่มบนคลิป');
    }
  });

  function setVideo(next) {
    video = next;
    title.textContent = video.title;
    open.href = watchUrl(video.id);
    open.classList.remove('primary');
    facade();
    say('เปลี่ยนคลิปแล้ว · กดเล่นเมื่อพร้อม เงียบอยู่');
  }

  function setOpen(value) {
    panel.hidden = !value;
    doc.body.dataset.cheer = value ? 'open' : 'closed';
    toggle.setAttribute('aria-expanded', String(value));
    toggle.textContent = value ? 'ปิดเพลงเชียร์แอนฟิลด์' : 'เปิดเพลงเชียร์แอนฟิลด์';
    if (!value) { facade(); say('ยังไม่ได้โหลดคลิป · เงียบอยู่'); } // ปิดแผง = หยุดคลิป ไม่เล่นต่อแบบซ่อนตัวเล่น
  }

  toggle.addEventListener('click', () => {
    const next = panel.hidden;
    setOpen(next);
    if (next) frame.querySelector('.yt-start')?.focus({ preventScroll: false });
  });
  stop.addEventListener('click', () => { facade().focus({ preventScroll: true }); say('ปิดคลิปแล้ว · เงียบอยู่'); });
  useBtn.addEventListener('click', () => {
    const id = parseYouTubeId(urlInput.value);
    if (!id) { urlHelp.textContent = 'ลิงก์นี้ไม่ใช่ลิงก์คลิป YouTube ลองวางลิงก์แบบ https://www.youtube.com/watch?v=…'; return; }
    urlHelp.textContent = 'ใช้คลิปที่วางแล้ว';
    setVideo({ id, title: 'คลิปที่คุณเลือกเอง' });
  });
  resetBtn.addEventListener('click', () => { urlInput.value = ''; urlHelp.textContent = 'กลับไปเพลงแนะนำแล้ว'; setVideo({ ...RECOMMENDED }); });

  title.textContent = video.title;
  open.href = watchUrl(video.id);
  facade();
  setOpen(false); // เริ่มเกมแบบเงียบเสมอ
}
