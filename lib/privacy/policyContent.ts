/**
 * เนื้อหานโยบายความเป็นส่วนตัวและคุกกี้ (แสดงที่ /privacy)
 * ชื่อ ที่อยู่ และอีเมลสมาคมอ่านจากการตั้งค่าระบบ ไม่เขียนซ้ำที่นี่
 * แก้เนื้อหาแล้วให้ปรับ POLICY_EFFECTIVE_DATE และถ้าเปลี่ยนประเภทคุกกี้ให้เพิ่ม CONSENT_VERSION ใน lib/privacy/consent.ts
 */

export const POLICY_EFFECTIVE_DATE = { th: '26 พฤศจิกายน 2569', en: '26 November 2026' } as const;

export interface PolicySection {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface CookieRow {
  name: string;
  purpose: string;
  type: string;
  duration: string;
}

interface PolicyContent {
  title: string;
  lead: string;
  effective: string;
  controllerTitle: string;
  controllerLead: string;
  sections: PolicySection[];
  cookiesTitle: string;
  cookiesLead: string;
  cookieHeaders: [string, string, string, string];
  cookies: CookieRow[];
  cookieSettingsButton: string;
  contactTitle: string;
  contactLead: string;
}

export const POLICY_CONTENT: Record<'th' | 'en', PolicyContent> = {
  th: {
    title: 'นโยบายความเป็นส่วนตัว',
    lead: 'สมาคมให้ความสำคัญกับการคุ้มครองข้อมูลส่วนบุคคลตามพระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 นโยบายนี้อธิบายว่าเราเก็บข้อมูลใด ใช้เพื่ออะไร และท่านมีสิทธิอย่างไร',
    effective: 'มีผลตั้งแต่',
    controllerTitle: 'ผู้ควบคุมข้อมูลส่วนบุคคล',
    controllerLead: 'ข้อมูลที่ท่านให้ผ่านเว็บไซต์นี้อยู่ในความดูแลของ',
    sections: [
      {
        title: 'ข้อมูลที่เราเก็บ',
        bullets: [
          'ข้อมูลระบุตัวตน: ชื่อ-นามสกุลภาษาไทยและอังกฤษ รูปถ่าย',
          'ข้อมูลติดต่อ: เบอร์โทรศัพท์ อีเมล LINE ID ที่อยู่',
          'ข้อมูลการทำงานและคุณวุฒิ: สถานที่ทำงาน ตำแหน่ง ประเภทงาน วันเริ่มงาน เลขใบอนุญาต ประวัติการศึกษา ผู้รับรอง และเอกสารประกอบการสมัคร เช่น สำเนาบัตรประชาชน สำเนาวุฒิการศึกษา หนังสือรับรองการทำงาน',
          'ข้อมูลการลงทะเบียนและชำระเงิน: รายการประชุมที่ลงทะเบียน สลิปโอนเงิน ธนาคาร วันเวลาโอน เลขอ้างอิง คูปองส่วนลด และข้อมูลสำหรับออกใบเสร็จ เช่น ชื่อผู้ชำระ ที่อยู่ เลขประจำตัวผู้เสียภาษี',
          'ข้อมูลบัญชีและการเข้าร่วม: รหัสผ่านที่เข้ารหัสแล้ว บัตรเข้างาน QR และเวลาเช็คอิน',
          'ข้อมูลทางเทคนิค: หมายเลข IP และข้อมูลการเรียกใช้ระบบ เพื่อความปลอดภัยและป้องกันการใช้งานผิดปกติ',
        ],
        paragraphs: [
          'สำเนาบัตรประชาชนอาจมีข้อมูลอ่อนไหว เช่น ศาสนา ซึ่งสมาคมไม่ได้ใช้ ขอให้ท่านปิดทับข้อมูลดังกล่าวก่อนอัปโหลด',
        ],
      },
      {
        title: 'วัตถุประสงค์และฐานทางกฎหมาย',
        bullets: [
          'ปฏิบัติตามสัญญาหรือคำขอของท่าน: พิจารณาการสมัครสมาชิก ลงทะเบียนเข้าร่วมประชุม ตรวจการชำระเงิน ออกบัตรเข้างาน เช็คอิน และส่งอีเมลแจ้งผล',
          'หน้าที่ตามกฎหมาย: ออกใบเสร็จรับเงิน จัดทำบัญชี และเก็บหลักฐานทางการเงิน',
          'ประโยชน์โดยชอบด้วยกฎหมาย: บริหารสถานะสมาชิกตามข้อบังคับสมาคม ป้องกันการใช้สลิปซ้ำหรือทุจริต และรักษาความปลอดภัยของระบบ',
          'ความยินยอม: คุกกี้วิเคราะห์การใช้งาน ซึ่งใช้เฉพาะเมื่อท่านยินยอม และถอนได้ทุกเมื่อ',
        ],
      },
      {
        title: 'การเปิดเผยข้อมูล',
        paragraphs: ['สมาคมไม่ขายข้อมูลส่วนบุคคล และเปิดเผยเท่าที่จำเป็นต่อบุคคลต่อไปนี้เท่านั้น'],
        bullets: [
          'บริษัทผู้สนับสนุนที่ลงทะเบียนให้ท่าน: เห็นเฉพาะรายชื่อและสถานะการลงทะเบียนที่บริษัทนั้นส่งเอง',
          'ผู้ให้บริการระบบที่ทำงานแทนสมาคม: ผู้ให้บริการเว็บไซต์และพื้นที่เก็บไฟล์ ผู้ให้บริการฐานข้อมูล และผู้ให้บริการส่งอีเมล',
          'หน่วยงานรัฐเมื่อกฎหมายกำหนด',
        ],
      },
      {
        title: 'การส่งข้อมูลไปต่างประเทศ',
        paragraphs: [
          'ผู้ให้บริการเว็บไซต์และฐานข้อมูลบางรายมีเครื่องแม่ข่ายอยู่นอกประเทศไทย สมาคมเลือกผู้ให้บริการที่มีมาตรการรักษาความปลอดภัยตามมาตรฐานสากล และส่งข้อมูลเท่าที่จำเป็นต่อการให้บริการ',
        ],
      },
      {
        title: 'ระยะเวลาเก็บข้อมูล',
        paragraphs: [
          'สมาคมเก็บข้อมูลสมาชิกตลอดระยะเวลาที่เป็นสมาชิก และเก็บข้อมูลการลงทะเบียนและการเงินตามระยะเวลาที่กฎหมายบัญชีและภาษีกำหนด เมื่อพ้นระยะเวลาแล้วจะลบหรือทำให้ไม่สามารถระบุตัวตนได้',
        ],
      },
      {
        title: 'การรักษาความปลอดภัย',
        paragraphs: [
          'ข้อมูลส่งผ่านการเชื่อมต่อที่เข้ารหัส รหัสผ่านเก็บแบบเข้ารหัสทางเดียว การเข้าสู่ระบบมีการหมดเวลาเมื่อไม่ใช้งาน และเฉพาะเจ้าหน้าที่ที่ได้รับมอบหมายเท่านั้นที่เข้าถึงข้อมูลได้',
        ],
      },
      {
        title: 'สิทธิของท่าน',
        bullets: [
          'ขอเข้าถึงและขอรับสำเนาข้อมูลของท่าน',
          'ขอแก้ไขข้อมูลให้ถูกต้อง สมาชิกแก้ไขข้อมูลส่วนตัวได้เองที่หน้าบัญชีของฉัน',
          'ขอให้ลบ ระงับการใช้ หรือคัดค้านการประมวลผลข้อมูล',
          'ขอให้โอนย้ายข้อมูล',
          'ถอนความยินยอมที่เคยให้ไว้ โดยไม่กระทบการประมวลผลที่ทำไปก่อนหน้า',
          'ร้องเรียนต่อสำนักงานคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล',
        ],
        paragraphs: [
          'สมาคมจะตอบคำขอภายใน 30 วัน บางคำขออาจปฏิเสธได้ตามที่กฎหมายกำหนด เช่น ข้อมูลที่ต้องเก็บเป็นหลักฐานทางการเงิน',
        ],
      },
      {
        title: 'การเปลี่ยนแปลงนโยบาย',
        paragraphs: ['สมาคมอาจปรับปรุงนโยบายนี้ และจะแสดงวันที่มีผลล่าสุดไว้ที่หน้านี้ หากเปลี่ยนการใช้คุกกี้ ระบบจะขอความยินยอมจากท่านใหม่'],
      },
    ],
    cookiesTitle: 'คุกกี้และการจัดเก็บในเบราว์เซอร์',
    cookiesLead: 'คุกกี้คือไฟล์ขนาดเล็กที่เว็บไซต์บันทึกไว้ในเบราว์เซอร์ของท่าน เว็บไซต์นี้ใช้คุกกี้และพื้นที่จัดเก็บในเบราว์เซอร์ดังนี้',
    cookieHeaders: ['ชื่อ', 'ใช้เพื่อ', 'ประเภท', 'ระยะเวลา'],
    cookies: [
      { name: 'tsrm_account_session', purpose: 'คงสถานะการเข้าสู่ระบบหน้าบัญชีของฉัน', type: 'จำเป็น', duration: 'จนปิดเบราว์เซอร์ หรือไม่ใช้งานเกินกำหนด' },
      { name: 'tsrm_admin_session', purpose: 'คงสถานะการเข้าสู่ระบบของเจ้าหน้าที่สมาคม', type: 'จำเป็น', duration: 'ตามเวลาหมดอายุของการเข้าสู่ระบบ' },
      { name: 'tsrm_replay_*', purpose: 'คงสถานะการเข้าชมวิดีโอย้อนหลังของการประชุมแต่ละรอบ', type: 'จำเป็น', duration: 'จนปิดเบราว์เซอร์ หรือครบ 8 ชั่วโมง' },
      { name: 'tsrm_lang', purpose: 'จดจำภาษาที่เลือก', type: 'จำเป็น', duration: 'จนกว่าจะล้างข้อมูลเบราว์เซอร์' },
      { name: 'tsrm_cookie_consent', purpose: 'จดจำการตั้งค่าคุกกี้ของท่าน', type: 'จำเป็น', duration: 'จนกว่าจะล้างข้อมูลเบราว์เซอร์' },
      { name: 'ข้อมูลแบบร่างการกรอกฟอร์ม', purpose: 'เก็บข้อมูลที่กรอกค้างไว้ในเครื่องของท่าน ไม่ให้หายเมื่อย้อนกลับหน้า', type: 'จำเป็น', duration: 'จนส่งฟอร์มหรือยกเลิกการลงทะเบียน' },
      { name: 'Vercel Analytics', purpose: 'นับผู้เข้าชมและหน้าที่เปิดแบบไม่ระบุตัวตน', type: 'วิเคราะห์การใช้งาน', duration: 'ใช้เมื่อท่านยินยอมเท่านั้น' },
    ],
    cookieSettingsButton: 'ตั้งค่าคุกกี้',
    contactTitle: 'ติดต่อสมาคม',
    contactLead: 'หากต้องการใช้สิทธิหรือมีคำถามเกี่ยวกับข้อมูลส่วนบุคคล ติดต่อได้ที่',
  },
  en: {
    title: 'Privacy Policy',
    lead: 'The association protects your personal data in accordance with the Thai Personal Data Protection Act B.E. 2562 (2019). This policy explains what we collect, why we use it and your rights.',
    effective: 'Effective from',
    controllerTitle: 'Data controller',
    controllerLead: 'Personal data you provide through this website is controlled by',
    sections: [
      {
        title: 'Data we collect',
        bullets: [
          'Identity: full name in Thai and English, photo',
          'Contact: phone number, email, LINE ID, address',
          'Work and qualifications: workplace, position, job category, start date, licence number, education, referees and supporting documents such as a copy of your ID card, degree certificate and employment certificate',
          'Registration and payment: conferences registered, transfer slips, bank, transfer date and time, reference number, coupons, and receipt details such as payer name, address and tax ID',
          'Account and attendance: encrypted password, QR admission ticket and check-in time',
          'Technical: IP address and request logs for security and abuse prevention',
        ],
        paragraphs: [
          'A copy of an ID card may contain sensitive data such as religion, which the association does not use. Please cover it before uploading.',
        ],
      },
      {
        title: 'Purposes and legal bases',
        bullets: [
          'Contract or your request: reviewing membership applications, conference registration, payment checks, issuing admission tickets, check-in and email notifications',
          'Legal obligation: issuing receipts, accounting and keeping financial records',
          'Legitimate interest: managing membership status under the association’s regulations, preventing duplicate or fraudulent slips and keeping the system secure',
          'Consent: analytics cookies, used only if you agree and withdrawable at any time',
        ],
      },
      {
        title: 'Disclosure',
        paragraphs: ['The association does not sell personal data and discloses it only as necessary to:'],
        bullets: [
          'The sponsor company that registered you, which sees only the names and registration status it submitted',
          'Service providers acting for the association: website and file hosting, database and email delivery providers',
          'Government authorities where required by law',
        ],
      },
      {
        title: 'International transfers',
        paragraphs: [
          'Some website and database providers host servers outside Thailand. The association uses providers with internationally recognised security measures and transfers only the data needed to provide the service.',
        ],
      },
      {
        title: 'Retention',
        paragraphs: [
          'Member data is kept for as long as you are a member. Registration and financial data is kept for the period required by accounting and tax law, then deleted or anonymised.',
        ],
      },
      {
        title: 'Security',
        paragraphs: [
          'Data is sent over encrypted connections, passwords are stored with one-way hashing, sign-in sessions time out when idle, and only authorised staff can access the data.',
        ],
      },
      {
        title: 'Your rights',
        bullets: [
          'Access your data and obtain a copy',
          'Correct your data; members can edit their profile on the My Account page',
          'Request deletion, restriction or object to processing',
          'Request data portability',
          'Withdraw consent at any time, without affecting earlier processing',
          'Complain to the Personal Data Protection Committee',
        ],
        paragraphs: [
          'The association responds within 30 days. Some requests may be refused where the law allows, for example data that must be kept as financial records.',
        ],
      },
      {
        title: 'Changes to this policy',
        paragraphs: ['The association may update this policy and will show the latest effective date on this page. If our use of cookies changes, we will ask for your consent again.'],
      },
    ],
    cookiesTitle: 'Cookies and browser storage',
    cookiesLead: 'Cookies are small files a website stores in your browser. This website uses the following cookies and browser storage:',
    cookieHeaders: ['Name', 'Purpose', 'Type', 'Duration'],
    cookies: [
      { name: 'tsrm_account_session', purpose: 'Keeps you signed in to My Account', type: 'Essential', duration: 'Until the browser closes or the idle timeout' },
      { name: 'tsrm_admin_session', purpose: 'Keeps association staff signed in', type: 'Essential', duration: 'Until the sign-in expires' },
      { name: 'tsrm_replay_*', purpose: 'Keeps you signed in to watch the replay videos of each meeting', type: 'Essential', duration: 'Until the browser closes or after 8 hours' },
      { name: 'tsrm_lang', purpose: 'Remembers your language', type: 'Essential', duration: 'Until you clear browser data' },
      { name: 'tsrm_cookie_consent', purpose: 'Remembers your cookie settings', type: 'Essential', duration: 'Until you clear browser data' },
      { name: 'Form drafts', purpose: 'Keeps what you typed on your device so it is not lost when you go back', type: 'Essential', duration: 'Until you submit or cancel the registration' },
      { name: 'Vercel Analytics', purpose: 'Counts visitors and page views anonymously', type: 'Analytics', duration: 'Only with your consent' },
    ],
    cookieSettingsButton: 'Cookie settings',
    contactTitle: 'Contact the association',
    contactLead: 'To exercise your rights or ask about your personal data, contact',
  },
};
