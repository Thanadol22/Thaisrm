'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import { PrivacyConsentCheckbox } from '@/components/privacy/PrivacyConsentCheckbox';
import {
  User,
  Users,
  Mail,
  Phone,
  Calendar,
  Building,
  Building2,
  Award,
  GraduationCap,
  QrCode,
  Camera,
  Plus,
  Trash2,
  Hash,
  FileText,
  Globe,
  ChevronDown,
  RotateCcw,
  Info,
  ShieldCheck,
  Check,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Loader2,
  AlertCircle,
  Upload,
  Copy,
  Layers,
  FileCheck,
  UserCheck,
  Eye,
} from 'lucide-react';
import { PositionSelect, isScientistPosition } from '@/components/PositionSelect';
import { SmartEmailInput } from '@/components/SmartEmailInput';
import { isPersonalEmail, personalEmailRequiredMessage } from '@/lib/validators/emailPolicy';
import { SponsorAuthModal, SponsorSessionData } from '@/components/SponsorAuthModal';
import { ThaiDatePicker } from '@/components/ThaiDatePicker';
import { useLanguage } from '@/context/LanguageContext';
import { uploadImageToStorage } from '@/lib/blobUpload';
import { usePublicSettings } from '@/lib/usePublicSettings';
import { ReceiptRequestFields } from '@/components/ReceiptRequestFields';
import { EMPTY_RECEIPT_REQUEST, receiptRequestError, sanitizeReceiptRequest, type ReceiptRequest } from '@/lib/receiptRequest';
import { CreateMemberInput } from '@/types/member';
import NamePrefixHint from '@/components/NamePrefixHint';
import { missingFieldsMessage, missingMemberProfileFields, requiresFellowProof, requiresMedicalProof, requiresScientistLicense } from '@/lib/validators/memberProfileRequired';
import { MEDICAL_LICENSE_LABEL, MEDICAL_LICENSE_REQUIRED_MESSAGE, MEDICAL_PROOF_HINT, MEDICAL_PROOF_LABEL } from '@/lib/memberPosition';
import {
  clearMembershipSignupDraft,
  loadMembershipSignupDraft,
  saveMembershipSignupDraft,
} from '@/lib/membershipSignupDraft';
import {
  clearSponsorActivity,
  getSponsorLastActivity,
  isSponsorActivityFresh,
  markSponsorActivity,
} from '@/lib/sponsorSessionActivity';

/** ลายนิ้วมือข้อมูลผู้สมัคร: ใช้รู้ว่าแก้ไขแล้วหรือยังหลังตรวจไม่ผ่าน (แก้แล้วจะไม่แสดงปัญหาเดิมค้าง) */
const applicantFingerprint = (app: ApplicantFormData) =>
  JSON.stringify({
    ...app,
    selectedPhotoFile: app.selectedPhotoFile?.name ?? null,
    selectedDegreeCertFile: app.selectedDegreeCertFile?.name ?? null,
    selectedWorkCertFile: app.selectedWorkCertFile?.name ?? null,
  });

interface SignupViewProps {
  onNavigateToLogin: () => void;
  onSubmitSignup?: (memberData: any) => void;
  onGoogleSignUp?: () => void;
  onClearForm?: () => void;
  initialUserData?: {
    name?: string | null;
    email?: string | null;
    picture?: string | null;
    given_name?: string | null;
    family_name?: string | null;
  } | null;
  isEmbedded?: boolean;
  /** แอดมินทำรายการแทนบริษัท: ล็อกเป็นแบบกลุ่มในนามบริษัทนี้ (ไม่ต้องยืนยัน OTP) */
  adminSponsorSession?: SponsorSessionData | null;
}

export interface EducationRow {
  id: string;
  degree: string;
  institution: string;
  year: string;
}

export interface ApplicantFormData {
  id: string;
  nameTh: string;
  nameEn: string;
  mobile: string;
  email: string;
  workplace: string;
  startDate: string;
  position: string;
  positionOther: string;
  scientistNo: string;
  referees: string;
  educations: EducationRow[];
  photoPreview: string | null;
  selectedPhotoFile: File | null;
  degreeCertPreview: string | null;
  selectedDegreeCertFile: File | null;
  workCertPreview: string | null;
  selectedWorkCertFile: File | null;
  medicalProofPreview: string | null;
  selectedMedicalProofFile: File | null;
  fellowProofPreview: string | null;
  selectedFellowProofFile: File | null;
}

const createInitialApplicant = (id: string, workplace = ''): ApplicantFormData => ({
  id,
  nameTh: '',
  nameEn: '',
  mobile: '',
  email: '',
  workplace,
  startDate: '',
  position: '',
  positionOther: '',
  scientistNo: '',
  referees: '',
  educations: [{ id: '1', degree: '', institution: '', year: '' }],
  photoPreview: null,
  selectedPhotoFile: null,
  degreeCertPreview: null,
  selectedDegreeCertFile: null,
  workCertPreview: null,
  selectedWorkCertFile: null,
  medicalProofPreview: null,
  selectedMedicalProofFile: null,
  fellowProofPreview: null,
  selectedFellowProofFile: null,
});

/** Helper to check whether an attached file or URL is a PDF */
const isPdfFile = (file: File | null | undefined, previewUrl: string | null | undefined): boolean => {
  if (file) {
    if (file.type === 'application/pdf') return true;
    if (file.name.toLowerCase().endsWith('.pdf')) return true;
  }
  if (previewUrl) {
    const cleanUrl = previewUrl.split('?')[0].toLowerCase();
    if (cleanUrl.endsWith('.pdf') || cleanUrl.includes('.pdf')) return true;
  }
  return false;
};

export function SignupView({
  onNavigateToLogin,
  onSubmitSignup,
  onGoogleSignUp,
  onClearForm,
  initialUserData,
  isEmbedded = false,
  adminSponsorSession = null,
}: SignupViewProps) {
  const router = useRouter();
  const isAdminMode = Boolean(adminSponsorSession);
  const [consentChecked, setConsentChecked] = useState(false);
  // คำขอใบเสร็จรับเงิน (หนึ่งรายการต่อใบสมัคร กฎเดียวกับหน้าลงทะเบียนงานประชุม)
  const [receiptRequest, setReceiptRequest] = useState<ReceiptRequest>(EMPTY_RECEIPT_REQUEST);
  const updateReceiptRequest = (patch: Partial<ReceiptRequest>) => setReceiptRequest((prev) => ({ ...prev, ...patch }));
  const { lang, toggleLang, t } = useLanguage();

  // Mode: Individual vs Group / Corporate
  const [regMode, setRegMode] = useState<'individual' | 'group'>(adminSponsorSession ? 'group' : 'individual');
  const [activeApplicantIdx, setActiveApplicantIdx] = useState(0);
  const [sponsorAuthModalOpen, setSponsorAuthModalOpen] = useState(false);
  const [sponsorSession, setSponsorSession] = useState<SponsorSessionData | null>(adminSponsorSession);
  const [sponsorSecondsRemaining, setSponsorSecondsRemaining] = useState<number>(300);
  const lastSponsorActivityRef = useRef<number>(Date.now());

  // Fast person switch animation state
  const [isSwitchingPerson, setIsSwitchingPerson] = useState(false);
  const [switchingLabel, setSwitchingLabel] = useState('');

  // Multi-applicant state
  const [applicants, setApplicants] = useState<ApplicantFormData[]>([
    createInitialApplicant('1'),
  ]);

  // ผลตรวจผู้สมัครกลุ่มรายคน: เก็บตาม id พร้อมลายนิ้วมือข้อมูล ณ ตอนตรวจ
  const [applicantIssues, setApplicantIssues] = useState<Record<string, { message: string; fingerprint: string }>>({});
  const [issueReportOpen, setIssueReportOpen] = useState(false);

  const handleSponsorLogout = () => {
    clearSponsorActivity();
    clearMembershipSignupDraft();
    setApplicantIssues({});
    setSponsorSession(adminSponsorSession);
    setRegMode(adminSponsorSession ? 'group' : 'individual');
    setApplicants([createInitialApplicant('1')]);
    setActiveApplicantIdx(0);
  };

  // Inactivity tracking when sponsor session is active (5 minutes timeout)
  useEffect(() => {
    // แอดมินทำรายการแทนบริษัท ไม่ใช้การตัดเซสชันอัตโนมัติ 5 นาที
    if (!sponsorSession || isAdminMode) return;

    // นับต่อเนื่องจากเวลาที่ใช้งานล่าสุดของรอบนี้ (ใช้ร่วมกับหน้าชำระเงิน → ย้อนกลับมาแก้ไข)
    const startedAt = isSponsorActivityFresh() ? getSponsorLastActivity()! : Date.now();
    lastSponsorActivityRef.current = startedAt;
    markSponsorActivity(startedAt);
    setSponsorSecondsRemaining(Math.max(0, 300 - Math.floor((Date.now() - startedAt) / 1000)));

    let isTerminated = false;

    const checkAndSyncTime = () => {
      if (isTerminated) return;
      const elapsed = Math.floor((Date.now() - lastSponsorActivityRef.current) / 1000);
      const remaining = Math.max(0, 300 - elapsed);
      setSponsorSecondsRemaining(remaining);

      if (remaining <= 0) {
        isTerminated = true;
        handleSponsorLogout();
        alert(
          lang === 'th'
            ? 'เซสชันของบริษัทหมดอายุเนื่องจากไม่มีการเคลื่อนไหวนานเกิน 5 นาที กรุณาขอรหัสชั่วคราวใหม่อีกครั้ง'
            : 'Corporate sponsor session has expired due to 5 minutes of inactivity. Please request a new OTP.'
        );
      }
    };

    let lastResetCall = 0;
    const resetActivity = () => {
      if (isTerminated) return;
      const now = Date.now();
      lastSponsorActivityRef.current = now;
      if (now - lastResetCall > 1000) {
        lastResetCall = now;
        markSponsorActivity(now);
        setSponsorSecondsRemaining(300);
      }
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    events.forEach((evt) => window.addEventListener(evt, resetActivity, { passive: true }));
    window.addEventListener('focus', checkAndSyncTime);
    document.addEventListener('visibilitychange', checkAndSyncTime);

    const interval = setInterval(checkAndSyncTime, 1000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, resetActivity));
      window.removeEventListener('focus', checkAndSyncTime);
      document.removeEventListener('visibilitychange', checkAndSyncTime);
      clearInterval(interval);
    };
  }, [sponsorSession, lang, isAdminMode]);

  // ค่าสมัครสมาชิกจากหน้าตั้งค่าระบบ
  const publicSettings = usePublicSettings();
  const membershipFee = publicSettings.annual_membership_fee;
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  /** ปัญหาที่ยังไม่ได้แก้ของผู้สมัครท่านนี้ (แก้ข้อมูลแล้ว = ไม่แสดง) */
  const liveIssueOf = (app: ApplicantFormData | undefined) => {
    if (!app) return null;
    const issue = applicantIssues[app.id];
    return issue && issue.fingerprint === applicantFingerprint(app) ? issue.message : null;
  };

  /** แสดงรายงานผลตรวจผู้สมัครทุกท่าน และพาไปที่ผู้สมัครคนแรกที่ไม่ผ่าน */
  const reportApplicantIssues = (issuesByIndex: Record<number, string>, list: ApplicantFormData[] = applicants) => {
    const next: Record<string, { message: string; fingerprint: string }> = {};
    Object.entries(issuesByIndex).forEach(([idx, message]) => {
      const app = list[Number(idx)];
      if (app) next[app.id] = { message, fingerprint: applicantFingerprint(app) };
    });
    setApplicantIssues(next);
    const failedCount = Object.keys(next).length;
    setSubmitError(
      lang === 'th'
        ? `ข้อมูลผู้สมัครยังไม่ผ่านการตรวจสอบ ${failedCount} ท่าน กรุณาแก้ไขให้ถูกต้องแล้วกดส่งอีกครั้ง`
        : `${failedCount} applicant(s) did not pass validation. Please correct them and submit again.`
    );
    setIssueReportOpen(true);
    const firstFailed = list.findIndex(app => next[app.id]);
    if (firstFailed >= 0) setActiveApplicantIdx(firstFailed);
  };

  // ย้อนกลับจากหน้าชำระเงิน (?restore=1): กู้ข้อมูลที่กรอกไว้จากร่าง
  // เปิดหน้าใบสมัครแบบปกติ: ล้างร่างและข้อมูลชำระเงินเก่าทิ้ง กันข้อมูลรอบก่อนค้าง
  useEffect(() => {
    if (isAdminMode || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const wantsRestore = params.get('restore') === '1';
    const draft = wantsRestore ? loadMembershipSignupDraft<ApplicantFormData, SponsorSessionData>() : null;
    if (wantsRestore) {
      params.delete('restore');
      const query = params.toString();
      window.history.replaceState({}, '', window.location.pathname + (query ? `?${query}` : ''));
    }
    if (!draft) {
      clearMembershipSignupDraft();
      try {
        localStorage.removeItem('membership_registration');
      } catch {}
      return;
    }

    const restored = draft.applicants.map((app, i) => ({
      ...createInitialApplicant(String(i + 1)),
      ...app,
      selectedPhotoFile: null,
      selectedDegreeCertFile: null,
      selectedWorkCertFile: null,
      selectedMedicalProofFile: null,
      selectedFellowProofFile: null,
    }));
    setApplicants(restored);
    setActiveApplicantIdx(0);
    setConsentChecked(true);
    if (draft.receiptRequest) setReceiptRequest({ ...EMPTY_RECEIPT_REQUEST, ...draft.receiptRequest });

    if (draft.regMode === 'group') {
      setRegMode('group');
      if (draft.sponsorSession && isSponsorActivityFresh()) {
        // ตัวนับ 5 นาทีนับต่อจากเวลาที่ใช้งานล่าสุด (ดู effect ตรวจการไม่ใช้งาน)
        setSponsorSession(draft.sponsorSession);
      } else {
        clearSponsorActivity();
        setSponsorAuthModalOpen(true);
        alert(
          lang === 'th'
            ? 'เซสชันของบริษัทหมดอายุเนื่องจากไม่มีการใช้งานเกิน 5 นาที กรุณายืนยันตัวตนด้วยรหัสผ่านชั่วคราวอีกครั้ง ข้อมูลผู้สมัครที่กรอกไว้ยังอยู่'
            : 'The company session expired after 5 minutes of inactivity. Please verify again with a new OTP. Your applicant details are kept.'
        );
      }
    }

    if (draft.issue) {
      const idx = draft.issue.applicantIndex;
      if (draft.regMode === 'group' && idx !== null && restored[idx]) {
        reportApplicantIssues({ [idx]: draft.issue.message }, restored);
      } else {
        setSubmitError(draft.issue.message);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [workplaceCopiedNotice, setWorkplaceCopiedNotice] = useState<string | null>(null);

  const currentApplicant = applicants[activeApplicantIdx] || applicants[0];

  const triggerPersonSwitch = (newIdx: number) => {
    setSwitchingLabel(lang === 'th' ? `ผู้สมัครคนที่ ${newIdx + 1}` : `Applicant #${newIdx + 1}`);
    setIsSwitchingPerson(true);
    setActiveApplicantIdx(newIdx);
    setTimeout(() => {
      setIsSwitchingPerson(false);
    }, 200);
  };

  const updateCurrentApplicant = (field: keyof ApplicantFormData, value: any) => {
    setApplicants(prev => {
      const isFirstApplicant = activeApplicantIdx === 0;
      return prev.map((app, idx) => {
        if (idx === activeApplicantIdx) {
          let sanitized = value;
          if (field === 'nameTh') {
            sanitized = value.replace(/[^\u0E00-\u0E7F\s\.\-]/g, '');
          } else if (field === 'nameEn') {
            sanitized = value.replace(/[^a-zA-Z\s\.\-']/g, '');
          } else if (field === 'mobile') {
            sanitized = value.replace(/\D/g, '').slice(0, 10);
          }
          return { ...app, [field]: sanitized };
        }
        // In group mode, when applicant 0 changes workplace, auto-fill for any other applicants whose workplace is empty
        if (regMode === 'group' && isFirstApplicant && field === 'workplace' && (!app.workplace || app.workplace === prev[0]?.workplace)) {
          return { ...app, workplace: value };
        }
        return app;
      });
    });
  };

  const handleAddApplicant = () => {
    const newId = Date.now().toString();
    const newIdx = applicants.length;
    setApplicants(prev => [...prev, createInitialApplicant(newId)]);
    triggerPersonSwitch(newIdx);
  };

  const handleRemoveApplicant = (idxToRemove: number) => {
    if (applicants.length <= 1) return;
    setApplicants(prev => prev.filter((_, idx) => idx !== idxToRemove));
    if (activeApplicantIdx >= idxToRemove) {
      const nextIdx = Math.max(0, activeApplicantIdx - 1);
      triggerPersonSwitch(nextIdx);
    }
  };

  const handleCopyWorkplaceToAll = () => {
    const wp = currentApplicant?.workplace?.trim() || applicants[0]?.workplace?.trim() || '';
    if (!wp) {
      alert(lang === 'th' ? 'กรุณาระบุสถานที่ทำงานก่อนคัดลอก' : 'Please enter workplace first');
      return;
    }
    setApplicants(prev => prev.map(app => ({ ...app, workplace: wp })));
    setWorkplaceCopiedNotice(wp);
    setTimeout(() => {
      setWorkplaceCopiedNotice(null);
    }, 4000);
  };

  const handleEducationChange = (eduId: string, field: keyof EducationRow, value: string) => {
    let sanitizedValue = value;
    if (field === 'year') {
      sanitizedValue = value.replace(/\D/g, '').slice(0, 4);
    }
    setApplicants(prev => prev.map((app, idx) => {
      if (idx !== activeApplicantIdx) return app;
      return {
        ...app,
        educations: app.educations.map(edu => edu.id === eduId ? { ...edu, [field]: sanitizedValue } : edu),
      };
    }));
  };

  const addEducationRow = () => {
    const newEduId = Date.now().toString();
    setApplicants(prev => prev.map((app, idx) => {
      if (idx !== activeApplicantIdx) return app;
      return {
        ...app,
        educations: [...app.educations, { id: newEduId, degree: '', institution: '', year: '' }],
      };
    }));
  };

  const removeEducationRow = (eduId: string) => {
    setApplicants(prev => prev.map((app, idx) => {
      if (idx !== activeApplicantIdx) return app;
      if (app.educations.length <= 1) return app;
      return {
        ...app,
        educations: app.educations.filter(edu => edu.id !== eduId),
      };
    }));
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      alert(lang === 'th' ? 'ขนาดรูปถ่ายเกิน 5MB กรุณาเลือกไฟล์ใหม่' : 'Photo size exceeds 5MB');
      e.target.value = '';
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    updateCurrentApplicant('photoPreview', objectUrl);
    updateCurrentApplicant('selectedPhotoFile', file);
    e.target.value = '';
  };

  const handleDegreeCertUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      alert(lang === 'th' ? 'ขนาดไฟล์เกิน 10MB กรุณาเลือกไฟล์ใหม่' : 'File size exceeds 10MB');
      e.target.value = '';
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    updateCurrentApplicant('degreeCertPreview', objectUrl);
    updateCurrentApplicant('selectedDegreeCertFile', file);
    e.target.value = '';
  };

  const handleWorkCertUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      alert(lang === 'th' ? 'ขนาดไฟล์เกิน 10MB กรุณาเลือกไฟล์ใหม่' : 'File size exceeds 10MB');
      e.target.value = '';
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    updateCurrentApplicant('workCertPreview', objectUrl);
    updateCurrentApplicant('selectedWorkCertFile', file);
    e.target.value = '';
  };

  /** กล่องแนบหลักฐานตามตำแหน่ง (การเป็นแพทย์ / ตำแหน่ง Fellow) */
  const renderProofUpload = ({ title, hint, preview, file, onPick, onRemove }: {
    title: string;
    hint: string;
    preview: string | null;
    file: File | null;
    onPick: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onRemove: () => void;
  }) => {
    const isPdf = isPdfFile(file, preview);
    return (
      <div className="p-3.5 sm:p-4 rounded-2xl border border-indigo-200 bg-indigo-50/50 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <FileCheck className="w-4 h-4 text-brand-600 shrink-0" />
            <span className="text-xs sm:text-sm font-bold text-slate-800">
              {title}
            </span>
            <span className="text-red-500 font-black shrink-0">*</span>
          </div>
          <span className="text-[10px] sm:text-[11px] font-bold text-red-700 bg-red-100 border border-red-200 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
            {lang === 'th' ? 'บังคับแนบเอกสาร' : 'Required'}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 bg-white p-3 rounded-xl border border-slate-200/80">
          {preview ? (
            isPdf ? (
              <div className="relative w-14 h-14 rounded-xl border border-rose-200 bg-rose-50 flex flex-col items-center justify-center text-rose-600 shrink-0 shadow-2xs">
                <FileText className="w-6 h-6 text-rose-500" />
                <span className="text-[9px] font-black uppercase tracking-wider text-rose-700 mt-0.5">PDF</span>
              </div>
            ) : (
              <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-300 bg-slate-50 shrink-0 shadow-2xs">
                <img
                  src={preview}
                  alt={title}
                  className="w-full h-full object-cover"
                />
              </div>
            )
          ) : (
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/50 flex items-center justify-center text-indigo-500 shrink-0">
              <FileCheck className="w-6 h-6" />
            </div>
          )}

          <div className="flex-1 space-y-1 min-w-0">
            {preview ? (
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>
                    {lang === 'th' ? `แนบ${title}แล้ว` : `${title} attached`}
                  </span>
                </div>
                {file?.name && (
                  <p className="text-[11px] text-slate-500 font-mono truncate max-w-xs sm:max-w-md">
                    {file.name}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-600 leading-relaxed font-medium">
                {hint}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {preview && (
                <a
                  href={preview}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-brand-600 text-xs font-bold border border-blue-200 shadow-2xs transition active:scale-95 min-h-[34px]"
                  title="เปิดดูไฟล์ในแท็บใหม่"
                >
                  <Eye className="w-3.5 h-3.5 text-brand-600" />
                  <span>{isPdf ? (lang === 'th' ? 'เปิดดู PDF' : 'View PDF') : (lang === 'th' ? 'ดูรูปภาพ' : 'View Photo')}</span>
                </a>
              )}

              <label className="relative cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-bold border border-indigo-200 shadow-2xs transition active:scale-95 min-h-[34px]">
                <Upload className="w-3.5 h-3.5 text-brand-600" />
                <span>{preview ? (lang === 'th' ? 'เปลี่ยนไฟล์' : 'Change') : (lang === 'th' ? 'อัปโหลดหลักฐาน' : 'Upload')}</span>
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  onChange={onPick}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
              </label>

              {preview && (
                <button
                  type="button"
                  onClick={onRemove}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:bg-red-50 px-2.5 py-1.5 rounded-xl border border-red-200 transition cursor-pointer min-h-[34px]"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{lang === 'th' ? 'ลบเอกสาร' : 'Remove'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  /** หลักฐานตามตำแหน่ง: medical = การเป็นแพทย์ (1 RM / 2 Fellow RM), fellow = ตำแหน่ง Fellow (2 Fellow RM) */
  const handleProofUpload = (kind: 'medical' | 'fellow') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      alert(lang === 'th' ? 'ขนาดไฟล์เกิน 10MB กรุณาเลือกไฟล์ใหม่' : 'File size exceeds 10MB');
      e.target.value = '';
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    if (kind === 'medical') {
      updateCurrentApplicant('medicalProofPreview', objectUrl);
      updateCurrentApplicant('selectedMedicalProofFile', file);
    } else {
      updateCurrentApplicant('fellowProofPreview', objectUrl);
      updateCurrentApplicant('selectedFellowProofFile', file);
    }
    e.target.value = '';
  };

  const handleClearForm = () => {
    clearMembershipSignupDraft();
    setApplicantIssues({});
    setIssueReportOpen(false);
    setApplicants([createInitialApplicant('1')]);
    setActiveApplicantIdx(0);
    setConsentChecked(false);
    setReceiptRequest(EMPTY_RECEIPT_REQUEST);
    setSubmitError(null);
    setRegMode('individual');

    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('user_data');
        localStorage.removeItem('auth_token');
        localStorage.removeItem('membership_registration');
        localStorage.removeItem('tsrm_user');
        localStorage.removeItem('thaisrm_user');
        document.cookie = 'tsrm_user=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 UTC;';
        document.cookie = 'tsrm_token=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 UTC;';
        document.cookie = 'thaisrm_user=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 UTC;';
        document.cookie = 'thaisrm_token=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 UTC;';
        if (window.location.search) {
          window.history.replaceState({}, '', window.location.pathname);
        }
      } catch (e) {
        console.error('Failed to clean storage in clearForm:', e);
      }
    }

    if (onClearForm) {
      onClearForm();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    // แบบกลุ่มต้องยืนยันตัวตนบริษัทก่อน (เช่น เซสชันหมดอายุระหว่างย้อนกลับมาแก้ไข)
    if (regMode === 'group' && !sponsorSession) {
      setSponsorAuthModalOpen(true);
      return;
    }

    const applicantsToSubmit = regMode === 'individual' ? [applicants[0]] : applicants;

    const THAI_NAME_REGEX = /[\u0E00-\u0E7F]/;
    const ENG_NAME_REGEX = /[a-zA-Z]/;
    const THAI_MOBILE_REGEX = /^(0[2-9][0-9]{7,8}|\+66[2-9][0-9]{7,8})$/;
    const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

    // ── 1. Strict Validation for each applicant (คืนข้อความปัญหาแรกของผู้สมัครแต่ละท่าน) ──
    const validateApplicant = (app: ApplicantFormData): string | null => {
      // รายงานผลแสดงชื่อผู้สมัครอยู่แล้ว ไม่ต้องต่อท้ายลำดับในข้อความ
      const personLabel = '';

      // 1.1 Thai Name
      const cleanNameTh = (app.nameTh || '').trim();
      if (!cleanNameTh) {
        return (lang === 'th' ? `กรุณากรอกชื่อ-นามสกุล (ภาษาไทย) ${personLabel}` : `Please enter full name in Thai ${personLabel}`).trim();
      }
      if (!THAI_NAME_REGEX.test(cleanNameTh) || cleanNameTh.length < 2) {
        return (lang === 'th' ? `ชื่อ-นามสกุลภาษาไทยต้องประกอบด้วยตัวอักษรภาษาไทย ${personLabel}` : `Thai full name must contain Thai characters ${personLabel}`).trim();
      }

      // 1.2 English Name
      const cleanNameEn = (app.nameEn || '').trim();
      if (!cleanNameEn) {
        return (lang === 'th' ? `กรุณากรอกชื่อ-นามสกุล (ภาษาอังกฤษ) ${personLabel}` : `Please enter full name in English ${personLabel}`).trim();
      }
      if (!ENG_NAME_REGEX.test(cleanNameEn) || cleanNameEn.length < 2) {
        return (lang === 'th' ? `ชื่อ-นามสกุลภาษาอังกฤษต้องประกอบด้วยตัวอักษรภาษาอังกฤษ ${personLabel}` : `English full name must contain English letters ${personLabel}`).trim();
      }

      // 1.4 Mobile Phone
      const cleanMobile = (app.mobile || '').replace(/[\s\-]/g, '');
      if (!cleanMobile || !THAI_MOBILE_REGEX.test(cleanMobile)) {
        return (lang === 'th' ? `กรุณากรอกเบอร์โทรศัพท์มือถือที่ถูกต้อง (เช่น 0812345678) ${personLabel}` : `Please enter a valid mobile number (e.g., 0812345678) ${personLabel}`).trim();
      }

      // 1.5 Email
      const cleanEmail = (app.email || '').trim().toLowerCase();
      if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
        return (lang === 'th' ? `กรุณากรอกอีเมลให้ถูกต้องตามรูปแบบ (เช่น name@example.com) ${personLabel}` : `Please enter a valid email address ${personLabel}`).trim();
      }

      // 1.5.1 ห้ามใช้อีเมลองค์กร อนุญาตเฉพาะอีเมลส่วนตัว
      if (!isPersonalEmail(cleanEmail)) {
        return (`${personalEmailRequiredMessage(lang === 'th' ? 'th' : 'en')} ${personLabel}`).trim();
      }

      // 1.5.2 Check if email matches sponsor company / coordinator email
      if (sponsorSession?.contactEmail && cleanEmail === sponsorSession.contactEmail.trim().toLowerCase()) {
        return (lang === 'th'
            ? 'ไม่สามารถใช้อีเมลเดียวกับบริษัท/ผู้ประสานงานได้ กรุณาระบุอีเมลส่วนบุคคลของผู้สมัคร'
            : "Applicants cannot use the company contact email. Please provide the applicant's own email.");
      }

      // 1.6 Workplace
      if (!app.workplace || !app.workplace.trim()) {
        return (lang === 'th' ? `กรุณากรอกสถานที่ทำงาน/หน่วยงาน ${personLabel}` : `Please enter workplace ${personLabel}`).trim();
      }

      // 1.7 Position
      if (!app.position || !app.position.trim()) {
        return (lang === 'th' ? `กรุณาเลือกตำแหน่งการทำงาน ${personLabel}` : `Please select work position ${personLabel}`).trim();
      }
      if ((app.position === '0 อื่นๆ' || app.position === '0 Other') && (!app.positionOther || !app.positionOther.trim())) {
        return (lang === 'th' ? `กรุณาระบุรายละเอียดตำแหน่งงานเพิ่มเติม ${personLabel}` : `Please specify position details ${personLabel}`).trim();
      }

      // 1.7.1 Scientist License No. (Mandatory for Position 1 and 2) — กฎเดียวกับพอร์ทัลสมาชิก
      if (requiresScientistLicense(app.position) && (!app.scientistNo || !app.scientistNo.trim())) {
        return (lang === 'th'
            ? `กรุณากรอก${MEDICAL_LICENSE_LABEL.th} เนื่องจากเลือกตำแหน่ง ${app.position} ${personLabel}`
            : `Please enter the medical license number for position ${app.position} ${personLabel}`).trim();
      }

      // 1.7.2 Work Certificate Document (Mandatory)
      if (!app.selectedWorkCertFile && !app.workCertPreview) {
        return (lang === 'th'
            ? `กรุณาแนบรูปหลักฐานใบรับรองการทำงาน ${personLabel}`
            : `Please upload work certificate document ${personLabel}`).trim();
      }

      // 1.7.3 หลักฐานรับรองการเป็นแพทย์ (บังคับตำแหน่ง 1 RM / 2 Fellow RM)
      if (requiresMedicalProof(app.position) && !app.selectedMedicalProofFile && !app.medicalProofPreview) {
        return (lang === 'th'
            ? `กรุณาแนบ${MEDICAL_PROOF_LABEL.th} ${personLabel}`
            : `Please upload ${MEDICAL_PROOF_LABEL.en.toLowerCase()} ${personLabel}`).trim();
      }

      // 1.7.4 Fellow Proof Document (Mandatory for Position 2 Fellow RM)
      if (requiresFellowProof(app.position) && !app.selectedFellowProofFile && !app.fellowProofPreview) {
        return (lang === 'th'
            ? `กรุณาแนบหลักฐานตำแหน่ง Fellow ${personLabel}`
            : `Please upload fellow position proof ${personLabel}`).trim();
      }

      // 1.7.4 ทุกช่องต้องมีข้อมูล เลขทะเบียนนักวิทย์บังคับเฉพาะตำแหน่ง 1 และ 2 (กฎเดียวกับพอร์ทัลสมาชิกและ API)
      const formLang = lang === 'th' ? 'th' : 'en';
      const missing = missingMemberProfileFields(
        {
          fullNameTh: app.nameTh,
          fullNameEn: app.nameEn,
          mobile: app.mobile,
          email: app.email,
          workplace: app.workplace,
          work_start_date: app.startDate,
          position: app.position,
          job_category_other: app.positionOther,
          scientist_license_no: app.scientistNo,
          photo_url: app.selectedPhotoFile || app.photoPreview ? 'selected' : '',
          work_cert_doc: app.selectedWorkCertFile || app.workCertPreview ? 'selected' : '',
          degree_cert_doc: app.selectedDegreeCertFile || app.degreeCertPreview ? 'selected' : '',
          medical_proof_doc: app.selectedMedicalProofFile || app.medicalProofPreview ? 'selected' : '',
          fellow_proof_doc: app.selectedFellowProofFile || app.fellowProofPreview ? 'selected' : '',
          educations: app.educations.map((edu) => ({ degree: edu.degree, institution: edu.institution, graduation_year: edu.year })),
        },
        formLang
      );
      if (missing.length > 0) {
        return missingFieldsMessage(missing, formLang);
      }

      // 1.8 Educations Validation
      if (app.educations && Array.isArray(app.educations)) {
        for (let eduIdx = 0; eduIdx < app.educations.length; eduIdx++) {
          const edu = app.educations[eduIdx];
          if (edu.year && edu.year.trim()) {
            const yearNum = Number(edu.year.trim());
            if (isNaN(yearNum) || !/^\d{4}$/.test(edu.year.trim()) || (yearNum < 1900 || (yearNum > 2100 && yearNum < 2450) || yearNum > 2650)) {
              return (lang === 'th' ? `ปีที่จบการศึกษาในประวัติการศึกษาแถวที่ ${eduIdx + 1} ไม่ถูกต้อง (ระบุเป็น พ.ศ. หรือ ค.ศ. 4 หลัก) ${personLabel}` : `Graduation year in education row #${eduIdx + 1} is invalid ${personLabel}`).trim();
            }
          }
        }
      }
      return null;
    };

    const issues: Record<number, string> = {};
    applicantsToSubmit.forEach((app, i) => {
      const err = validateApplicant(app);
      if (err) issues[i] = err;
    });

    // 1.9 อีเมลซ้ำกันเองในรายการผู้สมัครกลุ่ม
    if (regMode === 'group' && applicantsToSubmit.length > 1) {
      const firstByEmail = new Map<string, number>();
      applicantsToSubmit.forEach((app, i) => {
        const email = app.email?.trim()?.toLowerCase();
        if (!email) return;
        const first = firstByEmail.get(email);
        if (first === undefined) {
          firstByEmail.set(email, i);
        } else if (!issues[i]) {
          issues[i] = lang === 'th'
            ? `อีเมล ${email} ซ้ำกับผู้สมัครคนที่ ${first + 1}`
            : `Email ${email} duplicates applicant #${first + 1}`;
        }
      });
    }

    // รายบุคคล: แสดงข้อความเดียวเหมือนเดิม
    if (regMode === 'individual' && issues[0]) {
      setSubmitError(issues[0]);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    // ── 2. ตรวจกับฐานข้อมูล (อีเมลบริษัท, คำขอค้าง, บัญชีสมาชิกเดิม) รายคน ──
    try {
      const dupCheckRes = await fetch('/api/members/check-duplicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicants: applicantsToSubmit.map(a => ({
            email: a.email.trim().toLowerCase() || null,
            fullNameTh: a.nameTh.trim() || null,
            fullNameEn: a.nameEn.trim() || null,
          })),
        }),
      });
      if (dupCheckRes.ok) {
        const dupData = await dupCheckRes.json();
        for (const r of (dupData.results || []) as Array<{ index: number; message: string | null }>) {
          if (r.message && !issues[r.index]) issues[r.index] = r.message;
        }
      }
    } catch (dupErr) {
      console.warn('Pre-duplicate check warning:', dupErr);
    }

    if (Object.keys(issues).length > 0) {
      setSubmitting(false);
      if (regMode === 'individual') {
        setSubmitError(issues[0]);
      } else {
        reportApplicantIssues(issues);
      }
      return;
    }

    const receiptError = receiptRequestError(receiptRequest, lang, { isGroup: regMode === 'group' });
    if (receiptError) {
      setSubmitting(false);
      setSubmitError(receiptError);
      return;
    }

    // Validate Consent (Required)
    if (!consentChecked) {
      setSubmitting(false);
      setSubmitError(lang === 'th' ? 'กรุณายอมรับข้อกำหนดและข้อบังคับสมาคมฯ ก่อนดำเนินการต่อ' : 'Please agree to the association terms and regulations');
      return;
    }

    setApplicantIssues({});

    try {
      // ── 2. Upload files for each applicant ───────────────────────────────────────
      const processedApplicants: CreateMemberInput[] = [];

      for (let i = 0; i < applicantsToSubmit.length; i++) {
        const app = applicantsToSubmit[i];

        // Photo Upload
        let finalPhotoUrl: string | null = app.photoPreview && !app.photoPreview.startsWith('blob:') ? app.photoPreview : null;
        if (app.selectedPhotoFile) {
          try {
            const uploadRes = await uploadImageToStorage(app.selectedPhotoFile, 'avatars');
            if (uploadRes?.url) finalPhotoUrl = uploadRes.url;
          } catch (uploadErr) {
            console.warn('Photo upload failed for applicant', i, uploadErr);
          }
        }

        // Degree Cert Upload
        let finalDegreeCertUrl: string | null = app.degreeCertPreview && !app.degreeCertPreview.startsWith('blob:') ? app.degreeCertPreview : null;
        if (app.selectedDegreeCertFile) {
          try {
            const uploadRes = await uploadImageToStorage(app.selectedDegreeCertFile, 'documents');
            if (uploadRes?.url) finalDegreeCertUrl = uploadRes.url;
          } catch (uploadErr) {
            console.warn('Degree cert upload failed for applicant', i, uploadErr);
          }
        }

        // Work Cert Upload
        let finalWorkCertUrl: string | null = app.workCertPreview && !app.workCertPreview.startsWith('blob:') ? app.workCertPreview : null;
        if (app.selectedWorkCertFile) {
          try {
            const uploadRes = await uploadImageToStorage(app.selectedWorkCertFile, 'documents');
            if (uploadRes?.url) finalWorkCertUrl = uploadRes.url;
          } catch (uploadErr) {
            console.warn('Work cert upload failed for applicant', i, uploadErr);
          }
        }

        // หลักฐานรับรองการเป็นแพทย์ (เฉพาะตำแหน่ง 1 RM / 2 Fellow RM)
        const needsMedicalProof = requiresMedicalProof(app.position);
        let finalMedicalProofUrl: string | null = null;
        if (needsMedicalProof) {
          finalMedicalProofUrl = app.medicalProofPreview && !app.medicalProofPreview.startsWith('blob:') ? app.medicalProofPreview : null;
          if (app.selectedMedicalProofFile) {
            try {
              const uploadRes = await uploadImageToStorage(app.selectedMedicalProofFile, 'documents');
              if (uploadRes?.url) finalMedicalProofUrl = uploadRes.url;
            } catch (uploadErr) {
              console.warn('Medical proof upload failed for applicant', i, uploadErr);
            }
          }
        }

        // Fellow Proof Upload (เฉพาะตำแหน่ง 2 Fellow RM)
        const needsFellowProof = requiresFellowProof(app.position);
        let finalFellowProofUrl: string | null = null;
        if (needsFellowProof) {
          finalFellowProofUrl = app.fellowProofPreview && !app.fellowProofPreview.startsWith('blob:') ? app.fellowProofPreview : null;
          if (app.selectedFellowProofFile) {
            try {
              const uploadRes = await uploadImageToStorage(app.selectedFellowProofFile, 'documents');
              if (uploadRes?.url) finalFellowProofUrl = uploadRes.url;
            } catch (uploadErr) {
              console.warn('Fellow proof upload failed for applicant', i, uploadErr);
            }
          }
        }

        // เอกสารทุกชนิดบังคับแนบ อัปโหลดไม่สำเร็จต้องแจ้งให้ลองใหม่ ไม่ส่งใบสมัครที่ไม่มีเอกสาร
        if (!finalPhotoUrl || !finalDegreeCertUrl || !finalWorkCertUrl || (needsMedicalProof && !finalMedicalProofUrl) || (needsFellowProof && !finalFellowProofUrl)) {
          const name = app.nameTh || app.nameEn || String(i + 1);
          throw new Error(
            lang === 'th'
              ? `อัปโหลดรูปถ่ายหรือเอกสาร${applicantsToSubmit.length > 1 ? `ของผู้สมัคร ${name} ` : ''}ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง`
              : `Photo or document upload failed${applicantsToSubmit.length > 1 ? ` for ${name}` : ''}. Please try again.`
          );
        }

        const memberPayload: CreateMemberInput = {
          full_name_th: app.nameTh.trim(),
          full_name_en: app.nameEn.trim() || null,
          mobile: app.mobile.trim() || null,
          email: app.email.trim() || null,
          line_id: null,
          workplace: app.workplace.trim() || null,
          start_date: app.startDate || null,
          position: (app.position === '0 อื่นๆ' || app.position === '0 Other')
            ? (app.positionOther.trim() || 'อื่นๆ')
            : app.position,
          job_category: app.position,
          member_type_other: (app.position === '0 อื่นๆ' || app.position === '0 Other')
            ? (app.positionOther.trim() || null)
            : null,
          scientist_reg_no: app.scientistNo.trim() || null,
          referees: app.referees.trim() || null,
          photo_path: finalPhotoUrl,
          degree_cert_doc: finalDegreeCertUrl,
          work_cert_doc: finalWorkCertUrl,
          medical_proof_doc: finalMedicalProofUrl,
          fellow_proof_doc: finalFellowProofUrl,
          membership_type: 'Regular',
          membership_status: 'Active',
          educations: app.educations
            .filter(edu => edu.degree.trim() !== '' || edu.institution.trim() !== '')
            .map((edu, idx) => ({
              degree: edu.degree.trim(),
              institution: edu.institution.trim(),
              graduation_year: edu.year.trim() ? parseInt(edu.year.trim(), 10) : null,
              display_order: idx + 1,
            })),
        };

        processedApplicants.push(memberPayload);
      }

      // เก็บร่างไว้ในแท็บนี้ ถ้าหน้าชำระเงินส่งไม่ผ่าน กดย้อนกลับแล้วข้อมูลที่กรอกไว้ยังอยู่ (ใช้ไฟล์ที่อัปโหลดแล้ว)
      if (typeof window !== 'undefined' && !isAdminMode) {
        saveMembershipSignupDraft({
          regMode,
          applicants: applicantsToSubmit.map((app, i) => ({
            ...app,
            photoPreview: processedApplicants[i]?.photo_path || null,
            selectedPhotoFile: null,
            degreeCertPreview: processedApplicants[i]?.degree_cert_doc || null,
            selectedDegreeCertFile: null,
            workCertPreview: processedApplicants[i]?.work_cert_doc || null,
            selectedWorkCertFile: null,
            medicalProofPreview: processedApplicants[i]?.medical_proof_doc || null,
            selectedMedicalProofFile: null,
            fellowProofPreview: processedApplicants[i]?.fellow_proof_doc || null,
            selectedFellowProofFile: null,
          })),
          sponsorSession: regMode === 'group' ? sponsorSession : null,
          receiptRequest: sanitizeReceiptRequest(receiptRequest),
          savedAt: new Date().toISOString(),
          issue: null,
        });
        if (regMode === 'group' && sponsorSession) markSponsorActivity();
      }

      if (regMode === 'individual' && processedApplicants.length === 1) {
        const singlePayload = { ...processedApplicants[0], receiptRequest: sanitizeReceiptRequest(receiptRequest) };
        if (typeof window !== 'undefined' && !isAdminMode) {
          localStorage.setItem('membership_registration', JSON.stringify(singlePayload));
        }
        if (onSubmitSignup) {
          await onSubmitSignup(singlePayload);
        }
      } else {
        // Group Membership Application
        const groupPayload = {
          isGroup: true,
          companyName: sponsorSession?.sponsorName || processedApplicants[0]?.workplace || 'Corporate Membership',
          sponsorId: sponsorSession?.sponsorId || undefined,
          sponsorSession: sponsorSession || undefined,
          groupContact: sponsorSession ? {
            sponsorId: sponsorSession.sponsorId,
            coordinatorName: sponsorSession.contactName || sponsorSession.sponsorName,
            coordinatorEmail: sponsorSession.contactEmail,
          } : undefined,
          applicants: processedApplicants,
          receiptRequest: sanitizeReceiptRequest(receiptRequest),
          totalAmount: membershipFee * processedApplicants.length,
          submittedAt: new Date().toISOString(),
        };

        if (typeof window !== 'undefined' && !isAdminMode) {
          localStorage.setItem('membership_registration', JSON.stringify(groupPayload));
        }
        if (onSubmitSignup) {
          await onSubmitSignup(groupPayload);
        }
      }
    } catch (err: any) {
      console.error('Signup error:', err);
      setSubmitError(err.message || (lang === 'th' ? 'เกิดข้อผิดพลาดในการลงทะเบียน' : 'Application submission failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={isEmbedded ? "w-full animate-fade-in space-y-3" : "flex-1 flex flex-col justify-between animate-fade-in min-h-[640px] pb-8 pt-2 max-w-5xl xl:max-w-6xl mx-auto w-full"}>
      <div className={isEmbedded ? "px-0 py-1 flex-1 flex flex-col space-y-3 sm:space-y-4" : "px-3 xs:px-4 sm:px-8 lg:px-12 py-2 sm:py-4 flex-1 flex flex-col space-y-3 sm:space-y-4"}>

        {/* Mode Selector: Individual vs Group */}
        <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-2 sm:p-2.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
          <div className="grid grid-cols-1 xs:grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
            {!isAdminMode && (
            <button
              type="button"
              onClick={() => {
                setRegMode('individual');
                triggerPersonSwitch(0);
              }}
              className={`flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer min-h-[42px] ${
                regMode === 'individual'
                  ? 'bg-brand-600 text-white shadow-sm ring-1 ring-blue-900'
                  : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <User className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap">{lang === 'th' ? 'สมัครสมาชิกรายบุคคล' : 'Individual'}</span>
            </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (!sponsorSession) {
                  setSponsorAuthModalOpen(true);
                } else {
                  setRegMode('group');
                }
              }}
              className={`flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer min-h-[42px] ${
                regMode === 'group'
                  ? 'bg-brand-600 text-white shadow-sm ring-1 ring-blue-900'
                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
              }`}
            >
              <Building2 className={`w-4 h-4 shrink-0 ${regMode === 'group' ? 'text-white' : 'text-blue-600'}`} />
              <span className="truncate">
                {sponsorSession
                  ? `${sponsorSession.sponsorName} (${sponsorSession.tier})`
                  : lang === 'th'
                  ? 'สมัครแบบกลุ่มสำหรับบริษัท'
                  : 'Corporate Sponsor'}
              </span>
            </button>
          </div>

          {regMode === 'group' && (
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end pt-1 sm:pt-0">
              {workplaceCopiedNotice && (
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded-lg animate-fade-in flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  {lang === 'th' ? `คัดลอก "${workplaceCopiedNotice}" ให้ทุกคนแล้ว` : `Copied to all applicants`}
                </span>
              )}
              <button
                type="button"
                onClick={handleCopyWorkplaceToAll}
                className="text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-3 py-1.5 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 w-full sm:w-auto min-h-[38px]"
                title="คัดลอกสถานที่ทำงานไปยังทุกคน"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{lang === 'th' ? 'คัดลอกที่ทำงานให้ทุกคน' : 'Copy Workplace to All'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Corporate Sponsor Active Banner */}
        {regMode === 'group' && sponsorSession && (
          <div className="bg-brand-50 border border-blue-200 rounded-xl p-3 flex items-center justify-between gap-3 animate-fade-in">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-xs">
                🏢
              </div>
              <div>
                <p className="text-xs font-bold text-slate-800">
                  {isAdminMode ? 'แอดมินทำรายการในนาม:' : lang === 'th' ? 'สมัครสมาชิกในนาม:' : 'Registering as:'}{' '}
                  <span className="text-brand-600">{sponsorSession.sponsorName}</span>
                  <span className="ml-1 text-[11px] font-normal text-slate-500">({sponsorSession.tier} Sponsor)</span>
                </p>
                <p className="text-[11px] text-slate-500">
                  {lang === 'th' ? 'ผู้ประสานงาน:' : 'Contact:'} {sponsorSession.contactEmail}
                </p>
              </div>
            </div>
            {!isAdminMode && (
              <button
                type="button"
                onClick={handleSponsorLogout}
                className="text-xs font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-1 rounded-lg transition cursor-pointer shadow-2xs shrink-0"
              >
                {lang === 'th' ? 'ออกจากระบบบริษัท' : 'Exit Sponsor Mode'}
              </button>
            )}
          </div>
        )}

        {/* Multi-Applicant Pagination Header Tabs (When in Group Mode) */}
        {regMode === 'group' && (
          <div className="space-y-2 pt-1 border-b border-slate-200/80 pb-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-brand-600" />
                <span>{lang === 'th' ? 'รายชื่อผู้สมัครสมาชิก (คลิกเพื่อสลับฟอร์ม):' : 'Applicant Roster (Click to switch):'}</span>
              </span>

              {applicants.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleRemoveApplicant(activeApplicantIdx)}
                  className="text-xs font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer shadow-2xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{lang === 'th' ? `ลบผู้สมัครคนที่ ${activeApplicantIdx + 1}` : `Remove #${activeApplicantIdx + 1}`}</span>
                </button>
              )}
            </div>

            {/* Pagination Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 scrollbar-thin">
              {applicants.map((app, idx) => {
                const isActive = idx === activeApplicantIdx;
                const hasIssue = Boolean(liveIssueOf(app));
                const isComplete = Boolean(app.nameTh.trim());
                const displayName = app.nameTh.trim() ? (app.nameTh.length > 12 ? app.nameTh.slice(0, 12) + '...' : app.nameTh) : `${lang === 'th' ? 'ผู้สมัครคนที่' : 'Applicant'} ${idx + 1}`;

                return (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => triggerPersonSwitch(idx)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 border ${isActive
                      ? `bg-brand-500 text-white shadow-md ring-2 scale-105 ${hasIssue ? 'border-rose-500 ring-rose-400/60' : 'border-blue-900 ring-blue-400/40'}`
                      : hasIssue
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-300'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                      }`}
                  >
                    <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-black ${isActive ? 'bg-white text-brand-600' : 'bg-slate-300 text-slate-700'}`}>
                      {idx + 1}
                    </span>
                    <span className="truncate">{displayName}</span>
                    {hasIssue ? (
                      <AlertCircle className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-rose-300' : 'text-rose-600'}`} />
                    ) : isComplete && (
                      <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-blossom-300' : 'text-emerald-600'}`} />
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleAddApplicant}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 border-dashed transition cursor-pointer shrink-0 active:scale-95 shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'th' ? 'เพิ่มผู้สมัคร' : 'Add Applicant'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Single Page Form Container with Person Switching Flash Overlay */}
        <div className="relative">
          {/* Fast Switch Pulse & Flash Overlay */}
          {isSwitchingPerson && (
            <div className="absolute inset-0 z-40 bg-white/75 backdrop-blur-[2px] rounded-3xl flex items-center justify-center animate-fade-in pointer-events-none transition-all">
              <div className="bg-brand-600 text-white px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs sm:text-sm font-black ring-4 ring-blue-300/50 scale-105 transition-transform animate-pulse">
                <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-blossom-300 animate-spin" />
                <span>{lang === 'th' ? `สลับข้อมูลไปยัง ${switchingLabel}...` : `Switching to ${switchingLabel}...`}</span>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} key={`signup-form-${currentApplicant.id}`} className="space-y-4 sm:space-y-5 animate-fade-in">

            {regMode === 'group' && (
              <div className="flex items-center justify-between bg-blue-50/70 border border-blue-100 rounded-2xl px-4 py-2.5 text-xs text-blue-900 font-bold shadow-2xs">
                <span className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-brand-600 animate-pulse" />
                  {lang === 'th' ? `ข้อมูลผู้สมัครคนที่ ${activeApplicantIdx + 1} จากทั้งหมด ${applicants.length} ท่าน` : `Applicant #${activeApplicantIdx + 1} of ${applicants.length}`}
                </span>
                <span className="text-[11px] text-blue-700 font-medium">({currentApplicant.nameTh || (lang === 'th' ? 'ยังไม่ได้ระบุชื่อ' : 'No name specified')})</span>
              </div>
            )}

            {regMode === 'group' && liveIssueOf(currentApplicant) && (
              <div className="flex items-start gap-2.5 bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 text-xs sm:text-sm text-rose-800 font-bold shadow-2xs">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div>{lang === 'th' ? `ผู้สมัครคนที่ ${activeApplicantIdx + 1} ยังไม่ผ่านการตรวจสอบ` : `Applicant #${activeApplicantIdx + 1} did not pass validation`}</div>
                  <div className="font-medium">{liveIssueOf(currentApplicant)}</div>
                </div>
              </div>
            )}

            {/* 1. ข้อมูลส่วนบุคคลและรูปถ่ายสมาชิก (Personal Info & Photo) */}
            <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 border border-slate-200/90 shadow-2xs space-y-4">
              <h3 className="font-extrabold text-brand-600 text-xs sm:text-sm flex items-center gap-2 border-b border-slate-100 pb-2.5">
                <User className="w-4 h-4 text-brand-600 shrink-0" />
                <span>{lang === 'th' ? 'ข้อมูลส่วนบุคคลและรูปถ่ายสมาชิก' : 'Personal Information & Profile Photo'}</span>
              </h3>

              {/* Profile Photo Upload Row */}
              <div className="bg-gradient-to-r from-blue-50/70 via-slate-50 to-white rounded-2xl p-3.5 sm:p-4 border border-blue-100 flex flex-col sm:flex-row items-center gap-3.5 sm:gap-5">
                <div className="relative group shrink-0">
                  <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border-2 border-dashed border-blue-300 bg-white flex flex-col items-center justify-center overflow-hidden shadow-2xs group-hover:border-brand-600 transition-all relative">
                    {currentApplicant.photoPreview ? (
                      <img
                        src={currentApplicant.photoPreview}
                        alt="Profile Preview"
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center p-2 text-center text-slate-400 group-hover:text-brand-600 transition-colors">
                        <User className="w-7 h-7 sm:w-8 sm:h-8 stroke-[1.5] mb-0.5" />
                        <span className="text-[9px] font-bold text-slate-500">{lang === 'th' ? 'รูปถ่าย' : 'Photo'}</span>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="absolute inset-0 opacity-0 cursor-pointer z-10"
                      title="เลือกรูปโปรไฟล์"
                    />
                  </div>

                  <div className="absolute -bottom-1 -right-1 w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-brand-600 text-white flex items-center justify-center shadow-md border-2 border-white pointer-events-none group-hover:scale-110 transition-transform">
                    <Camera className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  </div>
                </div>

                <div className="flex-1 text-center sm:text-left space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                    <h4 className="font-extrabold text-slate-800 text-xs sm:text-sm">
                      {lang === 'th' ? 'รูปถ่ายหน้าตรงติดบัตรสมาชิก' : 'Member ID Profile Photo'} <span className="text-red-500">*</span>
                    </h4>
                    <span className="text-[10px] font-bold text-blue-700 bg-blue-100/80 px-2 py-0.5 rounded-md">
                      {lang === 'th' ? 'รูปหน้าตรงสุภาพ' : 'Formal Photo'}
                    </span>
                  </div>
                  <p className="text-[10.5px] sm:text-xs text-slate-500 leading-tight">
                    {lang === 'th' ? 'อัปโหลดรูปถ่ายหน้าตรงสุภาพ (ไฟล์ JPG/PNG ขนาดไม่เกิน 5MB)' : 'Upload formal portrait photo (JPG/PNG, max 5MB)'}
                  </p>

                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                    <label className="relative cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold border border-slate-300 shadow-2xs hover:border-brand-600 transition active:scale-95">
                      <Upload className="w-3.5 h-3.5 text-brand-600" />
                      <span>{currentApplicant.photoPreview ? (lang === 'th' ? 'เปลี่ยนรูปถ่าย' : 'Change Photo') : (lang === 'th' ? 'เลือกรูปถ่าย' : 'Choose Photo')}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoUpload}
                        className="absolute inset-0 opacity-0 cursor-pointer"
                      />
                    </label>

                    {currentApplicant.photoPreview && (
                      <button
                        type="button"
                        onClick={() => {
                          updateCurrentApplicant('photoPreview', null);
                          updateCurrentApplicant('selectedPhotoFile', null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 border border-red-200 transition cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{lang === 'th' ? 'ลบรูป' : 'Remove'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Personal Information Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                {/* ชื่อ-นามสกุล (Thai) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t.signup.nameThLabel} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    name="nameTh"
                    autoComplete="name"
                    placeholder={t.signup.nameThPlaceholder}
                    value={currentApplicant.nameTh}
                    onChange={(e) => updateCurrentApplicant('nameTh', e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 transition outline-none font-medium"
                  />
                  <NamePrefixHint script="th" />
                </div>

                {/* Name (English) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t.signup.nameEnLabel} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    name="nameEn"
                    autoComplete="name"
                    placeholder={t.signup.nameEnPlaceholder}
                    value={currentApplicant.nameEn}
                    onChange={(e) => updateCurrentApplicant('nameEn', e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 transition outline-none font-medium"
                  />
                  <NamePrefixHint script="en" />
                </div>
              </div>

              {/* Mobile & Email */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  {/* ขนาดเดียวกับป้ายอีเมลข้าง ๆ ให้ช่องกรอกตรงแนวกัน */}
                  <label className="block text-[13px] sm:text-sm font-bold text-slate-700 mb-1 leading-tight">
                    {t.signup.mobileLabel} <span className="text-red-500">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none shrink-0" />
                    <input
                      type="tel"
                      name="mobile"
                      autoComplete="tel"
                      placeholder={t.signup.mobilePlaceholder}
                      value={currentApplicant.mobile}
                      onChange={(e) => updateCurrentApplicant('mobile', e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3.5 py-2.5 text-xs sm:text-sm text-slate-800 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 transition outline-none font-medium"
                    />
                  </div>
                </div>

                {/* Email */}
                <div>
                  <SmartEmailInput
                    value={currentApplicant.email}
                    onChange={(val) => updateCurrentApplicant('email', val)}
                    label={t.signup.emailLabel}
                    placeholder={t.signup.emailPlaceholder}
                    required
                    personalOnly
                    helperText={
                      lang === 'th'
                        ? 'กรุณาใช้อีเมลที่ใช้งานได้จริง และกล่องจดหมายยังไม่เต็ม'
                        : 'Use an active email whose inbox is not full.'
                    }
                  />
                  {sponsorSession?.contactEmail &&
                    currentApplicant.email.trim().toLowerCase() === sponsorSession.contactEmail.trim().toLowerCase() && (
                      <div className="mt-1.5 p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-1.5 animate-fade-in font-medium">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>
                          {lang === 'th'
                            ? 'ไม่อนุญาตให้ใช้อีเมลเดียวกับบริษัท/ผู้ประสานงานในการสมัครสมาชิก กรุณากรอกอีเมลส่วนบุคคลของผู้สมัครแต่ละท่าน'
                            : "Cannot use the company contact email. Please provide the applicant's personal email."}
                        </span>
                      </div>
                    )}
                </div>
              </div>
            </div>

            {/* 2. สถานที่ทำงาน ตำแหน่ง และหลักฐานการทำงาน (Workplace & Position) */}
            <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 border border-slate-200/90 shadow-2xs space-y-4">
              <h3 className="font-extrabold text-brand-600 text-xs sm:text-sm flex items-center gap-2 border-b border-slate-100 pb-2.5">
                <Building className="w-4 h-4 text-brand-600 shrink-0" />
                <span>{lang === 'th' ? 'ข้อมูลสถานที่ทำงาน ตำแหน่ง และหลักฐานการทำงาน' : 'Workplace, Position & Work Proof'}</span>
              </h3>

              {/* Workplace & Start Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      {t.signup.workplaceLabel} <span className="text-red-500">*</span>
                    </span>
                  </label>
                  <div className="relative flex items-center">
                    <Building className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none shrink-0" />
                    <input
                      type="text"
                      name="workplace"
                      autoComplete="organization"
                      placeholder={t.signup.workplacePlaceholder}
                      value={currentApplicant.workplace}
                      onChange={(e) => updateCurrentApplicant('workplace', e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3.5 py-2.5 text-xs sm:text-sm text-slate-800 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 transition outline-none font-medium"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t.signup.startDateLabel} <span className="text-red-500">*</span>
                  </label>
                  <ThaiDatePicker
                    value={currentApplicant.startDate}
                    onChange={(val) => updateCurrentApplicant('startDate', val)}
                    maxDate={new Date()}
                    outputFormat="iso"
                    placeholder={t.signup.startDateLabel || 'เลือกวันที่เริ่มปฏิบัติงาน'}
                    className="w-full"
                  />
                </div>
              </div>

              {/* Position Select */}
              <PositionSelect
                value={currentApplicant.position}
                onChange={(val) => updateCurrentApplicant('position', val)}
                otherValue={currentApplicant.positionOther}
                onOtherChange={(val) => updateCurrentApplicant('positionOther', val)}
                showIcon={false}
                showLabel={true}
                label={t.signup.positionTitle}
                otherLabel={t.signup.positionOtherLabel}
                otherPlaceholder={t.signup.positionOtherPlaceholder}
                selectClassName="px-3.5 py-2.5 sm:py-3 text-xs sm:text-sm font-semibold shadow-2xs"
                scientistNo={currentApplicant.scientistNo}
                onScientistNoChange={(val) => updateCurrentApplicant('scientistNo', val)}
                scientistNoHint={lang === 'th' ? MEDICAL_LICENSE_REQUIRED_MESSAGE : 'Required for RM and Fellow RM positions.'}
              />

              {/* Embedded Work Certificate Upload Box (Mandatory) */}
              {(() => {
                const isWorkCertPdf = isPdfFile(currentApplicant.selectedWorkCertFile, currentApplicant.workCertPreview);
                return (
                  <div className="p-3.5 sm:p-4 rounded-2xl border border-indigo-200 bg-indigo-50/50 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Building className="w-4 h-4 text-brand-600 shrink-0" />
                        <span className="text-xs sm:text-sm font-bold text-slate-800">
                          {lang === 'th' ? 'หลักฐานใบรับรองการทำงาน' : 'Work Certificate'}
                        </span>
                        <span className="text-red-500 font-black shrink-0">*</span>
                      </div>
                      <span className="text-[10px] sm:text-[11px] font-bold text-red-700 bg-red-100 border border-red-200 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
                        {lang === 'th' ? 'บังคับแนบเอกสาร' : 'Required'}
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 bg-white p-3 rounded-xl border border-slate-200/80">
                      {currentApplicant.workCertPreview ? (
                        isWorkCertPdf ? (
                          <div className="relative w-14 h-14 rounded-xl border border-rose-200 bg-rose-50 flex flex-col items-center justify-center text-rose-600 shrink-0 shadow-2xs">
                            <FileText className="w-6 h-6 text-rose-500" />
                            <span className="text-[9px] font-black uppercase tracking-wider text-rose-700 mt-0.5">PDF</span>
                          </div>
                        ) : (
                          <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-300 bg-slate-50 shrink-0 shadow-2xs">
                            <img
                              src={currentApplicant.workCertPreview}
                              alt="Work Cert"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )
                      ) : (
                        <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/50 flex items-center justify-center text-indigo-500 shrink-0">
                          <FileCheck className="w-6 h-6" />
                        </div>
                      )}

                      <div className="flex-1 space-y-1 min-w-0">
                        {currentApplicant.workCertPreview ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>
                                {isWorkCertPdf
                                  ? (lang === 'th' ? 'แนบเอกสาร PDF ใบรับรองการทำงานแล้ว' : 'PDF work certificate attached')
                                  : (lang === 'th' ? 'แนบรูปหลักฐานใบรับรองการทำงานเรียบร้อยแล้ว' : 'Work certificate attached')}
                              </span>
                            </div>
                            {currentApplicant.selectedWorkCertFile?.name && (
                              <p className="text-[11px] text-slate-500 font-mono truncate max-w-xs sm:max-w-md">
                                {currentApplicant.selectedWorkCertFile.name}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-600 leading-relaxed font-medium">
                            {lang === 'th' ? 'อัปโหลดใบรับรองการทำงาน (JPG, PNG หรือ PDF ไม่เกิน 10MB) *จำเป็นต้องแนบ' : 'Upload work certificate (JPG, PNG, PDF max 10MB) *Required'}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {currentApplicant.workCertPreview && (
                            <a
                              href={currentApplicant.workCertPreview}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-brand-600 text-xs font-bold border border-blue-200 shadow-2xs transition active:scale-95 min-h-[34px]"
                              title="เปิดดูไฟล์ในแท็บใหม่"
                            >
                              <Eye className="w-3.5 h-3.5 text-brand-600" />
                              <span>{isWorkCertPdf ? (lang === 'th' ? 'เปิดดู PDF' : 'View PDF') : (lang === 'th' ? 'ดูรูปภาพ' : 'View Photo')}</span>
                            </a>
                          )}

                          <label className="relative cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-bold border border-indigo-200 shadow-2xs transition active:scale-95 min-h-[34px]">
                            <Upload className="w-3.5 h-3.5 text-brand-600" />
                            <span>{currentApplicant.workCertPreview ? (lang === 'th' ? 'เปลี่ยนไฟล์' : 'Change') : (lang === 'th' ? 'อัปโหลดใบรับรองการทำงาน' : 'Upload Work Cert')}</span>
                            <input
                              type="file"
                              accept="image/*,application/pdf,.pdf"
                              onChange={handleWorkCertUpload}
                              className="absolute inset-0 opacity-0 cursor-pointer"
                            />
                          </label>

                          {currentApplicant.workCertPreview && (
                            <button
                              type="button"
                              onClick={() => {
                                updateCurrentApplicant('workCertPreview', null);
                                updateCurrentApplicant('selectedWorkCertFile', null);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:bg-red-50 px-2.5 py-1.5 rounded-xl border border-red-200 transition cursor-pointer min-h-[34px]"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>{lang === 'th' ? 'ลบเอกสาร' : 'Remove'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* หลักฐานรับรองการเป็นแพทย์: บังคับแนบเมื่อเลือกตำแหน่ง 1 RM / 2 Fellow RM */}
              {requiresMedicalProof(currentApplicant.position) &&
                renderProofUpload({
                  title: MEDICAL_PROOF_LABEL[lang === 'th' ? 'th' : 'en'],
                  hint: lang === 'th'
                    ? `${MEDICAL_PROOF_HINT.th} (JPG, PNG หรือ PDF ไม่เกิน 10MB) *จำเป็นต้องแนบ`
                    : `${MEDICAL_PROOF_HINT.en} (JPG, PNG, PDF max 10MB) *Required`,
                  preview: currentApplicant.medicalProofPreview,
                  file: currentApplicant.selectedMedicalProofFile,
                  onPick: handleProofUpload('medical'),
                  onRemove: () => {
                    updateCurrentApplicant('medicalProofPreview', null);
                    updateCurrentApplicant('selectedMedicalProofFile', null);
                  },
                })}

              {/* หลักฐานตำแหน่ง Fellow: บังคับแนบเมื่อเลือกตำแหน่ง 2 Fellow RM */}
              {requiresFellowProof(currentApplicant.position) &&
                renderProofUpload({
                  title: lang === 'th' ? 'หลักฐานตำแหน่ง Fellow' : 'Fellow Position Proof',
                  hint: lang === 'th'
                    ? 'อัปโหลดหลักฐานการเป็นแพทย์ประจำบ้านต่อยอด เช่น หนังสือรับรองจากสถาบัน (JPG, PNG หรือ PDF ไม่เกิน 10MB) *จำเป็นต้องแนบ'
                    : 'Upload proof of fellowship, e.g. a letter from your institution (JPG, PNG, PDF max 10MB) *Required',
                  preview: currentApplicant.fellowProofPreview,
                  file: currentApplicant.selectedFellowProofFile,
                  onPick: handleProofUpload('fellow'),
                  onRemove: () => {
                    updateCurrentApplicant('fellowProofPreview', null);
                    updateCurrentApplicant('selectedFellowProofFile', null);
                  },
                })}
            </div>

            {/* 3. ประวัติการศึกษาและหลักฐานปริญญาบัตร (Education Background & Degree Certificate) */}
            <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 border border-slate-200/90 shadow-2xs space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <h3 className="font-extrabold text-brand-600 text-xs sm:text-sm flex items-center gap-1.5 min-w-0">
                  <GraduationCap className="w-4 h-4 text-brand-600 shrink-0" />
                  <span className="leading-snug">{lang === 'th' ? 'ประวัติการศึกษาและหลักฐานปริญญาบัตร' : 'Education Background & Degree Certificate'} <span className="text-red-500">*</span></span>
                </h3>
                <button
                  type="button"
                  onClick={addEducationRow}
                  className="text-[11px] sm:text-xs font-bold text-brand-600 hover:bg-blue-50 px-2.5 py-1.5 rounded-xl transition flex items-center gap-1 cursor-pointer border border-brand-600/20 shrink-0 whitespace-nowrap shadow-2xs min-h-[34px]"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span className="whitespace-nowrap">{t.signup.educationAddRow}</span>
                </button>
              </div>

              {/* Table Rows */}
              <div className="space-y-2.5 sm:space-y-3">
                <div className="hidden sm:grid sm:grid-cols-12 gap-3 bg-blue-50/70 p-2.5 rounded-xl border border-blue-100 text-xs font-bold text-brand-600">
                  <div className="col-span-4">{t.signup.degreeHeader}</div>
                  <div className="col-span-5">{t.signup.institutionHeader}</div>
                  <div className="col-span-2">{t.signup.yearHeader}</div>
                  <div className="col-span-1 text-center">{t.signup.actionHeader}</div>
                </div>

                {currentApplicant.educations.map((row, idx) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-3 bg-slate-50/80 p-2.5 sm:p-2 rounded-xl border border-slate-200 items-center"
                  >
                    <div className="sm:col-span-4">
                      <span className="sm:hidden block text-[9.5px] font-bold text-slate-500 mb-1">{t.signup.degreeHeader}</span>
                      <input
                        type="text"
                        name={`degree_${idx}`}
                        autoComplete="off"
                        placeholder={t.signup.degreePlaceholder}
                        value={row.degree}
                        onChange={(e) => handleEducationChange(row.id, 'degree', e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-brand-600 font-medium"
                      />
                    </div>

                    <div className="sm:col-span-5">
                      <span className="sm:hidden block text-[9.5px] font-bold text-slate-500 mb-1">{t.signup.institutionHeader}</span>
                      <input
                        type="text"
                        name={`institution_${idx}`}
                        autoComplete="organization"
                        placeholder={t.signup.institutionPlaceholder}
                        value={row.institution}
                        onChange={(e) => handleEducationChange(row.id, 'institution', e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-brand-600 font-medium"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <span className="sm:hidden block text-[9.5px] font-bold text-slate-500 mb-1">{t.signup.yearHeader}</span>
                      <input
                        type="text"
                        name={`year_${idx}`}
                        autoComplete="off"
                        placeholder={t.signup.yearPlaceholder}
                        value={row.year}
                        onChange={(e) => handleEducationChange(row.id, 'year', e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-brand-600 font-medium"
                      />
                    </div>

                    <div className="sm:col-span-1 flex justify-end sm:justify-center pt-0.5 sm:pt-0">
                      <button
                        type="button"
                        onClick={() => removeEducationRow(row.id)}
                        disabled={currentApplicant.educations.length <= 1}
                        className="text-slate-400 hover:text-red-500 disabled:opacity-30 disabled:hover:text-slate-400 p-1.5 rounded-lg transition shrink-0 cursor-pointer"
                        title={t.signup.deleteRowTitle}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Embedded Degree Certificate Upload Box */}
              {(() => {
                const isDegreeCertPdf = isPdfFile(currentApplicant.selectedDegreeCertFile, currentApplicant.degreeCertPreview);
                return (
                  <div className="p-3.5 sm:p-4 rounded-2xl border border-blue-100 bg-blue-50/40 space-y-2.5 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <GraduationCap className="w-4 h-4 text-brand-600 shrink-0" />
                        <span className="text-xs sm:text-sm font-bold text-slate-800">
                          {lang === 'th' ? 'หลักฐานปริญญาบัตร' : 'Degree Certificate'}
                        </span>
                        <span className="text-red-500 font-black shrink-0">*</span>
                      </div>
                      <span className="text-[10px] sm:text-[11px] font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
                        {lang === 'th' ? 'ปริญญาบัตร' : 'Degree'}
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 bg-white p-3 rounded-xl border border-slate-200/80">
                      {currentApplicant.degreeCertPreview ? (
                        isDegreeCertPdf ? (
                          <div className="relative w-14 h-14 rounded-xl border border-rose-200 bg-rose-50 flex flex-col items-center justify-center text-rose-600 shrink-0 shadow-2xs">
                            <FileText className="w-6 h-6 text-rose-500" />
                            <span className="text-[9px] font-black uppercase tracking-wider text-rose-700 mt-0.5">PDF</span>
                          </div>
                        ) : (
                          <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-300 bg-slate-50 shrink-0 shadow-2xs">
                            <img
                              src={currentApplicant.degreeCertPreview}
                              alt="Degree Cert"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )
                      ) : (
                        <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/50 flex items-center justify-center text-blue-500 shrink-0">
                          <FileCheck className="w-6 h-6" />
                        </div>
                      )}

                      <div className="flex-1 space-y-1 min-w-0">
                        {currentApplicant.degreeCertPreview ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>
                                {isDegreeCertPdf
                                  ? (lang === 'th' ? 'แนบเอกสาร PDF ปริญญาบัตรแล้ว' : 'PDF degree certificate attached')
                                  : (lang === 'th' ? 'แนบรูปหลักฐานปริญญาบัตรแล้ว' : 'Degree certificate attached')}
                              </span>
                            </div>
                            {currentApplicant.selectedDegreeCertFile?.name && (
                              <p className="text-[11px] text-slate-500 font-mono truncate max-w-xs sm:max-w-md">
                                {currentApplicant.selectedDegreeCertFile.name}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-600 leading-relaxed font-medium">
                            {lang === 'th' ? 'อัปโหลดรูปหลักฐานปริญญาบัตร (JPG, PNG หรือ PDF ไม่เกิน 10MB)' : 'Upload degree certificate (JPG, PNG, PDF max 10MB)'}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {currentApplicant.degreeCertPreview && (
                            <a
                              href={currentApplicant.degreeCertPreview}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-brand-600 text-xs font-bold border border-blue-200 shadow-2xs transition active:scale-95 min-h-[34px]"
                              title="เปิดดูไฟล์ในแท็บใหม่"
                            >
                              <Eye className="w-3.5 h-3.5 text-brand-600" />
                              <span>{isDegreeCertPdf ? (lang === 'th' ? 'เปิดดู PDF' : 'View PDF') : (lang === 'th' ? 'ดูรูปภาพ' : 'View Photo')}</span>
                            </a>
                          )}

                          <label className="relative cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-900 text-xs font-bold border border-blue-200 shadow-2xs transition active:scale-95 min-h-[34px]">
                            <Upload className="w-3.5 h-3.5 text-brand-600" />
                            <span>{currentApplicant.degreeCertPreview ? (lang === 'th' ? 'เปลี่ยนไฟล์' : 'Change') : (lang === 'th' ? 'อัปโหลดปริญญาบัตร' : 'Upload Degree')}</span>
                            <input
                              type="file"
                              accept="image/*,application/pdf,.pdf"
                              onChange={handleDegreeCertUpload}
                              className="absolute inset-0 opacity-0 cursor-pointer"
                            />
                          </label>

                          {currentApplicant.degreeCertPreview && (
                            <button
                              type="button"
                              onClick={() => {
                                updateCurrentApplicant('degreeCertPreview', null);
                                updateCurrentApplicant('selectedDegreeCertFile', null);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:bg-red-50 px-2.5 py-1.5 rounded-xl border border-red-200 transition cursor-pointer min-h-[34px]"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>{lang === 'th' ? 'ลบเอกสาร' : 'Remove'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* 5. Clause 10.5 Notice Banner & Terms Consent */}
            <div className="space-y-3">
              {/* คำขอใบเสร็จรับเงิน */}
              <ReceiptRequestFields
                value={receiptRequest}
                onChange={updateReceiptRequest}
                isGroup={regMode === 'group'}
                lang={lang}
                pickupNote={lang === 'th' ? publicSettings.receipt_pickup_note : publicSettings.receipt_pickup_note_en}
                companyName={sponsorSession?.sponsorName}
                self={{ nameTh: applicants[0]?.nameTh, nameEn: applicants[0]?.nameEn, workplace: applicants[0]?.workplace }}
              />

              <div className="bg-amber-50/90 border border-amber-300/80 rounded-2xl p-3.5 sm:p-4 shadow-2xs space-y-1">
                <div className="flex items-start gap-2.5">
                  <Info className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-amber-700 shrink-0 mt-0.5" />
                  <div className="text-[11px] sm:text-xs leading-relaxed text-amber-950">
                    <span className="font-extrabold text-amber-900 block mb-0.5">ข้อบังคับสมาคมฯ ข้อ ๑๐.๕:</span>
                    {t.signup.clause105Notice}
                  </div>
                </div>
              </div>

              {/* Consent Checkbox */}
              <PrivacyConsentCheckbox
                checked={consentChecked}
                onChange={setConsentChecked}
                label={t.signup.consentCheckboxLabel}
              />
            </div>

            {/* Error Banner if any */}
            {submitError && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-3.5 text-xs text-red-600 font-bold flex items-start gap-2.5 animate-fade-in shadow-2xs">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            {/* 6. Form Submission Buttons */}
            <div className="space-y-2.5 pt-2">
              <button
                type="submit"
                disabled={submitting}
                className={`w-full bg-cta text-white font-black text-xs xs:text-sm sm:text-base py-3.5 sm:py-4 px-4 rounded-xl sm:rounded-2xl transition-all active:scale-[0.99] flex items-center justify-center gap-2.5 sm:gap-3 relative overflow-hidden group ${
                  submitting ? 'opacity-75 cursor-wait' : 'cursor-pointer'
                }`}
              >
                <div className="absolute top-0 left-0 right-0 h-[2px] bg-white/70 opacity-90" />
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin text-brand-950" />
                    <span className="tracking-wide whitespace-nowrap">
                      {lang === 'th' ? 'กำลังบันทึกข้อมูลสมาชิก...' : 'Submitting Application...'}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="tracking-wide whitespace-nowrap">
                      {regMode === 'group'
                        ? (lang === 'th' ? `ส่งใบสมัครสมาชิก (${applicants.length} ท่าน - รวม ${(membershipFee * applicants.length).toLocaleString()} บาท)` : `Submit Applications (${applicants.length} Applicants - ${(membershipFee * applicants.length).toLocaleString()} THB)`)
                        : t.signup.submitButton}
                    </span>
                    <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg sm:rounded-xl bg-emerald-950/15 flex items-center justify-center group-hover:scale-110 transition-transform shrink-0">
                      <Check className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 stroke-[3] text-brand-950" />
                    </div>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleClearForm}
                className="w-full py-2.5 sm:py-3 px-4 bg-slate-100 hover:bg-red-50 hover:border-red-200 hover:text-red-600 text-slate-600 font-bold text-xs sm:text-sm rounded-xl border border-slate-200/90 transition flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs group"
                title={t.signup.clearFormButton}
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0 text-slate-400 group-hover:text-red-500 group-hover:-rotate-45 transition-transform" />
                <span>{t.signup.clearFormButton}</span>
              </button>
            </div>

          </form>
        </div>

        {/* Switch to Login */}
        {!isEmbedded && (
          <div className="text-center pt-2 pb-2">
            <p className="text-xs text-slate-500">
              {t.signup.alreadyHaveAccount}{' '}
              <button
                onClick={onNavigateToLogin}
                className="text-brand-600 font-bold hover:underline cursor-pointer ml-1"
              >
                {t.signup.loginLink}
              </button>
            </p>
          </div>
        )}
      </div>

      {/* รายงานผลตรวจผู้สมัครกลุ่มรายคน */}
      {issueReportOpen && mounted && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 sm:px-6 pt-5 pb-3 border-b border-slate-100">
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-rose-600" />
                {lang === 'th' ? 'ผลการตรวจสอบข้อมูลผู้สมัคร' : 'Applicant validation results'}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                {lang === 'th'
                  ? 'กรุณาแก้ไขผู้สมัครที่ไม่ผ่าน ข้อมูลที่กรอกไว้ยังอยู่ครบ เมื่อแก้ไขแล้วกดส่งอีกครั้ง ระบบจะตรวจใหม่และไปหน้าชำระเงินเมื่อผ่านทุกท่าน'
                  : 'Please correct the applicants that did not pass. Your entries are kept. Submit again after correcting; you will go to payment once everyone passes.'}
              </p>
            </div>
            <ul className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {applicants.map((app, idx) => {
                const issue = liveIssueOf(app);
                const wasFlagged = Boolean(applicantIssues[app.id]);
                const name = app.nameTh.trim() || app.nameEn.trim() || (lang === 'th' ? 'ยังไม่ได้ระบุชื่อ' : 'No name specified');
                return (
                  <li key={app.id} className="px-5 sm:px-6 py-3 flex items-start gap-3">
                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-black shrink-0 ${issue ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
                      {idx + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">{name}</div>
                      <div className={`text-xs mt-0.5 ${issue ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {issue
                          ? issue
                          : wasFlagged
                            ? (lang === 'th' ? 'แก้ไขแล้ว รอตรวจอีกครั้งเมื่อกดส่ง' : 'Edited, will be checked again on submit')
                            : (lang === 'th' ? 'ผ่าน' : 'Passed')}
                      </div>
                    </div>
                    {issue && (
                      <button
                        type="button"
                        onClick={() => {
                          setIssueReportOpen(false);
                          triggerPersonSwitch(idx);
                        }}
                        className="shrink-0 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
                      >
                        {lang === 'th' ? 'แก้ไข' : 'Edit'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="px-5 sm:px-6 py-4 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setIssueReportOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-bold transition cursor-pointer"
              >
                {lang === 'th' ? 'ปิด' : 'Close'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Corporate Sponsor Auth Modal */}
      <SponsorAuthModal
        isOpen={sponsorAuthModalOpen}
        onClose={() => setSponsorAuthModalOpen(false)}
        systemType="membership"
        onSuccess={(sessionData) => {
          markSponsorActivity();
          lastSponsorActivityRef.current = Date.now();
          setSponsorSecondsRemaining(300);
          setSponsorSession(sessionData);
          setRegMode('group');
        }}
      />
    </div>
  );
}
