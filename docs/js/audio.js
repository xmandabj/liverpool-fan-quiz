// ตัวเล่นเพลงพื้นหลังจากไฟล์ในเครื่องของผู้เล่น (ไม่อัปโหลด ไม่สตรีม ไม่มีเพลงบรรจุมากับเกม)
// และเสียงเอฟเฟกต์สั้นที่สังเคราะห์เอง ค่าเริ่มต้นเงียบทั้งหมด

export function setupMusic(doc = document) {
  const $ = (id) => doc.getElementById(id);
  const rights = $('music-rights'), file = $('music-file'), play = $('music-play');
  const mute = $('music-mute'), loop = $('music-loop'), volume = $('music-volume'), status = $('music-status');
  const audio = new Audio();
  audio.loop = true;
  audio.volume = Number(volume.value);
  let url = null;

  const say = (t) => { status.textContent = t; };
  const refresh = () => {
    play.textContent = audio.paused ? 'เล่นเพลง' : 'หยุดเพลง';
    mute.textContent = audio.muted ? 'เปิดเสียง' : 'ปิดเสียง';
    mute.setAttribute('aria-pressed', String(audio.muted));
  };

  rights.addEventListener('change', () => {
    file.disabled = !rights.checked;
    if (!rights.checked) {
      audio.pause();
      if (url) URL.revokeObjectURL(url);
      url = null;
      audio.removeAttribute('src');
      file.value = '';
      play.disabled = mute.disabled = true;
      say('ยังไม่ได้เลือกไฟล์ · เงียบอยู่');
      refresh();
    }
  });
  file.addEventListener('change', () => {
    const f = file.files && file.files[0];
    if (!f || !rights.checked) return;
    if (!f.type.startsWith('audio/')) { say('ไฟล์นี้ไม่ใช่ไฟล์เสียง'); return; }
    audio.pause();
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(f); // ใช้ชั่วคราวในแท็บนี้เท่านั้น
    audio.src = url;
    play.disabled = mute.disabled = false;
    say('เลือกไฟล์แล้ว · กด “เล่นเพลง” เพื่อเริ่ม');
    refresh();
  });
  play.addEventListener('click', async () => {
    if (!url) return;
    if (audio.paused) {
      try { await audio.play(); say('กำลังเล่นเพลง'); } catch { say('เบราว์เซอร์เล่นไฟล์นี้ไม่ได้'); }
    } else { audio.pause(); say('หยุดเพลงแล้ว'); }
    refresh();
  });
  mute.addEventListener('click', () => { audio.muted = !audio.muted; refresh(); });
  loop.addEventListener('change', () => { audio.loop = loop.checked; });
  volume.addEventListener('input', () => { audio.volume = Number(volume.value); });
  audio.addEventListener('ended', () => { say('เพลงจบแล้ว'); refresh(); });
}

let ctx = null;
export function sfx(kind) {
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    const notes = { correct: [660, 880], wrong: [300, 220], timeout: [260, 200] }[kind];
    if (!notes) return;
    notes.forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      const t = ctx.currentTime + i * 0.14;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.15);
    });
  } catch { /* ไม่มีระบบเสียงก็เล่นต่อได้ */ }
}
