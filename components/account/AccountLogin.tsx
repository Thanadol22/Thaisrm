'use client';

import React, { useEffect, useState } from 'react';
import { ArrowLeft, LogIn, Mail, RotateCw, ShieldCheck } from 'lucide-react';
import { Alert, accountRequest, errorMessage, inputClass, primaryButtonClass } from '@/components/account/accountUi';

/** email = กรอกอีเมลแล้วขอรหัส / otp = กรอกรหัสแล้วเข้าสู่ระบบทันที */
type Step = 'email' | 'otp';

const RESEND_COOLDOWN_SECONDS = 60;

/**
 * เข้าสู่ระบบหน้า /account: กรอกอีเมล → รหัส 6 หลักทางอีเมล → เข้าเมนูบัญชี
 * ขอรหัสใหม่ทุกครั้งที่เข้าสู่ระบบ ไม่มีรหัสผ่าน (แผนเดิมเก็บไว้ใน docs/ACCOUNT_LOGIN_PLAN.md)
 */
export function AccountLogin({ onLoggedIn, notice }: { onLoggedIn: () => void; notice?: string | null }) {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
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
    setOtp('');
  };

  // ฟอร์มปิดตัวตรวจของเบราว์เซอร์ (noValidate) เพราะข้อความของเบราว์เซอร์ขึ้นตามภาษาเครื่อง ระบบตรวจและแจ้งเป็นภาษาไทยเอง
  const emailProblem = () =>
    !email.trim() ? 'กรุณากรอกอีเมล' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? 'รูปแบบอีเมลไม่ถูกต้อง' : '';

  const requestOtp = () =>
    run(async () => {
      const data = await accountRequest('/api/account/request-otp', { body: { email } });
      setInfo(data.message || '');
      setCooldown(RESEND_COOLDOWN_SECONDS);
      if (step !== 'otp') goTo('otp');
    });

  const submitEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = emailProblem();
    if (problem) return setError(problem);
    requestOtp();
  };

  const submitOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(otp.trim())) return setError('กรุณากรอกรหัสยืนยันเป็นตัวเลข 6 หลัก');
    run(async () => {
      await accountRequest('/api/account/verify-otp', { body: { email, otp } });
      onLoggedIn();
    });
  };

  const backToLogin = (
    <button
      type="button"
      onClick={() => {
        setInfo('');
        goTo('email');
      }}
      className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-brand-600 cursor-pointer"
    >
      <ArrowLeft className="w-4 h-4" />
      เปลี่ยนอีเมล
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

  const helpNote = (
    <p className="text-xs text-slate-500 text-center leading-relaxed text-pretty">
      ไม่พบรหัสในกล่องจดหมาย กรุณาตรวจสอบในจดหมายขยะ
      <br />
      หากยังไม่พบ หรือไม่มีอีเมลในระบบ กรุณาติดต่อสมาคมฯ
    </p>
  );

  const titles: Record<Step, { title: string; lead: string; Icon: React.ElementType }> = {
    email: {
      title: 'เข้าสู่ระบบ',
      lead: 'สำหรับสมาชิกและบริษัท กรอกอีเมลที่ลงทะเบียนไว้กับสมาคมฯ ระบบจะส่งรหัส 6 หลักไปที่อีเมลนี้',
      Icon: LogIn,
    },
    otp: { title: 'กรอกรหัสยืนยัน', lead: `กรอกรหัส 6 หลักที่ส่งไปที่ ${email}`, Icon: ShieldCheck },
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

      {notice && step === 'email' && <Alert type="info">{notice}</Alert>}
      {info && <Alert type="success">{info}</Alert>}
      {error && <Alert type="error">{error}</Alert>}

      {step === 'email' && (
        <form onSubmit={submitEmail} noValidate className="space-y-4">
          {emailField}
          <button type="submit" disabled={loading || !email} className={`${primaryButtonClass} w-full`}>
            {loading ? <RotateCw className="w-5 h-5 animate-spin" /> : <Mail className="w-5 h-5" />}
            ส่งรหัสเข้าสู่ระบบ
          </button>
          {helpNote}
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
            เข้าสู่ระบบ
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
          {helpNote}
        </form>
      )}
    </div>
  );
}
