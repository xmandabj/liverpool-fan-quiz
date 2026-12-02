// ตัวช่วยล้วน (ไม่มี DOM) ของเมนูเพลงเชียร์ ใช้ทดสอบใน Node ได้
export const RECOMMENDED = {
  id: 'OV5_LQArLa0',
  title: 'You’ll Never Walk Alone — Gerry & The Pacemakers (Official Video)',
};
export const EMBED_ORIGIN = 'https://www.youtube-nocookie.com';

const ID = /^[A-Za-z0-9_-]{11}$/;

/** ดึงไอดีวิดีโอจากลิงก์ YouTube หรือไอดีตรง ๆ คืน null ถ้าไม่ใช่ลิงก์ YouTube */
export function parseYouTubeId(input) {
  const text = typeof input === 'string' ? input.trim() : '';
  if (ID.test(text)) return text;
  let url;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else {
      const m = /^\/(embed|shorts|live)\/([^/?]+)/.exec(url.pathname);
      if (m) id = m[2];
    }
  }
  return id && ID.test(id) ? id : null;
}

export const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

/** ที่อยู่ตัวเล่นฝังทางการของ YouTube (แสดงปุ่มควบคุมตามปกติ) */
export function embedUrl(id, pageOrigin) {
  const q = new URLSearchParams({ autoplay: '1', playsinline: '1', rel: '0', controls: '1', enablejsapi: '1' });
  if (pageOrigin && /^https?:\/\//.test(pageOrigin)) q.set('origin', pageOrigin);
  return `${EMBED_ORIGIN}/embed/${id}?${q}`;
}
