import { redirect } from 'next/navigation';

// ลิงก์ตั้งรหัสผ่านเดิม: ตอนนี้เข้าสู่ระบบด้วย OTP ทุกครั้งแล้ว จึงส่งต่อไปหน้า /account
export default function AccountSetupPage() {
  redirect('/account');
}
