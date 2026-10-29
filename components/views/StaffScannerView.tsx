import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import type { Html5Qrcode } from 'html5-qrcode';
import {
  Camera,
  QrCode,
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Users,
  UserCheck,
  AlertCircle,
  Video,
  VideoOff,
  ShieldCheck,
  Sparkles,
  Globe,
  Lock,
  Delete,
  Calendar,
  MapPin,
  RefreshCw,
  Clock,
  ExternalLink,
  ChevronRight,
  FileText
} from 'lucide-react';
import { TsrmLogo } from '@/components/TsrmLogo';
import { useLanguage } from '@/context/LanguageContext';

interface StaffPass {
  id: string;
  code: string;
  programName: string;
  date: string;
  dateLabel: string;
  isToday: boolean;
  status: 'pending' | 'attended' | 'void';
  checkinTime: string | null;
  /** ลำดับในรายชื่อที่ส่งออก (ชุดเดียวกับหน้าตรวจสอบ) null = ยังไม่อยู่ในรายชื่อที่ส่งออก */
  listPlace?: { no: number; listKey: string; listLabel: string } | null;
}

/** สมาชิก (สถานะปกติ) / สมาชิกสถานะไม่ปกติ / บุคคลทั่วไป */
type MemberStatus = 'member' | 'inactive_member' | 'non_member';

interface StaffPerson {
  attendanceId: string;
  name: string;
  memberNo: string | null;
  memberStatus?: MemberStatus;
  email: string;
  onlineOnly: boolean;
  passes: StaffPass[];
}

/** ผลการสแกน/ค้นหา: select = พบรายชื่อ ให้เจ้าหน้าที่เลือกบัตรที่จะเช็คอิน */
interface ScanResult {
  status: 'success' | 'duplicate' | 'invalid' | 'select';
  message: string;
  query: string;
  pass?: StaffPass;
  person?: StaffPerson | null;
  candidates?: StaffPerson[];
  /** เช็คอินสำเร็จแล้วมีสิทธิ์รับเอกสารหรือไม่ */
  documentEligible?: boolean;
}

/** ป๊อปอัปแจ้งเจ้าหน้าที่ว่าผู้เช็คอินมีสิทธิ์รับเอกสาร (สมาชิกสถานะปกติ + บัตรการประชุมหลัก) */
interface DocumentPopupInfo {
  name: string;
  memberNo: string | null;
  memberStatus?: MemberStatus;
  programName: string;
  dateLabel: string;
}

interface TodayStats {
  date?: string;
  total: number;
  checkedIn: number;
  programs?: Array<{ programId: string; programName: string; total: number; checkedIn: number }>;
}

interface ActiveMeetingInfo {
  id: string;
  name: string;
  date?: string | Date;
  time?: string;
  location?: string;
  type?: string;
  status?: string;
}

export function StaffScannerView() {
  const router = useRouter();
  const { lang, toggleLang, t } = useLanguage();

  // Staff Passcode Authentication State
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);
  const [pin, setPin] = useState('');
  // โทเค็นที่ได้หลังกรอก PIN ถูกต้อง (ไม่เก็บรหัส PIN ไว้ในเครื่อง)
  const [staffToken, setStaffToken] = useState<string>('');
  const [pinError, setPinError] = useState(false);
  const [pinErrorMessage, setPinErrorMessage] = useState<string>('');
  const [isShake, setIsShake] = useState(false);

  // Active Meeting context from Database
  const [activeMeeting, setActiveMeeting] = useState<ActiveMeetingInfo | null>(null);

  const [manualCode, setManualCode] = useState('');
  const [lastResult, setLastResult] = useState<ScanResult | null>(null);
  const [busyPassId, setBusyPassId] = useState<string | null>(null);
  const [stats, setStats] = useState<TodayStats>({ total: 0, checkedIn: 0 });
  const [isRefreshingStats, setIsRefreshingStats] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [cameraPermissionError, setCameraPermissionError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [documentPopup, setDocumentPopup] = useState<DocumentPopupInfo | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const readerId = "html5-qr-reader";
  const cameraPermErrorRef = useRef<string>('');

  // ออกจากโหมดเจ้าหน้าที่ (กดล็อกเอง หรือรหัส PIN ใช้ไม่ได้แล้ว)
  const clearStaffSession = useCallback(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('tsrm_staff_authed');
      sessionStorage.removeItem('tsrm_staff_meeting');
      sessionStorage.removeItem('tsrm_staff_pin');
      sessionStorage.removeItem('tsrm_staff_token');
      sessionStorage.removeItem('thaisrm_staff_authed');
      sessionStorage.removeItem('thaisrm_staff_meeting');
      sessionStorage.removeItem('thaisrm_staff_pin');
    }
    setIsAuthenticated(false);
    setActiveMeeting(null);
    setStaffToken('');
    setPin('');
    setLastResult(null);
    setDocumentPopup(null);
  }, []);

  // จำนวนบัตรและผู้เช็คอินของวันนี้ (ทุกคำขอแนบโทเค็นเจ้าหน้าที่)
  const fetchMeetingStats = useCallback(async (token: string) => {
    try {
      setIsRefreshingStats(true);
      const res = await fetch('/api/staff/stats', { headers: { 'x-staff-token': token } });
      if (res.status === 401) {
        clearStaffSession();
        return;
      }
      const json = await res.json();
      if (json.success) {
        if (json.stats) {
          setStats(json.stats);
        }
        if (json.meeting) {
          setActiveMeeting(prev => prev || json.meeting);
        }
      }
    } catch (err) {
      console.error('Error fetching staff stats:', err);
    } finally {
      setIsRefreshingStats(false);
    }
  }, [clearStaffSession]);

  // Check saved staff session on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const isAuthed = (sessionStorage.getItem('tsrm_staff_authed') || sessionStorage.getItem('thaisrm_staff_authed')) === 'true';
      const storedMeeting = sessionStorage.getItem('tsrm_staff_meeting') || sessionStorage.getItem('thaisrm_staff_meeting');
      const storedToken = sessionStorage.getItem('tsrm_staff_token') || '';

      // เซสชันแบบเดิมที่ไม่มีโทเค็นต้องกรอก PIN ใหม่
      if (isAuthed && storedToken) {
        setIsAuthenticated(true);
        setStaffToken(storedToken);
        if (storedMeeting) {
          try {
            setActiveMeeting(JSON.parse(storedMeeting));
          } catch {
            // ข้อมูลงานเสีย: ดึงใหม่จากสถิติ
          }
        }
        fetchMeetingStats(storedToken);
      }
    }
    setIsAuthChecking(false);
  }, [fetchMeetingStats]);

  // Periodic stats polling every 20 seconds to sync check-ins across multiple staff devices
  useEffect(() => {
    if (!isAuthenticated) return;
    const interval = setInterval(() => {
      fetchMeetingStats(staffToken);
    }, 20000);
    return () => clearInterval(interval);
  }, [isAuthenticated, staffToken, fetchMeetingStats]);

  // Shared Web Audio API Beep Generator for Instant Audio Feedback
  const audioCtxRef = useRef<AudioContext | null>(null);

  const getAudioContext = () => {
    if (typeof window === 'undefined') return null;
    if (!audioCtxRef.current) {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        audioCtxRef.current = new AudioContextClass();
      }
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  };

  const playBeepSound = (type: 'success' | 'warning' | 'error') => {
    try {
      const audioCtx = getAudioContext();
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === 'success') {
        osc.frequency.setValueAtTime(880, audioCtx.currentTime); // High pitch A5
        gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.15);
      } else if (type === 'warning') {
        osc.frequency.setValueAtTime(440, audioCtx.currentTime); // Mid pitch
        gain.gain.setValueAtTime(0.35, audioCtx.currentTime);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.3);
      } else {
        osc.frequency.setValueAtTime(220, audioCtx.currentTime); // Low pitch error
        gain.gain.setValueAtTime(0.4, audioCtx.currentTime);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.4);
      }
    } catch (e) {
      console.warn("Audio Context Error:", e);
    }
  };

  // Handle PIN verification via Server API (Validates against meetings.staff_code in DB)
  const [isVerifying, setIsVerifying] = useState(false);

  const handleVerifyPin = async (inputPin: string) => {
    setIsVerifying(true);
    setPinErrorMessage('');
    try {
      const res = await fetch('/api/staff/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: inputPin }),
      });
      const data = await res.json();

      if (data.success) {
        playBeepSound('success');
        if (typeof window !== 'undefined') {
          sessionStorage.setItem('tsrm_staff_authed', 'true');
          sessionStorage.setItem('tsrm_staff_token', data.token);
          if (data.meeting) {
            sessionStorage.setItem('tsrm_staff_meeting', JSON.stringify(data.meeting));
          }
        }
        setStaffToken(data.token);
        if (data.meeting) {
          setActiveMeeting(data.meeting);
        }
        if (data.stats) {
          setStats(data.stats);
        }
        setIsAuthenticated(true);
        setPinError(false);
      } else {
        playBeepSound('error');
        setPinError(true);
        setPinErrorMessage(data.error || t.staff.passcodeIncorrect);
        setIsShake(true);
        setPin('');
        setTimeout(() => setIsShake(false), 500);
      }
    } catch {
      playBeepSound('error');
      setPinError(true);
      setPinErrorMessage(t.staff.passcodeIncorrect);
      setIsShake(true);
      setPin('');
      setTimeout(() => setIsShake(false), 500);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleKeyPress = (num: string) => {
    if (pin.length >= 6) return;
    const newPin = pin + num;
    setPin(newPin);
    setPinError(false);
    if (newPin.length === 6) {
      handleVerifyPin(newPin);
    }
  };

  const handleDeletePin = () => {
    setPin(prev => prev.slice(0, -1));
    setPinError(false);
  };

  const handleLockSystem = clearStaffSession;

  const handleBackToLogin = () => {
    handleLockSystem();
    router.push('/login');
  };

  // Keep camera permission error text in sync with language
  useEffect(() => {
    cameraPermErrorRef.current = t.staff.cameraPermissionError;
  }, [t.staff.cameraPermissionError]);

  // Real Database Scan Processing Function
  const handleProcessScan = useCallback(async (decodedText: string) => {
    const trimmed = (decodedText || '').trim();
    if (!trimmed) return;

    setIsProcessing(true);

    try {
      const res = await fetch('/api/staff/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-staff-token': staffToken },
        body: JSON.stringify({ code: trimmed }),
      });
      if (res.status === 401) {
        clearStaffSession();
        return;
      }
      const json = await res.json();

      if (json.success) {
        if (json.status === 'success') playBeepSound('success');
        else if (json.status === 'duplicate' || json.status === 'select') playBeepSound('warning');
        else playBeepSound('error');

        setLastResult({
          status: json.status,
          message: json.message,
          query: trimmed,
          pass: json.pass,
          person: json.person,
          candidates: json.candidates,
          documentEligible: Boolean(json.documentEligible),
        });
        setDocumentPopup(
          json.status === 'success' && json.documentEligible && json.pass
            ? {
                name: json.person?.name || '',
                memberNo: json.person?.memberNo || null,
                memberStatus: json.person?.memberStatus,
                programName: json.pass.programName,
                dateLabel: json.pass.dateLabel,
              }
            : null
        );
        if (json.stats) setStats(json.stats);
      } else {
        playBeepSound('error');
        setLastResult({ status: 'invalid', message: json.error || t.staff.unidentified, query: trimmed });
      }
    } catch (err) {
      console.error('Scan processing error:', err);
      playBeepSound('error');
      setLastResult({
        status: 'invalid',
        message: 'เชื่อมต่อระบบไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วสแกนใหม่',
        query: trimmed,
      });
    } finally {
      // Pause for 1.8 seconds before allowing next camera frame scan
      setTimeout(() => {
        setIsProcessing(false);
      }, 1800);
    }
  }, [staffToken, t.staff.unidentified, clearStaffSession]);

  // เจ้าหน้าที่เลือกบัตรจากผลการค้นหาเพื่อเช็คอิน หรือยกเลิกการเช็คอินที่บันทึกผิด
  const handlePassAction = async (pass: StaffPass, action: 'checkin' | 'undo', personName: string) => {
    if (action === 'undo' && !window.confirm(`ยกเลิกการเช็คอิน ${pass.programName} ของ ${personName}?`)) return;
    setBusyPassId(pass.id);
    try {
      const res = await fetch('/api/staff/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-staff-token': staffToken },
        body: JSON.stringify({ passId: pass.id, action }),
      });
      if (res.status === 401) {
        clearStaffSession();
        return;
      }
      const json = await res.json();
      if (json.stats) setStats(json.stats);
      if (!json.success) {
        playBeepSound('error');
        alert(json.error || 'บันทึกไม่สำเร็จ');
        return;
      }
      const updated: StaffPass | undefined = json.pass;
      if (action === 'checkin') {
        playBeepSound(json.status === 'success' ? 'success' : json.status === 'duplicate' ? 'warning' : 'error');
        if (json.status === 'success' && json.documentEligible && updated) {
          const owner =
            lastResult?.person?.passes.some((x) => x.id === updated.id)
              ? lastResult.person
              : lastResult?.candidates?.find((c) => c.passes.some((x) => x.id === updated.id));
          setDocumentPopup({
            name: owner?.name || personName,
            memberNo: owner?.memberNo || null,
            memberStatus: owner?.memberStatus,
            programName: updated.programName,
            dateLabel: updated.dateLabel,
          });
        }
      } else {
        setDocumentPopup(null);
      }
      // ปรับสถานะบัตรในผลลัพธ์ที่แสดงอยู่
      setLastResult((prev) => {
        if (!prev || !updated) return prev;
        const patchPerson = (p: StaffPerson): StaffPerson => ({
          ...p,
          passes: p.passes.map((x) => (x.id === updated.id ? updated : x)),
        });
        const header =
          action === 'checkin'
            ? {
                status: (json.status === 'success' ? 'success' : json.status) as ScanResult['status'],
                message: json.message,
                pass: updated,
                documentEligible: Boolean(json.documentEligible),
              }
            : { status: 'select' as const, message: json.message || 'ยกเลิกการเช็คอินแล้ว', pass: prev.pass?.id === updated.id ? updated : prev.pass };
        return {
          ...prev,
          ...header,
          person: prev.person ? patchPerson(prev.person) : prev.person,
          candidates: prev.candidates?.map(patchPerson),
        };
      });
    } catch {
      playBeepSound('error');
      alert('เชื่อมต่อระบบไม่ได้ กรุณาลองใหม่');
    } finally {
      setBusyPassId(null);
    }
  };

  // Refs to avoid restarting camera when scan processing state changes
  const isProcessingRef = useRef(isProcessing);
  useEffect(() => {
    isProcessingRef.current = isProcessing;
  }, [isProcessing]);

  // หยุดรับภาพจากกล้องระหว่างแสดงป๊อปอัปสิทธิ์รับเอกสาร เพื่อไม่ให้สแกนคนถัดไปทับ
  const documentPopupOpenRef = useRef(false);
  useEffect(() => {
    documentPopupOpenRef.current = documentPopup !== null;
  }, [documentPopup]);

  const handleProcessScanRef = useRef(handleProcessScan);
  useEffect(() => {
    handleProcessScanRef.current = handleProcessScan;
  }, [handleProcessScan]);

  // Initialize html5-qrcode real camera scanner (strictly Back Camera)
  useEffect(() => {
    let html5QrcodeScanner: Html5Qrcode | null = null;
    let isMounted = true;

    const startScanner = async () => {
      try {
        setCameraPermissionError(null);
        const { Html5Qrcode: Html5QrcodeClass } = await import('html5-qrcode');
        if (!isMounted) return;
        html5QrcodeScanner = new Html5QrcodeClass(readerId);
        scannerRef.current = html5QrcodeScanner;

        const config = {
          fps: 10,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1.0,
        };

        // Strictly set to back camera (environment)
        await html5QrcodeScanner.start(
          { facingMode: 'environment' },
          config,
          (decodedText: string) => {
            if (!isProcessingRef.current && !documentPopupOpenRef.current) {
              handleProcessScanRef.current(decodedText);
            }
          },
          undefined
        );
      } catch (err: unknown) {
        if (isMounted) {
          console.error("Camera Scanner Error:", err);
          setCameraPermissionError(cameraPermErrorRef.current);
        }
      }
    };

    if (isCameraOn && isAuthenticated) {
      startScanner();
    }

    return () => {
      isMounted = false;
      if (scannerRef.current && scannerRef.current.isScanning) {
        scannerRef.current
          .stop()
          .then(() => scannerRef.current?.clear())
          .catch((err: unknown) => console.error("Error stopping scanner:", err));
      }
    };
  }, [isCameraOn, isAuthenticated]);

  const handleManualCheckIn = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!manualCode.trim()) return;
    handleProcessScan(manualCode.trim());
    setManualCode('');
  };

  // Avoid UI flicker while checking session/local storage
  if (isAuthChecking) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[640px]">
        <div className="w-8 h-8 border-4 border-[#0026b3] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Render PIN Passcode Entry Guard Screen if not authenticated
  if (!isAuthenticated) {
    return (
      <div className="flex-1 flex flex-col justify-between animate-fade-in min-h-[640px]">
        {/* Header Blue Card Section */}
        <div className="bg-gradient-to-b from-[#0026b3] via-[#0022a1] to-[#001c8c] text-white px-5 sm:px-7 pt-6 sm:pt-8 pb-8 sm:pb-10 rounded-b-[32px] sm:rounded-b-[40px] shadow-xl relative overflow-hidden">
          <div className="absolute -top-12 -right-12 w-48 h-48 bg-[#4ade80]/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 -left-12 w-44 h-44 bg-[#0026b3]/40 rounded-full blur-2xl pointer-events-none" />

          <div className="relative z-10 space-y-3">
            <div className="flex items-center justify-between gap-1.5 sm:gap-3">
              <div
                onClick={handleBackToLogin}
                className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 cursor-pointer group hover:opacity-90 transition"
                title="กลับสู่หน้าเข้าสู่ระบบ / Back to Login"
              >
                <TsrmLogo className="w-8 h-8 sm:w-11 sm:h-11 ring-2 ring-[#4ade80]/40 shadow-sm shrink-0 group-hover:scale-105 transition-transform" />
                <div className="min-w-0">
                  <span className="text-[10px] xs:text-xs sm:text-[13px] md:text-sm font-bold text-blue-200 block whitespace-nowrap leading-tight">
                    {t.associationName}
                  </span>
                  <span className="text-xs xs:text-sm sm:text-base font-extrabold text-white block whitespace-nowrap leading-tight tracking-wide">
                    {t.brandName}
                  </span>
                </div>
              </div>

              {/* Language Switcher Pill */}
              <button
                onClick={toggleLang}
                className="flex items-center gap-0.5 xs:gap-1 bg-white/15 hover:bg-white/25 text-white backdrop-blur-md px-1.5 xs:px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[10px] xs:text-[11px] sm:text-xs md:text-sm font-extrabold transition border border-white/20 cursor-pointer active:scale-95 shrink-0 shadow-2xs"
                title="Switch Language / สลับภาษา"
              >
                <Globe className="w-3 h-3 xs:w-3.5 xs:h-3.5 text-blue-200 shrink-0" />
                <span className={lang === 'th' ? 'text-white font-black' : 'text-blue-200/60'}>TH</span>
                <span className="text-white/40 font-normal">|</span>
                <span className={lang === 'en' ? 'text-white font-black' : 'text-blue-200/60'}>EN</span>
              </button>
            </div>

            <div className="pt-2 text-center space-y-2">
              <div className="w-14 h-14 bg-white/10 rounded-2xl backdrop-blur-md border border-white/20 flex items-center justify-center mx-auto shadow-inner">
                <Lock className="w-7 h-7 text-[#4ade80]" />
              </div>
              <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                {t.staff.passcodeTitle}
              </h1>
              <p className="text-xs text-blue-100/90 leading-relaxed font-normal max-w-xs mx-auto">
                {lang === 'th'
                  ? 'กรอกรหัส PIN 6 หลัก ประจำรอบการประชุม (ตั้งค่าได้จากเมนู Admin)'
                  : 'Enter 6-digit staff PIN configured for the active conference'}
              </p>
            </div>
          </div>
        </div>

        {/* Main Body with PIN Input */}
        <div className="px-5 sm:px-8 py-6 flex-1 flex flex-col justify-between items-center max-w-sm mx-auto w-full">
          {/* Hidden Input for Desktop Keyboard Typing */}
          <input
            type="password"
            pattern="[0-9]*"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => {
              const val = e.target.value.replace(/\D/g, '').slice(0, 6);
              setPin(val);
              setPinError(false);
              if (val.length === 6) handleVerifyPin(val);
            }}
            className="sr-only"
            autoFocus
            id="staff-pin-input"
          />

          {/* 6 Digit Indicators */}
          <div
            onClick={() => document.getElementById('staff-pin-input')?.focus()}
            className={`flex justify-center gap-2.5 sm:gap-3 my-3 cursor-pointer ${isShake ? 'animate-shake' : ''}`}
          >
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div
                key={index}
                className={`w-10 h-12 sm:w-11 sm:h-13 rounded-2xl border-2 flex items-center justify-center text-xl font-black transition-all duration-200 ${pin.length > index
                  ? 'border-[#0026b3] bg-[#0026b3] text-white shadow-md scale-105'
                  : pin.length === index
                    ? 'border-[#0026b3] bg-blue-50/80 text-blue-900 animate-pulse'
                    : 'border-slate-200 bg-white text-slate-400'
                  }`}
              >
                {pin.length > index ? '●' : ''}
              </div>
            ))}
          </div>

          {/* Error Feedback */}
          {pinError && (
            <div className="flex items-center gap-1.5 text-rose-600 bg-rose-50 border border-rose-200 px-4 py-1.5 rounded-full text-xs font-extrabold animate-bounce my-1 text-center">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{pinErrorMessage || t.staff.passcodeIncorrect}</span>
            </div>
          )}

          {/* Numeric Keypad Buttons */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3 w-full max-w-[280px] my-3">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
              <button
                key={num}
                onClick={() => handleKeyPress(num)}
                className="h-12 sm:h-13 rounded-2xl bg-white border border-slate-200/90 text-slate-800 font-extrabold text-xl hover:bg-slate-50 active:scale-95 shadow-2xs transition flex items-center justify-center cursor-pointer"
              >
                {num}
              </button>
            ))}
            <button
              onClick={() => setPin('')}
              className="h-12 sm:h-13 rounded-2xl bg-slate-100 text-slate-600 font-extrabold text-xs hover:bg-slate-200 active:scale-95 transition flex items-center justify-center cursor-pointer"
            >
              {t.staff.clearButton} (C)
            </button>
            <button
              onClick={() => handleKeyPress('0')}
              className="h-12 sm:h-13 rounded-2xl bg-white border border-slate-200/90 text-slate-800 font-extrabold text-xl hover:bg-slate-50 active:scale-95 shadow-2xs transition flex items-center justify-center cursor-pointer"
            >
              0
            </button>
            <button
              onClick={handleDeletePin}
              className="h-12 sm:h-13 rounded-2xl bg-slate-100 text-slate-600 hover:bg-slate-200 active:scale-95 transition flex items-center justify-center cursor-pointer"
            >
              <Delete className="w-5 h-5 text-slate-600" />
            </button>
          </div>

          {isVerifying && (
            <p className="text-[11px] text-[#0026b3] font-bold text-center pb-2 animate-pulse flex items-center justify-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>{t.staff.verifying}</span>
            </p>
          )}
        </div>
      </div>
    );
  }

  // Render Full Authenticated Staff Scanner View
  return (
    <div className="flex-1 flex flex-col justify-between animate-fade-in min-h-[640px]">
      {/* Header Blue Card Section with Green Ambient Accent */}
      <div className="bg-gradient-to-b from-[#0026b3] via-[#0022a1] to-[#001c8c] text-white px-4 sm:px-7 pt-4 sm:pt-6 pb-5 sm:pb-7 rounded-b-[32px] sm:rounded-b-[40px] shadow-xl relative overflow-hidden">
        {/* Glowing Green & Blue Ambient Accents */}
        <div className="absolute -top-12 -right-12 w-48 h-48 bg-[#4ade80]/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 -left-12 w-44 h-44 bg-[#0026b3]/40 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 space-y-2.5">
          <div className="flex items-center justify-between gap-1.5 sm:gap-3">
            <div
              onClick={handleBackToLogin}
              className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 cursor-pointer group hover:opacity-90 transition"
              title="กลับสู่หน้าเข้าสู่ระบบ / Back to Login"
            >
              <TsrmLogo className="w-8 h-8 sm:w-11 sm:h-11 ring-2 ring-[#4ade80]/40 shadow-sm shrink-0 group-hover:scale-105 transition-transform" />
              <div className="min-w-0">
                <span className="text-[10px] xs:text-xs sm:text-[13px] md:text-sm font-bold text-blue-200 block whitespace-nowrap leading-tight">
                  {t.associationName}
                </span>
                <span className="text-xs xs:text-sm sm:text-base font-extrabold text-white block whitespace-nowrap leading-tight tracking-wide">
                  {t.brandName}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 xs:gap-1.5 sm:gap-2 shrink-0">
              {/* Language Switcher Pill */}
              <button
                onClick={toggleLang}
                className="flex items-center gap-0.5 xs:gap-1 bg-white/15 hover:bg-white/25 text-white backdrop-blur-md px-1.5 xs:px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[10px] xs:text-[11px] sm:text-xs md:text-sm font-extrabold transition border border-white/20 cursor-pointer active:scale-95 shrink-0 shadow-2xs"
                title="Switch Language / สลับภาษา"
              >
                <Globe className="w-3 h-3 xs:w-3.5 xs:h-3.5 text-blue-200 shrink-0" />
                <span className={lang === 'th' ? 'text-white font-black' : 'text-blue-200/60'}>TH</span>
                <span className="text-white/40 font-normal">|</span>
                <span className={lang === 'en' ? 'text-white font-black' : 'text-blue-200/60'}>EN</span>
              </button>

              {/* Lock / Exit Staff Mode Button */}
              <button
                onClick={handleLockSystem}
                className="flex items-center gap-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/30 px-2 xs:px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[10px] xs:text-[11px] sm:text-xs md:text-sm font-extrabold transition cursor-pointer active:scale-95 shrink-0"
                title="ออกจากระบบเจ้าหน้าที่ / Lock Staff View"
              >
                <Lock className="w-3 h-3 xs:w-3.5 xs:h-3.5 text-rose-300 shrink-0" />
                <span>{t.staff.passcodeLock}</span>
              </button>
            </div>
          </div>

          {/* Active Meeting Context Banner in Header */}
          <div className="pt-1">
            <div className="flex items-center gap-1.5 mb-1">
              <span className="bg-[#4ade80] text-[#061d08] text-[9px] sm:text-[10px] font-black px-2 py-0.5 rounded-md shadow-xs flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 stroke-[2.5]" />
                <span>จุดเช็คอินสตาฟ</span>
              </span>
              {activeMeeting?.id && (
                <span className="bg-white/20 text-white font-mono text-[9px] sm:text-[10px] font-extrabold px-2 py-0.5 rounded-md border border-white/20">
                  {activeMeeting.id}
                </span>
              )}
            </div>

            <h1 className="text-base sm:text-lg font-black text-white tracking-tight leading-snug truncate" title={activeMeeting?.name || t.staff.title}>
              {activeMeeting?.name || t.staff.title}
            </h1>

            {activeMeeting?.location && (
              <p className="text-[11px] text-blue-100/80 leading-tight flex items-center gap-1 mt-0.5 truncate" title={activeMeeting.location}>
                <MapPin className="w-3 h-3 text-[#4ade80] shrink-0" />
                <span className="truncate">{activeMeeting.location}</span>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Body */}
      <div className="px-4 sm:px-6 py-3.5 sm:py-5 space-y-3.5 flex-1 flex flex-col justify-between">
        <div className="space-y-3.5">
          {/* Real-time Stats Card with Green/Blue Accent Border */}
          <div className="bg-gradient-to-r from-blue-50/60 via-white to-emerald-50/50 border-l-4 border-l-[#0026b3] border-y border-r border-slate-200/90 rounded-2xl sm:rounded-3xl p-3 sm:p-4 flex items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-[#0026b3] text-white flex items-center justify-center shadow-xs ring-2 ring-[#4ade80]/30 shrink-0">
                <Users className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-[11px] sm:text-xs text-slate-500 font-extrabold whitespace-nowrap">{t.staff.statsTotal}</p>
                  <button
                    type="button"
                    onClick={() => fetchMeetingStats(staffToken)}
                    disabled={isRefreshingStats}
                    className="text-slate-400 hover:text-[#0026b3] transition cursor-pointer p-0.5"
                    title="รีเฟรชสถิติล่าสุด"
                  >
                    <RefreshCw className={`w-3 h-3 ${isRefreshingStats ? 'animate-spin text-[#0026b3]' : ''}`} />
                  </button>
                </div>
                <p className="text-base sm:text-xl font-black text-slate-900 leading-tight whitespace-nowrap">
                  {stats.checkedIn} <span className="text-[10px] sm:text-xs text-slate-500 font-medium">/ {stats.total} ใบ วันนี้</span>
                </p>
                {stats.programs && stats.programs.length > 1 && (
                  <div className="mt-1 space-y-0.5">
                    {stats.programs.map((p) => (
                      <p key={p.programId} className="text-[10px] sm:text-[11px] text-slate-600 font-semibold truncate">
                        {p.programName}: {p.checkedIn}/{p.total}
                      </p>
                    ))}
                  </div>
                )}
                {stats.total === 0 && (
                  <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium">วันนี้ไม่มีรายการที่ต้องเช็คอิน</p>
                )}
              </div>
            </div>
            <div className="text-right shrink-0">
              {/* Ultra Smooth Vibrant Animated Neon Green Badge */}
              <span className="inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-black text-slate-950 bg-gradient-to-r from-[#4ade80] via-[#22c55e] to-[#4ade80] px-2.5 sm:px-4 py-1 sm:py-1.5 rounded-full shadow-[0_0_18px_rgba(74,222,128,0.6)] border border-[#86efac] animate-neon-pulse cursor-default whitespace-nowrap">
                <span className="relative flex h-2 w-2 sm:h-2.5 sm:w-2.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-slate-950 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 sm:h-2.5 sm:w-2.5 bg-slate-950" />
                </span>
                <span className="whitespace-nowrap">
                  {stats.total > 0 ? Math.round((stats.checkedIn / stats.total) * 100) : 0}% {t.staff.checkedInPercent}
                </span>
              </span>
            </div>
          </div>

          {/* Live Camera Scanner Viewport with Green Accent Border */}
          <div className="relative rounded-3xl overflow-hidden bg-slate-950 border-2 border-[#4ade80]/60 aspect-square max-h-[300px] mx-auto flex items-center justify-center shadow-[0_0_25px_rgba(74,222,128,0.15)]">
            {!isCameraOn ? (
              /* Standby Screen when Camera is Paused */
              <div className="text-center p-6 space-y-3 animate-fade-in">
                <div className="w-14 h-14 rounded-2xl bg-slate-800 text-slate-400 flex items-center justify-center mx-auto border border-slate-700">
                  <VideoOff className="w-7 h-7" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-200">{t.staff.cameraStandbyTitle}</h4>
                  <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto leading-relaxed">
                    {t.staff.cameraStandbyDesc}
                  </p>
                </div>
                <button
                  onClick={() => setIsCameraOn(true)}
                  className="px-5 py-2.5 bg-[#4ade80] hover:bg-[#3ec424] text-[#061d08] text-xs font-black rounded-xl shadow-md transition cursor-pointer active:scale-95"
                >
                  {t.staff.turnOnCamera}
                </button>
              </div>
            ) : cameraPermissionError ? (
              <div className="text-center p-6 space-y-3">
                <AlertCircle className="w-10 h-10 text-rose-400 mx-auto" />
                <p className="text-xs text-rose-200 leading-relaxed max-w-xs">{cameraPermissionError}</p>
                <button
                  onClick={() => setIsCameraOn(true)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white rounded-xl border border-slate-600 transition cursor-pointer"
                >
                  {t.staff.retryCamera}
                </button>
              </div>
            ) : (
              <div className="relative w-full h-full bg-slate-950 flex flex-col items-center justify-center overflow-hidden">
                {/* HTML5 QR Code Real Camera Video Container */}
                <div id={readerId} className="w-full h-full object-cover overflow-hidden" />

                {/* Laser Frame Overlay */}
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-48 h-48 sm:w-52 sm:h-52 border-2 border-[#4ade80] rounded-3xl relative shadow-[0_0_35px_rgba(74,222,128,0.4)] animate-pulse-glow">
                    {/* Animated Scanner Laser */}
                    <div className="w-full h-0.5 bg-[#4ade80] shadow-[0_0_18px_#4ade80] absolute animate-scan-laser" />
                  </div>
                </div>

                {isProcessing && (
                  <div className="absolute inset-0 bg-[#0026b3]/90 backdrop-blur-xs flex items-center justify-center text-xs sm:text-sm font-bold text-[#4ade80] z-10 animate-scale-up gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>{t.staff.processingScan}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Camera Power Toggle Button */}
          <div className="pt-0.5">
            <button
              onClick={() => setIsCameraOn(!isCameraOn)}
              className={`w-full py-2.5 sm:py-3 px-4 rounded-2xl text-xs font-extrabold transition flex items-center justify-center gap-2 border cursor-pointer active:scale-[0.99] shadow-sm ${isCameraOn
                ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                : 'bg-[#4ade80] hover:bg-[#3ec424] text-[#061d08] border-transparent shadow-md'
                }`}
            >
              {isCameraOn ? <VideoOff className="w-4 h-4 text-rose-600" /> : <Video className="w-4 h-4 text-[#061d08]" />}
              <span>{isCameraOn ? t.staff.cameraOn : t.staff.cameraOff}</span>
            </button>
          </div>

          {/* ผลการสแกน / ค้นหา */}
          {lastResult && (
            <ScanResultCard
              result={lastResult}
              lang={lang}
              busyPassId={busyPassId}
              onPassAction={handlePassAction}
            />
          )}

          <DocumentEligiblePopup info={documentPopup} lang={lang} onClose={() => setDocumentPopup(null)} />
        </div>

        {/* Manual Code Search Fallback Input */}
        <form onSubmit={handleManualCheckIn} className="space-y-1.5 pt-2 pb-1">
          <label className="text-[11px] sm:text-xs font-extrabold text-slate-600 block">
            {lang === 'th' ? 'สแกนไม่ได้: กรอกรหัสบัตร 6 ตัว หรือค้นหาด้วยชื่อ เลขสมาชิก เบอร์โทร' : t.staff.manualTitle}
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1 bg-white border border-slate-200 focus-within:border-[#0026b3] focus-within:ring-2 focus-within:ring-[#0026b3]/20 rounded-2xl flex items-center px-3 sm:px-3.5 shadow-2xs transition min-w-0">
              <Search className="w-4 h-4 text-[#0026b3] mr-2 shrink-0" />
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={lang === 'th' ? 'เช่น K7M2QX, สมชาย, 0123, 0812345678' : t.staff.manualPlaceholder}
                autoCapitalize="characters"
                autoCorrect="off"
                className="bg-transparent w-full text-[11px] sm:text-xs text-slate-800 outline-none py-2.5 sm:py-3 placeholder:text-slate-400 font-medium min-w-0"
              />
            </div>
            <button
              type="submit"
              disabled={!manualCode.trim() || isProcessing}
              className={`text-[11px] sm:text-xs font-black px-4 sm:px-5 py-2.5 sm:py-3 rounded-2xl transition shadow-sm shrink-0 whitespace-nowrap ${
                !manualCode.trim() || isProcessing
                  ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-[#4ade80] hover:bg-[#3ec424] text-[#061d08] cursor-pointer active:scale-95'
              }`}
            >
              {t.staff.checkInButton}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const MEMBER_STATUS_BADGE: Record<MemberStatus, { th: string; en: string; cls: string }> = {
  member: { th: 'สมาชิก', en: 'Member', cls: 'bg-blue-100 text-blue-900 border-blue-300' },
  inactive_member: { th: 'สมาชิกสถานะไม่ปกติ', en: 'Inactive member', cls: 'bg-orange-100 text-orange-800 border-orange-300' },
  non_member: { th: 'บุคคลทั่วไป', en: 'Non-member', cls: 'bg-slate-200 text-slate-800 border-slate-400' },
};

/** ป้ายสถานะสมาชิก — ไม่มีข้อมูลสถานะ (ข้อมูลเก่า) ใช้เลขสมาชิกตัดสิน */
function MemberStatusBadge({
  status,
  memberNo,
  lang,
  size = 'sm',
}: {
  status?: MemberStatus;
  memberNo: string | null;
  lang: string;
  size?: 'sm' | 'lg';
}) {
  const key: MemberStatus = status || (memberNo ? 'member' : 'non_member');
  const badge = MEMBER_STATUS_BADGE[key];
  const sizeCls = size === 'lg' ? 'text-base px-3 py-1 rounded-lg' : 'text-[10px] sm:text-xs px-2 py-0.5 rounded-md';
  return (
    <span className={`inline-block font-black border whitespace-nowrap ${sizeCls} ${badge.cls}`}>
      {lang === 'th' ? badge.th : badge.en}
      {key !== 'non_member' && memberNo ? ` ${memberNo}` : ''}
    </span>
  );
}

/** ผลการสแกน/ค้นหา: ชื่อหลักสูตรของบัตรตัวใหญ่ และรายการบัตรให้เจ้าหน้าที่เลือกเช็คอินหรือยกเลิก */
function ScanResultCard({
  result,
  lang,
  busyPassId,
  onPassAction,
}: {
  result: ScanResult;
  lang: string;
  busyPassId: string | null;
  onPassAction: (pass: StaffPass, action: 'checkin' | 'undo', personName: string) => void;
}) {
  const th = lang === 'th';
  const tone =
    result.status === 'success'
      ? 'bg-emerald-50 border-emerald-300 ring-emerald-200'
      : result.status === 'invalid'
        ? 'bg-rose-50 border-rose-300 ring-rose-200'
        : 'bg-amber-50 border-amber-300 ring-amber-200';
  const badge = {
    success: { text: th ? '✓ เช็คอินสำเร็จ' : 'Checked in', cls: 'bg-emerald-600 border-emerald-700' },
    duplicate: { text: th ? '⚠️ สแกนซ้ำ' : 'Duplicate', cls: 'bg-amber-500 border-amber-600' },
    select: { text: th ? 'เลือกบัตร' : 'Select pass', cls: 'bg-amber-500 border-amber-600' },
    invalid: { text: th ? '✗ ใช้ไม่ได้' : 'Invalid', cls: 'bg-rose-600 border-rose-700' },
  }[result.status];

  const pass = result.pass;
  const owner = result.person || (pass ? result.candidates?.find((c) => c.passes.some((p) => p.id === pass.id)) : undefined);
  // รายชื่อให้เลือก: ผลการค้นหา หรือบัตรอื่นของเจ้าของบัตรที่ใช้ไม่ได้ (เช่น ผิดวัน)
  const people =
    result.candidates && result.candidates.length > 0
      ? result.candidates
      : result.status !== 'success' && result.person
        ? [result.person]
        : [];

  return (
    <div className={`rounded-2xl p-3.5 sm:p-4 border ring-2 animate-scale-up shadow-sm space-y-3 ${tone}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 sm:gap-2.5 min-w-0">
          {result.status === 'success' && <UserCheck className="w-6 h-6 text-emerald-600 shrink-0" />}
          {(result.status === 'duplicate' || result.status === 'select') && <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0" />}
          {result.status === 'invalid' && <XCircle className="w-6 h-6 text-rose-600 shrink-0" />}
          <div className="min-w-0">
            {owner && (
              <div className="flex flex-wrap items-center gap-1.5">
                <h4 className="font-extrabold text-base sm:text-lg leading-tight text-slate-900">{owner.name}</h4>
                <MemberStatusBadge status={owner.memberStatus} memberNo={owner.memberNo} lang={lang} />
              </div>
            )}
            {pass && (
              <p className="text-sm sm:text-base font-black text-[#0026b3] leading-snug">
                {pass.programName}
                <span className="text-slate-600 font-bold"> · {pass.dateLabel}</span>
              </p>
            )}
            {pass &&
              (pass.listPlace ? (
                <p className="mt-1 flex flex-wrap items-baseline gap-x-2 leading-snug">
                  <span className="text-lg sm:text-xl font-black text-slate-900 bg-white border border-slate-300 px-2.5 py-0.5 rounded-lg">
                    {th ? 'ลำดับที่' : 'No.'} {pass.listPlace.no}
                  </span>
                  <span className="text-[11px] sm:text-xs font-semibold text-slate-500">{pass.listPlace.listLabel}</span>
                </p>
              ) : (
                <p className="mt-1 text-[11px] sm:text-xs font-semibold text-slate-500">
                  {th ? 'ยังไม่อยู่ในรายชื่อที่ส่งออก' : 'Not in an exported list yet'}
                </p>
              ))}
            <p className="text-xs sm:text-sm text-slate-700 font-semibold mt-0.5">{result.message}</p>
            {result.status === 'success' && !result.documentEligible && (
              <p className="mt-1 inline-block text-xs sm:text-sm font-black text-rose-700 bg-rose-100 border border-rose-300 px-2 py-0.5 rounded-md">
                {th ? 'ไม่มีสิทธิ์รับเอกสาร' : 'Not eligible for documents'}
              </p>
            )}
          </div>
        </div>
        <span className={`text-[10px] sm:text-xs font-black px-2.5 py-1 rounded-full border text-white shrink-0 whitespace-nowrap ${badge.cls}`}>
          {badge.text}
        </span>
      </div>

      {pass && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-600 font-semibold">
          <span className="font-mono text-blue-900 bg-blue-100/80 font-black px-2 py-0.5 rounded-md tracking-wider">{pass.code}</span>
          {pass.status === 'attended' && pass.checkinTime && <span>เวลาเช็คอิน {pass.checkinTime}</span>}
          {result.status === 'success' && (
            <button
              type="button"
              onClick={() => onPassAction(pass, 'undo', owner?.name || '')}
              disabled={busyPassId === pass.id}
              className="text-rose-600 hover:underline font-bold cursor-pointer disabled:opacity-50"
            >
              สแกนผิดคน กดยกเลิก
            </button>
          )}
        </div>
      )}

      {people.length > 0 && (
        <div className="space-y-2 max-h-[360px] overflow-y-auto">
          {people.map((person) => (
            <div key={person.attendanceId} className="bg-white rounded-xl border border-slate-200 p-2.5 space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-extrabold text-sm text-slate-900 truncate">{person.name}</span>
                <span className="shrink-0">
                  <MemberStatusBadge status={person.memberStatus} memberNo={person.memberNo} lang={lang} />
                </span>
              </div>
              {person.email && <div className="text-[10px] text-slate-400">{person.email}</div>}
              {person.passes.length === 0 && (
                <div className="text-[11px] text-rose-600 font-bold">
                  {person.onlineOnly ? 'ลงทะเบียนแบบออนไลน์ ไม่มีบัตรเข้างาน' : 'ไม่มีบัตรเข้างาน'}
                </div>
              )}
              {person.passes.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[11px] sm:text-xs ${
                    p.isToday ? 'bg-blue-50 border border-blue-200' : 'bg-slate-50 text-slate-400'
                  }`}
                >
                  <div className="min-w-0">
                    <div className={`font-bold truncate ${p.isToday ? 'text-slate-900' : ''}`}>{p.programName}</div>
                    <div className="font-medium">
                      {p.dateLabel} · <span className="font-mono tracking-wider">{p.code}</span>
                      {p.listPlace && (
                        <span className={`font-bold ${p.isToday ? 'text-slate-900' : ''}`}>
                          {' '}
                          · {th ? 'ลำดับที่' : 'No.'} {p.listPlace.no}
                        </span>
                      )}
                    </div>
                  </div>
                  {p.status === 'attended' ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-emerald-700 font-bold">✓ {p.checkinTime}</span>
                      <button
                        type="button"
                        onClick={() => onPassAction(p, 'undo', person.name)}
                        disabled={busyPassId === p.id}
                        className="text-rose-600 hover:underline font-bold cursor-pointer disabled:opacity-50"
                      >
                        ยกเลิก
                      </button>
                    </div>
                  ) : p.isToday ? (
                    <button
                      type="button"
                      onClick={() => onPassAction(p, 'checkin', person.name)}
                      disabled={busyPassId === p.id}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-[#4ade80] hover:bg-[#3ec424] text-[#061d08] font-black cursor-pointer active:scale-95 disabled:opacity-50"
                    >
                      {busyPassId === p.id ? '...' : 'เช็คอิน'}
                    </button>
                  ) : (
                    <span className="shrink-0 font-bold">ไม่ใช่วันนี้</span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** ป๊อปอัปเด่นชัดเต็มจอ: สมาชิกสถานะปกติที่เช็คอินการประชุมหลักสำเร็จ มีสิทธิ์รับเอกสาร */
function DocumentEligiblePopup({
  info,
  lang,
  onClose,
}: {
  info: DocumentPopupInfo | null;
  lang: string;
  onClose: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    if (!info) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [info, onClose]);

  if (!info || !mounted) return null;
  const th = lang === 'th';

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in"
      onClick={onClose}
      role="alertdialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-sm rounded-[28px] overflow-hidden bg-white shadow-[0_0_60px_rgba(74,222,128,0.55)] ring-4 ring-[#4ade80] animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-b from-emerald-500 to-emerald-700 px-6 pt-8 pb-7 text-center text-white">
          <div className="w-24 h-24 mx-auto rounded-full bg-white flex items-center justify-center shadow-lg ring-8 ring-white/30 animate-pulse">
            <FileText className="w-12 h-12 text-emerald-600 stroke-[2.5]" />
          </div>
          <h2 className="mt-5 text-3xl sm:text-4xl font-black leading-tight tracking-tight drop-shadow">
            {th ? 'มีสิทธิ์รับเอกสาร' : 'Eligible for documents'}
          </h2>
          <p className="mt-2 text-sm sm:text-base font-bold text-emerald-50">
            {th ? 'สมาชิกสถานะปกติ เช็คอินการประชุมหลักสำเร็จ' : 'Active member checked in to the main program'}
          </p>
        </div>
        <div className="px-6 py-5 space-y-3 text-center">
          {info.name && <p className="text-xl sm:text-2xl font-black text-slate-900 leading-snug">{info.name}</p>}
          <MemberStatusBadge status={info.memberStatus} memberNo={info.memberNo} lang={lang} size="lg" />
          <p className="text-sm sm:text-base font-bold text-[#0026b3]">
            {info.programName}
            <span className="text-slate-500"> · {info.dateLabel}</span>
          </p>
          <button
            type="button"
            onClick={onClose}
            autoFocus
            className="w-full mt-2 py-4 rounded-2xl bg-[#4ade80] hover:bg-[#3ec424] text-[#061d08] text-lg font-black shadow-md cursor-pointer active:scale-[0.98] transition"
          >
            {th ? 'มอบเอกสารแล้ว สแกนคนถัดไป' : 'Done, scan next'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
