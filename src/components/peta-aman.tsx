"use client";
import { useEffect, useState } from "react";
import { Loader2, MapPinOff } from "lucide-react";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Loader peta TAHAN-GAGAL.
 * next/dynamic (React.lazy + Suspense) melempar ChunkLoadError LURUS ke error
 * global Next saat chunk gagal diunduh (peta dibuka pertama kali saat offline
 * di portal web) → SELURUH aplikasi mati ("client-side exception") dan error
 * boundary klasik pun tidak menangkapnya di Next 16.
 * Di sini import() dipanggil MANUAL di useEffect: kegagalan ditangkap promise,
 * state lokal berubah "gagal" → hanya panel peta menampilkan pesan ramah +
 * tombol coba lagi; pemeriksaan, temuan & rekap tetap jalan normal.
 * (Di APK/Capacitor chunk adalah file lokal perangkat — selalu berhasil.)
 */
export function gunakanMuatPeta(muat: () => Promise<any>, pilih: (m: any) => any) {
  const [Komp, setKomp] = useState<any>(null);
  const [gagal, setGagal] = useState(false);
  const [coba, setCoba] = useState(0);

  useEffect(() => {
    let hidup = true;
    setKomp(null);
    setGagal(false);
    muat()
      .then((m) => {
        if (hidup) setKomp(() => pilih(m));
      })
      .catch(() => {
        if (hidup) setGagal(true);
      });
    return () => {
      hidup = false;
    };
    // muat & pilih sengaja tidak masuk dep — pemanggil membuat fungsi baru tiap
    // render; muat ulang hanya boleh terjadi lewat tombol "Coba Lagi" (coba).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coba]);

  return { Komp, gagal, cobaLagi: () => setCoba((c) => c + 1) };
}

/** Panel pemuatan / gagal peta (dipakai bersama layar peta mobile & web). */
export function PanelPetaStatus({
  gagal,
  cobaLagi,
  tinggi = "h-[280px]",
}: {
  gagal: boolean;
  cobaLagi: () => void;
  tinggi?: string;
}) {
  if (!gagal) {
    return (
      <div className={`flex items-center justify-center bg-slate-200 ${tinggi}`}>
        <span className="flex items-center gap-2 text-[13px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Memuat peta...</span>
      </div>
    );
  }
  return (
    <div className={`flex flex-col items-center justify-center gap-2.5 bg-slate-200/70 px-6 text-center ${tinggi}`}>
      <MapPinOff className="h-7 w-7 text-slate-400" />
      <p className="text-[13px] font-bold text-slate-600">Peta belum dapat dimuat</p>
      <p className="max-w-[260px] text-[11.5px] leading-relaxed text-slate-500">
        Modul peta belum lengkap di perangkat. Daftar titik di bawah tetap bisa dipakai — buka kembali saat online untuk memuat peta.
      </p>
      <button
        onClick={cobaLagi}
        className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-forest px-3 py-1.5 text-[12px] font-bold text-white"
      >
        <Loader2 className="h-3.5 w-3.5" /> Coba Muat Peta Lagi
      </button>
    </div>
  );
}
