'use client';

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, LogIn, Mail, RotateCw, ShieldCheck, UserPlus } from 'lucide-react';
import { PASSWORD_MIN_LENGTH } from '@/lib/accountIdle';
import {
  Alert,
  AccountRequestError,
  accountRequest,
  errorMessage,
  inputClass,
  primaryButtonClass,
} from '@/components/account/accountUi';

/** login = อีเมล + รหัสผ่าน / setup_email → otp → set_password = เข้าครั้งแรกหรือลืมรหัสผ่าน */
type Step = 'login' | 'setup_email' | 'otp' | 'set_password';
type SetupMode = 'first' | 'reset';

const RESEND_COOLDOWN_SECONDS = 60;

/**
 * เข้าสู่ระบบหน้า /account
 * - entry 'login' (ลิงก์จากหน้า login): อีเมลและรหัสผ่านในหน้าเดียว
 * - entry 'setup' (ลิงก์ตั้งรหัสผ่าน /account/setup) และลืมรหัสผ่าน:
 *   กรอกอีเมล → รหัสยืนยันทางอีเมล → ตั้งรหัสผ่าน → เข้าเมนูบัญชีทันที
 */
export function AccountLogin({ onLoggedIn, notice, entry = 'login' }: {
  onLoggedIn: () => void;
  notice?: string | null;
  entry?: 'login' | 'setup';
}) {
  // session หมดอายุ (มีข้อความแจ้ง) กลับไปหน้าอีเมลกับรหัสผ่านเสมอ
  const [step, setStep] = useState<Step>(entry === 'setup' && !notice ? 'setup_email' : 'login');
  const [mode, setMode] = useState<SetupMode>('first');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const run = async (fn: () => Promise<void>) => {
    setLoading(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err, 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง'));
    } finally {
      setLoading(false);
    }
  };

  const goTo = (next: Step) => {
    setStep(next);
    setError('');
    setPassword('');
    setConfirmPassword('');
    setOtp('');
  };

  const startSetup = (nextMode: SetupMode) => {
    setMode(nextMode);
    setInfo('');
    goTo('setup_email');
  };

  // ฟอร์มปิดตัวตรวจของเบราว์เซอร์ (noValidate) เพราะข้อความของเบราว์เซอร์ขึ้นตามภาษาเครื่อง ระบบตรวจและแจ้งเป็นภาษาไทยเอง
  const emailProblem = () =>
    !email.trim() ? 'กรุณากรอกอีเมล' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? 'รูปแบบอีเมลไม่ถูกต้อง' : '';

  const submitLogin = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = emailProblem() || (!password ? 'กรุณากรอกรหัสผ่าน' : '');
    if (problem) return setError(problem);
    run(async () => {
      await accountRequest('/api/account/login', { body: { email, password } });
      onLoggedIn();
    });
  };

  const requestOtp = () =>
    run(async () => {
      const data = await accountRequest('/api/account/request-otp', { body: { email } });
      setInfo(data.message || '');
      setCooldown(RESEND_COOLDOWN_SECONDS);
      if (step !== 'otp') goTo('otp');
    });

  const submitSetupEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = emailProblem();
    if (problem) return setError(problem);
    requestOtp();
  };

  const submitOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(otp.trim())) return setError('กรุณากรอกรหัสยืนยันเป็นตัวเลข 6 หลัก');
    run(async () => {
      const data = await accountRequest('/api/account/verify-otp', { body: { email, otp } });
      setSetupToken(data.setupToken);
      setInfo('');
      goTo('set_password');
    });
  };

  const submitNewPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < PASSWORD_MIN_LENGTH) return setError(`รหัสผ่านต้องมีอย่างน้อย ${PASSWORD_MIN_LENGTH} ตัวอักษร`);
    if (password !== confirmPassword) return setError('รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน');
    run(async () => {
      try {
        await accountRequest('/api/account/set-password', { body: { setupToken, password, confirmPassword } });
      } catch (err) {
        if (err instanceof AccountRequestError && err.data.expired) {
          setInfo('');
          goTo('setup_email');
        }
        throw err;
      }
      onLoggedIn();
    });
  };

  const passwordToggle = (
    <button
      type="button"
      onClick={() => setShowPassword((v) => !v)}
      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800 cursor-pointer"
      aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
    >
      {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
    </button>
  );

  const backToLogin = (
    <button
      type="button"
      onClick={() => {
        setInfo('');
        goTo('login');
      }}
      className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-brand-600 cursor-pointer"
    >
      <ArrowLeft className="w-4 h-4" />
      กลับไปหน้าเข้าสู่ระบบ
    </button>
  );

  const emailField = (
    <label className="block space-y-1.5">
      <span className="text-sm font-bold text-slate-700">อีเมล</span>
      <div className="relative">
        <Mail className="w-5 h-5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value.trim())}
          placeholder="เช่น doctor@hospital.com"
          className={`${inputClass} pl-10`}
        />
      </div>
    </label>
  );

  const setupTitle = mode === 'first' ? 'ตั้งรหัสผ่านเข้าสู่ระบบ' : 'ลืมรหัสผ่าน';
  const titles: Record<Step, { title: string; lead: string; Icon: React.ElementType }> = {
    login: { title: 'เข้าสู่ระบบ', lead: 'สำหรับสมาชิกและบริษัท', Icon: LogIn },
    setup_email: {
      title: setupTitle,
      lead: 'กรอกอีเมลที่ลงทะเบียนไว้กับสมาคมฯ ระบบจะส่งรหัสยืนยัน 6 หลักไปที่อีเมลนี้',
      Icon: mode === 'first' ? UserPlus : KeyRound,
    },
    otp: { title: 'กรอกรหัสยืนยัน', lead: `กรอกรหัส 6 หลักที่ส่งไปที่ ${email}`, Icon: ShieldCheck },
    set_password: {
      title: mode === 'first' ? 'ตั้งรหัสผ่าน' : 'ตั้งรหัสผ่านใหม่',
      lead: 'ใช้อีเมลและรหัสผ่านนี้เข้าสู่ระบบครั้งถัดไป',
      Icon: KeyRound,
    },
  };
  const { title, lead, Icon } = titles[step];

  return (
    <div className="w-full max-w-md mx-auto bg-white rounded-3xl border border-slate-200 shadow-xl p-6 sm:p-8 space-y-5">
      <div className="text-center space-y-2">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center">
          <Icon className="w-7 h-7 text-brand-600" />
        </div>
        <h1 className="text-xl sm:text-2xl font-black text-slate-900">{title}</h1>
        <p className="text-sm text-slate-600 leading-relaxed break-words">{lead}</p>
      </div>

      {notice && step === 'login' && <Alert type="info">{notice}</Alert>}
      {info && <Alert type="success">{info}</Alert>}
      {error && <Alert type="error">{error}</Alert>}

      {step === 'login' && (
        <form onSubmit={submitLogin} noValidate className="space-y-4">
          {emailField}
          <label className="block space-y-1.5">
            <span className="text-sm font-bold text-slate-700">รหัสผ่าน</span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputClass} pr-12`}
              />
              {passwordToggle}
            </div>
          </label>
          <button type="submit" disabled={loading || !email || !password} className={`${primaryButtonClass} w-full`}>
            {loading ? <RotateCw className="w-5 h-5 animate-spin" /> : <LogIn className="w-5 h-5" />}
            เข้าสู่ระบบ
          </button>
          <div className="flex justify-end text-sm font-bold">
            <button type="button" onClick={() => startSetup('reset')} className="text-brand-600 hover:underline cursor-pointer">
              ลืมรหัสผ่าน
            </button>
          </div>
          <p className="text-xs text-slate-500 text-center leading-relaxed">
            หากไม่มีอีเมลในระบบหรือไม่ได้รับรหัสยืนยัน กรุณาติดต่อสมาคมฯ
          </p>
        </form>
      )}

      {step === 'setup_email' && (
        <form onSubmit={submitSetupEmail} noValidate className="space-y-4">
          {emailField}
          <button type="submit" disabled={loading || !email} className={`${primaryButtonClass} w-full`}>
            {loading ? <RotateCw className="w-5 h-5 animate-spin" /> : <Mail className="w-5 h-5" />}
            ส่งรหัสยืนยัน
          </button>
          <div className="flex justify-center">{backToLogin}</div>
        </form>
      )}

      {step === 'otp' && (
        <form onSubmit={submitOtp} noValidate className="space-y-4">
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
            {loading ? <RotateCw className="w-5 h-5 animate-spin" /> : <ShieldCheck className="w-5 h-5" />}
            ยืนยันรหัส
          </button>
          <div className="flex items-center justify-between gap-2">
            {backToLogin}
            <button
              type="button"
              disabled={loading || cooldown > 0}
              onClick={requestOtp}
              className="text-sm font-bold text-brand-600 hover:underline cursor-pointer disabled:opacity-50 disabled:no-underline"
            >
              {cooldown > 0 ? `ขอรหัสใหม่ได้ใน ${cooldown} วินาที` : 'ขอรหัสใหม่'}
            </button>
          </div>
        </form>
      )}

      {step === 'set_password' && (
        <form onSubmit={submitNewPassword} noValidate className="space-y-4">
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <label className="block space-y-1.5">
            <span className="text-sm font-bold text-slate-700">รหัสผ่าน</span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                autoFocus
                minLength={PASSWORD_MIN_LENGTH}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputClass} pr-12`}
              />
              {passwordToggle}
            </div>
            <span className="block text-xs text-slate-500">อย่างน้อย {PASSWORD_MIN_LENGTH} ตัวอักษร</span>
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-bold text-slate-700">ยืนยันรหัสผ่าน</span>
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={inputClass}
            />
            {confirmPassword && confirmPassword !== password && (
              <span className="block text-xs font-semibold text-rose-600">รหัสผ่านไม่ตรงกัน</span>
            )}
          </label>
          <button type="submit" disabled={loading || !password || !confirmPassword} className={`${primaryButtonClass} w-full`}>
            {loading ? <RotateCw className="w-5 h-5 animate-spin" /> : <KeyRound className="w-5 h-5" />}
            บันทึกรหัสผ่านและเข้าสู่ระบบ
          </button>
        </form>
      )}
    </div>
  );
}
