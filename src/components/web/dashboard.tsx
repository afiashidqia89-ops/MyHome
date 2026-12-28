"use client";
import { useStore, namaAfdeling, namaBarak } from "@/lib/store";
import { ringkasBinding } from "@/lib/utils-rl";
import { LevelBadge, StatCard, StatusTemuanBadge, SlaInfo } from "@/components/rl-bits";
import { useTemuan } from "@/lib/queries";
import { AlertTriangle, CheckCircle2, ClipboardList, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PapanEmplasemen } from "@/components/web/papan-emplasemen";

export function WebDashboard() {
  const { session } = useStore();
  // AUDITEE: papan rekap unitnya + daftar tugas tindak lanjut
  if (session?.role === "AUDITEE") return <DashboardAuditee />;
  return <PapanEmplasemen />;
}

// ============ DASHBOARD AUDITEE — fokus tugas tindak lanjut yang ditugaskan ============
function DashboardAuditee() {
  const { session, setWebPage } = useStore();
  const { data: findings = [] } = useTemuan(true);

  const perluTindak = findings.filter((f) => f.status === "OPEN" || f.status === "IN_PROGRESS");
  const menungguVerif = findings.filter((f) => f.status === "SUBMITTED");
  const selesai = findings.filter((f) => f.status === "VERIFIED" || f.status === "CLOSED");
  const overdue = findings.filter((f) => f.status !== "CLOSED" && new Date(`${f.targetSelesai}T00:00:00+07:00`) < new Date());
  const urutSla = (a: typeof findings[number], b: typeof findings[number]) => a.targetSelesai.localeCompare(b.targetSelesai);

  // Di portal web, daftar temuan dilihat lewat halaman Rekap (detail & eksekusi tetap di APK)
  const bukaRekap = () => setWebPage("rekap");

  return (
    <div className="space-y-4">
      <PapanEmplasemen />

      <div className="rounded-xl border border-sky-200 bg-sky-50 p-4">
        <p className="text-[12.5px] font-bold text-sky-900">Peran Anda: AUDITEE — PIC perbaikan temuan</p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-sky-800">
          Dashboard ini hanya menampilkan <b>temuan yang ditugaskan kepada Anda</b> ({findings.length} tugas) di {session?.afdelingNama ? `Afdeling ${session.afdelingNama}` : "kebun Anda"}.
          Kerjakan perbaikan, unggah foto bukti, lalu kirim untuk diverifikasi auditor. Jalur eksekusi & matriks approval tersedia di tab <b>Panduan</b> APK Mobile.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard title="Perlu Tindak" value={perluTindak.length} sub="belum disubmit ke auditor" icon={<ClipboardList className="h-4 w-4" />} accent="red" />
        <StatCard title="Menunggu Verifikasi" value={menungguVerif.length} sub="bukti sudah terkirim" icon={<Flag className="h-4 w-4" />} accent="sky" />
        <StatCard title="Selesai" value={selesai.length} sub="terverifikasi & ditutup" icon={<CheckCircle2 className="h-4 w-4" />} />
        <StatCard title="Lewat SLA" value={overdue.length} sub="segera kerjakan / eskalasi" icon={<AlertTriangle className="h-4 w-4" />} accent="gold" />
      </div>

      <div className="rounded-xl border bg-white p-4 shadow-sm">
        <h3 className="text-[13px] font-bold text-slate-800">Tugas Saya — Perlu Ditindak ({perluTindak.length})</h3>
        <p className="text-[11px] text-slate-500">Temuan status BARU / SEDANG DIKERJAKAN — kerjakan lalu kirim bukti dari APK Mobile</p>
        <div className="mt-3 space-y-2">
          {perluTindak.length === 0 && <p className="text-[12px] italic text-slate-400">Tidak ada tugas tertunda — bagus, pertahankan!</p>}
          {[...perluTindak].sort(urutSla).map((f) => (
            <div key={f.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2.5">
              <LevelBadge level={f.level} />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-bold text-slate-700">{f.kode} • {namaBarak(f.barakId)} • {namaAfdeling(f.afdelingId)}</p>
                <p className="truncate text-[10.5px] text-slate-500">{f.uraian}</p>
              </div>
              <SlaInfo target={f.targetSelesai} />
              <StatusTemuanBadge status={f.status} />
              <Button onClick={bukaRekap} className="h-8 shrink-0 bg-forest px-3 text-[11px] hover:bg-forest-deep">Lihat di Rekap</Button>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-slate-800">Menunggu Verifikasi Auditor ({menungguVerif.length})</h3>
          <p className="text-[11px] text-slate-500">Bukti perbaikan Anda sedang diperiksa auditor di lapangan</p>
          <div className="mt-3 space-y-2">
            {menungguVerif.length === 0 && <p className="text-[12px] italic text-slate-400">Tidak ada bukti yang menunggu verifikasi.</p>}
            {menungguVerif.map((f) => (
              <button key={f.id} onClick={bukaRekap} className="flex w-full items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-left hover:border-forest">
                <LevelBadge level={f.level} />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-bold text-slate-700">{f.kode} • {namaBarak(f.barakId)}</p>
                  <p className="truncate text-[10.5px] text-slate-500">{f.uraian}</p>
                </div>
                <StatusTemuanBadge status={f.status} />
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-slate-800">Selesai ({selesai.length})</h3>
          <p className="text-[11px] text-slate-500">Riwayat perbaikan yang sudah diverifikasi & ditutup auditor</p>
          <div className="mt-3 space-y-2">
            {selesai.length === 0 && <p className="text-[12px] italic text-slate-400">Belum ada tugas yang selesai.</p>}
            {selesai.slice(0, 6).map((f) => (
              <div key={f.id} className="flex items-center gap-2 rounded-lg bg-slate-50 p-2.5">
                <LevelBadge level={f.level} />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-bold text-slate-700">{f.kode} • {namaBarak(f.barakId)}</p>
                  <p className="truncate text-[10.5px] text-slate-500">{f.uraian}</p>
                </div>
                <StatusTemuanBadge status={f.status} />
              </div>
            ))}
          </div>
        </div>
      </div>

      <p className="text-center text-[10px] text-slate-400">Sumber data: PostgreSQL server • temuan ter-scope otomatis ke akun Anda ({session?.nama}, {session?.role} • {ringkasBinding(session?.bindings, session?.kebunNama ?? "-")})</p>
    </div>
  );
}
