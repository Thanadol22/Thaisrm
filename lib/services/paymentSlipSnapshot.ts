import type { payment_slips } from '@prisma/client';
import prisma from '@/lib/prisma';
import { createTableSnapshot } from '@/lib/services/tableSnapshot';

/**
 * ตาราง payment_slips ทั้งตารางจากแคชที่ตรวจการเปลี่ยนแปลงแล้ว (ดู tableSnapshot.ts)
 * หลาย API ของแอดมินต้องใช้ selected_activities ซึ่งเป็น JSON ขนาดใหญ่ การดึงซ้ำทุกคำขอทำให้ปริมาณข้อมูลจาก Neon สูงมาก
 */
export const getPaymentSlipSnapshot = createTableSnapshot<payment_slips>('payment_slips', () =>
  prisma.payment_slips.findMany({ orderBy: { id: 'asc' } })
);

/** เลือกเฉพาะฟิลด์ที่ต้องการ (ให้ผลลัพธ์เหมือน select ของ Prisma) */
export function pickSlipFields<K extends keyof payment_slips>(rows: payment_slips[], keys: readonly K[]): Array<Pick<payment_slips, K>> {
  return rows.map((row) => {
    const out = {} as Pick<payment_slips, K>;
    for (const k of keys) out[k] = row[k];
    return out;
  });
}

/** เรียงใหม่สุดก่อน (เหมือน orderBy: { created_at: 'desc' }) */
export function byCreatedAtDesc(a: { created_at: Date }, b: { created_at: Date }): number {
  return b.created_at.getTime() - a.created_at.getTime();
}
