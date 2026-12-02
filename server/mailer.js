// โมดูลรายงานอีเมล: ผู้ให้บริการจริงหนึ่งราย (Resend ผ่าน HTTPS) และโหมดจำลองสำหรับทดสอบ
// ค่าทั้งหมดอ่านจากตัวแปรฝั่งเซิร์ฟเวอร์เท่านั้น ไม่เคยส่งผู้รับ/ผู้ส่ง/กุญแจกลับไปให้ผู้เล่น
import { MODE_LABEL } from '../docs/js/core.js';

export const REPORT_SUBJECT = 'ผลเกมลิเวอร์พูลแฟนพันธุ์แท้';
const ADDRESS = /^[^\s@<>,;"]+@([a-z0-9-]+\.)+[a-z]{2,}$/i;

/** ตรวจที่อยู่ผู้รับ: ปฏิเสธโดเมนที่ลงท้ายป้ายซ้ำ (เช่น example.com.com) ซึ่งน่าจะพิมพ์ผิด ไม่เดาแก้ให้ */
export function checkRecipient(address) {
  const a = typeof address === 'string' ? address.trim() : '';
  if (!a) return { ok: false, reason: 'recipient-missing' };
  if (!ADDRESS.test(a)) return { ok: false, reason: 'recipient-invalid' };
  const labels = a.split('@')[1].toLowerCase().split('.');
  if (labels.length >= 3 && labels.at(-1) === labels.at(-2)) return { ok: false, reason: 'recipient-flagged-domain' };
  return { ok: true, address: a };
}

/** อ่านการตั้งค่าและบอกเหตุผลเมื่อยังเปิดใช้ไม่ได้ (ไม่มีข้อมูลลับในผลลัพธ์ส่วน public) */
export function mailConfig(env) {
  const provider = (env.EMAIL_PROVIDER || 'resend').toLowerCase();
  if (String(env.EMAIL_REPORTING_ENABLED || 'false').toLowerCase() !== 'true') return { enabled: false, reason: 'flag-off' };
  const to = checkRecipient(env.REPORT_TO);
  if (!to.ok) return { enabled: false, reason: to.reason };
  if (provider === 'mock') return { enabled: true, provider, to: to.address, from: env.REPORT_FROM || 'mock@localhost' };
  if (provider !== 'resend') return { enabled: false, reason: 'provider-unknown' };
  if (!ADDRESS.test((env.REPORT_FROM || '').trim())) return { enabled: false, reason: 'sender-missing' };
  if (!env.EMAIL_API_KEY) return { enabled: false, reason: 'key-missing' };
  return { enabled: true, provider, to: to.address, from: env.REPORT_FROM.trim(), key: env.EMAIL_API_KEY };
}

/** เนื้อหาอีเมล plain text สร้างจากผลที่เซิร์ฟเวอร์บันทึกไว้เท่านั้น */
export function reportText(p) {
  const lines = [
    'รายงานผลแมตช์หลัก · ลิเวอร์พูลแฟนพันธุ์แท้: แกตายแน่ 555',
    p.nickname ? `ชื่อเล่น: ${p.nickname}` : 'ชื่อเล่น: (ไม่ได้ระบุ)',
    `วันเวลาที่จบ: ${p.finishedAt}`,
    `ผล: ${p.passed ? 'ผ่าน' : 'ไม่ผ่าน'}`,
    `คะแนนรวม: ${p.correct}/${p.total} (${p.percent}%)`,
    `จำนวนคำใบ้ที่เปิด: ${p.hints}`,
    `จำนวนครั้งที่เพิ่มเวลา: ${p.extends ?? 0}`,
    'คะแนนแยกโหมด:',
    ...Object.entries(p.byMode).map(([m, v]) => `  - ${MODE_LABEL[m] || m}: ${v.correct}/${v.total}`),
  ];
  return lines.join('\n');
}

/**
 * คืนค่า { state } ตามข้อเท็จจริง:
 *  accepted = ผู้ให้บริการตอบรับคำขอ (ไม่ได้แปลว่าถึงกล่องจดหมาย)
 *  mock     = โหมดจำลอง ไม่มีอีเมลจริง
 *  failed   = ผู้ให้บริการปฏิเสธชัดเจน ลองใหม่ได้
 *  unknown  = ไม่ทราบว่ารับแล้วหรือยัง (เครือข่ายล่ม/หมดเวลา) ต้องรอตรวจสอบก่อนลองซ้ำ
 */
export function createMailer(config, { fetchImpl = fetch, mockSink = () => {} } = {}) {
  return {
    async send({ idempotencyKey, text }) {
      if (!config.enabled) return { state: 'disabled' };
      if (config.provider === 'mock') {
        mockSink({ idempotencyKey, subject: REPORT_SUBJECT, text });
        return { state: 'mock' };
      }
      let res;
      try {
        res = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            authorization: `Bearer ${config.key}`,
            'content-type': 'application/json',
            'idempotency-key': idempotencyKey, // ไอดีแมตช์เดิมทุกครั้ง กันส่งซ้ำที่ฝั่งผู้ให้บริการ
          },
          body: JSON.stringify({ from: config.from, to: [config.to], subject: REPORT_SUBJECT, text }),
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        return { state: 'unknown' };
      }
      if (res.ok) return { state: 'accepted' };
      if (res.status >= 500) return { state: 'unknown', code: res.status };
      return { state: 'failed', code: res.status };
    },
  };
}
