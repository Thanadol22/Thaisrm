/**
 * สร้างไฟล์ Excel และ PDF ของตารางข้อมูลในรูปแบบเดียวกันทั้งระบบ
 * - Excel: หัวรายงาน, หัวตารางสี, แถวสลับสี, สีตามสถานะ, ตรึงหัวตาราง, ตัวกรองของ Excel, แผ่นงานสรุป
 * - PDF: เปิดหน้าพิมพ์ของเบราว์เซอร์ (ผู้ใช้เลือก "บันทึกเป็น PDF")
 * ทำงานบนเครื่องผู้ใช้ทั้งหมด ไม่ส่งข้อมูลออกนอกระบบ
 */

export type ExportTone = 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'teal' | 'slate';

export interface ExportCell {
  text: string;
  /** ค่าตัวเลขสำหรับ Excel (คำนวณต่อได้) */
  num?: number;
  tone?: ExportTone;
}

export interface ExportColumnSpec {
  label: string;
  width: number;
  align?: 'center' | 'right';
  wrap?: boolean;
  /** รูปแบบตัวเลขใน Excel เช่น '#,##0' */
  numFmt?: string;
}

export interface ExportStat {
  label: string;
  value: number | string;
  tone?: ExportTone;
}

export interface ExportSummaryTable {
  title: string;
  headers: string[];
  rows: (string | number)[][];
  /** แถวรวมท้ายตาราง */
  total?: (string | number)[];
}

export interface ExportDocument {
  title: string;
  subtitle?: string;
  /** ตัวกรองที่ใช้ แสดงในหัวรายงาน */
  filters: string[];
  columns: ExportColumnSpec[];
  rows: ExportCell[][];
  /** สีพื้นทั้งแถว (เช่น ไฮไลท์รายชื่อใหม่) — มีแล้วไม่ใช้แถวสลับสี เพื่อให้สีไฮไลท์อ่านได้ชัด */
  rowTones?: (ExportTone | undefined)[];
  stats: ExportStat[];
  tables: ExportSummaryTable[];
  /** กราฟสรุป (ว่าง = ไม่แนบกราฟ) */
  charts?: ExportChart[];
  /** ชื่อไฟล์ไม่รวมนามสกุล */
  fileName: string;
  sheetName: string;
}

export const BRAND = '0026B3';

/** กราฟแท่งแนวนอนหนึ่งชุดข้อมูล (ค่าแต่ละแท่งมีป้ายตัวเลขกำกับ ไม่ต้องอ่านจากสีอย่างเดียว) */
export interface ExportChart {
  title: string;
  /** หน่วยต่อท้ายตัวเลข เช่น คน, บาท */
  unit?: string;
  bars: { label: string; value: number; tone?: ExportTone }[];
}

/** สี [ตัวอักษร, พื้น] ใช้ร่วมกันทั้ง Excel, PDF และหน้าต่างส่งออก */
export const TONE_HEX: Record<ExportTone, [string, string]> = {
  green: ['1E7B4A', 'E6F6EC'],
  amber: ['9A6700', 'FFF4D6'],
  red: ['B42318', 'FDE8E7'],
  blue: ['0026B3', 'E8EEFC'],
  violet: ['6D28D9', 'F1EBFE'],
  teal: ['0F766E', 'E2F5F2'],
  slate: ['475569', 'F1F5F9'],
};

/** สีแท่งกราฟ (สีสถานะใช้กับแท่งที่เป็นสถานะเท่านั้น ชุดข้อมูลทั่วไปใช้สีหลักสีเดียว) */
const BAR_HEX: Record<ExportTone, string> = {
  green: '2E9E6A',
  amber: 'D99A1E',
  red: 'D9534F',
  blue: '2F5BD8',
  violet: '7C5CD6',
  teal: '1F9C8F',
  slate: '94A3B8',
};

const CHART_WIDTH = 640;
const CHART_MAX_BARS = 12;

function svgEscape(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** รวมแท่งที่เกินจำนวนสูงสุดเป็น "อื่น ๆ" */
function chartBars(chart: ExportChart) {
  const bars = chart.bars.filter((b) => b.value > 0 || chart.bars.length <= CHART_MAX_BARS);
  if (bars.length <= CHART_MAX_BARS) return bars;
  const head = [...bars].sort((a, b) => b.value - a.value).slice(0, CHART_MAX_BARS - 1);
  const rest = bars.filter((b) => !head.includes(b)).reduce((t, b) => t + b.value, 0);
  return [...head, { label: 'อื่น ๆ', value: rest, tone: 'slate' as ExportTone }];
}

/** สร้าง SVG ของกราฟแท่งแนวนอน: ป้ายชื่อซ้าย แท่งปลายมน ตัวเลขต่อท้ายแท่ง */
export function chartSvg(chart: ExportChart): { svg: string; width: number; height: number } {
  const bars = chartBars(chart);
  const width = CHART_WIDTH;
  const top = 44;
  const rowH = 30;
  const labelW = 210;
  const plotW = width - labelW - 110;
  const height = top + Math.max(1, bars.length) * rowH + 12;
  const max = Math.max(1, ...bars.map((b) => b.value));
  const font = "font-family=\"Tahoma, 'Leelawadee UI', sans-serif\"";
  const short = (t: string) => (t.length > 30 ? `${t.slice(0, 29)}…` : t);
  const rows = bars
    .map((b, i) => {
      const y = top + i * rowH;
      const w = b.value > 0 ? Math.max(4, (b.value / max) * plotW) : 0;
      const color = BAR_HEX[b.tone || 'blue'];
      const value = `${b.value.toLocaleString('th-TH')}${chart.unit ? ` ${chart.unit}` : ''}`;
      return `<text x="${labelW - 10}" y="${y + 17}" text-anchor="end" font-size="12" fill="#334155" ${font}>${svgEscape(short(b.label))}</text>
${w ? `<rect x="${labelW}" y="${y + 5}" width="${w.toFixed(1)}" height="16" rx="4" fill="#${color}"/>` : ''}
<text x="${labelW + w + 8}" y="${y + 17}" font-size="12" font-weight="bold" fill="#1E293B" ${font}>${svgEscape(value)}</text>`;
    })
    .join('');
  const empty = bars.length === 0 ? `<text x="${labelW}" y="${top + 16}" font-size="12" fill="#94A3B8" ${font}>ไม่มีข้อมูล</text>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="${width}" height="${height}" fill="#FFFFFF"/>
<rect x="0" y="12" width="4" height="18" rx="2" fill="#${BRAND}"/>
<text x="14" y="26" font-size="15" font-weight="bold" fill="#0F172A" ${font}>${svgEscape(chart.title)}</text>
<line x1="${labelW}" y1="${top - 4}" x2="${labelW}" y2="${height - 10}" stroke="#CBD5E1" stroke-width="1"/>
${rows}${empty}</svg>`;
  return { svg, width, height };
}

/** แปลง SVG เป็น PNG (ความละเอียด 2 เท่า) สำหรับแทรกลงใน Excel */
async function svgToPng(svg: string, width: number, height: number): Promise<string> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('แปลงกราฟไม่สำเร็จ'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('แปลงกราฟไม่สำเร็จ');
  ctx.scale(2, 2);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/png');
}

export const exportedAtText = () => new Date().toLocaleString('th-TH', { dateStyle: 'long', timeStyle: 'short' });

const sheetSafe = (name: string) => name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'ข้อมูล';

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ─── Excel ─────────────────────────────────────────────────────────── */

const font = { name: 'Tahoma', size: 10 };
const thin = { style: 'thin' as const, color: { argb: 'FFD5DCE8' } };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const fill = (hex: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: `FF${hex}` } });
const headerCell = (cell: import('exceljs').Cell, label: string, align: 'left' | 'center' = 'center') => {
  cell.value = label;
  cell.font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } };
  cell.fill = fill(BRAND);
  cell.alignment = { vertical: 'middle', horizontal: align, wrapText: true };
  cell.border = {
    top: { style: 'thin', color: { argb: `FF${BRAND}` } },
    bottom: { style: 'thin', color: { argb: `FF${BRAND}` } },
    left: { style: 'thin', color: { argb: 'FF3355CC' } },
    right: { style: 'thin', color: { argb: 'FF3355CC' } },
  };
};

/** เพิ่มแผ่นงานรายการข้อมูลรูปแบบเดียวกับปุ่มส่งออกของระบบ (สคริปต์ส่งออกหลายแผ่นงานเรียกใช้ซ้ำได้) */
export function addExportDataSheet(wb: import('exceljs').Workbook, doc: ExportDocument) {
  const exportedAt = exportedAtText();

  /* แผ่นงานข้อมูล */
  const ws = wb.addWorksheet(sheetSafe(doc.sheetName), {
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
    headerFooter: { oddFooter: '&Lหน้า &P / &N&R&D' },
  });
  const nCols = Math.max(1, doc.columns.length);
  ws.columns = doc.columns.map((c) => ({ width: c.width }));

  const titleRows: [string, number, boolean, string][] = [
    [doc.title, 15, true, BRAND],
    [doc.subtitle || '', 11, true, '1E293B'],
    [doc.filters.join('   |   '), 10, false, '475569'],
    [`ทั้งหมด ${doc.rows.length.toLocaleString('th-TH')} รายการ · ส่งออกเมื่อ ${exportedAt}`, 10, false, '64748B'],
  ].filter(([text], i) => i === 0 || text) as [string, number, boolean, string][];
  titleRows.forEach(([text, size, bold, color], i) => {
    const row = ws.getRow(i + 1);
    row.getCell(1).value = text;
    row.getCell(1).font = { ...font, size, bold, color: { argb: `FF${color}` } };
    row.getCell(1).alignment = { vertical: 'middle' };
    row.height = i === 0 ? 26 : 18;
    ws.mergeCells(i + 1, 1, i + 1, nCols);
  });
  const headerRowNo = titleRows.length + 2;

  const header = ws.getRow(headerRowNo);
  doc.columns.forEach((c, i) => headerCell(header.getCell(i + 1), c.label));
  header.height = 28;

  doc.rows.forEach((cells, idx) => {
    const row = ws.getRow(headerRowNo + 1 + idx);
    const rowTone = doc.rowTones?.[idx];
    const zebra = !doc.rowTones && idx % 2 === 1;
    doc.columns.forEach((c, i) => {
      const v = cells[i] || { text: '' };
      const cell = row.getCell(i + 1);
      cell.value = typeof v.num === 'number' ? v.num : v.text;
      if (typeof v.num === 'number' && c.numFmt) cell.numFmt = c.numFmt;
      cell.font = { ...font, bold: Boolean(v.tone), color: { argb: v.tone ? `FF${TONE_HEX[v.tone][0]}` : 'FF1E293B' } };
      cell.alignment = { vertical: 'middle', horizontal: c.align || 'left', wrapText: Boolean(c.wrap) };
      cell.border = border;
      if (v.tone) cell.fill = fill(TONE_HEX[v.tone][1]);
      else if (rowTone) cell.fill = fill(TONE_HEX[rowTone][1]);
      else if (zebra) cell.fill = fill('F6F8FC');
    });
    row.height = 20;
  });

  ws.views = [{ state: 'frozen', ySplit: headerRowNo, xSplit: 0, showGridLines: false }];
  if (doc.rows.length > 0) {
    ws.autoFilter = { from: { row: headerRowNo, column: 1 }, to: { row: headerRowNo + doc.rows.length, column: nCols } };
  }
  ws.pageSetup.printTitlesRow = `${headerRowNo}:${headerRowNo}`;
  return ws;
}

/** เพิ่มแผ่นงานสรุป (ตัวเลขสรุป + ตารางสรุป) รูปแบบเดียวกับปุ่มส่งออกของระบบ */
export function addExportSummarySheet(wb: import('exceljs').Workbook, doc: ExportDocument, sheetName = 'สรุป') {
  const widest = Math.max(2, ...doc.tables.map((t) => t.headers.length));
  const ss = wb.addWorksheet(sheetSafe(sheetName), { views: [{ showGridLines: false }] });
  ss.columns = Array.from({ length: widest }, (_, i) => ({ width: i === 0 ? 44 : 16 }));
  ss.getCell('A1').value = `สรุป${doc.title}`;
  ss.getCell('A1').font = { ...font, size: 15, bold: true, color: { argb: `FF${BRAND}` } };
  ss.getCell('A2').value = [doc.subtitle, ...doc.filters].filter(Boolean).join('   |   ');
  ss.getCell('A2').font = { ...font, color: { argb: 'FF475569' } };
  ss.mergeCells(1, 1, 1, widest);
  ss.mergeCells(2, 1, 2, widest);

  let r = 4;
  doc.stats.forEach((s) => {
    const row = ss.getRow(r++);
    const [fg, bg] = s.tone ? TONE_HEX[s.tone] : [BRAND, 'E8EEFC'];
    row.getCell(1).value = s.label;
    row.getCell(2).value = s.value;
    row.getCell(1).font = { ...font, bold: true, color: { argb: `FF${fg}` } };
    row.getCell(2).font = { ...font, bold: true, size: 11, color: { argb: `FF${fg}` } };
    row.getCell(2).alignment = { horizontal: 'center' };
    if (typeof s.value === 'number') row.getCell(2).numFmt = '#,##0';
    [1, 2].forEach((c) => {
      row.getCell(c).fill = fill(bg);
      row.getCell(c).border = border;
    });
    row.height = 20;
  });

  doc.tables.forEach((t) => {
    r += 1;
    const titleRow = ss.getRow(r++);
    titleRow.getCell(1).value = t.title;
    titleRow.getCell(1).font = { ...font, size: 11, bold: true, color: { argb: 'FF1E293B' } };
    const h = ss.getRow(r++);
    t.headers.forEach((label, i) => headerCell(h.getCell(i + 1), label, i === 0 ? 'left' : 'center'));
    h.height = 26;
    const body = t.total ? [...t.rows, t.total] : t.rows;
    body.forEach((values, idx) => {
      const row = ss.getRow(r++);
      const isTotal = Boolean(t.total) && idx === body.length - 1;
      values.forEach((v, i) => {
        const cell = row.getCell(i + 1);
        cell.value = v;
        if (typeof v === 'number') cell.numFmt = '#,##0';
        cell.font = { ...font, bold: isTotal || i === 0, color: { argb: isTotal ? `FF${BRAND}` : 'FF1E293B' } };
        cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center', wrapText: i === 0 };
        cell.border = border;
        if (isTotal) cell.fill = fill('E8EEFC');
        else if (idx % 2 === 1) cell.fill = fill('F6F8FC');
      });
      row.height = 20;
    });
  });
}

export async function downloadExcel(doc: ExportDocument) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TSRM';
  wb.created = new Date();

  addExportDataSheet(wb, doc);
  if (doc.stats.length > 0 || doc.tables.length > 0) addExportSummarySheet(wb, doc);

  /* แผ่นงานกราฟ */
  if (doc.charts?.length) {
    const cs = wb.addWorksheet('กราฟ', {
      views: [{ showGridLines: false }],
      pageSetup: { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    cs.getCell('A1').value = `กราฟ${doc.title}`;
    cs.getCell('A1').font = { ...font, size: 15, bold: true, color: { argb: `FF${BRAND}` } };
    cs.getCell('A2').value = [doc.subtitle, ...doc.filters].filter(Boolean).join('   |   ');
    cs.getCell('A2').font = { ...font, color: { argb: 'FF475569' } };
    let row = 3; // แถวเริ่มต้น (นับจาก 0)
    for (const chart of doc.charts) {
      const { svg, width, height } = chartSvg(chart);
      const imageId = wb.addImage({ base64: await svgToPng(svg, width, height), extension: 'png' });
      cs.addImage(imageId, { tl: { col: 0, row }, ext: { width, height } });
      row += Math.ceil(height / 20) + 2;
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  saveBlob(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${doc.fileName}.xlsx`
  );
}

/* ─── PDF ───────────────────────────────────────────────────────────── */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function printPdf(doc: ExportDocument): Promise<void> {
  const cellHtml = (v: ExportCell) =>
    v.tone
      ? `<span class="pill" style="color:#${TONE_HEX[v.tone][0]};background:#${TONE_HEX[v.tone][1]}">${escapeHtml(v.text)}</span>`
      : escapeHtml(v.text);
  const bodyRows = doc.rows
    .map((cells, idx) => {
      const tone = doc.rowTones?.[idx];
      return `<tr${tone ? ` class="hl" style="--hl:#${TONE_HEX[tone][1]}"` : ''}>${doc.columns.map((c, i) => `<td class="${c.align || ''}">${cellHtml(cells[i] || { text: '' })}</td>`).join('')}</tr>`;
    })
    .join('');
  const stats = doc.stats
    .map((s) => {
      const [fg, bg] = s.tone ? TONE_HEX[s.tone] : [BRAND, 'E8EEFC'];
      const value = typeof s.value === 'number' ? s.value.toLocaleString('th-TH') : s.value;
      return `<div class="stat" style="color:#${fg};background:#${bg}"><b>${escapeHtml(String(value))}</b><span>${escapeHtml(s.label)}</span></div>`;
    })
    .join('');
  const fmt = (v: string | number) => escapeHtml(typeof v === 'number' ? v.toLocaleString('th-TH') : v);
  const tables = doc.tables
    .map(
      (t) => `<div class="sum-title">${escapeHtml(t.title)}</div><table class="sum"><thead><tr>${t.headers
        .map((h, i) => `<th class="${i ? 'center' : ''}">${escapeHtml(h)}</th>`)
        .join('')}</tr></thead><tbody>${t.rows
        .map((r) => `<tr>${r.map((v, i) => `<td class="${i ? 'center' : ''}">${fmt(v)}</td>`).join('')}</tr>`)
        .join('')}${
        t.total ? `<tr class="total">${t.total.map((v, i) => `<td class="${i ? 'center' : ''}">${fmt(v)}</td>`).join('')}</tr>` : ''
      }</tbody></table>`
    )
    .join('');
  const dense = doc.columns.length > 9;

  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${escapeHtml(doc.fileName)}</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  @page { size: A4 landscape; margin: 10mm 10mm 12mm; @bottom-right { content: "หน้า " counter(page) " / " counter(pages); font: 9px 'Sarabun', sans-serif; color: #64748b; } }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: 'Sarabun', sans-serif; font-size: ${dense ? 10 : 11}px; color: #1e293b; margin: 0; }
  .head { border-left: 5px solid #${BRAND}; padding: 2px 0 2px 12px; margin-bottom: 10px; }
  .head h1 { font-size: 19px; margin: 0; color: #${BRAND}; }
  .head .sub { font-size: 13px; font-weight: 700; margin-top: 2px; }
  .head .meta { color: #64748b; font-size: 10.5px; margin-top: 2px; }
  .chips { display: flex; flex-wrap: wrap; gap: 5px; margin: 8px 0 10px; }
  .chip { border: 1px solid #cbd5e1; background: #f8fafc; color: #334155; border-radius: 999px; padding: 2px 9px; font-size: 10px; font-weight: 600; }
  .stats { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .stat { min-width: 92px; border-radius: 8px; padding: 6px 10px; }
  .stat b { display: block; font-size: 16px; line-height: 1.1; }
  .stat span { font-size: 10px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #${BRAND}; color: #fff; font-weight: 700; padding: 6px 7px; text-align: left; border: 1px solid #${BRAND}; }
  td { padding: 5px 7px; border: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; }
  ${doc.rowTones ? '' : 'tbody tr:nth-child(even) td { background: #f6f8fc; }'}
  tbody tr.hl td { background: var(--hl); }
  .center { text-align: center; } .right { text-align: right; }
  th.center, th.right { text-align: center; }
  .pill { display: inline-block; border-radius: 999px; padding: 1px 8px; font-weight: 700; white-space: nowrap; }
  tr { page-break-inside: avoid; }
  thead { display: table-header-group; }
  .sum-title { font-weight: 700; font-size: 12px; margin: 4px 0 4px; }
  .charts { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
  .chart { border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px; page-break-inside: avoid; width: calc(50% - 5px); }
  .chart svg { width: 100%; height: auto; display: block; }
  table.sum { width: auto; min-width: 60%; margin-bottom: 14px; font-size: 10.5px; }
  table.sum th { background: #334155; border-color: #334155; }
  table.sum tr.total td { background: #e8eefc; color: #${BRAND}; font-weight: 700; }
</style></head><body>
<div class="head"><h1>${escapeHtml(doc.title)}</h1>
${doc.subtitle ? `<div class="sub">${escapeHtml(doc.subtitle)}</div>` : ''}
<div class="meta">ทั้งหมด ${doc.rows.length.toLocaleString('th-TH')} รายการ · ส่งออกเมื่อ ${escapeHtml(exportedAtText())}</div></div>
<div class="chips">${doc.filters.map((t) => `<span class="chip">${escapeHtml(t)}</span>`).join('')}</div>
${stats ? `<div class="stats">${stats}</div>` : ''}
${doc.charts?.length ? `<div class="charts">${doc.charts.map((c) => `<div class="chart">${chartSvg(c).svg}</div>`).join('')}</div>` : ''}
${tables}
<table><thead><tr>${doc.columns.map((c) => `<th class="${c.align || ''}">${escapeHtml(c.label)}</th>`).join('')}</tr></thead>
<tbody>${bodyRows}</tbody></table></body></html>`;

  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;top:-10000px;left:-10000px;width:297mm;height:210mm;border:0;opacity:0;';
    document.body.appendChild(iframe);
    const idoc = iframe.contentWindow?.document;
    if (!idoc) {
      iframe.remove();
      reject(new Error('เปิดหน้าพิมพ์ไม่สำเร็จ'));
      return;
    }
    idoc.open();
    idoc.write(html);
    idoc.close();
    // รอฟอนต์โหลดก่อนสั่งพิมพ์
    const fontsReady = (idoc as Document & { fonts?: FontFaceSet }).fonts?.ready ?? Promise.resolve();
    Promise.race([fontsReady, new Promise((r) => setTimeout(r, 1500))]).then(() => {
      setTimeout(() => {
        // เบราว์เซอร์ตั้งชื่อไฟล์ PDF จาก title ของหน้าหลัก ไม่ใช่ของ iframe จึงสลับชั่วคราวให้ตรงกับไฟล์ Excel
        const pageTitle = document.title;
        document.title = doc.fileName;
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        document.title = pageTitle;
        resolve();
        setTimeout(() => iframe.remove(), 60000);
      }, 200);
    });
  });
}
