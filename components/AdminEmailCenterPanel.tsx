'use client';

import React, { useState, useEffect, useRef } from 'react';
import { AdminPageHeader, HeaderTabs } from '@/components/admin/AdminPageHeader';
import { Btn } from '@/components/admin/ui';
import {
  QrCode,
  Send,
  Users,
  Eye,
  RefreshCw,
  Server,
  Zap,
  History,
  Building2,
  LayoutTemplate,
} from 'lucide-react';
import { EmailPreviewModal } from '@/components/EmailPreviewModal';
import { renderCustomBroadcastEmail } from '@/lib/emailTemplates/customTemplate';
import { emailQuotaWarning } from '@/lib/emailQuotaClient';

import { EventPassPanel } from '@/components/admin/EventPassPanel';
import { EmailLogPanel } from '@/components/admin/EmailLogPanel';
import { SponsorHistoryEmailPanel } from '@/components/admin/SponsorHistoryEmailPanel';
import { EmailPreviewsPanel } from '@/components/admin/EmailPreviewsPanel';
interface MeetingOption {
  meeting_id: string;
  meeting_name: string;
  meeting_date: string;
  location?: string;
}

interface AdminEmailCenterPanelProps {
  onShowToast?: (message: string) => void;
  /** แท็บย่อยที่เลือกมาจากกล่องเครื่องมือ */
  initialSubTab?: EmailSubTab;
}

export type EmailSubTab = 'tickets' | 'sponsors' | 'composer' | 'previews' | 'logs' | 'smtp';
const EMAIL_SUB_TABS: EmailSubTab[] = ['tickets', 'sponsors', 'composer', 'previews', 'logs', 'smtp'];

export function AdminEmailCenterPanel({ onShowToast, initialSubTab }: AdminEmailCenterPanelProps) {
  // ลิงก์เก่าที่ชี้แท็บที่ถูกนำออกแล้ว (เช่น ลิงก์ประชุมออนไลน์) เปิดแท็บแรกแทน
  const [activeSubTab, setActiveSubTab] = useState<EmailSubTab>(
    initialSubTab && EMAIL_SUB_TABS.includes(initialSubTab) ? initialSubTab : 'tickets'
  );
  const [meetings, setMeetings] = useState<MeetingOption[]>([]);
  const [loadingMeetings, setLoadingMeetings] = useState(false);

  // --- Sub-Tab 1: Ticket Dispatch State ---
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>('');
  // --- Sub-Tab 2: Custom Composer State ---
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  const [targetType, setTargetType] = useState<'all_members' | 'active_members' | 'meeting_attendees' | 'custom'>('all_members');
  const [targetMeetingId, setTargetMeetingId] = useState('');
  const [customEmails, setCustomEmails] = useState('');
  const [testRecipient, setTestRecipient] = useState('');
  const [sendingCustom, setSendingCustom] = useState(false);
  const [customProgress, setCustomProgress] = useState<{ done: number; total: number } | null>(null);
  // รายชื่อที่ส่งประกาศไปแล้วของข้อความล่าสุด ใช้ส่งต่อเมื่อการส่งหยุดกลางทาง (ไม่ส่งซ้ำ) — อยู่จนปิดหน้า
  const broadcastResumeRef = useRef<{ signature: string; doneEmails: string[] } | null>(null);
  const [sendingTest, setSendingTest] = useState(false);

  // --- Sub-Tab 4: SMTP State ---
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpStatusMessage, setSmtpStatusMessage] = useState<string | null>(null);
  const [smtpTestEmail, setSmtpTestEmail] = useState('');

  // --- Preview Modal State ---
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewSubject, setPreviewSubject] = useState('');
  const [previewHtml, setPreviewHtml] = useState('');

  // 1. Fetch meetings list on mount
  useEffect(() => {
    async function loadMeetings() {
      try {
        setLoadingMeetings(true);
        const res = await fetch('/api/meetings');
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setMeetings(json.data);
          if (json.data.length > 0 && !selectedMeetingId) {
            setSelectedMeetingId(json.data[0].meeting_id);
            setTargetMeetingId(json.data[0].meeting_id);
          }
        }
      } catch (err) {
        console.error('Failed to load meetings:', err);
      } finally {
        setLoadingMeetings(false);
      }
    }
    loadMeetings();
  }, []);

  const notify = (msg: string) => {
    if (onShowToast) onShowToast(msg);
    else alert(msg);
  };

  // ─── HANDLERS ─────────────────────────────────────────────────────────────

  // 3. Custom Composer Actions
  const handleInsertPlaceholder = (tag: string) => {
    setContent((prev) => `${prev} {{${tag}}}`);
  };

  const handlePreviewCustom = () => {
    if (!content.trim()) {
      notify('กรุณากรอกเนื้อหาอีเมลเพื่อดูตัวอย่าง');
      return;
    }

    const sampleHtml = renderCustomBroadcastEmail({
      subject: subject || 'หัวข้อข่าวสารจากสมาคม TSRM',
      recipientName: 'นายแพทย์สมชาย ตัวอย่างแพทย์',
      rawHtmlContent: content
        .replace(/{{name}}/gi, 'นายแพทย์สมชาย ตัวอย่างแพทย์')
        .replace(/{{member_no}}/gi, '0123')
        .replace(/{{meeting_name}}/gi, 'การประชุมวิชาการประจำปี TSRM 2026')
        .replace(/{{ticket_code}}/gi, 'TSRM-2026-8899')
        .replace(/{{email}}/gi, 'somchai.sample@gmail.com'),
    });

    setPreviewSubject(subject || 'ตัวอย่างอีเมลที่ร่าง');
    setPreviewHtml(sampleHtml);
    setIsPreviewOpen(true);
  };

  const handleSendTestCustom = async () => {
    if (!subject.trim() || !content.trim()) {
      notify('กรุณาระบุหัวข้อและเนื้อหาอีเมลก่อนทดสอบส่ง');
      return;
    }

    if (!testRecipient || !testRecipient.includes('@')) {
      notify('กรุณาระบุอีเมลสำหรับรับข้อความทดสอบที่ถูกต้อง');
      return;
    }

    try {
      setSendingTest(true);
      const res = await fetch('/api/email/send-custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          content,
          isTest: true,
          testRecipient,
        }),
      });

      const json = await res.json();
      if (json.success) {
        notify(json.message || `ส่งอีเมลทดสอบไปยัง ${testRecipient} สำเร็จ`);
      } else {
        notify(`ข้อผิดพลาด: ${json.error || 'ส่งเมลทดสอบล้มเหลว'}`);
      }
    } catch (err: any) {
      notify(`เกิดข้อผิดพลาด: ${err?.message}`);
    } finally {
      setSendingTest(false);
    }
  };

  const handleSendCustomBroadcast = async () => {
    if (!subject.trim() || !content.trim()) {
      notify('กรุณาระบุหัวข้อและเนื้อหาอีเมล');
      return;
    }

    if (targetType === 'custom' && !customEmails.trim()) {
      notify('กรุณาระบุรายชื่ออีเมลผู้รับ');
      return;
    }

    if (targetType === 'meeting_attendees' && !targetMeetingId) {
      notify('กรุณาเลือกงานประชุมที่ต้องการส่ง');
      return;
    }

    const payload = { subject, content, targetType, targetMeetingId, customEmails };
    // นับผู้รับก่อน เพื่อเตือนโควตาด้วยจำนวนจริงของรอบนี้
    let total: number | null = null;
    try {
      const res = await fetch('/api/email/send-custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, countOnly: true }),
      });
      const json = await res.json();
      if (!json.success) {
        notify(`ข้อผิดพลาด: ${json.error || 'ไม่พบรายชื่อผู้รับ'}`);
        return;
      }
      total = json.data.total;
    } catch {
      total = null;
    }
    // ข้อความและกลุ่มผู้รับเดิมที่ส่งค้างไว้ (หยุดเพราะโควตา/จำกัดการส่ง): ส่งต่อเฉพาะคนที่ยังไม่ได้รับ
    const signature = JSON.stringify(payload);
    const resume = broadcastResumeRef.current?.signature === signature ? broadcastResumeRef.current : null;
    const toSend = total !== null ? Math.max(0, total - (resume?.doneEmails.length || 0)) : null;
    const quota = await emailQuotaWarning(toSend);
    const resumeNote = resume ? `\nส่งต่อจากครั้งก่อน: ข้าม ${resume.doneEmails.length} คนที่ส่งไปแล้ว` : '';
    const confirmMsg = `ยืนยันการส่งอีเมลไปยังกลุ่มเป้าหมาย "${targetType}"${toSend !== null ? ` ${toSend} คน` : ''} หรือไม่?${resumeNote}${quota ? `\n\n${quota}` : ''}`;
    if (!window.confirm(confirmMsg)) return;

    // ส่งเป็นรอบจนครบ: แต่ละรอบส่งรายชื่อที่ส่งไปแล้วกลับไป เพื่อไม่ให้ส่งซ้ำ
    const doneEmails: string[] = resume ? resume.doneEmails : [];
    broadcastResumeRef.current = { signature, doneEmails };
    let successCount = 0;
    let failedCount = 0;
    let remaining = 0;
    try {
      setSendingCustom(true);
      setCustomProgress(null);
      for (let round = 0; round < 500; round++) {
        const res = await fetch('/api/email/send-custom', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, doneEmails }),
        });
        const json = await res.json();
        if (!json.success) throw new Error(json.error || 'ไม่สามารถส่งอีเมลได้');
        const data = json.data;
        doneEmails.push(...data.processed);
        successCount += data.successCount;
        failedCount += data.failedCount;
        remaining = data.remaining;
        setCustomProgress({ done: doneEmails.length, total: data.total });
        if (data.stopped) {
          notify(`ส่งสำเร็จ ${successCount} ฉบับ แล้วหยุดไว้ก่อน ยังไม่ได้ส่ง ${remaining} ฉบับ: ${json.message}`);
          return;
        }
        if (remaining === 0) {
          broadcastResumeRef.current = null;
          notify(
            failedCount > 0
              ? `ส่งอีเมลสำเร็จ ${successCount} ฉบับ ไม่สำเร็จ ${failedCount} ฉบับ (ดูรายละเอียดและส่งซ้ำได้ที่แท็บประวัติการส่ง)`
              : `ส่งอีเมลสำเร็จ ${successCount} จากทั้งหมด ${data.total} รายการ`
          );
          return;
        }
        if (data.processed.length === 0) break; // ไม่คืบหน้า: หยุด ไม่วนค้าง
      }
      notify(`ส่งสำเร็จ ${successCount} ฉบับ ยังไม่ได้ส่ง ${remaining} ฉบับ กดส่งอีกครั้งเพื่อส่งต่อ (ข้ามคนที่ได้รับแล้ว ถ้าไม่แก้หัวข้อ เนื้อหา หรือกลุ่มผู้รับ)`);
    } catch (err: any) {
      notify(`เกิดข้อผิดพลาด: ${err?.message} (ส่งสำเร็จไปแล้ว ${successCount} ฉบับ)`);
    } finally {
      setSendingCustom(false);
      setCustomProgress(null);
    }
  };

  // 5. Test SMTP Connection
  const handleTestSmtp = async () => {
    try {
      setTestingSmtp(true);
      setSmtpStatusMessage(null);

      const res = await fetch('/api/email/test-smtp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testRecipient: smtpTestEmail || undefined,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setSmtpStatusMessage(`✅ ${json.message}`);
        notify(json.message);
      } else {
        setSmtpStatusMessage(`❌ ${json.error}: ${json.details || ''}`);
        notify(`ทดสอบไม่ผ่าน: ${json.error}`);
      }
    } catch (err: any) {
      setSmtpStatusMessage(`❌ Error: ${err?.message}`);
      notify(`เกิดข้อผิดพลาด: ${err?.message}`);
    } finally {
      setTestingSmtp(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in pb-12 select-none">
      <AdminPageHeader
        tab="emails"
        description="ศูนย์ควบคุมการส่งบัตรเข้างานและ QR Code ประวัติการลงทะเบียนของบริษัท และร่างอีเมลอิสระ"
      >
        <HeaderTabs
          value={activeSubTab}
          onChange={setActiveSubTab}
          options={[
            { id: 'tickets', label: 'ส่ง QR Code ผู้เข้าร่วม', icon: QrCode },
            { id: 'sponsors', label: 'ประวัติบริษัท', icon: Building2 },
            { id: 'composer', label: 'ร่างอีเมลแบบกำหนดเอง', icon: Send },
            { id: 'previews', label: 'ตัวอย่างอีเมล', icon: LayoutTemplate },
            { id: 'logs', label: 'ประวัติการส่ง', icon: History },
            { id: 'smtp', label: 'สถานะ SMTP', icon: Server },
          ]}
        />
      </AdminPageHeader>

      {/* ─── TAB 1: บัตรเข้างาน QR รายหลักสูตร ─── */}
      {activeSubTab === 'tickets' && (
        <EventPassPanel
          meetings={meetings}
          meetingId={selectedMeetingId}
          onMeetingChange={setSelectedMeetingId}
          notify={notify}
        />
      )}

      {activeSubTab === 'sponsors' && <SponsorHistoryEmailPanel notify={notify} />}

      {activeSubTab === 'previews' && <EmailPreviewsPanel notify={notify} />}

      {activeSubTab === 'logs' && <EmailLogPanel notify={notify} />}

      {/* ─── TAB 2: CUSTOM EMAIL COMPOSER & BROADCAST ─── */}
      {activeSubTab === 'composer' && (
        <div>
          <div className="bg-white rounded-2xl p-5 sm:p-6 shadow-xs border border-slate-200/90 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-blue-50 text-brand-600">
                  <Send className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">ร่างและส่งอีเมลแบบกำหนดเอง</h2>
                  <p className="text-xs text-slate-500">สร้างข่าวสาร ประกาศ หรือข้อความแจ้งเตือนพร้อมตัวแปรอัตโนมัติ</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handlePreviewCustom}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer shadow-2xs"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>ดูตัวอย่าง</span>
              </button>
            </div>

            {/* Target Audience */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-brand-600" />
                <span>กลุ่มผู้รับเป้าหมาย:</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'all_members', label: 'สมาชิกทั้งหมด', desc: 'ทุกสถานะ' },
                  { id: 'active_members', label: 'สมาชิกสถานะปกติ', desc: 'Active members' },
                  { id: 'meeting_attendees', label: 'ผู้เข้าร่วมประชุม', desc: 'ระบุการประชุม' },
                  { id: 'custom', label: 'ระบุอีเมลเอง', desc: 'Custom list' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTargetType(t.id as any)}
                    className={`p-3 rounded-xl text-left border transition cursor-pointer ${
                      targetType === t.id
                        ? 'bg-blue-50 border-brand-600 text-brand-600 ring-1 ring-brand-600'
                        : 'bg-slate-50/70 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-xs font-black">{t.label}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{t.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Conditional Target Input */}
            {targetType === 'meeting_attendees' && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">เลือกงานประชุมเป้าหมาย:</label>
                <select
                  value={targetMeetingId}
                  onChange={(e) => setTargetMeetingId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                >
                  {meetings.map((m) => (
                    <option key={m.meeting_id} value={m.meeting_id}>
                      [{m.meeting_id}] {m.meeting_name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {targetType === 'custom' && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">ระบุอีเมลผู้รับ (คั่นด้วยจุลภาคหรือขึ้นบรรทัดใหม่):</label>
                <textarea
                  value={customEmails}
                  onChange={(e) => setCustomEmails(e.target.value)}
                  placeholder="doctor1@hospital.com, doctor2@clinic.co.th"
                  rows={2}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800"
                />
              </div>
            )}

            {/* Subject */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">หัวข้ออีเมล:</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="เช่น ประชาสัมพันธ์กำหนดการและหัวข้อบรรยายพิเศษ TSRM 2026"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-800"
              />
            </div>

            {/* Dynamic Placeholders Chips */}
            <div className="space-y-1.5 bg-slate-50 p-3 rounded-2xl border border-slate-200/80">
              <span className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider block">
                คลิกเพื่อแทรกตัวแปรอัตโนมัติ:
              </span>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  { tag: 'name', label: '+ ชื่อผู้รับ' },
                  { tag: 'member_no', label: '+ รหัสสมาชิก' },
                  { tag: 'meeting_name', label: '+ ชื่องานประชุม' },
                  { tag: 'ticket_code', label: '+ รหัสบัตร' },
                  { tag: 'email', label: '+ อีเมล' },
                ].map((chip) => (
                  <button
                    key={chip.tag}
                    type="button"
                    onClick={() => handleInsertPlaceholder(chip.tag)}
                    className="px-2.5 py-1 bg-white hover:bg-blue-50 hover:text-brand-600 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 transition cursor-pointer shadow-2xs"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Content Textarea */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">เนื้อหาอีเมล (รองรับการเว้นวรรคและข้อความทั่วไป):</label>
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="พิมพ์ข้อความที่ต้องการสื่อสารที่นี่... ระบบจะจัดหน้าให้อัตโนมัติ"
                rows={8}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-800 leading-relaxed font-sans"
              />
            </div>

            {/* Actions */}
            <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-t border-slate-100">
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <input
                  type="email"
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  placeholder="อีเมลรับผลทดสอบ..."
                  className="h-10 bg-white border border-slate-300 rounded-xl px-3 text-xs text-slate-800 flex-1 sm:w-52 focus:outline-none focus:ring-2 focus:ring-brand-600/20 focus:border-brand-600"
                />
                <Btn icon={Eye} loading={sendingTest} onClick={handleSendTestCustom}>
                  {sendingTest ? 'กำลังส่ง...' : 'ทดสอบส่ง'}
                </Btn>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <Btn variant="primary" icon={Send} loading={sendingCustom} onClick={handleSendCustomBroadcast} className="w-full sm:w-auto">
                  {sendingCustom ? (customProgress ? `กำลังส่ง ${customProgress.done}/${customProgress.total}` : 'กำลังส่ง...') : 'ส่งอีเมลทันที'}
                </Btn>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* ─── TAB 3: SMTP STATUS & TEST ─── */}
      {activeSubTab === 'smtp' && (
        <div className="bg-white rounded-2xl p-5 sm:p-6 shadow-xs border border-slate-200/90 space-y-6">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900">ตรวจสอบสถานะการเชื่อมต่อ SMTP Server</h2>
              <p className="text-xs text-slate-500">ทดสอบความพร้อมของบริการส่งอีเมลจริง</p>
            </div>
          </div>

          <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/80 space-y-2">
            <div className="text-xs font-bold text-slate-700">คำแนะนำการตั้งค่า SMTP:</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              ระบบดึงค่าการเชื่อมต่อจาก Environment Variables (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) หรือใช้บัญชีผู้ส่งของสมาคม หากยังไม่ได้ระบุค่า ระบบจะทำงานใน <strong>Fallback Simulation Mode</strong> โดยอัตโนมัติ เพื่อให้ทดสอบระบบได้โดยไม่เกิดข้อผิดพลาด
            </p>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">ส่งอีเมลทดสอบไปยัง:</label>
              <input
                type="email"
                value={smtpTestEmail}
                onChange={(e) => setSmtpTestEmail(e.target.value)}
                placeholder="your.email@example.com (ใส่เพื่อส่งอีเมลจริงเข้ากล่องจดหมาย)"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 focus:outline-hidden"
              />
            </div>

            {smtpStatusMessage && (
              <div
                className={`p-4 rounded-xl text-xs font-bold animate-fade-in ${
                  smtpStatusMessage.startsWith('✅')
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
              >
                {smtpStatusMessage}
              </div>
            )}

            <button
              type="button"
              onClick={handleTestSmtp}
              disabled={testingSmtp}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-brand-500 text-white text-xs font-black hover:opacity-95 transition cursor-pointer shadow-md shadow-blue-900/20 disabled:opacity-50"
            >
              {testingSmtp ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>กำลังทดสอบการเชื่อมต่อ...</span>
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4" />
                  <span>ทดสอบการเชื่อมต่อ SMTP เดี๋ยวนี้</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ─── LIVE PREVIEW MODAL ─── */}
      <EmailPreviewModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        subject={previewSubject}
        htmlContent={previewHtml}
      />
    </div>
  );
}
