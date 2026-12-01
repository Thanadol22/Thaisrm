'use client';

import Link from 'next/link';
import { ArrowLeft, Cookie, Mail, MapPin, ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { BrandButton, BrandCard, BrandHeader, BrandPage, brandButtonVariants } from '@/components/ui/brand';
import { usePublicSettings } from '@/lib/usePublicSettings';
import { contactEmailOf } from '@/lib/systemSettingsDefaults';
import { openCookieSettings } from '@/lib/privacy/consent';
import { POLICY_CONTENT, POLICY_EFFECTIVE_DATE } from '@/lib/privacy/policyContent';

/** หน้า /privacy: นโยบายความเป็นส่วนตัวและคุกกี้ */
export function PrivacyPolicyView() {
  const { lang, toggleLang } = useLanguage();
  const settings = usePublicSettings();
  const c = POLICY_CONTENT[lang];
  const associationName = lang === 'th' ? settings.association_name_th : settings.association_name_en;
  const contactEmail = contactEmailOf(settings.association_contact);
  const memberEmail = settings.membership_contact_email?.trim();

  const controller = (
    <div className="space-y-1.5 text-sm text-slate-700">
      <p className="font-extrabold text-slate-900">{associationName}</p>
      {settings.association_address && (
        <p className="flex items-start gap-1.5 leading-relaxed text-pretty">
          <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-brand-600" />
          <span>{settings.association_address}</span>
        </p>
      )}
      {contactEmail && (
        <p className="flex items-center gap-1.5">
          <Mail className="w-4 h-4 shrink-0 text-brand-600" />
          {memberEmail && memberEmail !== contactEmail && (
            <span className="shrink-0">{lang === 'th' ? 'ติดต่อสมาคม' : 'Association'}</span>
          )}
          <a href={`mailto:${contactEmail}`} className="font-bold text-brand-600 underline underline-offset-2 break-all">
            {contactEmail}
          </a>
        </p>
      )}
      {memberEmail && memberEmail !== contactEmail && (
        <p className="flex items-center gap-1.5">
          <Mail className="w-4 h-4 shrink-0 text-brand-600" />
          <span className="shrink-0">{lang === 'th' ? 'เรื่องสมาชิก' : 'Membership'}</span>
          <a href={`mailto:${memberEmail}`} className="font-bold text-brand-600 underline underline-offset-2 break-all">
            {memberEmail}
          </a>
        </p>
      )}
    </div>
  );

  return (
    <BrandPage>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-5">
        <BrandHeader
          icon={ShieldCheck}
          title={c.title}
          description={c.lead}
          eyebrow={`${c.effective} ${POLICY_EFFECTIVE_DATE[lang]}`}
          actions={
            <>
              <Link href="/" className={brandButtonVariants({ variant: 'glass', size: 'md' })}>
                <ArrowLeft />
                {lang === 'th' ? 'หน้าหลัก' : 'Home'}
              </Link>
              <BrandButton variant="glass" size="md" onClick={toggleLang}>
                {lang === 'th' ? 'English' : 'ภาษาไทย'}
              </BrandButton>
            </>
          }
        />

        <BrandCard title={c.controllerTitle}>
          <p className="text-sm text-slate-600 mb-3">{c.controllerLead}</p>
          {controller}
        </BrandCard>

        {c.sections.map((section) => (
          <BrandCard key={section.title} title={section.title}>
            <div className="space-y-3 text-sm sm:text-base text-slate-700 leading-relaxed">
              {section.bullets && (
                <ul className="list-disc pl-5 space-y-1.5 marker:text-brand-500">
                  {section.bullets.map((b) => (
                    <li key={b} className="text-pretty">{b}</li>
                  ))}
                </ul>
              )}
              {section.paragraphs?.map((p) => (
                <p key={p} className="text-pretty">{p}</p>
              ))}
            </div>
          </BrandCard>
        ))}

        <BrandCard
          title={c.cookiesTitle}
          icon={Cookie}
          actions={
            <BrandButton variant="cta" size="sm" onClick={openCookieSettings}>
              {c.cookieSettingsButton}
            </BrandButton>
          }
        >
          <p className="text-sm sm:text-base text-slate-700 leading-relaxed mb-4 text-pretty">{c.cookiesLead}</p>
          <div className="overflow-x-auto -mx-4 sm:mx-0">
            <table className="w-full min-w-[560px] text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  {c.cookieHeaders.map((h) => (
                    <th key={h} className="py-2 px-4 sm:px-3 font-bold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {c.cookies.map((row) => (
                  <tr key={row.name} className="border-b border-slate-100 align-top">
                    <td className="py-2.5 px-4 sm:px-3 font-mono text-xs text-slate-900 break-all">{row.name}</td>
                    <td className="py-2.5 px-4 sm:px-3 text-slate-700">{row.purpose}</td>
                    <td className="py-2.5 px-4 sm:px-3 text-slate-700 whitespace-nowrap">{row.type}</td>
                    <td className="py-2.5 px-4 sm:px-3 text-slate-700">{row.duration}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </BrandCard>

        <BrandCard title={c.contactTitle} icon={Mail}>
          <p className="text-sm text-slate-600 mb-3">{c.contactLead}</p>
          {controller}
        </BrandCard>
      </div>
    </BrandPage>
  );
}
