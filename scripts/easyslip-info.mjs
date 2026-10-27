// ทดสอบการเชื่อมต่อ EasySlip ด้วย GET /info (ไม่กินโควตา)
// วิธีใช้: node --env-file=.env scripts/easyslip-info.mjs
const apiKey = process.env.EASYSLIP_API_KEY?.trim();
if (!apiKey) {
  console.error('ยังไม่ได้ตั้งค่า EASYSLIP_API_KEY ใน .env');
  process.exit(1);
}

const res = await fetch('https://api.easyslip.com/v2/info', {
  headers: { Authorization: `Bearer ${apiKey}` },
});
const json = await res.json().catch(() => null);

if (!res.ok || !json?.success) {
  console.error(`เชื่อมต่อไม่สำเร็จ: HTTP ${res.status}`, json?.error || json);
  process.exit(1);
}
console.log('เชื่อมต่อ EasySlip สำเร็จ');
console.log(JSON.stringify(json.data, null, 2));
