import crypto from 'crypto';
import prisma from '@/lib/prisma';

/**
 * รหัสการลงทะเบียน (ticket_code) และรหัสรายการ (slip_id) ที่ไม่ซ้ำ
 * - ticket_code รูปแบบเดิม PREFIX-ปี-เลข 4 หลัก แต่สุ่มด้วย crypto และตรวจกับฐานข้อมูลว่ายังไม่มีใครใช้
 *   (เดิมสุ่ม 4 หลักโดยไม่ตรวจซ้ำ เมื่อมีผู้ลงทะเบียนหลักร้อยรายการ โอกาสรหัสชนกันสูงมาก
 *   และหลายส่วนของระบบค้นรายการด้วย ticket_code เช่น การยกเลิกรายการกลุ่ม)
 * - slip_id ต่อท้ายด้วยค่าสุ่ม กันคำขอที่เข้ามาในมิลลิวินาทีเดียวกันได้รหัสซ้ำ
 */

const MAX_ATTEMPTS = 25;

export async function generateUniqueTicketCode(prefix: string): Promise<string> {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    // หลังลองหลายครั้งแล้วยังชน (รหัส 4 หลักของปีนี้ใกล้เต็ม) ขยายเป็น 5 หลัก
    const digits = attempt < MAX_ATTEMPTS - 5 ? crypto.randomInt(1000, 10000) : crypto.randomInt(10000, 100000);
    const code = `${prefix}-${year}-${digits}`;
    const taken = await prisma.payment_slips.findFirst({ where: { ticket_code: code }, select: { slip_id: true } });
    if (!taken) return code;
  }
  return `${prefix}-${year}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function newSlipId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}
