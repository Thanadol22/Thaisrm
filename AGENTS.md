<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Database Schema Protection & Verification Rules

## 1. กฎข้อห้าม: ห้ามแก้ไขโครงสร้างฐานข้อมูลโดยเด็ดขาด (Strict Schema Protection)
- **ห้ามแก้ไข ลบ เพิ่ม หรือเปลี่ยนแปลงโครงสร้างตารางและคอลัมน์ (DDL) ในฐานข้อมูลโดยเด็ดขาด** เว้นแต่จะมีคำสั่งอนุมัติอย่างชัดเจนจากผู้ใช้ (USER)
- **ห้ามรันคำสั่งที่ส่งผลกระทบต่อโครงสร้างฐานข้อมูล** เช่น `npx prisma db push`, `npx prisma migrate dev`, `npx prisma migrate reset` หรือ DDL SQL statements (`ALTER TABLE`, `DROP`, `RENAME`)
- ไฟล์ `prisma/schema.prisma` และ `db/schema_members.sql` คือ **Single Source of Truth** ห้ามเปลี่ยนแปลงโครงสร้าง

## 2. โครงสร้างตารางและฟิลด์มาตรฐาน (Reference Schemas)
- **members**: `member_no` (String PK - VARCHAR(20) เติมศูนย์ 4 หลักอัตโนมัติ), `id` (BigInt), `fullNameTh` (`full_name_th`), `fullNameEn` (`full_name_en`), `idLast4` (`id_last4`), `mobile`, `email` (UNIQUE), `lineId` (`line_id`), `address`, `workplace`, `work_phone`, `work_start_date`, `position`, `job_category`, `job_category_other`, `scientist_license_no`, `username`, `password_hash`, `referees`, `photo_url`, `id_card_doc`, `degree_cert_doc`, `work_cert_doc`, `membership_status`, `membership_type`, `applied_at`, `expire_date`, `special_expire_date`, `qr_code_data`, `qr_code_image_url`
- **member_educations**: `edu_id` (BigInt PK), `member_no` (String FK -> `members.member_no`), `degree`, `institution`, `graduation_year`
- **meetings**: `meeting_id` (String PK), `meeting_name`, `meeting_date`, `counts_toward_active` (Boolean)
- **meeting_attendances**: `attendance_id` (BigInt PK), `meeting_id` (FK -> `meetings.meeting_id`), `member_no` (String FK -> `members.member_no`), `attendance_status`, `checkin_time`, `UNIQUE(meeting_id, member_no)`

## 3. ขั้นตอนตรวจสอบความถูกต้องก่อนพัฒนาระบบทุกครั้ง (Pre-implementation Checklist)
ก่อนพัฒนาหรือแก้ไข API, Server Actions, Forms, หรือ Components ใดๆ:
1. **ตรวจสอบชื่อฟิลด์**: ต้องเทียบชื่อฟิลด์และตัวสะกดกับ Schema ด้านบนและ `prisma/schema.prisma` ทุกครั้ง ห้ามคิดชื่อฟิลด์เอง
2. **ตรวจสอบชนิดข้อมูล**: `member_no` เป็น `String` (`VARCHAR(20)`), `id` เป็น `BigInt`, Date fields ต้องแปลงข้อมูลให้ถูกต้อง
3. **ตรวจสอบ Foreign Key**: การเชื่อมโยงระหว่างตารางต้องใช้ `member_no` เท่านั้น (ห้ามใช้ `id` หรือ `member_id` แบบเดิม)
4. **ตรวจสอบเงื่อนไข NOT NULL & Default**: รองรับการตรวจสอบข้อมูลให้ตรงตาม constraints เสมอ

---

# Tech Stack & Database Workflow Rules

## 4. บทบาทของแต่ละ Layer (Stack Responsibilities)

ระบบนี้ใช้ 3 Layer ทำงานร่วมกัน — **อย่าสับสนหน้าที่ของแต่ละตัว**:

| Layer | เครื่องมือ | หน้าที่ |
|-------|-----------|--------|
| **Schema Definition** | `prisma/schema.prisma` | ออกแบบโครงสร้างตาราง (Single Source of Truth) |
| **ORM / Query Layer** | Prisma Client (`lib/prisma.ts`) | แปล TypeScript → SQL, ส่ง query ไปที่ DB |
| **Database (Local)** | PostgreSQL (`localhost:5432`) | ฐานข้อมูลสำหรับ development บนเครื่อง |
| **Database (Production)** | Neon (cloud PostgreSQL) | ฐานข้อมูลจริงบน Vercel / production |

> **กฎสำคัญ**: `prisma/schema.prisma` คือแหล่งความจริงหนึ่งเดียว — ห้ามแก้โครงสร้างตารางโดยตรงที่ DB โดยไม่แก้ schema.prisma ก่อน

## 5. กฎการเพิ่มข้อมูล (INSERT Data) — ไม่เปลี่ยนโครงสร้าง

ถ้าต้องการเพิ่มข้อมูล (row) เข้าตารางที่มีอยู่แล้ว **ไม่ต้องแตะ schema.prisma**:

- **สำหรับ Local DB**: ใช้ Prisma Studio (`npx prisma studio` → http://localhost:5555)
- **สำหรับ Production (Neon)**: ใช้ Neon Console → SQL Editor หรือผ่าน API ที่ deploy บน Vercel
- **ผ่านโค้ด API**: เขียน `prisma.<model>.create({ data: { ... } })` ใน route handler

```typescript
// ตัวอย่าง: เพิ่มข้อมูลสมาชิกผ่าน API
import prisma from '@/lib/prisma';
await prisma.member.create({ data: { fullNameTh: '...', ... } });
```

## 6. กฎการเพิ่ม/แก้ไขโครงสร้างตาราง (Schema Changes) — ต้องได้รับอนุมัติก่อน

**ห้ามทำโดยพลการ** — ต้องได้รับคำสั่งอนุมัติอย่างชัดเจนจาก USER ก่อนทุกครั้ง

เมื่อได้รับอนุมัติแล้ว ให้ทำตามลำดับนี้เสมอ:

```
Step 1: แก้ไข prisma/schema.prisma  ← เสมอเป็นขั้นแรก
Step 2: npx prisma db push          ← sync โครงสร้างไปที่ Local DB
Step 3: npx prisma generate         ← อัปเดต TypeScript types
Step 4: ทดสอบบน Local ก่อน
Step 5: push code ขึ้น Git → Vercel build ← Neon จะได้รับ schema ใหม่อัตโนมัติ
```

> ⚠️ **สำคัญ**: `npx prisma db push` โดย default ชี้ไปที่ `DATABASE_URL` ใน `.env`
> - Local `.env` → ชี้ไปที่ `localhost` = ผลกระทบต่อ Local เท่านั้น
> - ถ้าจะ push ไป Neon โดยตรง ต้องเปลี่ยน `DATABASE_URL` ใน `.env` ให้ชี้ไป Neon ก่อน

## 7. กฎการแยก Local vs Production (Environment Rules)

| การกระทำ | ผลกระทบ |
|----------|--------|
| แก้ schema + `db push` (`.env` = localhost) | เปลี่ยนแค่ **Local DB** |
| แก้ schema + `db push` (`.env` = Neon URL) | เปลี่ยน **Neon (Production)** ⚠️ |
| เพิ่มข้อมูลผ่าน Prisma Studio | เข้า **Local DB** เท่านั้น |
| เพิ่มข้อมูลผ่าน Neon Console | เข้า **Neon (Production)** |
| deploy ขึ้น Vercel | โค้ดใหม่ใช้ **Neon** โดยอัตโนมัติ |

## 8. กฎการ Migrate ข้อมูลระหว่าง Local กับ Neon

ถ้าข้อมูลใน Local และ Neon ไม่ตรงกัน ให้ใช้วิธีนี้:

```powershell
# Export จาก Local (data only, ไม่เอา schema)
pg_dump -h localhost -U postgres -d thaisrm `
  --data-only --no-acl --no-owner `
  -t members -t member_educations -t meetings -t meeting_attendances `
  -f "export.sql"

# Import เข้า Neon
psql "<NEON_DATABASE_URL>" -f "export.sql"
```

> ⚠️ ห้ามรัน `pg_dump --schema-only` แล้ว import เข้า Neon เพราะจะทำให้โครงสร้างชนกัน

---

# UI Layering, Modals & Toast Notifications Standard

## 9. กฎมาตรฐานการแสดงผล Modal, Dialog, Popup และ Toast Notification (UI Layer & Portal Rules)

เพื่อให้การแสดงผลของ Modal, Dialog, Popup และ Toast Notification ทั่วทั้งระบบเป็นมาตรฐานเดียวกัน และป้องกันปัญหา **Backdrop โดนตัดหรือถูก Sidebar/Navbar บัง** (CSS Stacking Context Trapping):

### 1. ลำดับชั้น z-index มาตรฐาน (Z-Index Hierarchy):
| UI Element | z-index | การ Mount | Backdrop Overlay Style |
|---|---|---|---|
| **Desktop Sidebar / Topbar** | `z-40` / `z-50` | ใน Layout | - |
| **All Modals / Dialogs / Popups** | `z-[9999]` | `createPortal(..., document.body)` | `fixed inset-0 z-[9999] bg-slate-950/70 backdrop-blur-md` (หรือ `bg-slate-950/60 backdrop-blur-sm`) |
| **Toast Notifications / Snackbars** | `z-[10000]` | `createPortal(..., document.body)` | `fixed bottom-6 left-0 right-0 z-[10000]` (หรือ `fixed top-5 right-5 z-[10000]`) |

### 2. ข้อกำหนดทางเทคนิค (Technical Requirements):
1. **ต้องใช้ `createPortal(..., document.body)` เสมอ**: ห้ามเรนเดอร์ Modal หรือ Toast แบบ inline ภายใต้ component ย่อยเด็ดขาด เพราะ CSS Animation (`animate-fade-in`), Transform หรือ Filter ของ parent จะกัก Stacking Context ทำให้ Modal หลุดไม่พ้น Sidebar
2. **ต้องมี SSR Mounted Guard**: ป้องกัน React Hydration mismatch บน Next.js Client Components
```tsx
const [mounted, setMounted] = useState(false);
useEffect(() => {
  setMounted(true);
}, []);
if (!isOpen || !mounted) return null;
return createPortal(
  <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in">
    {/* Modal Content */}
  </div>,
  document.body
);
```
3. **Backdrop ต้องคลุมทั้งหน้าจอ**: ใช้คลาส `fixed inset-0 z-[9999]` เพื่อให้ครอบคลุมทั้งหน้าจอรวมถึง Sidebar และ Navbar อย่างสมบูรณ์

---

# Corporate Sponsor & Group Registration System Rules

## 10. กฎกระบวนการพัฒนาระบบบริษัทสปอนเซอร์และการลงทะเบียนกลุ่ม (Corporate Sponsors & Group Registration Rules)

1. **การเข้าใช้งานและการยืนยันตัวตนของตัวแทนบริษัท (Sponsor Authentication & OTP)**:
   - ตัวแทนต้องระบุอีเมลเพื่อตรวจสอบกับฐานข้อมูล `sponsors.contact_email` ก่อนเข้าใช้งานเสมอ
   - หน้าลงทะเบียนกลุ่มและฟอร์มเฉพาะ: ระบบส่งรหัสชั่วคราว (OTP 6 หลัก) ไปยังอีเมลตัวแทน (ขอใหม่ทุกครั้งที่เข้าใช้งาน)
   - หน้า `/account` (สมาชิกและบริษัท): กรอกอีเมล → OTP → เข้าหน้าบัญชี ขอ OTP ใหม่ทุกครั้งที่เข้าสู่ระบบ ไม่มีรหัสผ่าน (เปลี่ยนแผน 28 พ.ย. 2026 แผนเดิมแบบตั้งรหัสผ่านเก็บไว้ใน `docs/ACCOUNT_LOGIN_PLAN.md`)
   - อีเมลผู้ติดต่อบริษัทห้ามซ้ำกับอีเมลสมาชิก ตรวจผ่าน `lib/validators/accountEmail.ts` ทุกจุดที่บันทึกอีเมล
   - **Inactivity Timeout 5 นาที**: หากไม่มีการเคลื่อนไหว (Mouse, Keyboard, Touch, Scroll) เกิน 5 นาที ระบบต้องทำการตัด Session/Logout อัตโนมัติและส่งกลับหน้ากรอกอีเมล

2. **การตรวจสอบเลขสมาชิกและบันทึกความเชื่อมโยง (Strict Member Verification & Linking)**:
   - การลงทะเบียนต้องบังคับกรอกเลขสมาชิก (`member_no`) และระบบต้องตรวจสอบว่าเลขสมาชิกตรงกับชื่อในระบบจริง (`fullNameTh` / `fullNameEn`) หากไม่ตรงให้แจ้งเตือนและไม่อนุญาตให้ผ่าน
   - ข้อมูลการเข้าร่วมประชุมใน `meeting_attendances` และ `members` ต้องระบุชื่อบริษัทสปอนเซอร์ (`sponsor_id`, `sponsor_company_name`, `sponsored_by_company`)
   - ในเมนูบริษัท (Company/Sponsor Portal & Admin) ต้องมีแท็บแสดงรายชื่อสมาชิกทั้งหมดที่บริษัทนี้เคยส่งลงทะเบียน

3. **ระบบคูปองและการคำนวณส่วนลด (Top Coupon Input & Auto Calculation)**:
   - ช่องกรอกรหัสคูปองต้องอยู่ด้านบนสุดของหน้าลงทะเบียนสำหรับบริษัท
   - ระบบต้องตรวจสอบความถูกต้องและคำนวณส่วนลดตามชนิดคูปองแบบอัตโนมัติ คูปองมี 2 ชนิดเท่านั้น คือ `free` (ฟรี) และ `fixed` (ลดเป็นจำนวนเงิน) **ไม่มีส่วนลดแบบเปอร์เซ็นต์ ห้ามเพิ่มกลับมา**

---

# UI Text & Bilingual Standard Rules

## 11. กฎข้อห้าม: ห้ามใส่วงเล็บข้อความภาษาอังกฤษต่อท้ายข้อความภาษาไทย (Strict Prohibition of English Parenthesis Suffixes)

1. **ห้ามใส่ข้อความภาษาอังกฤษในวงเล็บ `(...)` ต่อท้าย Label, หัวข้อ, บัตรข้อความ, อีเมลเทมเพลต, Badge, Dropdown Option, Placeholder หรือ UI Text ใดๆ โดยเด็ดขาด**:
   - ❌ **ห้ามทำเด็ดขาด**: `รหัสการลงทะเบียน (Ticket / Ref)`, `รหัสสมาชิก (Member No.)`, `ยืนยันสิทธิ์เรียบร้อย (Confirmed)`, `ปกติ (Active)`, `บุคคลทั่วไป (Non-Member)`, `เปิดใช้งาน (Active)`, `ขอรับรหัสชั่วคราว (Request OTP)`, `บัตรเข้างาน (E-Ticket)`, `รหัสอ้างอิง (Ref Code)`
   - ✅ **สิ่งที่ต้องใช้**: ใช้ภาษาไทยที่กระชับ ชัดเจน และเป็นธรรมชาติ เช่น `รหัสการลงทะเบียน`, `รหัสสมาชิก`, `ยืนยันสิทธิ์เรียบร้อย`, `ปกติ`, `บุคคลทั่วไป`, `เปิดใช้งาน`, `ขอรับรหัสผ่านชั่วคราว`, `บัตรเข้างาน`, `รหัสอ้างอิง`
2. **การรองรับระบบสองภาษา (Bilingual / i18n)**:
   - หากต้องแสดงผลสองภาษา ให้สลับภาษาตามตัวแปรภาษา (เช่น `lang === 'th' ? 'บุคคลทั่วไป' : 'Non-Member'`) โดยแยกขาดจากกันชัดเจน ห้ามนำภาษาอังกฤษมาใส่วงเล็บพ่วงท้ายข้อความภาษาไทยในหน้าจอเดียวกัน


---

# Design System Rules

## 12. กฎชุดดีไซน์กลาง (ใช้กับทุกหน้าที่สร้างใหม่หรือแก้ไข)

ทุกหน้า หน้าต่าง และส่วนประกอบใหม่ **ต้องประกอบจากชุดดีไซน์กลางใน `components/ui/brand.tsx`** ห้ามคิดสีหรือสไตล์ปุ่มขึ้นเอง

### 1. ส่วนประกอบที่ต้องใช้
| ต้องการ | ใช้ |
|---|---|
| พื้นหลังทั้งหน้า | `<BrandPage>` (หรือคลาส `app-canvas`) |
| แถบหัวหน้า | `<BrandHeader>` (หน้าแอดมินใช้ `AdminPageHeader` ซึ่งครอบ BrandHeader อยู่แล้ว) |
| แท็บในแถบหัวชมพู | `<BrandTabs>` (ปุ่มแก้ว `LiquidButton`) |
| ปุ่ม | `<BrandButton variant=...>` หรือ `brandButtonVariants(...)` |
| การ์ด | `<BrandCard>` |
| ข้อความแจ้งในหน้า | `<BrandAlert>` |
| ช่องกรอก | `brandInputClass` |

### 2. สีและความหมาย
- **ชมพู `brand-*`** = สีหลัก: แถบหัว แถบเมนู ไอคอน หัวข้อเน้น (`blue-*`/`indigo-*` ถูกแมปเป็นชมพูแล้ว แต่โค้ดใหม่ให้เขียน `brand-*` ตรง ๆ)
- **ฟ้า `sky-*` / `bg-cta`** = ปุ่มชวนกดหลัก (บันทึก ยืนยัน ส่ง ลงทะเบียน) ใช้ `variant="cta"`
- **ขาว** = การ์ด และไฮไลต์ของรายการที่เลือกบนพื้นชมพู (พื้นขาว ตัวชมพู)
- **เขียว / เหลือง / แดง** = สถานะเท่านั้น (สำเร็จ-อนุมัติ / รอตรวจ / ผิดพลาด-ลบ)
- **ห้ามไล่สีชมพู→ฟ้า** ให้ใช้สองสีแยกกันเป็นสีทึบ
- ห้ามใช้ hex ตายตัว เช่น `bg-[#0026b3]` ให้ใช้โทเคน `brand-*`, `blossom-*`, `sky-*` ใน `app/globals.css`

### 3. เอฟเฟกต์
- พื้นผิวโปร่งบนพื้นชมพูใช้ `glass-on-color`, บนพื้นขาวใช้ `glass-on-light`
- **ห้ามใช้ `backdrop-blur` กับปุ่ม การ์ด หรือกล่อง** (ยกเว้น backdrop ของ Modal ตามกฎข้อ 9)
- ห้ามวงแสงฟุ้งเบลอ (`blur-2xl`/`blur-3xl`) ตกแต่งมุม

### 4. ตัวอักษร
- ฟอนต์ Anuphan (ตั้งที่ `app/layout.tsx`) ห้ามเปลี่ยนรายหน้า
- ข้อความไทยหลายบรรทัดใช้ `leading-tight` ขึ้นไป ห้าม `leading-none` หรือ `leading-[<1.1]` กับข้อความไทย
- หัวข้อใช้ `text-balance`, ย่อหน้าใช้ `text-pretty`; สัญลักษณ์ท้ายคำ (เช่น `*`) ให้ผูกด้วย non-breaking space ไม่ให้ตกบรรทัดเดี่ยว

### 5. ถ้าต้องการรูปแบบที่ชุดกลางยังไม่มี
เพิ่ม variant หรือส่วนประกอบใหม่ใน `components/ui/brand.tsx` ก่อน แล้วค่อยเรียกใช้ในหน้า เพื่อให้ทุกหน้ายังใช้แหล่งเดียวกัน
