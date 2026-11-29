"use client";
// ============================================================
// RumahLayak — Galeri foto pemeriksaan (portal web)
// Dipakai di menu DETAIL PEMERIKSAAN dan REKAP REPORT agar foto
// setiap transaksi pemeriksaan bisa dilihat & diperbesar.
// ============================================================
import { useEffect, useState } from "react";
import { Camera, ChevronLeft, ChevronRight, MapPin, X } from "lucide-react";
import { labelItem, namaAfdeling, namaBarak } from "@/lib/store";
import { fmtKoor, fmtTanggalWaktu } from "@/lib/utils-rl";
import type { Foto, Inspection } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface FotoItem extends Foto {
  itemId: string;
  itemLabel: string;
}

/** Kumpulkan seluruh foto dari semua item pemeriksaan (urut kode item). */
export function kumpulFoto(insp: Inspection): FotoItem[] {
  const out: FotoItem[] = [];
  for (const r of insp.results) {
    for (const f of r.fotos ?? []) {
      if (!f.dataUrl) continue; // foto kosong (dibuang saat cache offline) tidak ditampilkan
      out.push({ ...f, itemId: r.itemId, itemLabel: labelItem(r.itemId) });
    }
  }
  return out;
}

/** Jumlah foto pemeriksaan (termasuk yang isinya sudah dibuang dari cache). */
export function hitungFoto(insp: Inspection): number {
  return insp.results.reduce((n, r) => n + (r.fotos?.length ?? 0), 0);
}

// ---------- Pratinjau layar penuh dengan tombol sebelumnya/berikutnya ----------
export function LightboxFoto({ daftar, index, onGanti, onTutup }: {
  daftar: FotoItem[];
  index: number;
  onGanti: (i: number) => void;
  onTutup: () => void;
}) {
  const f = daftar[index];
  useEffect(() => {
    const tombol = (e: KeyboardEvent) => {
      if (e.key === "Escape") onTutup();
      if (e.key === "ArrowLeft" && index > 0) onGanti(index - 1);
      if (e.key === "ArrowRight" && index < daftar.length - 1) onGanti(index + 1);
    };
    window.addEventListener("keydown", tombol);
    return () => window.removeEventListener("keydown", tombol);
  }, [index, daftar.length, onGanti, onTutup]);
  if (!f) return null;
  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-black/85 p-4" onClick={onTutup} role="dialog" aria-label="Pratinjau foto">
      <div className="flex items-start justify-between gap-3 text-white">
        <div className="min-w-0 text-[12.5px]">
          <p className="font-bold">{f.itemId} — {f.itemLabel}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11.5px] text-white/70">
            <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {fmtKoor(f.lat, f.lng)}</span>
            <span>{fmtTanggalWaktu(f.timestamp)}</span>
            <span>Foto {index + 1} / {daftar.length}</span>
          </p>
        </div>
        <button onClick={onTutup} aria-label="Tutup" className="rounded-full bg-white/15 p-2 hover:bg-white/30"><X className="h-4 w-4" /></button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center" onClick={(e) => e.stopPropagation()}>
        {index > 0 && (
          <button onClick={() => onGanti(index - 1)} aria-label="Foto sebelumnya" className="absolute left-0 z-10 rounded-full bg-white/20 p-2 text-white hover:bg-white/40"><ChevronLeft className="h-5 w-5" /></button>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={f.dataUrl} alt={f.label} className="max-h-full max-w-full rounded-lg object-contain" />
        {index < daftar.length - 1 && (
          <button onClick={() => onGanti(index + 1)} aria-label="Foto berikutnya" className="absolute right-0 z-10 rounded-full bg-white/20 p-2 text-white hover:bg-white/40"><ChevronRight className="h-5 w-5" /></button>
        )}
      </div>
    </div>
  );
}

// ---------- Kotak foto kecil (klik = perbesar) ----------
export function MiniFoto({ foto, onBuka, className }: { foto: FotoItem; onBuka: () => void; className?: string }) {
  return (
    <button type="button" onClick={onBuka} title={`${foto.itemId} — ${foto.itemLabel}`} className={cn("shrink-0 overflow-hidden rounded border border-slate-200 bg-white", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={foto.dataUrl} alt={foto.label} loading="lazy" className="h-full w-full cursor-zoom-in object-cover" />
    </button>
  );
}

// ---------- Galeri semua foto satu transaksi (dikelompokkan per item) ----------
export function GaleriPemeriksaan({ insp }: { insp: Inspection }) {
  const semua = kumpulFoto(insp);
  const total = hitungFoto(insp);
  const [buka, setBuka] = useState<number | null>(null);
  const kelompok = new Map<string, FotoItem[]>();
  semua.forEach((f) => kelompok.set(f.itemId, [...(kelompok.get(f.itemId) ?? []), f]));

  return (
    <div className="rounded-lg border bg-white p-3">
      <p className="flex items-center gap-1.5 text-[12px] font-bold text-slate-800">
        <Camera className="h-3.5 w-3.5 text-forest" /> Foto Pemeriksaan ({total})
      </p>
      {semua.length === 0 ? (
        <p className="mt-2 rounded border border-dashed border-slate-200 p-3 text-center text-[11.5px] text-slate-400">
          {total > 0 ? "Foto belum termuat di perangkat ini — segarkan data saat online." : "Belum ada foto pada pemeriksaan ini."}
        </p>
      ) : (
        <div className="mt-2 space-y-2.5">
          {[...kelompok.entries()].map(([itemId, fotos]) => (
            <div key={itemId}>
              <p className="text-[11px] font-semibold text-slate-600">{itemId} — {fotos[0].itemLabel}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {fotos.map((f) => (
                  <MiniFoto key={f.id} foto={f} onBuka={() => setBuka(semua.indexOf(f))} className="h-20 w-28" />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {buka !== null && <LightboxFoto daftar={semua} index={buka} onGanti={setBuka} onTutup={() => setBuka(null)} />}
    </div>
  );
}

// ---------- Tombol kecil di tabel Rekap: jumlah foto → jendela galeri ----------
export function TombolFotoRekap({ insp }: { insp: Inspection }) {
  const [terbuka, setTerbuka] = useState(false);
  const total = hitungFoto(insp);
  if (total === 0) return <span className="text-[11px] text-slate-300">0</span>;
  return (
    <>
      <button
        type="button"
        onClick={() => setTerbuka(true)}
        className="inline-flex items-center gap-1 rounded border border-forest/30 bg-white px-1.5 py-0.5 text-[11px] font-bold text-forest hover:bg-forest hover:text-white"
        title="Lihat foto pemeriksaan"
      >
        <Camera className="h-3 w-3" /> {total}
      </button>
      {terbuka && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 p-4" onClick={() => setTerbuka(false)}>
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 bg-forest px-4 py-3 text-white">
              <div className="min-w-0">
                <p className="text-[13px] font-bold">{insp.kode}</p>
                <p className="text-[11.5px] text-white/75">{namaAfdeling(insp.afdelingId)} — {namaBarak(insp.barakId)} • {insp.tanggal}</p>
              </div>
              <button onClick={() => setTerbuka(false)} aria-label="Tutup" className="rounded-full bg-white/15 p-1.5 hover:bg-white/30"><X className="h-4 w-4" /></button>
            </div>
            <div className="overflow-y-auto p-3"><GaleriPemeriksaan insp={insp} /></div>
          </div>
        </div>
      )}
    </>
  );
}
