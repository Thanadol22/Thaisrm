'use client';

import React, { useState, useEffect } from 'react';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { Btn, FormActionBar } from '@/components/admin/ui';
import {
  CreditCard,
  Building2,
  FileCheck,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Eye,
  Images
} from 'lucide-react';
import { type SystemSettings, DEFAULT_SYSTEM_SETTINGS } from '@/lib/systemSettingsDefaults';
import { SlipRejectionPreviewModal } from '@/components/SlipRejectionPreviewModal';
import { ProgramImagesManager } from '@/components/admin/ProgramImagesManager';

interface AdminSettingsPanelProps {
  onShowToast?: (message: string) => void;
  /** หมวดที่เลือกมาจากกล่องเครื่องมือ เช่น settings-bank */
  initialSection?: string;
}

export function AdminSettingsPanel({ onShowToast, initialSection }: AdminSettingsPanelProps) {
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Preview Modals State
  const [showSlipRejectionPreview, setShowSlipRejectionPreview] = useState(false);

  // Fetch settings on mount
  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const res = await fetch('/api/admin/settings');
      const json = await res.json();
      if (json.success && json.data) {
        setSettings(json.data);
      }
    } catch (err: any) {
      console.error('Error fetching settings:', err);
      setErrorMessage('ไม่สามารถโหลดข้อมูลการตั้งค่าได้');
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (field: keyof SystemSettings, value: any) => {
    setSettings((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    // ช่องค่าสมัครที่ลบจนว่างต้องไม่ถูกบันทึกเป็น 0 บาท
    const fee: unknown = settings.annual_membership_fee;
    if (fee === '' || !Number.isFinite(Number(fee)) || Number(fee) < 0) {
      setSaveSuccess(false);
      setErrorMessage('กรุณากรอกค่าสมัครสมาชิกเป็นตัวเลขตั้งแต่ 0 ขึ้นไป');
      return;
    }
    try {
      setSaving(true);
      setErrorMessage(null);
      setSaveSuccess(false);

      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to save settings');
      }

      setSettings(json.data);
      setSaveSuccess(true);
      if (onShowToast) {
        onShowToast('บันทึกการตั้งค่าระบบเรียบร้อยแล้ว');
      }
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err: any) {
      console.error('Error saving settings:', err);
      setErrorMessage(err?.message || 'เกิดข้อผิดพลาดในการบันทึกการตั้งค่า');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    if (confirm('คุณต้องการรีเซ็ตการตั้งค่าทั้งหมดกลับเป็นค่าเริ่มต้นของระบบหรือไม่?')) {
      setSettings(DEFAULT_SYSTEM_SETTINGS);
    }
  };

  // เลื่อนไปยังหมวดที่เลือกมาจากกล่องเครื่องมือ เมื่อโหลดข้อมูลเสร็จ
  useEffect(() => {
    if (loading || !initialSection) return;
    const timer = setTimeout(() => {
      document.getElementById(initialSection)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
    return () => clearTimeout(timer);
  }, [loading, initialSection]);

  if (loading) {
    return (
      <div className="bg-white rounded-2xl p-12 border border-slate-200 shadow-xs flex flex-col items-center justify-center space-y-3">
        <div className="w-8 h-8 border-3 border-brand-600 border-t-transparent rounded-full animate-spin" />
        <span className="text-sm font-bold text-slate-500">กำลังโหลดการตั้งค่าระบบ...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <AdminPageHeader
        tab="settings"
        title="ตั้งค่าระบบทั่วไป"
        description="จัดการข้อมูลบัญชีธนาคารรับโอนเงิน ค่าสมัครสมาชิก และข้อมูลสมาคม"
      />

      {/* Alert Notices */}
      {saveSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center gap-3 text-emerald-800 text-xs sm:text-sm font-bold shadow-2xs animate-fade-in">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>บันทึกการตั้งค่าระบบเรียบร้อยแล้ว ข้อมูลจะถูกนำไปใช้ในหน้าชำระเงินและระบบอัตโนมัติทันที</span>
        </div>
      )}

      {errorMessage && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-3 text-rose-800 text-xs sm:text-sm font-bold shadow-2xs">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Main Settings Form */}
      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-6 items-start">
        {/* สารบัญหมวดการตั้งค่า */}
        <nav className="hidden lg:block sticky top-6 bg-white border border-slate-200/90 rounded-2xl shadow-xs p-2">
          <div className="px-3 pt-2 pb-1.5 text-[11px] font-bold text-slate-400">หมวดการตั้งค่า</div>
          {[
            { id: 'settings-bank', label: 'บัญชีและการชำระเงิน', icon: CreditCard },
            { id: 'settings-slip', label: 'การตรวจสอบสลิป', icon: FileCheck },
            { id: 'settings-association', label: 'ข้อมูลสมาคม', icon: Building2 },
            { id: 'settings-program', label: 'รูปตารางกิจกรรม', icon: Images },
          ].map((item, idx) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-bold text-slate-600 hover:text-brand-600 hover:bg-blue-50 transition"
            >
              <span className="w-6 h-6 rounded-lg bg-slate-100 text-slate-500 text-[11px] font-black flex items-center justify-center shrink-0">
                {idx + 1}
              </span>
              <span className="truncate">{item.label}</span>
            </a>
          ))}
        </nav>

        <div className="space-y-6 min-w-0">
        {/* Section 1: Bank & Payment Info */}
        <div id="settings-bank" className="scroll-mt-6 bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-xs space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                1. ข้อมูลบัญชีธนาคารและการชำระเงิน
              </h3>
              <p className="text-xs text-slate-500">
                แสดงผลในหน้าชำระเงิน (/payment) สำหรับผู้สมัครสมาชิกและผู้ลงทะเบียนการประชุม
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ชื่อธนาคาร
              </label>
              <input
                type="text"
                value={settings.bank_name}
                onChange={(e) => handleChange('bank_name', e.target.value)}
                placeholder="เช่น Kasikorn (KBANK)"
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                เลขที่บัญชีธนาคาร
              </label>
              <input
                type="text"
                value={settings.bank_account_no}
                onChange={(e) => handleChange('bank_account_no', e.target.value)}
                placeholder="เช่น 020-8-16398-1"
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black tracking-wider text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ชื่อบัญชีผู้รับเงิน
              </label>
              <input
                type="text"
                value={settings.bank_account_name}
                onChange={(e) => handleChange('bank_account_name', e.target.value)}
                placeholder="เช่น สมาคมเวชศาสตร์การเจริญพันธุ์ไทย"
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ค่าสมัคร/ต่ออายุสมาชิกรายปี (บาท)
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="0"
                  value={settings.annual_membership_fee}
                  onChange={(e) => handleChange('annual_membership_fee', e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="1000"
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
                />
                <span className="absolute right-4 top-2.5 text-xs font-bold text-slate-400">
                  THB
                </span>
              </div>
            </div>
          </div>

          {/* บล็อกการต่ออายุ: สมาชิกสถานะไม่ปกติต่ออายุไม่ได้ เปิดรับเฉพาะผู้สมัครใหม่ */}
          <label className="flex items-start justify-between gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900">บล็อกการต่ออายุสมาชิก</div>
              <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                เมื่อเปิด สมาชิกทุกคนที่สถานะไม่ปกติจะต่ออายุหรือสมัครสมาชิกซ้ำไม่ได้ ระบบรับเฉพาะผู้สมัครสมาชิกใหม่เท่านั้น
                ใบสมัครที่ส่งเข้ามาก่อนเปิดยังอนุมัติได้ตามปกติ
              </p>
            </div>
            <span className="relative inline-flex shrink-0 mt-0.5">
              <input
                type="checkbox"
                role="switch"
                checked={settings.block_membership_renewal}
                onChange={(e) => handleChange('block_membership_renewal', e.target.checked)}
                className="peer sr-only"
              />
              <span className="w-11 h-6 rounded-full bg-slate-300 peer-checked:bg-rose-600 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-600 transition" />
              <span className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
            </span>
          </label>
        </div>

        {/* Section 2: Slip Verification Defaults */}
        <div id="settings-slip" className="scroll-mt-6 bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center font-bold">
                <FileCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  2. การตรวจสอบสลิปและข้อความเริ่มต้น
                </h3>
                <p className="text-xs text-slate-500">
                  ข้อความที่เติมอัตโนมัติในหน้าตรวจสอบสลิปเมื่อผู้ดูแลกดปฏิเสธรายการ
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowSlipRejectionPreview(true)}
              className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100/90 border border-amber-200 text-amber-800 text-xs font-bold transition flex items-center gap-1.5 self-start sm:self-center shrink-0 cursor-pointer shadow-2xs active:scale-95"
            >
              <Eye className="w-4 h-4 text-amber-600" />
              <span>แสดงตัวอย่าง</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              ข้อความเหตุผลการปฏิเสธสลิปเริ่มต้น
            </label>
            <textarea
              rows={3}
              value={settings.slip_rejection_reason}
              onChange={(e) => handleChange('slip_rejection_reason', e.target.value)}
              placeholder="โปรดแนบสลิปที่มียอดเงินและรายละเอียดตรงกับรายการลงทะเบียน"
              className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              ข้อความนี้จะปรากฏเป็นค่าเริ่มต้นในกล่องข้อความเมื่อแอดมินกดปฏิเสธสลิป และจะส่งไปในอีเมลแจ้งเตือนผู้สมัคร
            </p>
          </div>
        </div>

        {/* Section 3: Association Info */}
        <div id="settings-association" className="scroll-mt-6 bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-brand-600 flex items-center justify-center font-bold">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  3. ข้อมูลสมาคม
                </h3>
                <p className="text-xs text-slate-500">
                  ชื่อ ที่อยู่ และช่องทางติดต่อของสมาคม ใช้ในอีเมลและหน้าลงทะเบียน
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ชื่อสมาคม (ภาษาไทย)
              </label>
              <input
                type="text"
                value={settings.association_name_th}
                onChange={(e) => handleChange('association_name_th', e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ชื่อสมาคม (ภาษาอังกฤษ)
              </label>
              <input
                type="text"
                value={settings.association_name_en}
                onChange={(e) => handleChange('association_name_en', e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ที่อยู่สมาคม
              </label>
              <input
                type="text"
                value={settings.association_address}
                onChange={(e) => handleChange('association_address', e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ข้อมูลติดต่อ / โทรศัพท์ / อีเมล
              </label>
              <input
                type="text"
                value={settings.association_contact}
                onChange={(e) => handleChange('association_contact', e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
              />
              <p className="mt-1 text-[11px] text-slate-500 leading-relaxed text-pretty">
                อีเมลและเว็บไซต์ในช่องนี้ใช้เป็นช่องทางติดต่อสมาคมท้ายหน้าเว็บและท้ายอีเมลทุกฉบับ
              </p>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                อีเมลรับเรื่องสมาชิก
              </label>
              <input
                type="email"
                value={settings.membership_contact_email}
                onChange={(e) => handleChange('membership_contact_email', e.target.value)}
                placeholder="เช่น members.tsrm@gmail.com"
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
              />
              <p className="mt-1 text-[11px] text-slate-500 leading-relaxed text-pretty">
                สำหรับสมาชิกส่งใบสมัครและสอบถามข้อมูลสมาชิก แสดงคู่กับอีเมลสมาคมท้ายหน้าเว็บและท้ายอีเมล
              </p>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                เลขประจำตัวผู้เสียภาษีของสมาคม
              </label>
              <input
                type="text"
                value={settings.association_tax_id}
                onChange={(e) => handleChange('association_tax_id', e.target.value)}
                placeholder="เช่น 0-9930-00367-70-7"
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition font-mono"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ข้อความแจ้งการรับใบเสร็จ
              </label>
              <input
                type="text"
                value={settings.receipt_pickup_note}
                onChange={(e) => handleChange('receipt_pickup_note', e.target.value)}
                placeholder="เช่น รับใบเสร็จที่จุดลงทะเบียน วันจัดประชุม"
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
              />
              <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">แสดงในหน้าลงทะเบียนเมื่อผู้ลงทะเบียนติ๊กว่าต้องการใบเสร็จ</p>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ข้อความแจ้งการรับใบเสร็จ ภาษาอังกฤษ
              </label>
              <input
                type="text"
                value={settings.receipt_pickup_note_en}
                onChange={(e) => handleChange('receipt_pickup_note_en', e.target.value)}
                placeholder="เช่น Collect your receipt at the registration desk on the conference day"
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white transition"
              />
            </div>
          </div>
        </div>

        {/* Section 4: รูปตารางกิจกรรมของแต่ละการประชุม (บันทึกแยก ทันทีที่กด) */}
        <div id="settings-program" className="scroll-mt-6 bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-xs space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-700 flex items-center justify-center font-bold">
              <Images className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                4. รูปตารางกิจกรรม
              </h3>
              <p className="text-xs text-slate-500">
                แสดงเมื่อผู้ใช้กด &quot;โปรแกรมการประชุม&quot; ในหน้าลงทะเบียน · บันทึกทันทีเมื่อเพิ่ม แก้ไข หรือลบ ไม่ต้องกดบันทึกการตั้งค่า
              </p>
            </div>
          </div>
          <ProgramImagesManager onShowToast={onShowToast} />
        </div>

        <FormActionBar note="การตั้งค่าจะมีผลกับหน้าชำระเงินและอีเมลอัตโนมัติทันทีหลังบันทึก">
          <Btn size="lg" variant="ghost" icon={RotateCcw} onClick={handleResetDefaults}>
            คืนค่าเริ่มต้น
          </Btn>
          <Btn type="submit" size="lg" variant="primary" icon={Save} loading={saving} className="sm:min-w-64 shadow-lg shadow-sky-600/30 hover:brightness-110">
            {saving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}
          </Btn>
        </FormActionBar>
        </div>
      </form>

      {/* Preview Modal for Section 2 (Slip Rejection Preview) */}
      <SlipRejectionPreviewModal
        isOpen={showSlipRejectionPreview}
        onClose={() => setShowSlipRejectionPreview(false)}
        rejectionReason={settings.slip_rejection_reason}
        associationNameTh={settings.association_name_th}
        associationContact={settings.association_contact}
      />
    </div>
  );
}
