// รันก่อนทุกไฟล์เทสต์ เพื่อให้โค้ดใน process ทดสอบแตะ Neon, Blob หรือ SMTP จริงไม่ได้
import { prepareTestProcessEnv } from './safety.mjs';

prepareTestProcessEnv();
