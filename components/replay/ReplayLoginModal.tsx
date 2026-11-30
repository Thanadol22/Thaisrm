'use client';

/**
 * หน้าต่างเข้าสู่ระบบของหน้ารับชมวิดีโอย้อนหลัง: อีเมล → รหัส 6 หลักทางอีเมล (แบบเดียวกับ /account)
 * ต่างกันที่เซิร์ฟเวอร์ตรวจเฉพาะอีเมลของสมาชิกสถานะปกติที่ลงทะเบียนการประชุมหลักของรอบนี้
 */

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Mail, MonitorPlay, ShieldCheck } from 'lucide-react';
import { BrandAlert, BrandButton, BrandModal, brandInputClass } from '@/components/ui/brand';

type Step = 'email' | 'otp';

const RESEND_COOLDOWN_SECONDS = 60;

type ApiReply = { success?: boolean; message?: string };

async function postJson(url: string, body: unknown): Promise<{ ok: boolean; data: ApiReply }> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data?.success !== false, data };
  } catch {
    return {
      ok: false,
      data: { message: 'เชื่อมต่อระบบไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่' },
    };
  }
}

export function ReplayLoginModal({
  isOpen,
  meetingId,
  meetingName,
  onClose,
  onLoggedIn,
}: {
  isOpen: boolean;
  meetingId: string;
  meetingName: string;
  onClose: () => void;
  onLoggedIn: () => void;
}) {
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

  const goTo = (next: Step) => {
    setStep(next);
    setError('');
    setOtp('');
  };

  const apiBase = `/api/replay/${encodeURIComponent(meetingId)}`;

  const requestOtp = async () => {
    setLoading(true);
    setError('');
    const { ok, data } = await postJson(`${apiBase}/request-otp`, { email });
    setLoading(false);
    if (!ok) {
      setError(data?.message || 'ส่งรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      return;
    }
    setInfo(data?.message || 'ส่งรหัสยืนยันไปที่อีเมลแล้ว');
    setCooldown(RESEND_COOLDOWN_SECONDS);
    if (step !== 'otp') goTo('otp');
  };

  const submitEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return setError('กรุณากรอกอีเมล');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('รูปแบบอีเมลไม่ถูกต้อง');
    requestOtp();
  };

  const submitOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(otp.trim())) return setError('กรุณากรอกรหัสยืนยันเป็นตัวเลข 6 หลัก');
    setLoading(true);
    setError('');
    const { ok, data } = await postJson(`${apiBase}/verify-otp`, {
      email,
      otp,
    });
    setLoading(false);
    if (!ok) {
      setError(data?.message || 'รหัสยืนยันไม่ถูกต้อง กรุณาลองใหม่');
      return;
    }
    setStep('email');
    setOtp('');
    setInfo('');
    onLoggedIn();
  };

  const helpNote = (
    <p className="text-xs text-slate-500 text-center leading-relaxed text-pretty">
      ไม่พบรหัสในกล่องจดหมาย กรุณาตรวจสอบในจดหมายขยะ
      <br />
      หากลงทะเบียนแล้วแต่เข้าไม่ได้ กรุณาติดต่อสมาคมฯ
    </p>
  );

  const isEmail = step === 'email';
  const Icon = isEmail ? MonitorPlay : ShieldCheck;

  return (
    <BrandModal isOpen={isOpen} variant="plain" title={isEmail ? 'เข้าสู่ระบบเพื่อรับชม' : 'กรอกรหัสยืนยัน'} onClose={onClose} className="space-y-5">
      <div className="text-center space-y-2">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-brand-50 border border-brand-100 flex items-center justify-center">
          <Icon className="w-7 h-7 text-brand-600" aria-hidden="true" />
        </div>
        <h2 id="replay-login-title" className="text-xl sm:text-2xl font-black text-slate-900 leading-tight text-balance">
          {isEmail ? 'เข้าสู่ระบบเพื่อรับชม' : 'กรอกรหัสยืนยัน'}
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed break-words text-pretty">
          {isEmail ? (
            <>
              สำหรับสมาชิกที่ลงทะเบียนการประชุมหลัก <strong className="text-slate-900">{meetingName}</strong> เท่านั้น กรอกอีเมลในบัญชีสมาชิกของท่าน
              ระบบจะส่งรหัส 6 หลักไปที่อีเมลนี้
            </>
          ) : (
            `กรอกรหัส 6 หลักที่ส่งไปที่ ${email}`
          )}
        </p>
      </div>

      {info && !error && <BrandAlert type="success">{info}</BrandAlert>}
      {error && <BrandAlert type="error">{error}</BrandAlert>}

      {isEmail ? (
        <form onSubmit={submitEmail} noValidate className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-sm font-bold text-slate-700">อีเมลในบัญชีสมาชิก</span>
            <div className="relative">
              <Mail className="w-5 h-5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="email"
                autoComplete="email"
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value.trim())}
                placeholder="เช่น doctor@hospital.com"
                className={`${brandInputClass} pl-10 min-h-12`}
              />
            </div>
          </label>
          <BrandButton type="submit" variant="cta" size="lg" block icon={Mail} loading={loading} disabled={!email}>
            ส่งรหัสเข้าสู่ระบบ
          </BrandButton>
          {helpNote}
        </form>
      ) : (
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
              className={`${brandInputClass} min-h-14 text-center text-2xl tracking-[0.5em] font-mono`}
            />
          </label>
          <BrandButton type="submit" variant="cta" size="lg" block icon={ShieldCheck} loading={loading} disabled={otp.length !== 6}>
            เข้าสู่ระบบ
          </BrandButton>
          <div className="flex items-center justify-between gap-2">
            <BrandButton
              variant="ghost"
              size="md"
              icon={ArrowLeft}
              className="min-h-11 px-2"
              onClick={() => {
                setInfo('');
                goTo('email');
              }}
            >
              เปลี่ยนอีเมล
            </BrandButton>
            <BrandButton
              variant="ghost"
              size="md"
              className="min-h-11 px-2 text-brand-600"
              disabled={loading || cooldown > 0}
              onClick={requestOtp}
            >
              {cooldown > 0 ? `ขอรหัสใหม่ได้ใน ${cooldown} วินาที` : 'ขอรหัสใหม่'}
            </BrandButton>
          </div>
          {helpNote}
        </form>
      )}
    </BrandModal>
  );
}
