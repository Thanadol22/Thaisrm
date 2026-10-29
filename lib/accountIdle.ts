/**
 * เวลาที่ไม่มีการใช้งานก่อนหลุดจากระบบหน้า /account (ใช้ทั้งฝั่งเซิร์ฟเวอร์และหน้าเว็บ)
 * บริษัท 5 นาที ตามกฎการตัด session ของตัวแทนบริษัท / สมาชิก 2 ชั่วโมง
 */
export const ACCOUNT_IDLE_SECONDS = { member: 2 * 60 * 60, sponsor: 5 * 60 } as const;

export const PASSWORD_MIN_LENGTH = 8;
