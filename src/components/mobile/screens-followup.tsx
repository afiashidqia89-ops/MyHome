"use client";
// ============================================================
// MyHome — Menu FOLLOW UP (tindak lanjut hasil temuan auditor)
//
// Isi:
//   • Ringkasan tugas follow up per status (dalam binding unit user)
//   • AUDITEE : daftar temuan yang ditugaskan ke dirinya ATAU temuan
//     pada unit tempat dia terdaftar — kerjakan, kirim bukti
//     perbaikan + foto, lalu tunggu verifikasi auditor
//   • AUDITOR/ADMIN: pantau temuan yang buktinya menunggu verifikasi
//   • Tap item → layar Detail Temuan (form kirim bukti & verifikasi)
// Data ter-scope otomatis mengikuti unit tempat user terdaftar
// (binding estate/kebun/afdeling — resolusi di server).
// ============================================================
import { useState } from "react";
import { useStore, namaAfdeling, namaBarak } from "@/lib/store";
import { useTemuan } from "@/lib/queries";
import { fmtTanggal, ringkasBinding } from "@/lib/utils-rl";
import { ScreenHeader } from "@/components/mobile/frame";
import { LevelBadge, SlaInfo, StatusTemuanBadge } from "@/components/rl-bits";
import { ChevronRight, Hammer, Loader2, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Finding } from "@/lib/types";

function KartuTemuan({ f, onBuka }: { f: Finding; onBuka: () => void }) {
  return (
    <button onClick={onBuka} className="w-full rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-forest">
      <div className="flex items-center gap-2">
        <LevelBadge level={f.level} />
        <span className="text-[14px] font-bold text-slate-800">{f.kode}</span>
        <StatusTemuanBadge status={f.status} />
        {f.followUps.length > 0 && (
          <span className="ml-auto rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-500">{f.followUps.length} follow up</span>
        )}
      </div>
      <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-slate-600">{f.uraian}</p>
      <div className="mt-2 flex items-center justify-between border-t pt-2">
        <span className="flex items-center gap-1 text-[12px] text-slate-400"><MapPin className="h-3 w-3" /> {namaBarak(f.barakId)} • {namaAfdeling(f.afdelingId)}</span>
        <SlaInfo target={f.targetSelesai} />
      </div>
      <p className="mt-1 text-[11px] text-slate-400">Dibuat {fmtTanggal(f.createdAt)} • bukti terakhir {f.followUps.length ? fmtTanggal(f.followUps[f.followUps.length - 1].tanggal) : "-"}</p>
    </button>
  );
}

export function FollowUpScreen() {
  const store = useStore();
  const { session, setActiveFinding, setMobileScreen } = store;
  const { data: findings = [], isLoading } = useTemuan(true);
  const [tab, setTab] = useState<"tugas" | "riwayat">("tugas");

  if (!session) return null;
  const auditee = session.role === "AUDITEE";

  const perluTindak = findings.filter((f) => f.status === "OPEN" || f.status === "IN_PROGRESS");
  const menungguVerifikasi = findings.filter((f) => f.status === "SUBMITTED" || f.status === "VERIFIED");
  const selesai = findings.filter((f) => f.status === "CLOSED");

  const buka = (id: string) => {
    setActiveFinding(id);
    setMobileScreen("finding-detail");
  };

  const daftar = tab === "tugas" ? [...perluTindak, ...menungguVerifikasi] : selesai;

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader
        title="Follow Up Temuan"
        sub={`${auditee ? "Perbaikan atas temuan auditor" : "Pantauan bukti perbaikan auditee"} — ${ringkasBinding(session.bindings, session.kebunNama ?? "seluruh kebun")}`}
      />

      {/* Ringkasan status */}
      <div className="shrink-0 grid grid-cols-3 gap-2 border-b bg-white p-3">
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-2.5 text-center">
          <p className="text-[19px] font-extrabold text-sky-700">{perluTindak.length}</p>
          <p className="text-[11px] leading-tight text-slate-500">perlu<br />ditindak</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-center">
          <p className="text-[19px] font-extrabold text-amber-700">{menungguVerifikasi.length}</p>
          <p className="text-[11px] leading-tight text-slate-500">menunggu<br />verifikasi</p>
        </div>
        <div className="rounded-xl border border-green-200 bg-green-50 p-2.5 text-center">
          <p className="text-[19px] font-extrabold text-green-700">{selesai.length}</p>
          <p className="text-[11px] leading-tight text-slate-500">selesai<br />(ditutup)</p>
        </div>
      </div>

      {/* Segmen daftar */}
      <div className="shrink-0 space-y-2 border-b bg-white px-3 py-2">
        <div className="grid grid-cols-2 gap-1">
          <button onClick={() => setTab("tugas")} className={cn("rounded-lg py-2 text-[13px] font-bold", tab === "tugas" ? "bg-forest text-white" : "bg-slate-100 text-slate-600")}>
            {auditee ? "TUGAS SAYA" : "BERJALAN"} ({perluTindak.length + menungguVerifikasi.length})
          </button>
          <button onClick={() => setTab("riwayat")} className={cn("rounded-lg py-2 text-[13px] font-bold", tab === "riwayat" ? "bg-forest text-white" : "bg-slate-100 text-slate-600")}>
            SELESAI ({selesai.length})
          </button>
        </div>
        <p className="px-0.5 text-[12px] leading-relaxed text-slate-500">
          {auditee
            ? "Buka temuan → uraikan perbaikan + kirim foto bukti (kamera bawaan). Hasilnya langsung tampil di portal web admin/auditor."
            : "Buka temuan untuk memverifikasi bukti perbaikan auditee sebelum menutup temuan."}
        </p>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto thin-scroll p-3">
        {isLoading && <p className="mt-10 text-center text-[14px] text-slate-400"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Memuat dari server...</p>}
        {!isLoading && daftar.length === 0 && (
          <div className="mt-10 rounded-xl border border-dashed border-slate-200 bg-white p-5 text-center">
            <Hammer className="mx-auto h-6 w-6 text-slate-300" />
            <p className="mt-2 text-[14px] font-bold text-slate-500">{tab === "tugas" ? "Tidak ada tindak lanjut berjalan" : "Belum ada temuan yang selesai"}</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-400">
              {auditee
                ? "Temuan dari hasil pemeriksaan auditor pada unit tempat Anda terdaftar akan muncul di sini — setiap item MERAH otomatis menjadi tugas follow up."
                : "Temuan pada unit terikat akun Anda yang sudah ditutup akan terarsip di sini."}
            </p>
          </div>
        )}
        {daftar.map((f) => (
          <KartuTemuan key={f.id} f={f} onBuka={() => buka(f.id)} />
        ))}
        {!isLoading && daftar.length > 0 && (
          <p className="flex items-center justify-center gap-1 pt-1 text-[11.5px] text-slate-300">
            Tap temuan untuk membuka detail <ChevronRight className="h-3 w-3" />
          </p>
        )}
      </div>
    </div>
  );
}
