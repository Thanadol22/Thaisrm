/**
 * บัญชีแอดมินทั้งหมด ทุกบัญชีใช้รหัสผ่านเดียวกับบัญชีตั้งต้น (ADMIN_PASSWORD_HASH)
 * เพิ่มหรือเอาบัญชีออกที่รายการนี้จุดเดียว
 */
export interface AdminAccount {
  /** ค่าที่ใช้ล็อกอินและบันทึกเป็นผู้ทำรายการ: อีเมลตัวพิมพ์เล็ก หรือชื่อผู้ใช้ของบัญชีตั้งต้น */
  username: string;
  name: string;
}

const ADDITIONAL_ADMIN_ACCOUNTS: AdminAccount[] = [
  { username: 'admin2@example.com', name: 'Admin Two' },
  { username: 'admin3@example.com', name: 'Admin Three' },
];

export function getAdminAccounts(): AdminAccount[] {
  const defaultUsername = (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
  return [{ username: defaultUsername, name: 'ผู้ดูแลหลัก' }, ...ADDITIONAL_ADMIN_ACCOUNTS];
}

/** หาบัญชีจากชื่อผู้ใช้หรืออีเมล ไม่สนตัวพิมพ์ใหญ่เล็ก */
export function findAdminAccount(username: string): AdminAccount | null {
  const key = username.trim().toLowerCase();
  return getAdminAccounts().find((account) => account.username === key) ?? null;
}

/** ชื่อที่แสดงของผู้ใช้ session (บัญชีที่เอาออกไปแล้วแสดงชื่อผู้ใช้เดิม) */
export function adminDisplayName(username: string): string {
  return findAdminAccount(username)?.name ?? username;
}
