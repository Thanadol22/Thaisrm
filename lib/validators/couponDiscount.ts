/**
 * ตรวจส่วนลดและจำนวนสิทธิ์ของคูปอง — ใช้ทั้งตอนสร้างและแก้ไข คืนข้อความเตือน หรือ null เมื่อถูกต้อง
 * คูปองลดเป็นเงินค่า 0 หรือติดลบจะถูกเติมให้บริษัทแทนคูปองสิทธิ์ฟรีที่มีอยู่
 */
export function couponDiscountError(input: {
  discountType: unknown;
  discountValue: unknown;
  maxUses?: unknown;
}): string | null {
  if (input.discountType === 'fixed') {
    const value = Number(input.discountValue);
    if (!Number.isInteger(value) || value <= 0) return 'กรุณากรอกจำนวนเงินส่วนลดเป็นจำนวนเต็มมากกว่า 0 บาท';
  }
  if (input.maxUses !== undefined) {
    const uses = Number(input.maxUses);
    if (!Number.isInteger(uses) || uses < 1) return 'กรุณากรอกจำนวนสิทธิ์เป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป';
  }
  return null;
}
