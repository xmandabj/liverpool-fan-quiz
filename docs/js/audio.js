// เสียงเอฟเฟกต์สั้นที่สังเคราะห์เอง (ปิดเป็นค่าเริ่มต้น) เพลงเชียร์อยู่ใน cheer.js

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
