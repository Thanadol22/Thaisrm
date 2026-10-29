import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * พื้นหลังแสงออโรรา (ม่วง ครีม ชมพู ฟ้า) ของทั้งระบบ
 * สีอยู่ที่คลาส .app-canvas ใน app/globals.css เพื่อให้หน้าเดิมที่ใช้คลาสนี้ได้สีชุดเดียวกัน
 */
export function BackgroundGradientGlow({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("relative min-h-screen w-full app-canvas", className)} {...props}>
      {children}
    </div>
  );
}
