"use client";
import { useMemo } from "react";
import { useStore, namaAfdeling, namaBarak } from "@/lib/store";
import { barakSesuaiBinding, kartuStatusDenganPerbaikan, prefixKartu, ringkasBinding } from "@/lib/utils-rl";
import { LevelBadge, StatCard, StatusTemuanBadge, SlaInfo } from "@/components/rl-bits";
import { useInspeksi, useTemuan } from "@/lib/queries";
import { DialogBuktiAuditee, TombolMulaiKerjakan, TombolVerifikasiAuditor } from "@/components/web/aksi-temuan";
import { AlertTriangle, Building2, CheckCircle2, ClipboardCheck, ClipboardList, Flag, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { KARTU } from "@/lib/data";
import type { Inspection } from "@/lib/types";

const HIJAU = "#16A34A";
const MERAH = "#DC2626";
const BELUM = "#CBD5E1";

export function WebDashboard() {
  const { session, master } = useStore();
  const { data: inspections = [] } = useInspeksi(true);
  const { data: findings = [] } = useTemuan(true);

  const kartuList = master?.kartu?.length ? master.kartu : KARTU;

  // 1) Perumahan dalam cakupan akun (hasil resolusi binding server/klien)
  const barakAkses = useMemo(() => barakSesuaiBinding(master, session), [master, session]);

  // Pemeriksaan TERAKHIR tiap rumah (yang sudah memiliki penilaian)
  const inspTerakhir = useMemo(() => {
    const map = new Map<string, Inspection>();
    inspections
      .filter((i) => i.results.some((r) => r.status !== null))
      .forEach((i) => {
        const cur = map.get(i.barakId);
        if (!cur || i.minggu > cur.minggu) map.set(i.barakId, i);
      });
    return map;
  }, [inspections]);

  // 2) Rumah hijau vs merah + 3) kondisi kartu hijau vs merah per rumah
  //    (status kartu memakai modul yang sama dengan Papan Rekap — overlay
  //    temuan CLOSED mengembalikan kartu merah menjadi hijau)
  const { kondisiRumah, kondisiKartu } = useMemo(() => {
    let rumahH = 0;
    let rumahM = 0;
    let belum = 0;
    const kartuHit = kartuList.map((k) => ({ kartu: k.singkat, hijau: 0, merah: 0 }));
    barakAkses.forEach((b) => {
      const insp = inspTerakhir.get(b.id);
      if (!insp) {
        belum++;
        return;
      }
      let adaMerah = false;
      kartuList.forEach((k, idx) => {
        const { st } = kartuStatusDenganPerbaikan(insp, k.id, findings);
        if (st === "M") {
          kartuHit[idx].merah++;
          adaMerah = true;
        } else if (st === "H") {
          kartuHit[idx].hijau++;
        }
      });
      if (adaMerah) rumahM++;
      else rumahH++;
    });
    return { kondisiRumah: { hijau: rumahH, merah: rumahM, belum }, kondisiKartu: kartuHit };
  }, [barakAkses, inspTerakhir, kartuList, findings]);

  // 4) Temuan per kartu pemeriksaan (untuk pie chart)
  const temuanPerKartu = useMemo(
    () =>
      kartuList
        .map((k) => ({
          name: k.singkat,
          value: findings.filter((f) => prefixKartu(f.itemId) === k.id).length,
          fill: k.warna,
        }))
        .filter((d) => d.value > 0),
    [kartuList, findings],
  );

  // 5) Jumlah temuan & yang sudah di-follow up
  const sudahFollowUp = findings.filter((f) => f.followUps.length > 0 || f.status !== "OPEN").length;
  const tuntas = findings.filter((f) => f.status === "VERIFIED" || f.status === "CLOSED").length;
  const pctFollowUp = findings.length ? Math.round((sudahFollowUp / findings.length) * 100) : 0;

  const rumahDinilai = kondisiRumah.hijau + kondisiRumah.merah;
  const pctRumahHijau = rumahDinilai ? Math.round((kondisiRumah.hijau / rumahDinilai) * 100) : 0;
  const pieRumah = [
    { name: "Hijau (layak)", value: kondisiRumah.hijau, fill: HIJAU },
    { name: "Merah (temuan)", value: kondisiRumah.merah, fill: MERAH },
    { name: "Belum diperiksa", value: kondisiRumah.belum, fill: BELUM },
  ].filter((d) => d.value > 0);

  // AUDITEE: dashboard fokus tugas tindak lanjut — bukan rekap kinerja auditor
  if (session?.role === "AUDITEE") return <DashboardAuditee />;

  return (
    <div className="space-y-4">
      {/* Banner sambutan */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-forest via-forest-mid to-forest-deep p-5 text-white shadow-md">
        <div className="pointer-events-none absolute -right-8 -top-10 h-40 w-40 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-14 right-24 h-32 w-32 rounded-full bg-gold/20" />
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gold-soft">Dashboard Kamishibai • {master?.periodeAktif ?? "-"}</p>
        <h2 className="mt-1 text-xl font-bold">Kondisi Perumahan &amp; Pemeriksaan</h2>
        <p className="mt-1 text-[12px] text-white/85">Cakupan akun Anda: {ringkasBinding(session?.bindings, session?.kebunNama ?? "Semua kebun")}</p>
      </div>

      {/* Kartu statistik: 5 informasi inti */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        <StatCard title="Perumahan" value={barakAkses.length} sub="rumah dalam cakupan akun" icon={<Building2 className="h-4 w-4" />} accent="sky" className="transition hover:shadow-md" />
        <StatCard title="Rumah Hijau" value={kondisiRumah.hijau} sub="layak huni" icon={<CheckCircle2 className="h-4 w-4" />} className="transition hover:shadow-md" />
        <StatCard title="Rumah Merah" value={kondisiRumah.merah} sub="ada temuan aktif" icon={<XCircle className="h-4 w-4" />} accent="red" className="transition hover:shadow-md" />
        <StatCard title="Temuan" value={findings.length} sub={`${tuntas} tuntas diverifikasi`} icon={<Flag className="h-4 w-4" />} accent="gold" className="transition hover:shadow-md" />
        <StatCard title="Sudah Follow-up" value={sudahFollowUp} sub={`${pctFollowUp}% dari ${findings.length} temuan`} icon={<ClipboardCheck className="h-4 w-4" />} className="transition hover:shadow-md" />
      </div>

      {/* Grafik kartu + pie temuan per kartu */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border bg-white p-4 shadow-sm lg:col-span-2">
          <div className="mb-2">
            <h3 className="text-[13px] font-bold text-slate-800">Kondisi Kartu Pemeriksaan — Hijau vs Merah</h3>
            <p className="text-[11px] text-slate-500">Jumlah rumah per kondisi kartu (pemeriksaan terakhir) • {master?.periodeAktif ?? "-"}</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={kondisiKartu} barGap={6}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8e4" vertical={false} />
                <XAxis dataKey="kartu" tick={{ fontSize: 10.5 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} cursor={{ fill: "rgba(21,128,61,0.06)" }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="hijau" name="Hijau (layak)" fill={HIJAU} radius={[6, 6, 0, 0]} maxBarSize={44} />
                <Bar dataKey="merah" name="Merah (temuan)" fill={MERAH} radius={[6, 6, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-slate-800">Temuan per Kartu Pemeriksaan</h3>
          <p className="text-[11px] text-slate-500">Distribusi temuan menurut kartu KMS-01 s.d. KMS-04</p>
          {temuanPerKartu.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-[12px] italic text-slate-400">Belum ada temuan — semua kartu bersih.</div>
          ) : (
            <div className="mt-2 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={temuanPerKartu} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={3} cornerRadius={4}>
                    {temuanPerKartu.map((d) => (
                      <Cell key={d.name} fill={d.fill} />
                    ))}
                  </Pie>
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number | string) => [`${v} temuan`, "Jumlah"]} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Donut kondisi rumah + progres follow-up */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-slate-800">Kondisi Rumah — Hijau vs Merah</h3>
          <p className="text-[11px] text-slate-500">Berdasarkan kartu terburuk pada pemeriksaan terakhir tiap rumah</p>
          {rumahDinilai === 0 && kondisiRumah.belum === 0 ? (
            <div className="flex h-56 items-center justify-center text-[12px] italic text-slate-400">Belum ada data perumahan pada cakupan akun ini.</div>
          ) : (
            <div className="relative mt-2 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieRumah} dataKey="value" nameKey="name" innerRadius={62} outerRadius={88} paddingAngle={4} cornerRadius={6} startAngle={90} endAngle={-270}>
                    {pieRumah.map((d) => (
                      <Cell key={d.name} fill={d.fill} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number | string) => [`${v} rumah`, "Jumlah"]} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <p className="text-2xl font-bold text-forest-deep">{rumahDinilai ? `${pctRumahHijau}%` : "-"}</p>
                <p className="text-[10.5px] text-slate-500">rumah layak huni</p>
              </div>
            </div>
          )}
          <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: HIJAU }} /> Hijau: {kondisiRumah.hijau}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: MERAH }} /> Merah: {kondisiRumah.merah}</span>
            {kondisiRumah.belum > 0 && (
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: BELUM }} /> Belum diperiksa: {kondisiRumah.belum}</span>
            )}
          </div>
        </div>

        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-slate-800">Temuan &amp; Tindak Lanjut</h3>
          <p className="text-[11px] text-slate-500">Temuan yang sudah di-follow up dibanding total temuan</p>
          <div className="mt-4 flex items-end gap-4">
            <div>
              <p className="text-4xl font-bold tracking-tight text-slate-800">{findings.length}</p>
              <p className="text-[11px] text-slate-500">total temuan</p>
            </div>
            <div className="pb-1">
              <p className="text-lg font-bold text-forest">{sudahFollowUp}</p>
              <p className="text-[10.5px] text-slate-500">sudah follow-up</p>
            </div>
            <div className="pb-1">
              <p className="text-lg font-bold text-red-600">{findings.length - sudahFollowUp}</p>
              <p className="text-[10.5px] text-slate-500">belum ditindak</p>
            </div>
          </div>
          <div className="mt-4">
            <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-gradient-to-r from-forest to-forest-mid transition-all" style={{ width: `${pctFollowUp}%` }} />
            </div>
            <div className="mt-1.5 flex justify-between text-[10.5px] text-slate-500">
              <span>{pctFollowUp}% sudah ditindaklanjuti</span>
              <span>{findings.length - sudahFollowUp} menunggu tindakan auditee</span>
            </div>
          </div>
          <div className="mt-4 rounded-lg bg-forest-soft p-3">
            <p className="text-[11.5px] leading-relaxed text-forest-deep">
              <b>{tuntas}</b> temuan telah tuntas — bukti perbaikan diverifikasi auditor &amp; kartu kembali hijau.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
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
      <div className="rounded-xl border border-sky-200 bg-sky-50 p-4">
        <p className="text-[12.5px] font-bold text-sky-900">Peran Anda: AUDITEE — PIC perbaikan temuan</p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-sky-800">
          Dashboard ini menampilkan <b>temuan yang ditugaskan kepada Anda maupun temuan di unit tempat Anda terdaftar</b> ({findings.length} tugas). Kerjakan perbaikan lalu kirim bukti (uraian + foto) langsung dari portal web di bawah ini maupun dari menu <b>Follow Up</b> di APK Mobile — statusnya langsung berubah menjadi <b>Menunggu Verifikasi</b>, dan auditor memverifikasi hingga kartu kembali HIJAU. Jalur eksekusi &amp; matriks approval tersedia di tab <b>Panduan</b>.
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
        <p className="text-[11px] text-slate-500">Temuan status BARU / SEDANG DIKERJAKAN — mulai kerjakan lalu kirim bukti dari sini atau APK Mobile</p>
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
              {(f.bisaFollowUp ?? f.auditeeId === session?.id) ? (
                <>
                  {f.status === "OPEN" && <TombolMulaiKerjakan temuan={f} />}
                  <DialogBuktiAuditee temuan={f} />
                </>
              ) : (
                <Button onClick={bukaRekap} className="h-8 shrink-0 bg-forest px-3 text-[11px] hover:bg-forest-deep">Lihat di Rekap</Button>
              )}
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
