# คู่มือย้ายบัญชี GitHub / Vercel / Neon / Blob

เตรียมเมื่อ 14 ธ.ค. 2026 คำสั่งเริ่มงานคือ **"เริ่มการย้าย"**

## สถานะที่เตรียมไว้แล้ว

| ส่วน | บัญชีเดิม (ระบบจริงตอนนี้) | บัญชีใหม่ (เตรียมแล้ว) |
|---|---|---|
| GitHub | `Thanadol22/Thaisrm` | `bornivf2024/Thaisrm` (Private, main/dev ตรงกับเดิมที่ `a82eaa1`) |
| Vercel | โปรเจกต์ที่ถือโดเมน `thaisrm.vercel.app` | ทีม `bornivf2024`, โปรเจกต์ `thaisrm` (ลิงก์ชั่วคราว `thaisrm-sage.vercel.app`, Hobby) |
| Neon | `thaisrm-2` (ค่า `NEON_URL` ใน `.env`) | โปรเจกต์ `thaisrm` id `calm-band-15910789`, Singapore, Free, ฐานยังว่าง |
| Blob | store เดิม (ลิงก์ไฟล์เก่าในฐานข้อมูลชี้ไปที่นี่) | `thaisrm-blob`, Public, sin1, ผูกกับโปรเจกต์ใหม่แล้ว (`BLOB_READ_WRITE_TOKEN` ใส่อัตโนมัติ) |

### ข้อเท็จจริงที่กำหนดวิธีย้าย
- ระบบจริงใช้โดเมน **`thaisrm.vercel.app`** ซึ่งอยู่ในอีเมล บัตรเข้างาน และ QR ที่ส่งออกไปแล้ว ต้องย้ายโดเมนนี้ตามไปด้วย ห้ามเปลี่ยนโดเมน
- หน้าเว็บไม่มีปุ่ม Google OAuth แล้ว จึงไม่ต้องตั้งค่า Google Cloud Console
- ลิงก์ไฟล์เก่าเก็บเป็น URL เต็มของ Blob store เดิม **ห้ามลบบัญชี Vercel เดิมหรือ store เดิม** ไม่อย่างนั้นสลิป รูป และเอกสารเก่าจะเปิดไม่ได้ (แผนทาง A: ไม่ย้ายไฟล์เก่า)
- แพ็กเกจฟรีไม่พอสำหรับระบบจริง เพราะ Neon Free ได้ transfer 5 GB ต่อเดือนซึ่งเคยชนมาแล้ว และ Vercel Hobby ห้ามใช้เชิงพาณิชย์ ควรอัปเกรดทั้งคู่ก่อนวันย้าย

## วันย้าย: ลำดับงาน

สัญลักษณ์ 👤 = ผู้ใช้ทำเอง, 🤖 = Claude ทำแทน

### ระยะ 0: เปิดหน้า (🤖)
เปิดแท็บทั้งหมดในกลุ่มแท็บเดียวกันของ Chrome
1. Vercel เดิม: https://vercel.com/dashboard (ผู้ใช้ล็อกอินบัญชีเดิม)
2. Vercel ใหม่ ตั้งค่า env: https://vercel.com/bornivf2024/thaisrm/settings/environment-variables
3. Vercel ใหม่ โดเมน: https://vercel.com/bornivf2024/thaisrm/settings/domains
4. Neon ใหม่: https://console.neon.tech/app/projects/calm-band-15910789
5. Neon เดิม (ดูอย่างเดียว): https://console.neon.tech/app/projects
6. หน้าตั้งค่าแอดมินของระบบจริง เพื่อเปิดหรือปิดโหมดปรับปรุง: https://thaisrm.vercel.app/admin

### ระยะ 1: ก่อนปิดระบบ (ทำได้ล่วงหน้า ระบบจริงยังเปิดอยู่)
1. 👤 อัปเกรด Neon ใหม่และ Vercel ใหม่เป็นแพ็กเกจเสียเงิน (ต้องชำระเงิน Claude ทำแทนไม่ได้)
2. 👤 Neon ใหม่ → **Connect** → เลือก **ไม่ใช้ pooled connection** แล้วคัดลอก connection string
   - วางใน `.env` เป็นบรรทัด `NEON_URL_NEW="..."`
   - วางใน Vercel ใหม่เป็น `DATABASE_URL` (ใน Vercel ใช้ pooled ได้)
3. 👤 คัดลอก env จาก Vercel เดิม (Settings → Environment Variables) ไปวางใน Vercel ใหม่ เพราะเป็นรหัสลับ Claude จะไม่เป็นคนพิมพ์
   - `AUTH_SECRET` (ถ้า Vercel เดิมมีแต่ `NEXTAUTH_SECRET` ให้ใช้ค่านั้นใส่เป็น `AUTH_SECRET`)
   - `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`
   - `AUTH_SECRET` ต้องเป็นค่าเดิมทุกตัวอักษร เพราะใช้เซ็นโทเค็นแอดมิน พนักงาน OTP และ /account ถ้าค่าเปลี่ยน ทุกคนที่ล็อกอินค้างไว้จะหลุด
   - ไม่ต้องคัดลอก `GOOGLE_*` และ `NEXTAUTH_*` เพราะถอดระบบ Google OAuth ออกแล้ว
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_REPLY_TO`, `EMAIL_DAILY_LIMIT`, `EMAIL_SEND_CONCURRENCY`
   - ตัวอื่นที่มีใน Vercel เดิมแต่ไม่อยู่ในรายการนี้ให้คัดลอกตามไปด้วย **ยกเว้น** `DATABASE_URL` และ `BLOB_*` เพราะฝั่งใหม่มีค่าของตัวเองแล้ว
4. 🤖 ใส่ค่าที่ไม่ใช่รหัสลับใน Vercel ใหม่: `AUTH_URL`, `FRONTEND_URL` = `https://thaisrm.vercel.app`
5. 🤖 ซ้อมย้ายข้อมูลรอบแรก (ฐานเดิมอ่านอย่างเดียว):
   `powershell -ExecutionPolicy Bypass -File scripts/account-migration/migrate-neon.ps1 -Step all`
   - ไฟล์ dump เก็บที่ `Documents\thaisrm\neon-backup\` นอก repo
   - ขั้น verify ต้องขึ้น "All N tables match"
6. 🤖 Redeploy Vercel ใหม่ แล้วทดสอบบน `thaisrm-sage.vercel.app` เฉพาะการอ่าน: หน้าแรก, ล็อกอินแอดมิน, รายชื่อ, เปิดสลิปเก่า
   - ห้ามกดส่งอีเมลหรือสร้างข้อมูล เพราะต้องย้ายข้อมูลซ้ำอีกรอบและอาจส่งเมลจริง

### ระยะ 2: ช่วงปิดระบบ (ใช้เวลาประมาณ 30–60 นาที)
1. 👤 เปิดโหมดปรับปรุงในระบบจริง เพื่อไม่ให้มีข้อมูลใหม่เข้ามา
2. 🤖 ย้ายข้อมูลรอบจริง: `migrate-neon.ps1 -Step all` (เขียนทับฐานใหม่ทั้งหมด) แล้วตรวจให้ทุกตารางตรงกัน
3. 👤 Vercel เดิม → Settings → Domains → **ลบ `thaisrm.vercel.app`** (เป็นการกระทำในบัญชีเดิม และเว็บจะดับจนกว่าข้อ 4 เสร็จ)
4. 🤖 Vercel ใหม่ → Domains → เพิ่ม `thaisrm.vercel.app` ทันที แล้วตั้งเป็น Production
5. 🤖 Redeploy Production ของ Vercel ใหม่
6. 🤖 ตรวจระบบจริง:
   - ล็อกอินแอดมิน
   - `/account` ขอ OTP (ใช้อีเมลของผู้ใช้เอง 1 ฉบับ)
   - เปิดสลิปเก่า
   - อัปโหลดไฟล์ทดสอบ 1 ไฟล์ลง Blob ใหม่ แล้วลบทิ้ง
   - หน้าเช็คอิน
7. 👤 ปิดโหมดปรับปรุง

### ระยะ 3: หลังย้าย
1. 🤖 เปลี่ยน remote ในเครื่อง: `git remote set-url origin https://github.com/bornivf2024/Thaisrm.git` แล้ว push ทดสอบที่ `dev`
2. 🤖 แก้ `.env`:
   - `NEON_URL` = ฐานใหม่
   - เก็บค่าเดิมไว้ที่ `NEON_URL_OLD`
   - ลบ `NEON_URL_NEW`
3. 🤖 อัปเดต memory และเอกสารที่อ้างถึง Neon และบัญชีเดิม
4. 👤 ห้ามลบบัญชีเก่า:
   - ปิด auto-deploy ของโปรเจกต์ Vercel เดิมได้
   - **ต้องเก็บ Blob store เดิมไว้ตลอด**
   - repo เดิมตั้งเป็น Archive ได้
   - Neon เดิมเก็บไว้อย่างน้อย 1 เดือนเผื่อต้องย้อนกลับ

## ถ้าต้องย้อนกลับ
- ถ้าเกิดก่อนระยะ 2 ข้อ 3 ไม่ต้องทำอะไร ระบบจริงยังอยู่ที่เดิม
- ถ้าเกิดหลังลบโดเมนแล้ว ให้ 👤 ลบ `thaisrm.vercel.app` ออกจาก Vercel ใหม่ แล้วเพิ่มกลับที่ Vercel เดิม
  - ฐานเดิมไม่ได้ถูกแก้ไข จึงกลับไปใช้ได้ทันที
  - แต่ข้อมูลที่เข้ามาในฐานใหม่หลังสลับจะไม่ย้อนกลับไปเอง
