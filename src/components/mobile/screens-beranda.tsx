"use client";
// ============================================================
// RumahKita — BERANDA (layar pertama SEMUA peran setelah login)
//
// Isi (diringkas sesuai permintaan — tanpa baris binding,
// tanpa banner aksi utama, tanpa blok status sinkronisasi):
//   • Kartu sapaan (nama, jabatan, peran)
//   • Statistik ringkas periode aktif
//   • Akses cepat menu
// ============================================================
import { useStore } from "@/lib/store";
import { useInspeksi, useTemuan } from "@/lib/queries";
import { ScreenHeader } from "@/components/mobile/frame";
import { LogoMark } from "@/components/mobile/screens-core";
import { Camera, Database, Flag, MapPinned, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";

export function BerandaScreen() {
  const { session, master, setMobileScreen } = useStore();
  const { data: inspections = [] } = useInspeksi(true);
  const { data: findings = [] } = useTemuan(true);

  if (!session) return null;

  const auditor = session.role === "AUDITOR";
  const periode = master?.periodeAktif ?? "";

  const pemeriksaanPeriode = inspections.filter(
    (i) => i.periode === periode && i.results.some((r) => r.status !== null),
  );
  const temuanAktif = findings.filter((f) => f.status !== "CLOSED");

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Beranda" sub={`${periode ? `Periode ${periode}` : "RumahKita"} — Kamishibai Emplasemen`} />

      <div className="flex-1 space-y-3 overflow-y-auto thin-scroll p-3">
        {/* ---- SAPAAN ---- */}
        <div className="flex min-h-[170px] flex-col justify-end rounded-3xl bg-forest-deep bg-cover bg-center p-4 text-white" style={{ backgroundImage: "linear-gradient(transparent 20%, rgba(9,28,17,.92)), url(/login-cover-mobile.jpg)" }}>
          <div className="flex items-center gap-3">
            <LogoMark size={44} />
            <div className="min-w-0">
              <p className="truncate text-[16px] font-bold">Halo, {session.nama.split(" ")[0]}</p>
              <p className="truncate text-[12px] text-white/70">{session.jabatan}</p>
            </div>
            <span className="ml-auto shrink-0 rounded bg-gold px-2 py-0.5 text-[11px] font-bold text-forest-deep">{session.role}</span>
          </div>
        </div>

        {/* ---- STATISTIK PERIODE ---- */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl border bg-white p-2.5 text-center">
            <p className="text-[18px] font-extrabold text-forest">{pemeriksaanPeriode.length}</p>
            <p className="text-[10px] leading-tight text-slate-500">pemeriksaan<br />{periode || "periode ini"}</p>
          </div>
          <div className="rounded-xl border bg-white p-2.5 text-center">
            <p className={cn("text-[18px] font-extrabold", temuanAktif.length ? "text-red-600" : "text-forest")}>{temuanAktif.length}</p>
            <p className="text-[10px] leading-tight text-slate-500">temuan<br />aktif</p>
          </div>
          <div className="rounded-xl border bg-white p-2.5 text-center">
            <p className="text-[18px] font-extrabold text-forest">{master?.baraks.length ?? 0}</p>
            <p className="text-[10px] leading-tight text-slate-500">perumahan<br />unit terikat</p>
          </div>
        </div>

        {/* ---- AKSES CEPAT ---- */}
        <div className="rounded-2xl border bg-white p-3">
          <p className="text-[12px] font-bold text-slate-500">AKSES CEPAT</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {auditor && (
              <>
                <button onClick={() => setMobileScreen("inspect-new")} className="flex flex-col items-center gap-1 rounded-xl bg-forest-soft p-3 text-forest transition hover:bg-forest hover:text-white">
                  <Camera className="h-5 w-5" /><span className="text-[11px] font-bold">Periksa</span>
                </button>
                <button onClick={() => setMobileScreen("peta")} className="flex flex-col items-center gap-1 rounded-xl bg-forest-soft p-3 text-forest transition hover:bg-forest hover:text-white">
                  <MapPinned className="h-5 w-5" /><span className="text-[11px] font-bold">Peta Rumah</span>
                </button>
              </>
            )}
            <button onClick={() => setMobileScreen("findings")} className="flex flex-col items-center gap-1 rounded-xl bg-forest-soft p-3 text-forest transition hover:bg-forest hover:text-white">
              <Flag className="h-5 w-5" /><span className="text-[11px] font-bold">Temuan</span>
            </button>
            <button onClick={() => setMobileScreen("guideline")} className="flex flex-col items-center gap-1 rounded-xl bg-forest-soft p-3 text-forest transition hover:bg-forest hover:text-white">
              <Wrench className="h-5 w-5" /><span className="text-[11px] font-bold">Panduan</span>
            </button>
            <button onClick={() => setMobileScreen("profile")} className="flex flex-col items-center gap-1 rounded-xl bg-forest-soft p-3 text-forest transition hover:bg-forest hover:text-white">
              <Database className="h-5 w-5" /><span className="text-[11px] font-bold">Data</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
