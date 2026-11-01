// วันเวลาโอนของสลิป: ใช้ payment_slips.transfer_at (ฐานข้อมูลคำนวณจากข้อความ transfer_date/transfer_time ด้วย trigger)
// ข้อความเดิมปนหลายรูปแบบ (2026-10-09, 5/10/2569, 16 ต.ค. 2569) จึงจัดรูปแบบใหม่จาก transfer_at ให้เหมือนกันทั้งระบบ
// ถ้า transfer_at ว่าง (ข้อความอ่านไม่ได้) แสดงข้อความเดิมตามที่บันทึกไว้

export interface SlipTransferSource {
  transfer_date?: string | null;
  transfer_time?: string | null;
  transfer_at?: Date | string | null;
}

export interface SlipTransferView {
  /** วันที่โอนสำหรับแสดงผล เช่น 16 ต.ค. 2569 (ว่าง = ไม่ระบุ) */
  transferDate: string;
  /** เวลาโอนสำหรับแสดงผล เช่น 14:23 (ว่าง = ไม่ระบุเวลา) */
  transferTime: string;
  /** วันเวลาโอนแบบ ISO ใช้เรียง/กรอง/คำนวณ (null = ไม่มีวันโอนหรืออ่านไม่ได้) */
  transferAt: string | null;
}

const TZ = 'Asia/Bangkok';

function toDate(v: Date | string | null | undefined): Date | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

export function slipTransferView(s: SlipTransferSource): SlipTransferView {
  const rawDate = (s.transfer_date || '').trim();
  const rawTime = (s.transfer_time || '').trim();
  const at = toDate(s.transfer_at);
  if (!at) return { transferDate: rawDate, transferTime: rawTime, transferAt: null };
  return {
    transferDate: at.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }),
    // ไม่ได้กรอกเวลา transfer_at เป็น 00:00 ซึ่งไม่ใช่เวลาโอนจริง จึงไม่แสดง
    transferTime: rawTime
      ? at.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ })
      : '',
    transferAt: at.toISOString(),
  };
}

/** วันโอน + เวลา ในข้อความเดียว เช่น "16 ต.ค. 2569 14:23" (ว่าง = null) */
export function slipTransferText(s: SlipTransferSource): string | null {
  const v = slipTransferView(s);
  return [v.transferDate, v.transferTime].filter(Boolean).join(' ') || null;
}
