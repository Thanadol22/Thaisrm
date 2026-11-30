/**
 * ร่างใบสมัครสมาชิกระหว่างหน้าใบสมัคร → หน้าชำระเงิน → ย้อนกลับมาแก้ไข
 * เก็บใน sessionStorage: อยู่เฉพาะแท็บนี้ ปิดแท็บแล้วหายเอง ไม่ค้างข้ามรอบการสมัคร
 * ล้างเมื่อส่งใบสมัครสำเร็จ กดล้างฟอร์ม หรือเปิดหน้าใบสมัครใหม่โดยไม่ได้กดย้อนกลับจากหน้าชำระเงิน
 */

const STORAGE_KEY = 'membership_signup_draft';

export interface MembershipSignupDraftIssue {
  /** ลำดับผู้สมัครที่มีปัญหา (null = ไม่ระบุคน) */
  applicantIndex: number | null;
  message: string;
}

export interface MembershipSignupDraft<TApplicant = unknown, TSponsor = unknown> {
  regMode: 'individual' | 'group';
  applicants: TApplicant[];
  sponsorSession: TSponsor | null;
  /** คำขอใบเสร็จที่กรอกไว้ (null = ไม่ต้องการ) */
  receiptRequest?: import('@/lib/receiptRequest').ReceiptRequest | null;
  savedAt: string;
  /** ข้อผิดพลาดจากการส่งใบสมัครที่หน้าชำระเงิน ให้แสดงเมื่อย้อนกลับมาแก้ไข */
  issue?: MembershipSignupDraftIssue | null;
}

export function saveMembershipSignupDraft(draft: MembershipSignupDraft): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {}
}

export function loadMembershipSignupDraft<TApplicant, TSponsor>(): MembershipSignupDraft<TApplicant, TSponsor> | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.applicants) && parsed.applicants.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function clearMembershipSignupDraft(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {}
}

/** บันทึกข้อผิดพลาดจากหน้าชำระเงินลงในร่าง (ถ้ามีร่างอยู่) */
export function setMembershipSignupDraftIssue(issue: MembershipSignupDraftIssue | null): void {
  const draft = loadMembershipSignupDraft();
  if (!draft) return;
  saveMembershipSignupDraft({ ...draft, issue });
}
