'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Briefcase,
  Camera,
  Check,
  CheckCircle2,
  Eye,
  FileCheck,
  FileText,
  GraduationCap,
  Mail,
  Pencil,
  Phone,
  Plus,
  RotateCw,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { PositionSelect } from '@/components/PositionSelect';
import { ThaiDatePicker } from '@/components/ThaiDatePicker';
import NamePrefixHint from '@/components/NamePrefixHint';
import { uploadImageToStorage } from '@/lib/blobUpload';
import { statusLabelTh } from '@/lib/statusLabels';
import {
  isBlankValue,
  missingFieldsMessage,
  missingMemberProfileFields,
  requiresFellowProof,
} from '@/lib/validators/memberProfileRequired';
import { MEDICAL_LICENSE_REQUIRED_MESSAGE, MEDICAL_PROOF_HINT, MEDICAL_PROOF_LABEL, requiresMedicalProof } from '@/lib/memberPosition';
import type { MemberProfileData } from '@/lib/services/memberProfileService';
import {
  Alert,
  Card,
  errorMessage,
  formatThaiDate,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  useAccount,
  useAccountRequest,
} from '@/components/account/accountUi';

const isPdf = (url?: string | null) => Boolean(url && url.split('?')[0].toLowerCase().endsWith('.pdf'));

const fieldClass = (empty: boolean) =>
  `${inputClass} ${empty ? 'border-amber-400 bg-amber-50/40 focus:border-amber-500 focus:ring-amber-200' : ''}`;

function Field({ label, required, empty, hint, children, className = '' }: {
  label: string;
  required?: boolean;
  empty?: boolean;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-sm font-bold text-slate-700">
          {label}
          {required && <span className="text-rose-500"> *</span>}
        </span>
        {empty ? (
          <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">โปรดใส่ข้อมูล</span>
        ) : (
          hint && <span className="text-[11px] text-slate-500">{hint}</span>
        )}
      </div>
      {children}
    </div>
  );
}

function SectionTitle({ icon: Icon, children }: { icon: React.ElementType; children: React.ReactNode }) {
  return (
    <h3 className="flex items-center gap-2 text-sm sm:text-base font-extrabold text-slate-800">
      <Icon className="w-5 h-5 text-brand-600 shrink-0" />
      <span>{children}</span>
    </h3>
  );
}

/** ไฟล์หลักฐาน (ใบรับรองการทำงาน / ปริญญาบัตร / การเป็นแพทย์ / ตำแหน่ง Fellow) */
function DocumentUpload({ label, hint, value, uploading, onUpload, onRemove }: {
  label: string;
  hint?: string;
  value: string;
  uploading: boolean;
  onUpload: (file: File) => void;
  onRemove: () => void;
}) {
  return (
    <div className={`p-3.5 rounded-2xl border space-y-2.5 ${value ? 'border-slate-200 bg-slate-50/60' : 'border-amber-300 bg-amber-50/40'}`}>
      <div className="text-sm font-bold text-slate-800">
        {label}&nbsp;<span className="text-rose-500">*</span>
      </div>
      {hint && <p className="text-xs text-slate-500 text-pretty">{hint}</p>}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        {value ? (
          isPdf(value) ? (
            <div className="w-14 h-14 rounded-xl border border-rose-200 bg-rose-50 flex flex-col items-center justify-center shrink-0">
              <FileText className="w-6 h-6 text-rose-500" />
              <span className="text-[9px] font-black text-rose-700">PDF</span>
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt={label} className="w-14 h-14 rounded-xl border border-slate-300 object-cover shrink-0" />
          )
        ) : (
          <div className="w-14 h-14 rounded-xl border-2 border-dashed border-amber-300 flex items-center justify-center text-amber-500 shrink-0">
            <FileCheck className="w-6 h-6" />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {value && (
            <a href={value} target="_blank" rel="noopener noreferrer" className={secondaryButtonClass}>
              <Eye className="w-4 h-4 text-brand-600" />
              {isPdf(value) ? 'เปิดดู PDF' : 'ดูรูปภาพ'}
            </a>
          )}
          <label className={`${secondaryButtonClass} relative`}>
            {uploading ? <RotateCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4 text-brand-600" />}
            {uploading ? 'กำลังอัปโหลด...' : value ? 'เปลี่ยนไฟล์' : 'อัปโหลดไฟล์'}
            <input
              type="file"
              accept="image/*,application/pdf,.pdf"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUpload(file);
                e.target.value = '';
              }}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
          </label>
          {value && (
            <button type="button" onClick={onRemove} className="inline-flex items-center gap-1 px-3 min-h-[42px] rounded-xl text-sm font-bold text-rose-600 hover:bg-rose-50 border border-rose-200 cursor-pointer">
              <Trash2 className="w-4 h-4" />
              ลบ
            </button>
          )}
        </div>
      </div>
      <p className="text-xs text-slate-500">ไฟล์ JPG, PNG หรือ PDF ขนาดไม่เกิน 10MB</p>
    </div>
  );
}

/** เปลี่ยนอีเมล: ส่งรหัสยืนยันไปที่อีเมลใหม่ แล้วกรอกรหัสเพื่อบันทึก */
function EmailChangeModal({ currentEmail, onClose, onChanged }: { currentEmail: string; onClose: () => void; onChanged: (email: string) => void }) {
  const request = useAccountRequest();
  const [mounted, setMounted] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const send = async () => {
    if (!newEmail) return;
    setLoading(true);
    setError('');
    try {
      const data = await request('/api/account/member/email', { body: { action: 'request', newEmail } });
      setSent(true);
      setInfo(data.message);
    } catch (err) {
      setError(errorMessage(err, 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง'));
    } finally {
      setLoading(false);
    }
  };

  const confirm = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await request('/api/account/member/email', { body: { action: 'confirm', newEmail, otp } });
      onChanged(data.email);
    } catch (err) {
      setError(errorMessage(err, 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง'));
    } finally {
      setLoading(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900">เปลี่ยนอีเมล</h2>
            <p className="text-sm text-slate-600 break-all">อีเมลปัจจุบัน {currentEmail}</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="ปิด">
            <X className="w-5 h-5" />
          </button>
        </div>
        {error && <Alert type="error">{error}</Alert>}
        {info && <Alert type="success">{info}</Alert>}
        {/* Enter ก่อนส่งรหัส = ส่งรหัส, หลังส่งรหัส = ยืนยัน และไม่ให้ submit ไหลไปฟอร์มข้อมูลส่วนตัวผ่าน portal */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (loading) return;
            if (sent) {
              if (otp.length === 6) confirm();
            } else {
              send();
            }
          }}
          className="space-y-4"
        >
          <label className="block space-y-1.5">
            <span className="text-sm font-bold text-slate-700">อีเมลใหม่</span>
            <input
              type="email"
              required
              disabled={sent}
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value.trim())}
              placeholder="เช่น doctor@hospital.com"
              className={inputClass}
            />
          </label>
          {!sent ? (
            <button type="button" disabled={loading || !newEmail} onClick={send} className={`${primaryButtonClass} w-full`}>
              {loading ? <RotateCw className="w-5 h-5 animate-spin" /> : <Mail className="w-5 h-5" />}
              ส่งรหัสยืนยันไปที่อีเมลใหม่
            </button>
          ) : (
            <>
              <label className="block space-y-1.5">
                <span className="text-sm font-bold text-slate-700">รหัสยืนยัน 6 หลัก</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className={`${inputClass} text-center text-2xl tracking-[0.5em] font-mono`}
                />
              </label>
              <button type="submit" disabled={loading || otp.length !== 6} className={`${primaryButtonClass} w-full`}>
                {loading ? <RotateCw className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
                ยืนยันและเปลี่ยนอีเมล
              </button>
              <button
                type="button"
                onClick={() => {
                  setSent(false);
                  setOtp('');
                  setInfo('');
                }}
                className="w-full text-sm font-bold text-slate-600 hover:text-brand-600 cursor-pointer"
              >
                แก้ไขอีเมลใหม่
              </button>
            </>
          )}
        </form>
      </div>
    </div>,
    document.body
  );
}

const BLANK_EDUCATION = { degree: '', institution: '', graduation_year: '' };

/** แสดงช่องกรอกวุฒิการศึกษาอย่างน้อยหนึ่งแถวเสมอ (แถวที่ว่างทั้งแถวระบบไม่บันทึกและไม่นับ) */
const withEducationRow = (member: MemberProfileData): MemberProfileData =>
  member.educations.length > 0 ? member : { ...member, educations: [{ ...BLANK_EDUCATION }] };

/** ข้อมูลส่วนตัวของสมาชิก (ช่องและเงื่อนไขเดียวกับฟอร์มสมัครสมาชิก) */
export function MemberProfileForm({ initial, onSaved, onEmailChanged }: {
  initial: MemberProfileData;
  onSaved: (profile: MemberProfileData) => void;
  onEmailChanged: (email: string) => void;
}) {
  const request = useAccountRequest();
  const { notify } = useAccount();
  const [data, setData] = useState<MemberProfileData>(() => withEducationRow(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState<'photo' | 'work' | 'degree' | 'medical' | 'fellow' | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);

  const set = <K extends keyof MemberProfileData>(key: K, value: MemberProfileData[K]) => setData((d) => ({ ...d, [key]: value }));
  const empty = (v: unknown) => isBlankValue(v);
  const missing = missingMemberProfileFields(data);

  const upload = async (kind: 'photo' | 'work' | 'degree' | 'medical' | 'fellow', file: File) => {
    const maxMb = kind === 'photo' ? 5 : 10;
    if (file.size > maxMb * 1024 * 1024) {
      setError(`ขนาดไฟล์เกิน ${maxMb}MB`);
      return;
    }
    setUploading(kind);
    setError('');
    try {
      const res = await uploadImageToStorage(file, kind === 'photo' ? 'avatars' : 'documents');
      const key = ({ photo: 'photo_url', work: 'work_cert_doc', degree: 'degree_cert_doc', medical: 'medical_proof_doc', fellow: 'fellow_proof_doc' } as const)[kind];
      set(key, res.url);
    } catch {
      setError('อัปโหลดไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setUploading(null);
    }
  };

  const updateEducation = (idx: number, patch: Partial<MemberProfileData['educations'][number]>) =>
    set('educations', data.educations.map((e, i) => (i === idx ? { ...e, ...patch } : e)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missing.length > 0) {
      setError(missingFieldsMessage(missing));
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await request('/api/account/member/profile', { method: 'PUT', body: data });
      setData(withEducationRow(res.member));
      onSaved(res.member);
      notify('บันทึกข้อมูลส่วนตัวเรียบร้อยแล้ว');
    } catch (err) {
      setError(errorMessage(err, 'บันทึกข้อมูลไม่สำเร็จ'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <form onSubmit={save} className="space-y-5">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 bg-brand-600 text-white text-xs font-bold rounded-lg">เลขสมาชิก {data.member_no}</span>
              {data.membership_status && (
                <span className="px-2 py-0.5 text-xs font-bold rounded-lg bg-emerald-100 text-emerald-800">{statusLabelTh(data.membership_status)}</span>
              )}
            </div>
            <div className="text-lg font-extrabold text-slate-900 break-words">{data.fullNameTh || '-'}</div>
            {data.applied_at && <div className="text-xs text-slate-500">สมัครสมาชิกเมื่อ {formatThaiDate(data.applied_at)}</div>}
          </div>
          {missing.length > 0 ? (
            <div className="flex items-start gap-2 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                <span className="font-bold block">ยังกรอกไม่ครบ {missing.length} ช่อง</span>
                โปรดกรอกช่องที่มีกรอบสีส้ม
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ข้อมูลครบถ้วนแล้ว
            </div>
          )}
        </div>
      </Card>

      <Card>
        <div className="space-y-4">
          <SectionTitle icon={User}>1. ข้อมูลส่วนบุคคลและรูปถ่าย</SectionTitle>
          <div className="flex flex-col sm:flex-row items-center gap-4 p-3.5 rounded-2xl border border-blue-100 bg-blue-50/40">
            <div className="relative shrink-0">
              <div className={`w-24 h-24 rounded-2xl border-2 border-dashed bg-white flex items-center justify-center overflow-hidden ${data.photo_url ? 'border-blue-300' : 'border-amber-400'}`}>
                {data.photo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={data.photo_url} alt="รูปถ่ายสมาชิก" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <User className="w-9 h-9 text-slate-400" />
                )}
              </div>
              <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-brand-600 text-white flex items-center justify-center border-2 border-white pointer-events-none">
                {uploading === 'photo' ? <RotateCw className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              </div>
            </div>
            <div className="flex-1 space-y-2 text-center sm:text-left">
              <div className="text-sm font-bold text-slate-800">
                รูปถ่ายหน้าตรงติดบัตรสมาชิก <span className="text-rose-500">*</span>
              </div>
              <p className="text-xs text-slate-500">ไฟล์ JPG หรือ PNG ขนาดไม่เกิน 5MB</p>
              <label className={`${secondaryButtonClass} relative`}>
                <Upload className="w-4 h-4 text-brand-600" />
                {uploading === 'photo' ? 'กำลังอัปโหลด...' : data.photo_url ? 'เปลี่ยนรูปถ่าย' : 'เลือกรูปถ่าย'}
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploading === 'photo'}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) upload('photo', file);
                    e.target.value = '';
                  }}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="ชื่อ-นามสกุลภาษาไทย" required empty={empty(data.fullNameTh)}>
              <input
                value={data.fullNameTh}
                onChange={(e) => set('fullNameTh', e.target.value.replace(/[^฀-๿\s.\-]/g, ''))}
                placeholder="เช่น สมชาย ใจดี"
                className={fieldClass(empty(data.fullNameTh))}
              />
              <NamePrefixHint script="th" />
            </Field>
            <Field label="ชื่อ-นามสกุลภาษาอังกฤษ" required empty={empty(data.fullNameEn)}>
              <input
                value={data.fullNameEn}
                onChange={(e) => set('fullNameEn', e.target.value.replace(/[^a-zA-Z\s.\-']/g, ''))}
                placeholder="เช่น Somchai Jaidee"
                className={fieldClass(empty(data.fullNameEn))}
              />
              <NamePrefixHint script="en" />
            </Field>
          </div>
        </div>
      </Card>

      <Card>
        <div className="space-y-4">
          <SectionTitle icon={Phone}>2. ข้อมูลการติดต่อ</SectionTitle>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="เบอร์โทรศัพท์มือถือ" required empty={empty(data.mobile)}>
              <input
                type="tel"
                inputMode="numeric"
                value={data.mobile}
                onChange={(e) => set('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="เช่น 0812345678"
                className={fieldClass(empty(data.mobile))}
              />
            </Field>
            <Field label="อีเมลสำหรับเข้าสู่ระบบ" required>
              <div className="flex items-start gap-2">
                {/* แสดงเป็นข้อความเพื่อให้อีเมลยาวขึ้นบรรทัดใหม่ได้ ไม่ถูกตัดในช่อง */}
                <div className={`${inputClass} h-auto bg-slate-50 text-slate-600 flex items-center break-all`}>{data.email}</div>
                <button type="button" onClick={() => setEmailOpen(true)} className={`${secondaryButtonClass} shrink-0`}>
                  <Pencil className="w-4 h-4 text-brand-600" />
                  เปลี่ยน
                </button>
              </div>
            </Field>
          </div>
        </div>
      </Card>

      <Card>
        <div className="space-y-4">
          <SectionTitle icon={Briefcase}>3. สถานที่ทำงาน ตำแหน่ง และหลักฐานการทำงาน</SectionTitle>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="สถานที่ทำงานหรือสถาบัน" required empty={empty(data.workplace)}>
              <input
                value={data.workplace}
                onChange={(e) => set('workplace', e.target.value)}
                placeholder="เช่น โรงพยาบาลศิริราช"
                className={fieldClass(empty(data.workplace))}
              />
            </Field>
            <Field label="วันที่เริ่มปฏิบัติงาน" required empty={empty(data.work_start_date)}>
              <ThaiDatePicker
                value={data.work_start_date}
                onChange={(val) => set('work_start_date', val)}
                maxDate={new Date()}
                outputFormat="iso"
                placeholder="เลือกวันที่เริ่มปฏิบัติงาน"
                className="w-full"
              />
            </Field>
          </div>
          <PositionSelect
            value={data.position}
            onChange={(val) => set('position', val)}
            otherValue={data.job_category_other}
            onOtherChange={(val) => set('job_category_other', val)}
            showIcon={false}
            showLabel
            required
            label="ตำแหน่งงาน"
            otherLabel="ระบุตำแหน่งงานเพิ่มเติม"
            otherPlaceholder="ระบุตำแหน่งงานของคุณ..."
            selectClassName="px-3.5 py-2.5 text-sm font-semibold"
            scientistNo={data.scientist_license_no}
            onScientistNoChange={(val) => set('scientist_license_no', val)}
            scientistNoHint={MEDICAL_LICENSE_REQUIRED_MESSAGE}
          />
          <DocumentUpload
            label="หลักฐานใบรับรองการทำงาน"
            value={data.work_cert_doc}
            uploading={uploading === 'work'}
            onUpload={(file) => upload('work', file)}
            onRemove={() => set('work_cert_doc', '')}
          />
          {requiresMedicalProof(data.position) && (
            <DocumentUpload
              label={MEDICAL_PROOF_LABEL.th}
              hint={MEDICAL_PROOF_HINT.th}
              value={data.medical_proof_doc}
              uploading={uploading === 'medical'}
              onUpload={(file) => upload('medical', file)}
              onRemove={() => set('medical_proof_doc', '')}
            />
          )}
          {requiresFellowProof(data.position) && (
            <DocumentUpload
              label="หลักฐานตำแหน่ง Fellow"
              value={data.fellow_proof_doc}
              uploading={uploading === 'fellow'}
              onUpload={(file) => upload('fellow', file)}
              onRemove={() => set('fellow_proof_doc', '')}
            />
          )}
        </div>
      </Card>

      <Card>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionTitle icon={GraduationCap}>4. ประวัติการศึกษาและหลักฐานปริญญาบัตร</SectionTitle>
            <button
              type="button"
              onClick={() => set('educations', [...data.educations, { ...BLANK_EDUCATION }])}
              className="inline-flex items-center gap-1 text-sm font-bold text-brand-600 hover:underline cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              เพิ่มวุฒิการศึกษา
            </button>
          </div>
          <div className="space-y-2">
            {data.educations.map((edu, idx) => (
              <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <input
                  value={edu.degree}
                  onChange={(e) => updateEducation(idx, { degree: e.target.value })}
                  placeholder="วุฒิการศึกษา เช่น วท.บ."
                  aria-label="วุฒิการศึกษา"
                  className={`${fieldClass(empty(edu.degree))} sm:col-span-4`}
                />
                <input
                  value={edu.institution}
                  onChange={(e) => updateEducation(idx, { institution: e.target.value })}
                  placeholder="สถาบันหรือมหาวิทยาลัย"
                  aria-label="สถาบัน"
                  className={`${fieldClass(empty(edu.institution))} sm:col-span-5`}
                />
                <input
                  inputMode="numeric"
                  maxLength={4}
                  value={edu.graduation_year || ''}
                  onChange={(e) => updateEducation(idx, { graduation_year: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                  placeholder="ปีที่จบ พ.ศ."
                  aria-label="ปีที่จบ"
                  className={`${fieldClass(empty(edu.graduation_year))} sm:col-span-2 font-mono`}
                />
                <button
                  type="button"
                  onClick={() => {
                    const rest = data.educations.filter((_, i) => i !== idx);
                    set('educations', rest.length > 0 ? rest : [{ ...BLANK_EDUCATION }]);
                  }}
                  className="sm:col-span-1 justify-self-end p-2 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                  aria-label="ลบวุฒิการศึกษานี้"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
          <DocumentUpload
            label="หลักฐานปริญญาบัตร"
            value={data.degree_cert_doc}
            uploading={uploading === 'degree'}
            onUpload={(file) => upload('degree', file)}
            onRemove={() => set('degree_cert_doc', '')}
          />
        </div>
      </Card>

      <div className="sticky bottom-0 z-10 -mx-4 sm:mx-0 px-4 sm:px-5 py-3 bg-white/95 backdrop-blur border-t sm:border sm:rounded-2xl border-slate-200 flex flex-col gap-3">
        {error && <p className="text-sm font-bold text-rose-600">{error}</p>}
        <button type="submit" disabled={saving || uploading !== null} className={`${primaryButtonClass} w-full`}>
          {saving ? <RotateCw className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
          {saving ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
        </button>
      </div>
    </form>

    {emailOpen && (
      <EmailChangeModal
        currentEmail={data.email}
        onClose={() => setEmailOpen(false)}
        onChanged={(email) => {
          setEmailOpen(false);
          setData((d) => ({ ...d, email }));
          onEmailChanged(email);
          notify('เปลี่ยนอีเมลเรียบร้อยแล้ว ครั้งถัดไปให้เข้าสู่ระบบด้วยอีเมลใหม่');
        }}
      />
    )}
    </>
  );
}
