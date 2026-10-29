'use client';

import React from 'react';
import { StaffScannerView } from '@/components/views/StaffScannerView';

export default function StaffScanPage() {
  return (
    <div className="min-h-screen app-canvas text-slate-900 flex flex-col items-center justify-start selection:bg-blossom-300 selection:text-slate-900 font-sans">
      <main className="w-full max-w-md sm:max-w-xl md:max-w-2xl lg:max-w-3xl min-h-screen app-canvas shadow-2xl flex flex-col justify-between relative border-x border-slate-200/80 overflow-hidden transition-all duration-300">
        <StaffScannerView />
      </main>
    </div>
  );
}
