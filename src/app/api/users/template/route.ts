import { db } from "@/lib/db";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth";
import { KOLOM_CENTANG, KOLOM_MENU, KOLOM_USER, MAKS_USER } from "@/lib/impor-user";
import ExcelJS from "exceljs";

export const runtime = "nodejs";

/** GET: template XLSX unggah user massal + daftar unit dari data master terkini. */
export async function GET() {
  const me = await getSessionUser();
  if (!me) return unauthorized();
  if (me.role !== "ADMIN") return forbidden("Template user hanya untuk ADMIN");

  const [estates, baraks] = await Promise.all([
    db.estate.findMany({ orderBy: { nama: "asc" }, include: { kebuns: { orderBy: { nama: "asc" }, include: { afdelings: { orderBy: { nama: "asc" } } } } } }),
    db.barak.findMany({ orderBy: { nama: "asc" } }),
  ]);

  const rumahPer = new Map<string, typeof baraks>();
  for (const b of baraks) rumahPer.set(b.afdelingId, [...(rumahPer.get(b.afdelingId) ?? []), b]);

  const wb = new ExcelJS.Workbook();
  wb.calcProperties.fullCalcOnLoad = true;
  const hias = (ws: ExcelJS.Worksheet, lebar: number[]) => {
    lebar.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF15803D" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
  };

  // Sheet pertama = data user
  const ws = wb.addWorksheet("Users");
  ws.addRow(KOLOM_USER);
  hias(ws, [26, 22, 12, 16, ...KOLOM_MENU.map(() => 18)]);
  ws.getColumn(4).numFmt = "@"; // sandi "000123" tetap utuh
  for (let r = 2; r <= MAKS_USER + 1; r++) {
    ws.getCell(r, 3).dataValidation = { type: "list", allowBlank: true, formulae: ['"AUDITOR,AUDITEE,ADMIN"'] };
    KOLOM_MENU.forEach((_, i) => {
      ws.getCell(r, 5 + i).dataValidation = { type: "list", allowBlank: true, formulae: ['"YA,TIDAK"'] };
    });
  }

  // Sheet ceklis: pohon unit (baris) x user (kolom)
  const lok = wb.addWorksheet("Lokasi", { properties: { outlineLevelRow: 3 } });
  lok.addRow(["Kode", "Level", "Estate", "Kebun", "Afdeling", "Perumahan"]);
  hias(lok, [12, 12, 18, 18, 12, 18]);
  lok.getColumn(1).hidden = true;
  for (let i = 0; i < MAKS_USER; i++) {
    const sel = lok.getCell(1, KOLOM_CENTANG + 1 + i);
    const cadangan = `User baris ${i + 2}`;
    sel.value = { formula: `IF(Users!A${i + 2}="","${cadangan}",Users!A${i + 2})`, result: cadangan };
    sel.alignment = { horizontal: "center", wrapText: true };
    lok.getColumn(KOLOM_CENTANG + 1 + i).width = 18;
    lok.getColumn(KOLOM_CENTANG + 1 + i).alignment = { horizontal: "center" };
  }
  lok.views = [{ state: "frozen", xSplit: KOLOM_CENTANG, ySplit: 1 }];

  const WARNA = ["FFBBF7D0", "FFDCFCE7", "FFF0FDF4"];
  const tambah = (level: number, kode: string, nama: string[]) => {
    const row = lok.addRow([kode, ["Estate", "Kebun", "Afdeling", "Perumahan"][level], ...nama]);
    row.outlineLevel = level;
    if (level < 3) {
      for (let c = 2; c <= KOLOM_CENTANG; c++) {
        row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: WARNA[level] } };
        row.getCell(c).font = { bold: level < 2 };
      }
    }
  };
  for (const e of estates) {
    tambah(0, `e:${e.id}`, [e.nama]);
    for (const k of e.kebuns) {
      tambah(1, `k:${k.id}`, [e.nama, k.nama]);
      for (const a of k.afdelings) {
        tambah(2, `a:${a.id}`, [e.nama, k.nama, a.nama]);
        for (const b of rumahPer.get(a.id) ?? []) tambah(3, `b:${b.id}`, [e.nama, k.nama, a.nama, b.nama]);
      }
    }
  }
  lok.autoFilter = { from: "B1", to: { row: lok.rowCount, column: KOLOM_CENTANG } };
  if (lok.rowCount > 1) {
    // Satu aturan untuk seluruh rentang (jauh lebih ringan daripada per sel)
    const rentang = `${lok.getColumn(KOLOM_CENTANG + 1).letter}2:${lok.getColumn(KOLOM_CENTANG + MAKS_USER).letter}${lok.rowCount}`;
    (lok as unknown as { dataValidations: { add: (r: string, v: ExcelJS.DataValidation) => void } }).dataValidations.add(rentang, { type: "list", allowBlank: true, formulae: ['"✔"'] });
  }

  const petunjuk = wb.addWorksheet("Petunjuk");
  petunjuk.addRow(["PETUNJUK PENGISIAN"]);
  [
    "1. Sheet Users: satu user satu baris, mulai baris 2. Jangan ubah judul kolom.",
    "Wajib: Nama Lengkap, Jabatan, Role (AUDITOR/AUDITEE/ADMIN), Kata Sandi (min. 6 karakter).",
    "Akses menu: pilih YA pada menu yang boleh dibuka. Semua kosong = semua menu sesuai peran.",
    "Data Master & Pendaftaran User khusus ADMIN. Peta Lokasi tidak untuk AUDITEE.",
    "2. Sheet Lokasi: tiap user punya kolom sendiri (nama muncul otomatis). Pilih ✔ pada lokasi yang terikat.",
    "Centang Estate = seluruh isinya. Untuk membatasi, centang kebun/afdeling/perumahan saja (induknya jangan).",
    "Tombol 1-4 di kiri atas membuka/menutup level. Jangan mengurutkan (sort) sheet Lokasi.",
    "ADMIN tidak perlu lokasi. Bila ada satu kesalahan, TIDAK ADA user yang disimpan.",
    "Nama pengguna untuk login dibuat otomatis. Maksimal 200 user per unggah.",
  ].forEach((t) => petunjuk.addRow([t]));
  hias(petunjuk, [105]);

  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="template-user-rumahkita.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
