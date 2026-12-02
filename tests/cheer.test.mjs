import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RECOMMENDED, parseYouTubeId, watchUrl, embedUrl } from '../docs/js/cheer-util.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('เพลงเชียร์: เพลงแนะนำและที่อยู่ตัวเล่นทางการ', () => {
  assert.equal(RECOMMENDED.id, 'OV5_LQArLa0');
  assert.equal(watchUrl(RECOMMENDED.id), 'https://www.youtube.com/watch?v=OV5_LQArLa0');
  const url = new URL(embedUrl(RECOMMENDED.id, 'https://xmandabj.github.io'));
  assert.equal(url.origin + url.pathname, 'https://www.youtube-nocookie.com/embed/OV5_LQArLa0');
  assert.equal(url.searchParams.get('controls'), '1'); // ใช้ปุ่มควบคุมของตัวเล่นตามปกติ
  assert.equal(url.searchParams.get('origin'), 'https://xmandabj.github.io');
});

test('เพลงเชียร์: รับเฉพาะลิงก์คลิป YouTube', () => {
  for (const ok of ['https://www.youtube.com/watch?v=OV5_LQArLa0', 'https://youtu.be/OV5_LQArLa0?t=10', 'https://m.youtube.com/watch?v=OV5_LQArLa0&list=x', 'https://www.youtube.com/embed/OV5_LQArLa0', ' OV5_LQArLa0 ']) {
    assert.equal(parseYouTubeId(ok), 'OV5_LQArLa0', ok);
  }
  for (const bad of ['', 'เพลงเชียร์', 'https://example.com/watch?v=OV5_LQArLa0', 'https://youtube.com.evil.example/watch?v=OV5_LQArLa0', 'javascript:alert(1)', 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/watch?v=OV5_LQArLa0"><script>']) {
    assert.equal(parseYouTubeId(bad), null, bad);
  }
});

test('เพลงเชียร์: เริ่มเงียบ ไม่มีตัวเล่นหรือไฟล์เสียงฝังในหน้าเว็บตั้งแต่โหลด และแยกจากตรรกะเกม', () => {
  const html = read('docs/index.html');
  assert.ok(!/<iframe|<audio|<video|autoplay/i.test(html));
  assert.match(html, /id="cheer"[^>]*hidden/);
  assert.match(html, /เปิดเพลงเชียร์แอนฟิลด์/);
  assert.match(html, /id="yt-open"[^>]*href="https:\/\/www\.youtube\.com\/watch\?v=OV5_LQArLa0"/);
  assert.ok(!/music-file|type="file"/.test(html)); // ไม่มีโหมดไฟล์ในเครื่อง
  const cheer = read('docs/js/cheer.js');
  assert.ok(!/core\.js|drivers\.js|localStorage/.test(cheer)); // ไม่แตะเวลา คะแนน หรือสถานะเกม
  assert.match(read('server/server.js'), /frame-src https:\/\/www\.youtube-nocookie\.com/);
});
