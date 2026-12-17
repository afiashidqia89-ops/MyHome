"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Download, FileText, Loader2, WifiOff } from "lucide-react";
import { ScreenHeader } from "@/components/mobile/frame";
import { Button } from "@/components/ui/button";

// ============ PANDUAN (semua peran) ============
// Isi layar = pilihan UNDUH PDF. File PDF ditanam di dalam aplikasi
// (public/Guideline_Auditor.pdf → ikut terbundel ke www/ di APK), jadi
// diunduh dari bundel lokal — TIDAK butuh jaringan/server sama sekali.
const BERKAS_PANDUAN = [
  {
    judul: "Guideline Auditor",
    deskripsi: "Penentuan jalur solusi temuan & matriks approval (Swakelola vs GS Project (POU) / Corporate), jenjang level 1–4, SLA, dan langkah kerja auditor saat menemukan status MERAH.",
    url: "/Guideline_Auditor.pdf",
    namaFile: "Guideline_Auditor.pdf",
    ukuran: "±119 KB",
  },
];

export function GuidelineScreen() {
  const [jalan, setJalan] = useState<string | null>(null);

  const unduh = async (b: (typeof BERKAS_PANDUAN)[number]) => {
    setJalan(b.namaFile);
    try {
      // Ambil dari bundel lokal aplikasi (same-origin) — bekerja offline.
      const res = await fetch(b.url, { cache: "force-cache" });
      if (!res.ok) throw new Error(`File tidak ditemukan (${res.status})`);
      const blob = new Blob([await res.arrayBuffer()], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = b.namaFile;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast.success(`${b.namaFile} diunduh`);
    } catch (e) {
      toast.error(`Unduh gagal: ${(e as Error).message}`);
    } finally {
      setJalan(null);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Panduan" sub="Dokumen PDF — dapat diunduh tanpa jaringan" />
      <div className="flex-1 space-y-3 overflow-y-auto thin-scroll p-3">
        <div className="flex items-start gap-2 rounded-xl bg-forest-soft p-3 text-[12px] leading-relaxed text-forest">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Dokumen panduan sudah tersimpan di dalam aplikasi, jadi bisa diunduh kapan saja tanpa sinyal atau koneksi server.</p>
        </div>

        {BERKAS_PANDUAN.map((b) => (
          <div key={b.namaFile} className="rounded-2xl border bg-white p-3">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                <FileText className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-bold text-slate-800">{b.judul}</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{b.deskripsi}</p>
                <p className="mt-1 text-[10.5px] font-semibold text-slate-400">PDF • {b.ukuran}</p>
              </div>
            </div>
            <Button onClick={() => unduh(b)} disabled={jalan === b.namaFile} className="mt-3 h-11 w-full bg-forest text-[13px] font-bold hover:bg-forest-deep">
              {jalan === b.namaFile ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Mengunduh...</> : <><Download className="mr-1.5 h-4 w-4" /> Unduh PDF</>}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
