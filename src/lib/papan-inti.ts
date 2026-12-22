// ============================================================
// RumahKita — Inti perhitungan Papan Kamishibai (modul bersama)
// DIPAKAI DI SERVER & KLIEN: sengaja TANPA "use client" agar
// route handler (mis. ekspor XLSX) boleh memanggilnya — sebelumnya
// fungsi ini di utils-rl.ts ("use client") dan Next 16 menolak
// pemanggilan fungsi client dari server.
// Angka yang keluar dijamin PERSIS sama dengan Papan Rekap web
// karena kedua sisi memakai fungsi-fungsi di file ini.
// ============================================================
import type { Finding, Inspection, StatusNilai } from "./types";
import { KARTU } from "./data";

// ---------- Status kartu ----------
const kartuPrefix: Record<string, string> = { "KMS-01": "A", "KMS-02": "B", "KMS-03": "C", "KMS-04": "D" };
export function kartuStatus(insp: Inspection, kartuId: string): StatusNilai | "-" {
  const prefix = kartuPrefix[kartuId] ?? "A";
  const items = insp.results.filter((r) => r.itemId.startsWith(prefix));
  if (!items.length || items.every((r) => r.status === null)) return "-";
  return items.some((r) => r.status === "M") ? "M" : "H";
}

/**
 * Overlay status perbaikan (Langkah 4 Guideline): bila kartu MERAH karena temuan
 * dan SEMUA temuan pada kartu itu sudah ditutup auditee + diverifikasi auditor
 * (status CLOSED), kartu kembali HIJAU di Papan Rekap & Detail Pemeriksaan.
 * Return: st = status kartu akhir, perbaikanSelesai = hijau hasil perbaikan (bukan hijau asli).
 */
export function kartuStatusDenganPerbaikan(insp: Inspection, kartuId: string, findings: Finding[]): { st: StatusNilai | "-"; perbaikanSelesai: boolean } {
  const st = kartuStatus(insp, kartuId);
  if (st !== "M") return { st, perbaikanSelesai: false };
  const prefix = kartuPrefix[kartuId] ?? "A";
  const rel = findings.filter((f) => f.inspectionId === insp.id && f.itemId.startsWith(prefix));
  if (rel.length > 0 && rel.every((f) => f.status === "CLOSED")) {
    return { st: "H", perbaikanSelesai: true };
  }
  return { st, perbaikanSelesai: false };
}
const kartuIdByPrefix: Record<string, string> = { A: "KMS-01", B: "KMS-02", C: "KMS-03", D: "KMS-04" };
export function prefixKartu(itemId: string) {
  return kartuIdByPrefix[itemId[0]] ?? "KMS-01";
}

// ---------- Papan Kamishibai ----------
export interface PapanRow {
  id: string;
  kode: string;
  minggu: number;
  pic: string;
  auditor: string;
  barak: string;
  afdeling: string;
  status: Record<string, StatusNilai | "-">;
  /** kartu yang kembali hijau karena seluruh temuan sudah ditutup (overlay perbaikan) */
  perbaikanSelesai: Record<string, boolean>;
  h: number;
  m: number;
  pct: number | null;
  fokus: string;
}

export function hitungPapan(inspections: Inspection[], namaAuditor: (id: string) => string, namaBarak: (id: string) => string, namaAfd: (id: string) => string, periode = "November 2026", findings?: Finding[]): PapanRow[] {
  return inspections
    .filter((i) => i.periode === periode)
    .sort((a, b) => a.minggu - b.minggu || a.kode.localeCompare(b.kode))
    .map((i) => {
      const status: Record<string, StatusNilai | "-"> = {};
      const perbaikanSelesai: Record<string, boolean> = {};
      let h = 0;
      let m = 0;
      let kosong = 0;
      KARTU.forEach((k) => {
        const { st, perbaikanSelesai: selesai } = findings
          ? kartuStatusDenganPerbaikan(i, k.id, findings)
          : { st: kartuStatus(i, k.id), perbaikanSelesai: false };
        status[k.id] = st;
        perbaikanSelesai[k.id] = selesai;
        if (st === "H") h++;
        else if (st === "M") m++;
        else kosong++;
      });
      const dinilai = h + m;
      return {
        id: i.id,
        kode: i.kode,
        minggu: i.minggu,
        pic: i.picLabel,
        auditor: namaAuditor(i.auditorId),
        barak: namaBarak(i.barakId),
        afdeling: namaAfd(i.afdelingId),
        status,
        perbaikanSelesai,
        h,
        m,
        pct: dinilai ? Math.round((h / dinilai) * 1000) / 10 : null,
        fokus: kosong > 0 ? "Terjadwal" : "Perumahan, Air Bersih & MCK, Listrik, Dapur, K3 & Fasilitas Pendukung",
      };
    });
}

export function tingkatPemenuhan(rows: PapanRow[]) {
  const perKartu: Record<string, { h: number; m: number }> = {};
  KARTU.forEach((k) => (perKartu[k.id] = { h: 0, m: 0 }));
  rows.forEach((r) => {
    KARTU.forEach((k) => {
      const st = r.status[k.id];
      if (st === "H") perKartu[k.id].h++;
      else if (st === "M") perKartu[k.id].m++;
    });
  });
  const totalH = Object.values(perKartu).reduce((a, v) => a + v.h, 0);
  const totalM = Object.values(perKartu).reduce((a, v) => a + v.m, 0);
  const total = totalH + totalM;
  return {
    perKartu,
    totalH,
    totalM,
    pct: total ? Math.round((totalH / total) * 1000) / 10 : 0,
  };
}
