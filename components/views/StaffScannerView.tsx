import React, { useState, useEffect, useRef, useCallback } from 'react';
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
} from 'lucide-react';
import { TsrmLogo } from '@/components/TsrmLogo';
import { MemberAvatar } from '@/components/MemberAvatar';
import { useLanguage } from '@/context/LanguageContext';
import { BrandCard } from '@/components/ui/brand';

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
  /** ชื่อภาษาอังกฤษ ('' = ไม่มี) */
  nameEn?: string;
  photoUrl?: string | null;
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
}

/** ประวัติการสแกนล่าสุดในเครื่องนี้ ให้เจ้าหน้าที่ย้อนดูว่าเพิ่งสแกนใครไป */
interface ScanHistoryEntry {
  id: string;
  time: string;
  status: ScanResult['status'] | 'undone';
  name: string | null;
  nameEn?: string;
  memberStatus?: MemberStatus;
  memberNo: string | null;
  programName: string | null;
  dateLabel: string | null;
  listNo: number | null;
  passId: string | null;
  message: string;
}

const SCAN_HISTORY_LIMIT = 5;
const SCAN_HISTORY_KEY = 'tsrm_staff_scan_history';

function loadScanHistory(): ScanHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const saved = JSON.parse(sessionStorage.getItem(SCAN_HISTORY_KEY) || '[]');
    return Array.isArray(saved) ? saved.slice(0, SCAN_HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

/** ชื่อภาษาอังกฤษที่ควรแสดง (ไม่แสดงถ้าว่างหรือซ้ำกับชื่อไทย) */
function englishNameOf(person?: { name: string; nameEn?: string } | null): string {
  const en = person?.nameEn?.trim() || '';
  return en && en !== person?.name.trim() ? en : '';
}

/** แปลงผลการสแกนเป็นรายการประวัติ (ผลค้นหาที่ยังไม่ได้เลือกบัตรไม่นับ) */
function historyEntryOf(result: ScanResult, owner?: StaffPerson | null): ScanHistoryEntry | null {
  if (result.status === 'select' && !result.pass) return null;
  const pass = result.pass;
  const person = owner ?? result.person ?? null;
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    time: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    status: result.status,
    name: person?.name || null,
    nameEn: englishNameOf(person),
    memberStatus: person?.memberStatus,
    memberNo: person?.memberNo ?? null,
    programName: pass?.programName || null,
    dateLabel: pass?.dateLabel || null,
    listNo: pass?.listPlace?.no ?? null,
    passId: pass?.id || null,
    message: result.message,
  };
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

/** หลังได้ผลการสแกน พักก่อนรับ QR ถัดไป */
const SCAN_COOLDOWN_MS = 700;
/** QR ใบเดิมต้องหายจากกล้องนานเท่านี้ก่อนจะอ่านซ้ำได้ (กันการ์ด "สำเร็จ" ถูกแทนด้วย "สแกนซ้ำ") */
const SAME_QR_IGNORE_MS = 5000;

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
  const [scanHistory, setScanHistory] = useState<ScanHistoryEntry[]>(loadScanHistory);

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
      sessionStorage.removeItem(SCAN_HISTORY_KEY);
    }
    setScanHistory([]);
    setIsAuthenticated(false);
    setActiveMeeting(null);
    setStaffToken('');
    setPin('');
    setLastResult(null);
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

  // ล็อกระหว่างประมวลผล: ตั้งค่า ref ทันที ไม่รอหน้าจอวาดใหม่ กันกล้องส่งภาพเดิมเข้ามาซ้อน 2 ครั้ง
  const isProcessingRef = useRef(false);
  // QR ล่าสุดที่กล้องอ่าน: บัตรที่ยังถือค้างหน้ากล้องไม่ต้องส่งไปเช็คอินซ้ำ
  const lastCameraScanRef = useRef<{ code: string; seenAt: number } | null>(null);

  const pushHistory = useCallback((result: ScanResult, owner?: StaffPerson | null) => {
    const entry = historyEntryOf(result, owner);
    if (!entry) return;
    setScanHistory((prev) => {
      const next = [entry, ...prev].slice(0, SCAN_HISTORY_LIMIT);
      sessionStorage.setItem(SCAN_HISTORY_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // ยกเลิกการเช็คอิน: ทำเครื่องหมายในประวัติ ไม่ลบทิ้ง
  const markHistoryUndone = useCallback((passId: string) => {
    setScanHistory((prev) => {
      const next = prev.map((e) => (e.passId === passId && e.status === 'success' ? { ...e, status: 'undone' as const } : e));
      sessionStorage.setItem(SCAN_HISTORY_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // Real Database Scan Processing Function
  const handleProcessScan = useCallback(async (decodedText: string) => {
    const trimmed = (decodedText || '').trim();
    if (!trimmed) return;

    isProcessingRef.current = true;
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

        const result: ScanResult = {
          status: json.status,
          message: json.message,
          query: trimmed,
          pass: json.pass,
          person: json.person,
          candidates: json.candidates,
        };
        setLastResult(result);
        pushHistory(result);
        if (json.stats) setStats(json.stats);
      } else {
        playBeepSound('error');
        const result: ScanResult = { status: 'invalid', message: json.error || t.staff.unidentified, query: trimmed };
        setLastResult(result);
        pushHistory(result);
      }
    } catch (err) {
      console.error('Scan processing error:', err);
      playBeepSound('error');
      const result: ScanResult = {
        status: 'invalid',
        message: 'เชื่อมต่อระบบไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วสแกนใหม่',
        query: trimmed,
      };
      setLastResult(result);
      pushHistory(result);
    } finally {
      // พักสั้น ๆ ก่อนรับ QR ถัดไป (QR ใบเดิมกันด้วย lastCameraScanRef แล้ว)
      setTimeout(() => {
        isProcessingRef.current = false;
        setIsProcessing(false);
      }, SCAN_COOLDOWN_MS);
    }
  }, [staffToken, t.staff.unidentified, clearStaffSession, pushHistory]);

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
        if (updated) {
          const owner =
            [lastResult?.person, ...(lastResult?.candidates || [])].find((p) => p?.passes.some((x) => x.id === updated.id)) || null;
          pushHistory(
            { status: json.status === 'success' ? 'success' : json.status, message: json.message, query: updated.code, pass: updated },
            owner
          );
        }
      } else {
        markHistoryUndone(pass.id);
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
            const code = (decodedText || '').trim();
            const now = Date.now();
            const last = lastCameraScanRef.current;
            // QR ใบเดิมที่ยังอยู่หน้ากล้อง: ข้ามและต่อเวลา จนกว่าจะหายจากกล้องเกิน SAME_QR_IGNORE_MS
            if (last && last.code === code && now - last.seenAt < SAME_QR_IGNORE_MS) {
              last.seenAt = now;
              return;
            }
            if (isProcessingRef.current) return;
            lastCameraScanRef.current = { code, seenAt: now };
            handleProcessScanRef.current(code);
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
        <div className="w-8 h-8 border-4 border-brand-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Render PIN Passcode Entry Guard Screen if not authenticated
  if (!isAuthenticated) {
    return (
      <div className="flex-1 flex flex-col justify-between animate-fade-in min-h-[640px]">
        {/* Header Blue Card Section */}
        <div className="bg-brand-500 text-white px-5 sm:px-7 pt-6 sm:pt-8 pb-8 sm:pb-10 rounded-b-[32px] sm:rounded-b-[40px] shadow-xl relative overflow-hidden">
          <div className="absolute -top-12 -right-12 w-48 h-48 bg-blossom-300/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 -left-12 w-44 h-44 bg-brand-600/40 rounded-full blur-2xl pointer-events-none" />

          <div className="relative z-10 space-y-3">
            <div className="flex items-center justify-between gap-1.5 sm:gap-3">
              <div
                onClick={handleBackToLogin}
                className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 cursor-pointer group hover:opacity-90 transition"
                title="กลับสู่หน้าเข้าสู่ระบบ / Back to Login"
              >
                <TsrmLogo className="w-8 h-8 sm:w-11 sm:h-11 ring-2 ring-blossom-300/40 shadow-sm shrink-0 group-hover:scale-105 transition-transform" />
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
                className="flex items-center gap-0.5 xs:gap-1 glass-on-color hover:bg-white/25 text-white px-1.5 xs:px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[10px] xs:text-[11px] sm:text-xs md:text-sm font-extrabold transition cursor-pointer active:scale-95 shrink-0"
                title="Switch Language / สลับภาษา"
              >
                <Globe className="w-3 h-3 xs:w-3.5 xs:h-3.5 text-blue-200 shrink-0" />
                <span className={lang === 'th' ? 'text-white font-black' : 'text-blue-200/60'}>TH</span>
                <span className="text-white/40 font-normal">|</span>
                <span className={lang === 'en' ? 'text-white font-black' : 'text-blue-200/60'}>EN</span>
              </button>
            </div>

            <div className="pt-2 text-center space-y-2">
              <div className="w-14 h-14 glass-on-color rounded-2xl flex items-center justify-center mx-auto">
                <Lock className="w-7 h-7 text-blossom-300" />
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
                  ? 'border-brand-600 bg-brand-600 text-white shadow-md scale-105'
                  : pin.length === index
                    ? 'border-brand-600 bg-blue-50/80 text-blue-900 animate-pulse'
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
            <p className="text-[11px] text-brand-600 font-bold text-center pb-2 animate-pulse flex items-center justify-center gap-1.5">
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
      <div className="bg-brand-500 text-white px-4 sm:px-7 pt-4 sm:pt-6 pb-5 sm:pb-7 rounded-b-[32px] sm:rounded-b-[40px] shadow-xl relative overflow-hidden">
        {/* Glowing Green & Blue Ambient Accents */}
        <div className="absolute -top-12 -right-12 w-48 h-48 bg-blossom-300/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 -left-12 w-44 h-44 bg-brand-600/40 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 space-y-2.5">
          <div className="flex items-center justify-between gap-1.5 sm:gap-3">
            <div
              onClick={handleBackToLogin}
              className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 cursor-pointer group hover:opacity-90 transition"
              title="กลับสู่หน้าเข้าสู่ระบบ / Back to Login"
            >
              <TsrmLogo className="w-8 h-8 sm:w-11 sm:h-11 ring-2 ring-blossom-300/40 shadow-sm shrink-0 group-hover:scale-105 transition-transform" />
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
                className="flex items-center gap-0.5 xs:gap-1 glass-on-color hover:bg-white/25 text-white px-1.5 xs:px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[10px] xs:text-[11px] sm:text-xs md:text-sm font-extrabold transition cursor-pointer active:scale-95 shrink-0"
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
              <span className="bg-blossom-300 text-brand-950 text-[9px] sm:text-[10px] font-black px-2 py-0.5 rounded-md shadow-xs flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 stroke-[2.5]" />
                <span>จุดเช็คอินสตาฟ</span>
              </span>
              {activeMeeting?.id && (
                <span className="glass-on-color text-white font-mono text-[9px] sm:text-[10px] font-extrabold px-2 py-0.5 rounded-md">
                  {activeMeeting.id}
                </span>
              )}
            </div>

            <h1 className="text-base sm:text-lg font-black text-white tracking-tight leading-snug truncate" title={activeMeeting?.name || t.staff.title}>
              {activeMeeting?.name || t.staff.title}
            </h1>

            {activeMeeting?.location && (
              <p className="text-[11px] text-blue-100/80 leading-tight flex items-center gap-1 mt-0.5 truncate" title={activeMeeting.location}>
                <MapPin className="w-3 h-3 text-blossom-300 shrink-0" />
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
          <div className="bg-gradient-to-r from-blue-50/60 via-white to-emerald-50/50 border-l-4 border-l-brand-600 border-y border-r border-slate-200/90 rounded-2xl sm:rounded-3xl p-3 sm:p-4 flex items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-brand-600 text-white flex items-center justify-center shadow-xs ring-2 ring-blossom-300/30 shrink-0">
                <Users className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-[11px] sm:text-xs text-slate-500 font-extrabold whitespace-nowrap">{t.staff.statsTotal}</p>
                  <button
                    type="button"
                    onClick={() => fetchMeetingStats(staffToken)}
                    disabled={isRefreshingStats}
                    className="text-slate-400 hover:text-brand-600 transition cursor-pointer p-0.5"
                    title="รีเฟรชสถิติล่าสุด"
                  >
                    <RefreshCw className={`w-3 h-3 ${isRefreshingStats ? 'animate-spin text-brand-600' : ''}`} />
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
              <span className="inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-black text-slate-950 bg-gradient-to-r from-blossom-300 via-blossom-400 to-blossom-300 px-2.5 sm:px-4 py-1 sm:py-1.5 rounded-full shadow-[0_0_18px_rgba(243,169,201,0.6)] border border-[#86efac] animate-neon-pulse cursor-default whitespace-nowrap">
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
          <div className="relative rounded-3xl overflow-hidden bg-slate-950 border-2 border-blossom-300/60 aspect-square max-h-[300px] mx-auto flex items-center justify-center shadow-[0_0_25px_rgba(243,169,201,0.15)]">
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
                  className="px-5 py-2.5 bg-cta text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer active:scale-95"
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
                  <div className="w-48 h-48 sm:w-52 sm:h-52 border-2 border-blossom-300 rounded-3xl relative shadow-[0_0_35px_rgba(243,169,201,0.4)] animate-pulse-glow">
                    {/* Animated Scanner Laser */}
                    <div className="w-full h-0.5 bg-blossom-300 shadow-[0_0_18px_#f3a9c9] absolute animate-scan-laser" />
                  </div>
                </div>

                {isProcessing && (
                  <div className="absolute inset-0 bg-brand-600/90 backdrop-blur-xs flex items-center justify-center text-xs sm:text-sm font-bold text-blossom-300 z-10 animate-scale-up gap-2">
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
                : 'bg-cta text-white border-transparent shadow-md'
                }`}
            >
              {isCameraOn ? <VideoOff className="w-4 h-4 text-rose-600" /> : <Video className="w-4 h-4 text-white" />}
              <span>{isCameraOn ? t.staff.cameraOn : t.staff.cameraOff}</span>
            </button>
          </div>

          {/* Manual Code Search Fallback Input */}
          <form onSubmit={handleManualCheckIn} className="space-y-1.5">
            <label className="text-[11px] sm:text-xs font-extrabold text-slate-600 block">
              {lang === 'th' ? 'สแกนไม่ได้: กรอกรหัสบัตร 6 ตัว หรือค้นหาด้วยชื่อ เลขสมาชิก เบอร์โทร' : t.staff.manualTitle}
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1 bg-white border border-slate-200 focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20 rounded-2xl flex items-center px-3 sm:px-3.5 shadow-2xs transition min-w-0">
                <Search className="w-4 h-4 text-brand-600 mr-2 shrink-0" />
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
                    : 'bg-cta text-white cursor-pointer active:scale-95'
                }`}
              >
                {t.staff.checkInButton}
              </button>
            </div>
          </form>

          {/* ผลการสแกน / ค้นหา */}
          {lastResult && (
            <ScanResultCard
              result={lastResult}
              lang={lang}
              busyPassId={busyPassId}
              onPassAction={handlePassAction}
            />
          )}

          {scanHistory.length > 0 && <ScanHistoryList entries={scanHistory} lang={lang} />}
        </div>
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

const HISTORY_STATUS: Record<ScanHistoryEntry['status'], { th: string; en: string; cls: string }> = {
  success: { th: 'สำเร็จ', en: 'Checked in', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  duplicate: { th: 'สแกนซ้ำ', en: 'Duplicate', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
  select: { th: 'ค้นหา', en: 'Search', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
  invalid: { th: 'ใช้ไม่ได้', en: 'Invalid', cls: 'bg-rose-100 text-rose-800 border-rose-300' },
  undone: { th: 'ยกเลิกแล้ว', en: 'Undone', cls: 'bg-slate-100 text-slate-600 border-slate-300' },
};

/** ประวัติการสแกนล่าสุด 5 รายการ (ใหม่สุดอยู่บน) */
function ScanHistoryList({ entries, lang }: { entries: ScanHistoryEntry[]; lang: string }) {
  const th = lang === 'th';
  return (
    <BrandCard
      title={th ? `สแกนล่าสุด ${entries.length} รายการ` : `Last ${entries.length} scans`}
      icon={Clock}
      bodyClassName="px-3 sm:px-4 py-1"
    >
      <ul className="divide-y divide-slate-100">
        {entries.map((e) => {
          const st = HISTORY_STATUS[e.status];
          return (
            <li key={e.id} className={`flex items-center gap-2 py-2 ${e.status === 'undone' ? 'opacity-60' : ''}`}>
              <span className="font-mono text-[11px] text-slate-500 shrink-0 w-[58px]">{e.time}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`font-bold text-sm text-slate-900 truncate ${e.status === 'undone' ? 'line-through' : ''}`}>
                    {e.name || e.message}
                  </span>
                  {e.name && (
                    <span className="shrink-0">
                      <MemberStatusBadge status={e.memberStatus} memberNo={e.memberNo} lang={lang} />
                    </span>
                  )}
                </div>
                {e.nameEn && <div className="text-[11px] text-slate-500 font-semibold truncate leading-tight">{e.nameEn}</div>}
                {e.programName && (
                  <div className="text-[11px] text-slate-500 font-medium truncate">
                    {e.listNo !== null ? (
                      <span className="font-black text-slate-900">
                        {th ? 'ลำดับที่' : 'No.'} {e.listNo}
                      </span>
                    ) : (
                      <span className="font-black text-amber-800">{th ? 'ไม่อยู่ในรายชื่อ' : 'Not listed'}</span>
                    )}
                    {' · '}
                    {e.programName} · {e.dateLabel}
                  </div>
                )}
              </div>
              <span className={`text-[10px] sm:text-xs font-black px-2 py-0.5 rounded-full border shrink-0 whitespace-nowrap ${st.cls}`}>
                {th ? st.th : st.en}
              </span>
            </li>
          );
        })}
      </ul>
    </BrandCard>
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
    success: { text: th ? 'เช็คอินสำเร็จ' : 'Checked in', cls: 'bg-emerald-600 border-emerald-700' },
    duplicate: { text: th ? 'สแกนซ้ำ' : 'Duplicate', cls: 'bg-amber-500 border-amber-600' },
    select: { text: th ? 'เลือกบัตร' : 'Select pass', cls: 'bg-amber-500 border-amber-600' },
    invalid: { text: th ? 'ใช้ไม่ได้' : 'Invalid', cls: 'bg-rose-600 border-rose-700' },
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

  const statusBadge = (
    <span className={`inline-flex items-center gap-1 text-xs sm:text-sm font-black px-3 py-1 rounded-full border text-white shrink-0 whitespace-nowrap ${badge.cls}`}>
      {result.status === 'success' && <UserCheck className="w-4 h-4 shrink-0" />}
      {(result.status === 'duplicate' || result.status === 'select') && <AlertTriangle className="w-4 h-4 shrink-0" />}
      {result.status === 'invalid' && <XCircle className="w-4 h-4 shrink-0" />}
      {badge.text}
    </span>
  );

  return (
    <div className={`rounded-2xl p-3.5 sm:p-4 border ring-2 animate-scale-up shadow-sm space-y-3 ${tone}`}>
      {/* เรียงตามความสำคัญหน้างาน: ลำดับรายชื่อ / รูป ประเภทสมาชิก สถานะ ชื่อ / รายการ */}
      {pass &&
        (pass.listPlace ? (
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-2xl sm:text-3xl font-black text-slate-900 bg-white border-2 border-slate-300 px-3 py-0.5 rounded-xl leading-tight">
              {th ? 'ลำดับที่' : 'No.'} {pass.listPlace.no}
            </span>
            <span className="text-[11px] sm:text-xs font-semibold text-slate-500">{pass.listPlace.listLabel}</span>
          </div>
        ) : pass.status !== 'void' ? (
          // ไม่มีชื่อในใบรายชื่อ: เน้นให้เห็นชัดหน้างานที่คนเยอะ
          <p className="flex w-fit items-center gap-1.5 text-lg sm:text-xl font-black text-amber-900 bg-amber-100 border-2 border-amber-400 px-3 py-1 rounded-xl leading-tight">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <span>{th ? 'ยังไม่อยู่ในรายชื่อที่ส่งออก' : 'Not in an exported list yet'}</span>
          </p>
        ) : null)}

      {/* รูป | ประเภทสมาชิก + สถานะเช็คอิน / ชื่อ */}
      {owner ? (
        <div className="flex items-center gap-3">
          <MemberAvatar
            photoUrl={owner.photoUrl}
            name={owner.name}
            size="xl"
            roundedClassName="rounded-full"
            className="ring-2 ring-white shadow-sm"
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <MemberStatusBadge status={owner.memberStatus} memberNo={owner.memberNo} lang={lang} size="lg" />
              {statusBadge}
            </div>
            <div>
              <h4 className="font-black text-xl sm:text-2xl leading-tight text-slate-900 text-balance">{owner.name}</h4>
              {englishNameOf(owner) && (
                <p className="font-bold text-sm sm:text-base leading-tight text-slate-500 text-balance mt-0.5">{englishNameOf(owner)}</p>
              )}
            </div>
          </div>
        </div>
      ) : (
        statusBadge
      )}

      {/* สำเร็จ: ป้ายบอกพอแล้ว กรณีอื่นต้องอ่านรายละเอียด */}
      {result.status !== 'success' && (
        <p className="text-xs sm:text-sm text-slate-700 font-semibold leading-snug">{result.message}</p>
      )}

      {pass && (
        <p className="text-lg sm:text-xl font-black text-brand-600 leading-tight">
          {pass.programName}
          <span className="text-slate-600 font-bold text-base sm:text-lg"> · {pass.dateLabel}</span>
        </p>
      )}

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
                <span className="font-black text-base text-slate-900 truncate">{person.name}</span>
                <span className="shrink-0">
                  <MemberStatusBadge status={person.memberStatus} memberNo={person.memberNo} lang={lang} />
                </span>
              </div>
              {englishNameOf(person) && (
                <div className="text-xs font-semibold text-slate-500 leading-tight -mt-1">{englishNameOf(person)}</div>
              )}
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
                      {p.listPlace ? (
                        <span className={`font-bold ${p.isToday ? 'text-slate-900' : ''}`}>
                          {' '}
                          · {th ? 'ลำดับที่' : 'No.'} {p.listPlace.no}
                        </span>
                      ) : (
                        p.isToday && (
                          <span className="ml-1 inline-block font-black text-amber-900 bg-amber-100 border border-amber-400 px-1.5 rounded">
                            {th ? 'ไม่อยู่ในรายชื่อ' : 'Not listed'}
                          </span>
                        )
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
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-cta text-white font-black cursor-pointer active:scale-95 disabled:opacity-50"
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
