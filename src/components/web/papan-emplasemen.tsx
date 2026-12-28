"use client";
// Papan Rekap Visual Kamishibai per afdeling (Dashboard web). Angka berasal dari
// modul yang sama dengan Rekap Report (hitungPapan), termasuk overlay temuan CLOSED.
import { useMemo } from "react";
import { useStore, namaAfdeling, namaBarak } from "@/lib/store";
import { useInspeksi, useTemuan } from "@/lib/queries";
import { hitungPapan } from "@/lib/utils-rl";
import { KARTU } from "@/lib/data";
import { cn } from "@/lib/utils";

const MINGGU = [1, 2, 3, 4];
const JUDUL_KARTU: Record<string, string> = { "KMS-01": "Hunian", "KMS-02": "Air & Sanitasi", "KMS-03": "Listrik & Dapur", "KMS-04": "K3 & Pendukung" };
const FOKUS = "Hunian, Air & Sanitasi, Listrik & Dapur, K3 & Pendukung";
const persen = (h: number, m: number) => (h + m ? `${Math.round((h / (h + m)) * 1000) / 10}%` : "");
const urut = (a: string, b: string) => a.localeCompare(b, "id", { numeric: true });

export function PapanEmplasemen() {
  const { master } = useStore();
  const { data: inspections = [] } = useInspeksi(true);
  const { data: findings = [] } = useTemuan(true);
  const periode = master?.periodeAktif;

  const { baris, kaki, totalH, totalM } = useMemo(() => {
    const perId = new Map(inspections.map((i) => [i.id, i]));
    // sel[afdelingId|minggu|kartu]: M menang atas H bila ada beberapa rumah
    const sel = new Map<string, "H" | "M">();
    const pic = new Map<string, Set<string>>();
    for (const r of hitungPapan(inspections, () => "", namaBarak, namaAfdeling, periode, findings)) {
      const insp = perId.get(r.id);
      if (!insp) continue;
      const minggu = Math.min(Math.max(insp.minggu, 1), 4);
      for (const k of KARTU) {
        const st = r.status[k.id];
        const kunci = `${insp.afdelingId}|${minggu}|${k.id}`;
        if (st === "M" || (st === "H" && !sel.has(kunci))) sel.set(kunci, st);
      }
      const jabatan = insp.auditorJabatan || master?.users.find((u) => u.id === insp.auditorId)?.jabatan || insp.picLabel;
      if (jabatan) pic.set(insp.afdelingId, (pic.get(insp.afdelingId) ?? new Set()).add(jabatan));
    }

    // Data master dari server sudah dibatasi sesuai unit akun yang login
    const baris = (master?.afdelings ?? [])
      .map((a) => {
        const kebun = master?.kebuns.find((k) => k.id === a.kebunId)?.nama ?? "-";
        const nilai = MINGGU.flatMap((w) => KARTU.map((k) => sel.get(`${a.id}|${w}|${k.id}`)));
        return {
          id: a.id,
          kebun,
          afdeling: /^\d+$/.test(a.nama) ? `Afdeling ${a.nama.padStart(2, "0")}` : a.nama,
          pic: [...(pic.get(a.id) ?? [])].join(", "),
          nilai,
          h: nilai.filter((v) => v === "H").length,
          m: nilai.filter((v) => v === "M").length,
        };
      })
      .sort((a, b) => urut(a.kebun, b.kebun) || urut(a.afdeling, b.afdeling));

    const kaki = Array.from({ length: MINGGU.length * KARTU.length }, (_, i) =>
      persen(baris.filter((b) => b.nilai[i] === "H").length, baris.filter((b) => b.nilai[i] === "M").length),
    );
    return { baris, kaki, totalH: baris.reduce((s, b) => s + b.h, 0), totalM: baris.reduce((s, b) => s + b.m, 0) };
  }, [inspections, findings, master, periode]);

  const th = "border border-white/30 px-1.5 py-1.5 font-bold";
  const td = "border border-slate-300 px-1.5 py-1.5 text-center";

  return (
    <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
      <h2 className="bg-[#1B4332] px-4 py-3 text-center text-[13px] font-bold uppercase text-white">
        Papan Rekap Visual Kamishibai - Kebutuhan Dasar Emplasemen TK Panen
      </h2>
      <div className="flex flex-wrap justify-center gap-x-16 gap-y-1 py-2 text-[11px] font-bold text-slate-800">
        <span>Bulan / Tahun: {periode ?? "-"}</span>
        <span>Jadwal Audit: MINGGUAN (W1 - W4)</span>
      </div>
      <div className="max-h-[70vh] overflow-auto">
        <table className="w-full min-w-[1200px] border-collapse text-[11px]">
          <thead className="sticky top-0 z-10 text-white">
            <tr className="bg-[#2D6A4F]">
              <th rowSpan={2} className={th}>Kebun</th>
              <th rowSpan={2} className={th}>Area Audit</th>
              <th rowSpan={2} className={th}>Fokus Kebutuhan Dasar Emplasemen TK Panen</th>
              <th rowSpan={2} className={th}>PIC Auditor (Jadwal Mingguan)</th>
              {MINGGU.map((w) => (
                <th key={w} colSpan={KARTU.length} className={cn(th, "bg-[#1B4332]")}>MINGGU {w} (W{w})</th>
              ))}
              <th rowSpan={2} className={cn(th, "bg-[#1B4332]")}>Total Hijau (H)</th>
              <th rowSpan={2} className={cn(th, "bg-[#1B4332]")}>Total Merah (M)</th>
              <th rowSpan={2} className={cn(th, "bg-[#1B4332]")}>% Kelayakan</th>
            </tr>
            <tr className="bg-[#40916C]">
              {MINGGU.flatMap((w) => KARTU.map((k) => <th key={`${w}${k.id}`} className={cn(th, "w-14 text-[10px] leading-tight")}>{JUDUL_KARTU[k.id]}</th>))}
            </tr>
          </thead>
          <tbody>
            {!baris.length && (
              <tr><td colSpan={23} className={cn(td, "py-8 text-slate-400")}>Belum ada data afdeling pada akun ini.</td></tr>
            )}
            {baris.map((b, i) => (
              <tr key={b.id} className={i % 2 ? "bg-slate-50" : ""}>
                <td className={cn(td, "font-bold")}>{b.kebun}</td>
                <td className={cn(td, "whitespace-nowrap font-bold")}>{b.afdeling}</td>
                <td className={cn(td, "text-left")}>{FOKUS}</td>
                <td className={cn(td, "font-semibold")}>{b.pic}</td>
                {b.nilai.map((v, j) => (
                  <td key={j} className={cn(td, "font-bold text-white", v === "H" && "bg-[#2E7D32]", v === "M" && "bg-[#C62828]")}>{v}</td>
                ))}
                <td className={cn(td, "font-bold")}>{b.h}</td>
                <td className={cn(td, "font-bold")}>{b.m}</td>
                <td className={cn(td, "font-bold")}>{persen(b.h, b.m) || "0%"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-[#E4F0E6] font-bold text-[#14261C]">
            <tr>
              <td colSpan={4} className={td}>TINGKAT PEMENUHAN KEBUTUHAN DASAR PER KARTU (%)</td>
              {kaki.map((v, i) => <td key={i} className={cn(td, "text-[10px]")}>{v}</td>)}
              <td className={td}>{totalH}</td>
              <td className={td}>{totalM}</td>
              <td className={td}>{persen(totalH, totalM) || "0%"}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
