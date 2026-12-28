"use client";
// Papan Rekap Visual Kamishibai per afdeling (Dashboard web). Angka berasal dari
// modul yang sama dengan Rekap Report (hitungPapan), termasuk overlay temuan CLOSED.
import { useMemo, useState } from "react";
import { ListFilter } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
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

const KOSONG = "(Belum ada)";

/** Tombol filter di judul kolom: centang satu atau beberapa nilai (kosong = semua). */
function FilterKolom({ judul, opsi, dipilih, onUbah }: { judul: string; opsi: string[]; dipilih: string[]; onUbah: (v: string[]) => void }) {
  const [cari, setCari] = useState("");
  const tampil = opsi.filter((o) => o.toLowerCase().includes(cari.trim().toLowerCase()));
  const aktif = dipilih.length > 0;
  return (
    <Popover onOpenChange={() => setCari("")}>
      <PopoverTrigger
        aria-label={`Filter ${judul}`}
        className={cn("inline-flex h-6 min-w-6 shrink-0 items-center justify-center gap-0.5 rounded-md px-1 transition", aktif ? "bg-white text-[#1B4332]" : "bg-white/15 text-white hover:bg-white/30")}
      >
        <ListFilter className="h-3.5 w-3.5" />
        {aktif && <span className="text-[10px] font-bold">{dipilih.length}</span>}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2 text-[12px] font-normal text-slate-700">
        <input
          value={cari}
          onChange={(e) => setCari(e.target.value)}
          placeholder={`Cari ${judul.toLowerCase()}...`}
          className="mb-2 h-8 w-full rounded-md border px-2 text-[12px] outline-none focus:border-[#2D6A4F]"
        />
        <div className="max-h-56 overflow-auto">
          {!tampil.length && <p className="px-1 py-2 text-slate-400">Tidak ada pilihan</p>}
          {tampil.map((o) => (
            <label key={o} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1.5 hover:bg-slate-100">
              <Checkbox checked={dipilih.includes(o)} onCheckedChange={() => onUbah(dipilih.includes(o) ? dipilih.filter((x) => x !== o) : [...dipilih, o])} />
              {o}
            </label>
          ))}
        </div>
        <button onClick={() => onUbah([])} disabled={!aktif} className="mt-2 h-8 w-full rounded-md border text-[11px] font-bold text-[#1B4332] disabled:opacity-40">
          Tampilkan semua
        </button>
      </PopoverContent>
    </Popover>
  );
}

export function PapanEmplasemen() {
  const { master } = useStore();
  const { data: inspections = [] } = useInspeksi(true);
  const { data: findings = [] } = useTemuan(true);
  const periode = master?.periodeAktif;

  const semua = useMemo(() => {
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
    return (master?.afdelings ?? [])
      .map((a) => {
        const kebun = master?.kebuns.find((k) => k.id === a.kebunId)?.nama ?? "-";
        const nilai = MINGGU.flatMap((w) => KARTU.map((k) => sel.get(`${a.id}|${w}|${k.id}`)));
        return {
          id: a.id,
          kebun,
          afdeling: /^\d+$/.test(a.nama) ? `Afdeling ${a.nama.padStart(2, "0")}` : a.nama,
          pic: [...(pic.get(a.id) ?? [])].join(", "),
          daftarPic: [...(pic.get(a.id) ?? [KOSONG])],
          nilai,
          h: nilai.filter((v) => v === "H").length,
          m: nilai.filter((v) => v === "M").length,
        };
      })
      .sort((a, b) => urut(a.kebun, b.kebun) || urut(a.afdeling, b.afdeling));
  }, [inspections, findings, master, periode]);

  // ---------- Filter judul kolom ----------
  const [fKebun, setKebun] = useState<string[]>([]);
  const [fArea, setArea] = useState<string[]>([]);
  const [fPic, setPic] = useState<string[]>([]);
  const unik = (v: string[]) => [...new Set(v)].sort(urut);
  const diKebun = semua.filter((b) => !fKebun.length || fKebun.includes(b.kebun));
  const opsiArea = unik(diKebun.map((b) => b.afdeling));
  const areaAktif = fArea.filter((v) => opsiArea.includes(v)); // abaikan pilihan di luar kebun terpilih
  const baris = diKebun.filter((b) => (!areaAktif.length || areaAktif.includes(b.afdeling)) && (!fPic.length || b.daftarPic.some((p) => fPic.includes(p))));
  const kaki = Array.from({ length: MINGGU.length * KARTU.length }, (_, i) =>
    persen(baris.filter((b) => b.nilai[i] === "H").length, baris.filter((b) => b.nilai[i] === "M").length),
  );
  const totalH = baris.reduce((s, b) => s + b.h, 0);
  const totalM = baris.reduce((s, b) => s + b.m, 0);
  const adaFilter = fKebun.length + areaAktif.length + fPic.length > 0;

  const th = "border border-white/25 px-2 py-2 align-middle font-bold";
  const td = "border border-slate-300 px-1.5 py-1.5 text-center";

  return (
    <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
      <h2 className="bg-[#1B4332] px-4 py-3 text-center text-[13px] font-bold uppercase text-white">
        Papan Rekap Visual Kamishibai - Kebutuhan Dasar Emplasemen TK Panen
      </h2>
      <div className="flex flex-wrap justify-center gap-x-16 gap-y-1 py-2 text-[11px] font-bold text-slate-800">
        <span>Bulan / Tahun: {periode ?? "-"}</span>
        <span>Jadwal Audit: MINGGUAN (W1 - W4)</span>
        {adaFilter && (
          <button onClick={() => { setKebun([]); setArea([]); setPic([]); }} className="text-[#C62828] underline">
            Hapus filter ({baris.length} dari {semua.length} baris)
          </button>
        )}
      </div>
      <div className="max-h-[70vh] overflow-auto">
        <table className="w-full min-w-[1200px] border-collapse text-[11px]">
          <thead className="sticky top-0 z-10 text-white">
            <tr className="bg-[#2D6A4F]">
              <th rowSpan={2} className={cn(th, "w-[96px]")}>
                <span className="flex items-center justify-center gap-1.5 whitespace-nowrap">Kebun <FilterKolom judul="Kebun" opsi={unik(semua.map((b) => b.kebun))} dipilih={fKebun} onUbah={setKebun} /></span>
              </th>
              <th rowSpan={2} className={cn(th, "w-[124px]")}>
                <span className="flex items-center justify-center gap-1.5 whitespace-nowrap">Area Audit <FilterKolom judul="Area Audit" opsi={opsiArea} dipilih={areaAktif} onUbah={setArea} /></span>
              </th>
              <th rowSpan={2} className={cn(th, "min-w-[250px]")}>Fokus Kebutuhan Dasar Emplasemen TK Panen</th>
              <th rowSpan={2} className={cn(th, "w-[140px]")}>
                <span className="flex items-center justify-center gap-1.5">
                  <span className="leading-tight">PIC Auditor<span className="block text-[10px] font-normal text-white/80">Jadwal Mingguan</span></span>
                  <FilterKolom judul="PIC Auditor" opsi={unik(semua.flatMap((b) => b.daftarPic))} dipilih={fPic} onUbah={setPic} />
                </span>
              </th>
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
              <tr><td colSpan={23} className={cn(td, "py-8 text-slate-400")}>{adaFilter ? "Tidak ada data yang cocok dengan filter." : "Belum ada data afdeling pada akun ini."}</td></tr>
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
