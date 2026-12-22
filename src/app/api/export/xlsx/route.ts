import { db } from "@/lib/db";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth";
import { muatScope } from "@/lib/scope";
import ExcelJS from "exceljs";
import sharp from "sharp";
import { hitungPapan, tingkatPemenuhan } from "@/lib/papan-inti";
import type { Finding, Inspection, ItemResult } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 120;

const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

// ---------- Palet (persis tema web: globals.css) ----------
const WARNA = {
  forest: "15803D",
  forestDeep: "14532D",
  forestMid: "16A34A", // chip H hasil perbaikan (bg-green-600)
  forestSoft: "E7F4EC",
  goldDeep: "A8892B",
  zebra: "F8FAFC",
  abu: "94A3B8",
  garis: "E2E8F0",
  putih: "FFFFFF",
  hijauMuda: "DCFCE7",
  hijauTua: "166534",
  kuningMuda: "FEF3C7",
  kuningTua: "92400E",
  merahMuda: "FEE2E2",
  merahTua: "B91C1C",
  merah: "DC2626",
};
const argb = (hex: string) => `FF${hex}`;

function fmtTanggal(d: Date) {
  return new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }).format(d);
}

function fmtKoor(lat: number | null | undefined, lng: number | null | undefined) {
  if (typeof lat !== "number" || typeof lng !== "number") return "—";
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

type OpsiSel = {
  bold?: boolean;
  fill?: string;
  teks?: string;
  align?: "left" | "center" | "right";
  size?: number;
  wrap?: boolean;
};

function isi(ws: ExcelJS.Worksheet, baris: number, kolom: number, nilai: string | number, o: OpsiSel = {}) {
  const c = ws.getCell(baris, kolom);
  c.value = nilai;
  c.font = { bold: o.bold ?? false, size: o.size ?? 10, color: { argb: argb(o.teks ?? "1E293B") } };
  if (o.fill) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(o.fill) } };
  c.alignment = { horizontal: o.align ?? "left", vertical: "middle", wrapText: o.wrap ?? false };
  c.border = {
    top: { style: "thin", color: { argb: argb(WARNA.garis) } },
    left: { style: "thin", color: { argb: argb(WARNA.garis) } },
    bottom: { style: "thin", color: { argb: argb(WARNA.garis) } },
    right: { style: "thin", color: { argb: argb(WARNA.garis) } },
  };
  return c;
}

function isiHeader(ws: ExcelJS.Worksheet, baris: number, kolom: number, nilai: string, lebar?: number) {
  const c = isi(ws, baris, kolom, nilai, { bold: true, fill: WARNA.forest, teks: WARNA.putih, align: "center", size: 10 });
  if (lebar) ws.getColumn(kolom).width = lebar;
  return c;
}

/** Chip status kartu — mirip ChipStatus web: H hijau, M merah, "-" abu. */
function isiChip(ws: ExcelJS.Worksheet, baris: number, kolom: number, st: string, perbaikanSelesai: boolean) {
  if (st === "H") return isi(ws, baris, kolom, perbaikanSelesai ? "H ✓" : "H", { bold: true, fill: perbaikanSelesai ? WARNA.forestMid : WARNA.forest, teks: WARNA.putih, align: "center" });
  if (st === "M") return isi(ws, baris, kolom, "M", { bold: true, fill: WARNA.merah, teks: WARNA.putih, align: "center" });
  return isi(ws, baris, kolom, "-", { teks: WARNA.abu, align: "center" });
}

/** Chip % kelayakan — warna persis web (100% hijau, >=75 kuning, sisanya merah). */
function isiPersen(ws: ExcelJS.Worksheet, baris: number, kolom: number, pct: number | null) {
  if (pct === null) return isi(ws, baris, kolom, "-", { teks: WARNA.abu, align: "center" });
  const label = `${pct}%`;
  if (pct === 100) return isi(ws, baris, kolom, label, { bold: true, fill: WARNA.hijauMuda, teks: WARNA.hijauTua, align: "center" });
  if (pct >= 75) return isi(ws, baris, kolom, label, { bold: true, fill: WARNA.kuningMuda, teks: WARNA.kuningTua, align: "center" });
  return isi(ws, baris, kolom, label, { bold: true, fill: WARNA.merahMuda, teks: WARNA.merahTua, align: "center" });
}

/**
 * Ubah dataUrl foto (JPEG base64 hasil kamera, atau SVG data-url demo)
 * menjadi buffer JPEG kecil untuk thumbnail Excel. Return null bila gagal.
 */
async function bufferFoto(dataUrl: string): Promise<Buffer | null> {
  try {
    if (dataUrl.includes("<svg") || dataUrl.includes("%3Csvg")) {
      // Foto demo berupa SVG URL-encoded → rasterize dulu
      const svg = dataUrl.startsWith("data:") && dataUrl.includes(",") ? decodeURIComponent(dataUrl.slice(dataUrl.indexOf(",") + 1)) : dataUrl;
      return await sharp(Buffer.from(svg)).resize(240, 180, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
    }
    const base64 = dataUrl.includes(";base64,") ? dataUrl.slice(dataUrl.indexOf(";base64,") + 8) : dataUrl;
    return await sharp(Buffer.from(base64, "base64"))
      .rotate() // ikuti orientasi EXIF kamera
      .resize(240, 180, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 72 })
      .toBuffer();
  } catch {
    return null;
  }
}

/**
 * GET /api/export/xlsx?kebunId=&periode= — buku kerja server-side.
 * Sheet 1 "Papan Kamishibai": TABEL PERSIS sama dengan menu Rekap Report di web
 *   (kolom, urutan, chip status, overlay kartu hijau hasil perbaikan, chip %,
 *   kolom Foto, Sync, dan baris ringkasan TINGKAT PEMENUHAN).
 * Sheet 2 "Foto Pemeriksaan": SEMUA foto pemeriksaan ter-embed sebagai gambar
 *   beserta metadata (kode, tanggal, lokasi, item, koordinat GPS).
 * Sheet 3-5: Riwayat Pemeriksaan, Temuan & Follow-up, Pengguna.
 */
export async function GET(req: Request) {
  const me = await getSessionUser();
  if (!me) return unauthorized();
  if (me.role === "AUDITEE") return forbidden("Ekspor hanya untuk auditor & admin");

  const url = new URL(req.url);
  const kebunId = url.searchParams.get("kebunId");
  const scope = await muatScope(me);
  const filterUnit = {
    ...(scope.semua ? {} : { barakId: { in: [...scope.barakIds] } }),
    ...(kebunId ? { barak: { afdeling: { kebunId } } } : {}),
  };
  // Default: periode aktif (persis papan web). ?periode= untuk periode lain.
  const periode = url.searchParams.get("periode") || `${BULAN[new Date().getMonth()]} ${new Date().getFullYear()}`;

  const inspRows = await db.inspeksi.findMany({
    where: { ...filterUnit, periode },
    include: { barak: { include: { afdeling: true } }, auditor: true, hasil: { include: { fotos: true } } },
    orderBy: [{ minggu: "asc" }, { kode: "asc" }],
  });
  const temuanRows = await db.temuan.findMany({
    where: filterUnit,
    include: { barak: { include: { afdeling: true } }, tindakLanjut: true },
    orderBy: { kode: "asc" },
  });
  const usersRows = await db.user.findMany({
    where: scope.semua ? undefined : { OR: [{ id: me.id }, { kebunId: { in: [...scope.kebunIds] } }] },
    include: { kebun: true },
    orderBy: { nama: "asc" },
  });
  const kartuRows = await db.kartu.findMany({ orderBy: { id: "asc" } });
  const itemRows = await db.checklistItem.findMany();

  const namaAfdMap = new Map<string, string>();
  const namaBarakMap = new Map<string, string>();
  const namaAuditorMap = new Map<string, string>();
  for (const i of inspRows) {
    namaAfdMap.set(i.barak.afdeling.id, i.barak.afdeling.nama);
    namaBarakMap.set(i.barak.id, i.barak.nama);
    namaAuditorMap.set(i.auditor.id, i.auditor.nama);
  }
  const itemMap = new Map(itemRows.map((it) => [it.id, it] as const));
  const singkatKartu = new Map(kartuRows.map((k) => [k.id, k.singkat] as const));

  // ---------- Adapter ke bentuk klien agar 100% memakai logika papan web ----------
  const inspections: Inspection[] = inspRows.map((i) => ({
    id: i.id,
    kode: i.kode,
    tanggal: i.tanggal.toISOString(),
    minggu: i.minggu,
    periode: i.periode,
    afdelingId: i.barak.afdeling.id,
    barakId: i.barak.id,
    auditorId: i.auditor.id,
    picLabel: i.picLabel,
    results: i.hasil.map((h) => ({ itemId: h.itemId, status: (h.status as "H" | "M" | null) ?? null, catatan: h.catatan ?? undefined, fotos: [] })) as ItemResult[],
    sync: i.status === "DRAFT" ? "draft" : "synced",
    kesimpulan: i.kesimpulan ?? undefined,
  }));
  // Temuan hanya dipakai untuk overlay kartu hijau (semua temuan kartu CLOSED).
  // CATATAN: kolom DB bernama "inspeksiId"; bentuk klien memakai "inspectionId".
  const findings = temuanRows.map(
    (f) =>
      ({
        id: f.id,
        kode: f.kode,
        inspectionId: f.inspeksiId,
        barakId: f.barak.id,
        afdelingId: f.barak.afdeling.id,
        itemId: f.itemId,
        uraian: f.uraian,
        level: f.level as 1 | 2 | 3 | 4,
        targetSelesai: f.targetSelesai.toISOString(),
        status: f.status,
        createdAt: f.createdAt.toISOString(),
      }) as Finding,
  );

  const papan = hitungPapan(inspections, (id) => namaAuditorMap.get(id) ?? "-", (id) => namaBarakMap.get(id) ?? "-", (id) => namaAfdMap.get(id) ?? "-", periode, findings);
  const pemenuhan = tingkatPemenuhan(papan);

  const jumlahFoto = new Map<string, number>();
  for (const i of inspRows) jumlahFoto.set(i.id, i.hasil.reduce((n, h) => n + h.fotos.length, 0));

  const wb = new ExcelJS.Workbook();
  wb.creator = "Rumah Kita";
  wb.created = new Date();

  // ================= Sheet 1 — Papan Kamishibai (persis tabel web) =================
  const ws = wb.addWorksheet("Papan Kamishibai", { views: [{ state: "frozen", ySplit: 2 }] });
  const kolKartu = kartuRows.length;
  const kolTotal = 5 + kolKartu + 5; // Kartu Audit,W,PIC,Auditor,Afd/Perum + kartu + H,M,%,Foto,Sync
  const LEBAR = [13, 5, 7, 18, 26];
  LEBAR.forEach((w, idx) => (ws.getColumn(idx + 1).width = w));
  kartuRows.forEach((_, idx) => (ws.getColumn(6 + idx).width = 10));
  ws.getColumn(6 + kolKartu).width = 6; // H
  ws.getColumn(7 + kolKartu).width = 6; // M
  ws.getColumn(8 + kolKartu).width = 12; // % Kelayakan
  ws.getColumn(9 + kolKartu).width = 8; // Foto
  ws.getColumn(10 + kolKartu).width = 10; // Sync

  // Baris judul
  ws.mergeCells(1, 1, 1, kolTotal);
  const judul = ws.getCell(1, 1);
  judul.value = `PAPAN REKAP KAMISHIBAI — EMPLASEMEN PERUMAHAN (${periode})`;
  judul.font = { bold: true, size: 13, color: { argb: argb(WARNA.putih) } };
  judul.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(WARNA.forest) } };
  judul.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(1).height = 26;

  // Baris header — label persis tabel web
  const HEAD = ["Kartu Audit", "W", "PIC", "Auditor", "Afdeling / Perumahan", ...kartuRows.map((k) => k.singkat), "H", "M", "% Kelayakan", "Foto", "Sync"];
  HEAD.forEach((h, idx) => isiHeader(ws, 2, idx + 1, h, idx < LEBAR.length ? LEBAR[idx] : undefined));
  ws.getRow(2).height = 22;

  // Baris data — nilai persis baris web (termasuk overlay hijau hasil perbaikan)
  papan.forEach((r, idx) => {
    const b = 3 + idx;
    const zebra = idx % 2 === 1 ? WARNA.zebra : undefined;
    isi(ws, b, 1, r.kode, { bold: true, teks: "334155", fill: zebra });
    isi(ws, b, 2, `W${r.minggu}`, { teks: "64748B", align: "center", fill: zebra });
    isi(ws, b, 3, r.pic, { bold: true, fill: r.pic === "EM" ? WARNA.forest : WARNA.goldDeep, teks: WARNA.putih, align: "center" });
    isi(ws, b, 4, r.auditor, { teks: "475569", fill: zebra });
    isi(ws, b, 5, `${r.afdeling} — ${r.barak}`, { teks: "475569", fill: zebra, wrap: true });
    kartuRows.forEach((k, ki) => {
      isiChip(ws, b, 6 + ki, r.status[k.id] ?? "-", r.perbaikanSelesai[k.id] ?? false);
    });
    isi(ws, b, 6 + kolKartu, r.h, { bold: true, teks: WARNA.forest, align: "center", fill: zebra });
    isi(ws, b, 7 + kolKartu, r.m, { bold: true, teks: WARNA.merah, align: "center", fill: zebra });
    isiPersen(ws, b, 8 + kolKartu, r.pct);
    isi(ws, b, 9 + kolKartu, jumlahFoto.get(r.id) ?? 0, { align: "center", teks: "475569", fill: zebra });
    isi(ws, b, 10 + kolKartu, inspections.find((i) => i.id === r.id)?.sync.toUpperCase() ?? "", { align: "center", bold: true, teks: "64748B", size: 9, fill: zebra });
  });

  // Baris ringkasan — persis baris "TINGKAT PEMENUHAN…" di web
  const bR = 3 + papan.length;
  ws.mergeCells(bR, 1, bR, 5);
  const ringkas = isi(ws, bR, 1, "TINGKAT PEMENUHAN KEBUTUHAN DASAR PER KARTU (%)", { bold: true, fill: WARNA.forestSoft, teks: WARNA.forestDeep });
  for (let c = 2; c <= 5; c++) isi(ws, bR, c, "", { fill: WARNA.forestSoft, teks: WARNA.forestDeep });
  ringkas.border = { ...ringkas.border, top: { style: "medium", color: { argb: argb(WARNA.forest) } } };
  kartuRows.forEach((k, ki) => {
    const d = pemenuhan.perKartu[k.id];
    const tot = d.h + d.m;
    isi(ws, bR, 6 + ki, tot ? `${Math.round((d.h / tot) * 100)}%` : "-", { bold: true, fill: WARNA.forestSoft, teks: WARNA.forestDeep, align: "center" });
  });
  isi(ws, bR, 6 + kolKartu, pemenuhan.totalH, { bold: true, fill: WARNA.forestSoft, teks: WARNA.forestDeep, align: "center" });
  isi(ws, bR, 7 + kolKartu, pemenuhan.totalM, { bold: true, fill: WARNA.forestSoft, teks: WARNA.forestDeep, align: "center" });
  isi(ws, bR, 8 + kolKartu, `${pemenuhan.pct}%`, { bold: true, fill: WARNA.forestSoft, teks: WARNA.forestDeep, align: "center" });
  isi(ws, bR, 9 + kolKartu, "", { fill: WARNA.forestSoft });
  isi(ws, bR, 10 + kolKartu, "", { fill: WARNA.forestSoft });
  ws.getRow(bR).height = 20;

  // ================= Sheet 2 — Foto Pemeriksaan (foto ter-embed) =================
  const wsf = wb.addWorksheet("Foto Pemeriksaan", { views: [{ state: "frozen", ySplit: 1 }] });
  const HEADF = ["No", "Kode Pemeriksaan", "Tanggal", "Afdeling", "Perumahan", "Item", "Kartu", "Keterangan Foto", "Koordinat GPS", "Foto"];
  const LEBARF = [5, 15, 12, 16, 18, 30, 13, 24, 18, 17];
  HEADF.forEach((h, idx) => isiHeader(wsf, 1, idx + 1, h, LEBARF[idx]));
  wsf.getRow(1).height = 20;

  let noFoto = 0;
  let barisFoto = 2;
  for (const i of inspRows) {
    for (const h of i.hasil) {
      for (const f of h.fotos) {
        noFoto++;
        const item = itemMap.get(h.itemId);
        isi(wsf, barisFoto, 1, noFoto, { align: "center" });
        isi(wsf, barisFoto, 2, i.kode, { bold: true, teks: "334155" });
        isi(wsf, barisFoto, 3, fmtTanggal(i.tanggal), { teks: "475569" });
        isi(wsf, barisFoto, 4, i.barak.afdeling.nama, { teks: "475569" });
        isi(wsf, barisFoto, 5, i.barak.nama, { teks: "475569" });
        isi(wsf, barisFoto, 6, item?.label ?? h.itemId, { teks: "475569", wrap: true });
        isi(wsf, barisFoto, 7, singkatKartu.get(item?.kartuId ?? "") ?? "-", { align: "center", teks: "475569" });
        isi(wsf, barisFoto, 8, f.label ?? "Foto audit", { teks: "475569", wrap: true });
        isi(wsf, barisFoto, 9, fmtKoor(f.lat, f.lng), { teks: "475569" });
        isi(wsf, barisFoto, 10, "", {});
        // Thumbnail foto (diperkecil dengan sharp agar file xlsx tetap ringkas)
        const buf = await bufferFoto(f.dataUrl);
        if (buf) {
          // Cast: tipe Buffer dari @types/bun vs exceljs sedikit berbeda deklarasi
          // (runtime identik — Uint8Array) — aman untuk addImage.
          const idImg = wb.addImage({ buffer: buf as unknown as Parameters<typeof wb.addImage>[0]["buffer"], extension: "jpeg" });
          wsf.addImage(idImg, { tl: { col: 9, row: barisFoto - 1 }, ext: { width: 120, height: 90 } });
          wsf.getRow(barisFoto).height = 92;
        } else {
          isi(wsf, barisFoto, 10, "(foto gagal dimuat)", { teks: WARNA.abu, align: "center", wrap: true });
        }
        barisFoto++;
      }
    }
  }
  if (noFoto === 0) {
    wsf.mergeCells(2, 1, 2, HEADF.length);
    const kosong = wsf.getCell(2, 1);
    kosong.value = "Belum ada foto pemeriksaan pada periode ini.";
    kosong.font = { size: 10, italic: true, color: { argb: argb(WARNA.abu) } };
  }

  // ================= Sheet 3 — Riwayat Pemeriksaan (per item) =================
  const riwayat = wb.addWorksheet("Riwayat Pemeriksaan", { views: [{ state: "frozen", ySplit: 1 }] });
  const HEADR = ["Tanggal", "Kode Pemeriksaan", "Minggu", "Afdeling", "Perumahan", "Auditor", "Item", "Kartu", "Status", "Catatan", "Jumlah Foto", "Sync"];
  const LEBARR = [12, 15, 7, 16, 18, 18, 30, 13, 8, 28, 11, 10];
  HEADR.forEach((h, idx) => isiHeader(riwayat, 1, idx + 1, h, LEBARR[idx]));
  riwayat.getRow(1).height = 20;
  let bRiwayat = 2;
  for (const i of inspRows) {
    for (const r of i.hasil.filter((x) => x.status !== null)) {
      const item = itemMap.get(r.itemId);
      const st = r.status ?? "-";
      isi(riwayat, bRiwayat, 1, fmtTanggal(i.tanggal), { teks: "475569" });
      isi(riwayat, bRiwayat, 2, i.kode, { bold: true, teks: "334155" });
      isi(riwayat, bRiwayat, 3, `W${i.minggu}`, { align: "center", teks: "64748B" });
      isi(riwayat, bRiwayat, 4, i.barak.afdeling.nama, { teks: "475569" });
      isi(riwayat, bRiwayat, 5, i.barak.nama, { teks: "475569" });
      isi(riwayat, bRiwayat, 6, i.auditor.nama, { teks: "475569" });
      isi(riwayat, bRiwayat, 7, item?.label ?? r.itemId, { teks: "475569", wrap: true });
      isi(riwayat, bRiwayat, 8, singkatKartu.get(item?.kartuId ?? "") ?? "-", { align: "center", teks: "475569" });
      if (st === "H") isi(riwayat, bRiwayat, 9, "H", { bold: true, fill: WARNA.forest, teks: WARNA.putih, align: "center" });
      else if (st === "M") isi(riwayat, bRiwayat, 9, "M", { bold: true, fill: WARNA.merah, teks: WARNA.putih, align: "center" });
      else isi(riwayat, bRiwayat, 9, "-", { align: "center", teks: WARNA.abu });
      isi(riwayat, bRiwayat, 10, r.catatan ?? "", { teks: "475569", wrap: true });
      isi(riwayat, bRiwayat, 11, r.fotos.length, { align: "center", teks: "475569" });
      isi(riwayat, bRiwayat, 12, i.status === "DRAFT" ? "DRAFT" : "SYNCED", { align: "center", bold: true, teks: "64748B", size: 9 });
      bRiwayat++;
    }
  }

  // ================= Sheet 4 — Temuan & Follow-up =================
  const tnd = wb.addWorksheet("Temuan & Follow-up", { views: [{ state: "frozen", ySplit: 1 }] });
  const HEADT = ["Kode", "Tanggal", "Afdeling", "Perumahan", "Item", "Uraian Temuan", "Level", "Jalur", "Target (SLA)", "Status", "Mitigasi Darurat", "No. WO", "Jumlah Follow-up"];
  const LEBART = [11, 12, 16, 18, 26, 34, 9, 24, 12, 12, 20, 12, 14];
  HEADT.forEach((h, idx) => isiHeader(tnd, 1, idx + 1, h, LEBART[idx]));
  tnd.getRow(1).height = 20;
  temuanRows.forEach((f, idx) => {
    const b = 2 + idx;
    const item = itemMap.get(f.itemId);
    isi(tnd, b, 1, f.kode, { bold: true, teks: "334155" });
    isi(tnd, b, 2, fmtTanggal(f.createdAt), { teks: "475569" });
    isi(tnd, b, 3, f.barak.afdeling.nama, { teks: "475569" });
    isi(tnd, b, 4, f.barak.nama, { teks: "475569" });
    isi(tnd, b, 5, item?.label ?? f.itemId, { teks: "475569", wrap: true });
    isi(tnd, b, 6, f.uraian, { teks: "475569", wrap: true });
    isi(tnd, b, 7, `Level ${f.level}`, { align: "center", bold: f.level <= 2, teks: f.level <= 2 ? WARNA.merahTua : WARNA.kuningTua });
    isi(tnd, b, 8, f.level <= 2 ? "A - Swakelola Kebun" : "B - GS Project/Corporate", { teks: "475569" });
    isi(tnd, b, 9, fmtTanggal(f.targetSelesai), { teks: "475569" });
    const stT = f.status;
    if (stT === "CLOSED") isi(tnd, b, 10, "CLOSED", { bold: true, fill: WARNA.forest, teks: WARNA.putih, align: "center" });
    else if (stT === "VERIFIED") isi(tnd, b, 10, "VERIFIED", { bold: true, fill: WARNA.forestMid, teks: WARNA.putih, align: "center" });
    else isi(tnd, b, 10, stT, { bold: true, fill: WARNA.merahMuda, teks: WARNA.merahTua, align: "center" });
    isi(tnd, b, 11, f.mitigasiDarurat ?? "", { teks: "475569", wrap: true });
    isi(tnd, b, 12, f.noWO ?? "", { teks: "475569" });
    isi(tnd, b, 13, f.tindakLanjut.length, { align: "center", teks: "475569" });
  });

  // ================= Sheet 5 — Pengguna =================
  const usr = wb.addWorksheet("Pengguna", { views: [{ state: "frozen", ySplit: 1 }] });
  const HEADU = ["Nama", "Nama Pengguna", "Role", "Jabatan", "Kebun (binding)", "Status"];
  const LEBARU = [24, 16, 12, 20, 26, 10];
  HEADU.forEach((h, idx) => isiHeader(usr, 1, idx + 1, h, LEBARU[idx]));
  usr.getRow(1).height = 20;
  usersRows.forEach((u, idx) => {
    const b = 2 + idx;
    isi(usr, b, 1, u.nama, { bold: true, teks: "334155" });
    isi(usr, b, 2, u.username, { teks: "475569" });
    isi(usr, b, 3, u.role, { align: "center", teks: "475569" });
    isi(usr, b, 4, u.jabatan ?? "", { teks: "475569" });
    isi(usr, b, 5, u.kebun?.nama ?? "—", { teks: "475569" });
    isi(usr, b, 6, u.status, { align: "center", teks: "475569" });
  });

  const buf = await wb.xlsx.writeBuffer();
  const periodeFile = periode.replace(/\s+/g, "");
  return new Response(new Uint8Array(buf as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="RumahKita_Kamishibai_${periodeFile}.xlsx"`,
    },
  });
}
