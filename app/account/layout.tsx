// หน้าบัญชีมีข้อมูลส่วนตัว: เรนเดอร์ใหม่ทุกครั้ง เพื่อให้ตอบ Cache-Control: no-store
// เบราว์เซอร์จะไม่เก็บหน้านี้ไว้แสดงซ้ำเมื่อกดย้อนกลับหลังออกจากระบบ
export const dynamic = 'force-dynamic';

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
