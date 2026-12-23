"use client";
import { hapusDraf, useDraf } from "@/lib/draf";
import { useEffect, useRef, useState } from "react";
import { useStore, namaAfdeling, namaBarak } from "@/lib/store";
import { api } from "@/lib/api";
import { qk, useInspeksi, useRefresh } from "@/lib/queries";
import { fmtKoor, fmtTanggal, namaBarakSingkat } from "@/lib/utils-rl";
import { lokasiSaatIni } from "@/lib/perangkat";
import { ScreenHeader } from "@/components/mobile/frame";
import { KameraBawaan } from "@/components/mobile/kamera";
import { ChipStatus, InfoStandar } from "@/components/rl-bits";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { BriefcaseMedical, Camera, CheckCircle2, Droplet, Home, Zap, Crosshair, Flag, ImageOff, Loader2, MapPin, Save, ShieldAlert, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DraftTemuan } from "@/lib/types";

// Dropdown native: Select Radix sering gagal menerima ketukan di WebView Android
// (menu terbuka lalu menutup sendiri / pilihan tidak tersimpan). <select> bawaan
// memakai picker Android asli sehingga selalu bisa dipilih.
function PilihNative({ value, onChange, options, placeholder, disabled }: {
  value: string;
  onChange: (v: string) => void;
  options: { id: string; nama: string }[];
  placeholder: string;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-[13px] text-slate-800 outline-none focus:border-forest focus:ring-2 focus:ring-forest/30 disabled:bg-slate-100 disabled:text-slate-400"
    >
      <option value="" disabled>{placeholder}</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.nama}</option>)}
    </select>
  );
}

// ============ FORM PEMERIKSAAN (estate → kebun → afdeling → perumahan) ============
// PIC papan kamishibai dihapus — pemeriksa cukup mengisi unit yang diperiksa;
// daftar unit hanya memuat yang terikat dengan akun (multi binding).
export function InspectNewScreen() {
  const store = useStore();
  const { session, master, startDraft, setMobileScreen, inspectPreselect } = store;
  const { data: inspections = [] } = useInspeksi(true);

  // Preselect dari Peta Blok: turunkan estate/kebun dari afdeling yang dipilih.
  const pre = (() => {
    if (!inspectPreselect || !master) return null;
    const afd = master.afdelings.find((a) => a.id === inspectPreselect.afdelingId);
    const kb = master.kebuns.find((k) => k.id === afd?.kebunId);
    const es = master.estates.find((e) => e.id === kb?.estateId);
    return { estateId: es?.id ?? "", kebunId: kb?.id ?? "", afdelingId: afd?.id ?? "" };
  })();

  const [estateId, setEstateId] = useState<string>(pre?.estateId ?? master?.estates[0]?.id ?? "");
  const [kebunId, setKebunId] = useState<string>(pre?.kebunId ?? (master?.kebuns ?? []).find((k) => k.estateId === (pre?.estateId ?? master?.estates[0]?.id))?.id ?? "");
  const [afdelingId, setAfdelingId] = useState<string>(pre?.afdelingId ?? (master?.afdelings ?? []).find((a) => a.kebunId === kebunId)?.id ?? "");
  const [barakId, setBarakId] = useState<string | null>(inspectPreselect?.barakId ?? null);

  // Sinkronkan pilihan dengan master data terbaru: master bisa tiba/berubah setelah
  // layar dibuka (refetch, cache offline), sehingga id awal kosong atau tidak valid.
  useEffect(() => {
    if (!master) return;
    const es = master.estates.some((e) => e.id === estateId) ? estateId : master.estates[0]?.id ?? "";
    const kbs = master.kebuns.filter((k) => k.estateId === es);
    const kb = kbs.some((k) => k.id === kebunId) ? kebunId : kbs[0]?.id ?? "";
    const afs = master.afdelings.filter((a) => a.kebunId === kb);
    const af = afs.some((a) => a.id === afdelingId) ? afdelingId : afs[0]?.id ?? "";
    if (es !== estateId) setEstateId(es);
    if (kb !== kebunId) setKebunId(kb);
    if (af !== afdelingId) setAfdelingId(af);
    if (barakId && !master.baraks.some((b) => b.id === barakId && b.afdelingId === af)) setBarakId(null);
  }, [master, estateId, kebunId, afdelingId, barakId]);

  // Bersihkan preselect saat layar ditutup — buka ulang form mulai lagi dari default.
  useEffect(
    () => () => {
      if (useStore.getState().inspectPreselect) useStore.getState().setInspectPreselect(null);
    },
    [],
  );

  if (!session) return null;

  const kebunList = (master?.kebuns ?? []).filter((k) => k.estateId === estateId);
  const afdList = (master?.afdelings ?? []).filter((a) => a.kebunId === kebunId);
  const barakList = (master?.baraks ?? []).filter((b) => b.afdelingId === afdelingId);
  const afdDipilih = (master?.afdelings ?? []).find((a) => a.id === afdelingId);

  const pilihEstate = (id: string) => {
    setEstateId(id);
    const kb = (master?.kebuns ?? []).find((k) => k.estateId === id);
    setKebunId(kb?.id ?? "");
    const af = (master?.afdelings ?? []).find((a) => a.kebunId === kb?.id);
    setAfdelingId(af?.id ?? "");
    setBarakId(null);
  };
  const pilihKebun = (id: string) => {
    setKebunId(id);
    const af = (master?.afdelings ?? []).find((a) => a.kebunId === id);
    setAfdelingId(af?.id ?? "");
    setBarakId(null);
  };
  const pilihAfdeling = (id: string) => {
    setAfdelingId(id);
    setBarakId(null);
  };

  const auditTerakhir = (bid: string) => {
    const list = inspections.filter((i) => i.barakId === bid && i.results.some((r) => r.status !== null));
    return list[0];
  };

  const totalItem = master?.checklist.length ?? 20; // jumlah item mengikuti master (Excel Kartu Kamishibai)
  const mulai = () => {
    if (!barakId) return;
    startDraft(barakId); // tanpa PIC kamishibai — langsung ke form penilaian
    toast.success(`Pemeriksaan dimulai — ${namaBarakSingkat(namaBarak(barakId), afdDipilih?.nama)} (${totalItem} item)`);
  };
  const labelBarak = (nama: string) => namaBarakSingkat(nama, afdDipilih?.nama);

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Mulai Pemeriksaan" sub="Isi unit yang diperiksa: estate → kebun → afdeling → perumahan" onBack={() => setMobileScreen("peta")} />
      <div className="flex-1 overflow-y-auto thin-scroll p-3">
        {/* FORM: unit yang diperiksa */}
        <div className="rounded-xl border bg-white p-3">
          <p className="text-[11px] font-bold text-slate-500">UNIT YANG DIPERIKSA</p>
          {!(master?.estates ?? []).length && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-[12px] text-amber-800">Belum ada unit yang terikat dengan akun ini. Hubungi admin untuk mengatur binding estate/kebun/afdeling/perumahan, lalu tarik data ulang dari menu Data.</p>
          )}
          <div className="mt-2 space-y-2">
            <div>
              <Label className="text-[11px] font-semibold text-slate-500">ESTATE PERIKSA</Label>
              <PilihNative value={estateId} onChange={pilihEstate} options={(master?.estates ?? [])} placeholder="Pilih estate" />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-slate-500">KEBUN PERIKSA</Label>
              <PilihNative value={kebunId} onChange={pilihKebun} options={kebunList} placeholder="Pilih kebun" />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-slate-500">AFDELING PERIKSA</Label>
              <PilihNative value={afdelingId} onChange={pilihAfdeling} options={afdList} placeholder="Pilih afdeling" />
            </div>
          </div>
        </div>

        <p className="mb-2 mt-4 text-[12px] font-semibold text-slate-500">PERUMAHAN YANG DIPERIKSA{afdDipilih ? "" : " — PILIH AFDELING DULU"}</p>
        <div className="space-y-2">
          {barakList.map((b) => {
            const last = auditTerakhir(b.id);
            return (
              <button key={b.id} onClick={() => setBarakId(b.id)} className={cn("w-full rounded-xl border p-3 text-left transition", barakId === b.id ? "border-forest bg-forest-soft ring-1 ring-forest" : "border-slate-200 bg-white hover:border-forest/50")}>
                <div className="flex items-center justify-between">
                  {/* Afdeling sudah dipilih — nama tampil tanpa prefix afdeling */}
                  <span className="text-[14px] font-bold text-slate-800">{labelBarak(b.nama)}</span>
                  {last ? <ChipStatus s={last.results.some((r) => r.status === "M") ? "M" : "H"} className="scale-90" /> : <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-400">Belum diaudit</span>}
                </div>
                <p className="mt-0.5 text-[12px] text-slate-500">kapasitas {b.kapasitas ?? "—"} orang</p>
                <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-400"><MapPin className="h-3 w-3" /> {fmtKoor(b.koordinat?.lat, b.koordinat?.lng)}{last ? ` • audit ${fmtTanggal(last.tanggal)}` : ""}</p>
              </button>
            );
          })}
          {!barakList.length && (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-[12px] text-slate-400">Belum ada perumahan pada afdeling ini.</p>
          )}
        </div>
      </div>
      <div className="shrink-0 border-t bg-white p-3">
        <Button onClick={mulai} disabled={!barakId} className="h-12 w-full bg-forest text-[14px] font-bold hover:bg-forest-deep">
          <Camera className="mr-1.5 h-4 w-4" /> Mulai Pemeriksaan — {totalItem} Item
        </Button>
      </div>
    </div>
  );
}

// ============ FORM PERIKSA ============
const GAYA_KARTU: Record<string, { judul: string; Ikon: typeof Flag; kotak: string; garis: string }> = {
  "KMS-01": { judul: "Kelayakan Hunian", Ikon: Home, kotak: "bg-[#E4F0E6] text-[#1F4A2E]", garis: "bg-[#1F4A2E]" },
  "KMS-02": { judul: "Air Bersih & Sanitasi", Ikon: Droplet, kotak: "bg-[#E0F1F5] text-[#0E6377]", garis: "bg-[#0E6377]" },
  "KMS-03": { judul: "Listrik, Penerangan & Dapur", Ikon: Zap, kotak: "bg-[#FBEFD9] text-[#8A4B06]", garis: "bg-[#8A4B06]" },
  "KMS-04": { judul: "Kesehatan & Fasilitas Pendukung", Ikon: BriefcaseMedical, kotak: "bg-[#EEE7FA] text-[#5B2AA8]", garis: "bg-[#5B2AA8]" },
};
const kartuDibuka = new Map<string, string[]>();

export function InspectScreen() {
  const store = useStore();
  const { session, master, draft, setMobileScreen, discardDraft } = store;
  const qc = useQueryClient();
  const refresh = useRefresh();
  const [menyimpan, setMenyimpan] = useState(false);
  const [menandai, setMenandai] = useState(false);
  const [akurasiGps, setAkurasiGps] = useState<number | null>(null);
  const refItem = useRef<Record<string, HTMLElement | null>>({});

  const barak = master?.baraks.find((b) => b.id === draft.barakId) ?? null;
  const afdNama = barak ? namaAfdeling(barak.afdelingId) : "";
  const results = (master?.checklist ?? []).map((it) => ({
    itemId: it.id,
    status: draft.results[it.id]?.status ?? null,
    catatan: draft.results[it.id]?.catatan || "",
    fotos: draft.results[it.id]?.fotos ?? [],
  }));
  const dinilai = results.filter((r) => r.status !== null).length;
  const hijau = results.filter((r) => r.status === "H").length;
  const merah = results.filter((r) => r.status === "M").length;
  // ---- SYARAT SIMPAN ----
  // 1) koordinat wajib ditag  2) setiap item MERAH wajib punya foto
  // 3) item yang belum diperiksa BOLEH kosong (minimal 1 item dinilai)
  const gpsOk = !!draft.gps && Number.isFinite(draft.gps.lat) && Number.isFinite(draft.gps.lng);
  const merahTanpaFoto = results.filter((r) => r.status === "M" && r.fotos.length === 0);
  // 4) setiap item MERAH wajib dipilihkan LEVEL penanganannya oleh auditor
  //    (tidak ada level bawaan — server tetap menjadi jaring pengaman terakhir).
  const temuanDipakai = new Set(draft.temuan.map((t) => t.itemId));
  const merahTanpaLevel = results.filter((r) => r.status === "M" && !temuanDipakai.has(r.itemId));
  const bisaSimpan = gpsOk && merahTanpaFoto.length === 0 && merahTanpaLevel.length === 0 && dinilai > 0;

  // Item berikutnya: setelah item terakhir dinilai → lanjut ke item DI BAWAHNYA
  // (bukan kembali ke paling atas); sisa di atas baru diambil setelah bawah habis.
  const itemBerikutnya = (() => {
    const urut = master?.checklist ?? [];
    const dinilaiMap = new Map(results.map((r) => [r.itemId, r.status]));
    const mulai = draft.lastGradedId ? urut.findIndex((c) => c.id === draft.lastGradedId) + 1 : 0;
    for (let i = mulai; i < urut.length; i++) if (dinilaiMap.get(urut[i].id) === null) return urut[i];
    for (let i = 0; i < mulai; i++) if (dinilaiMap.get(urut[i].id) === null) return urut[i];
    return null;
  })();

  // Kartu tertutup saat pertama dibuka; pilihan buka/tutup diingat per rumah
  // (tetap sama saat kembali dari layar item).
  const [kartuTerbuka, setKartuTerbuka] = useState<string[]>(() => kartuDibuka.get(draft.barakId ?? "") ?? []);
  useEffect(() => {
    if (draft.barakId) kartuDibuka.set(draft.barakId, kartuTerbuka);
  }, [draft.barakId, kartuTerbuka]);
  useEffect(() => {
    if (!itemBerikutnya) return;
    const t = setTimeout(() => {
      refItem.current[itemBerikutnya.id]?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 150);
    return () => clearTimeout(t);
  }, []);

  // Perumahan hilang dari draft → kembali ke peta
  useEffect(() => {
    if (session && master && !barak) setMobileScreen("peta");
  }, [session, master, barak, setMobileScreen]);

  if (!session || !master || !barak) return null;

  // ---------- TAG KOORDINAT REAL (GPS perangkat, 1x per pemeriksaan rumah) ----------
  // Tanpa estimasi/acakan: GPS gagal → error jelas + tombol coba lagi.
  // Di APK dialog izin lokasi muncul di sini (izin diminta eksplisit oleh
  // lokasiSaatIni → checkPermissions/requestPermissions).
  const tagKoordinat = async () => {
    setMenandai(true);
    try {
      setAkurasiGps(null);
      const lok = await lokasiSaatIni(40_000, setAkurasiGps);
      store.setDraftGps(lok);
      toast.success(`Koordinat GPS asli ditag — akurasi ±${lok.acc.toFixed(1)} m. Berlaku untuk semua item rumah ini.`);
      if (lok.acc > 10) {
        toast.warning("Akurasi masih di atas 10 m — pindah ke tempat terbuka (jauh dari atap/pohon), lalu tag ulang.");
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMenandai(false);
    }
  };

  const simpan = async () => {
    // 1) KOORDINAT wajib — tanpa tag koordinat transaksi tidak boleh tersimpan
    if (!gpsOk) {
      toast.error("Koordinat belum ditag — tekan \"Tag Koordinat Sekarang\" di bagian atas, lalu simpan lagi.");
      return;
    }
    // 2) Item MERAH wajib foto — langsung buka item pertama yang belum difoto
    if (merahTanpaFoto.length > 0) {
      const daftar = merahTanpaFoto.map((r) => r.itemId).join(", ");
      toast.error(`${merahTanpaFoto.length} item MERAH belum ada foto (${daftar}). Foto wajib untuk setiap item merah.`);
      store.setActiveItem(merahTanpaFoto[0].itemId);
      setMobileScreen("inspect-item");
      return;
    }
    // 3) Item MERAH wajib dipilih level penanganannya — buka item pertama yang belum
    if (merahTanpaLevel.length > 0) {
      const daftar = merahTanpaLevel.map((r) => r.itemId).join(", ");
      toast.error(`${merahTanpaLevel.length} item MERAH belum dipilih level-nya (${daftar}).`);
      store.setActiveItem(merahTanpaLevel[0].itemId);
      setMobileScreen("inspect-item");
      return;
    }
    // 4) Item belum diperiksa boleh kosong, tetapi minimal 1 item harus dinilai
    if (dinilai === 0) {
      toast.error("Nilai minimal 1 item dulu (item lain boleh dikosongkan).");
      return;
    }
    setMenyimpan(true);
    try {
      // OFFLINE-FIRST: POST /api/inspeksi otomatis disimpan di antrean perangkat
      // (balasan sintetis offline:true) — TIDAK menunggu server. Pengiriman
      // nyata ke server lewat tombol "Sinkron Sekarang" (Beranda/Profil) atau
      // otomatis saat login/buka aplikasi. Tidak ada lagi error 500 saat simpan.
      const res = await api.post<{ inspeksi: { kode: string }; temuanDibuat: number; offline?: boolean }>("/api/inspeksi", {
        barakId: barak.id,
        picLabel: draft.picLabel,
        // gpsOk sudah dijamin di guard atas (line "if (!gpsOk) return") —
        // TS tidak mampu menerima penyempitan lewat variabel boolean.
        lat: draft.gps!.lat,
        lng: draft.gps!.lng,
        results,
        temuan: draft.temuan,
      });
      qc.invalidateQueries({ queryKey: qk.inspeksi });
      qc.invalidateQueries({ queryKey: qk.temuan });
      refresh();
      discardDraft();
      if (res.offline) {
        toast.success(`Aman di perangkat sebagai ${res.inspeksi.kode}${res.temuanDibuat ? ` • ${res.temuanDibuat} temuan dicatat` : ""} — kirim lewat menu Data`);
      } else {
        toast.success(`Tersimpan ke server sebagai ${res.inspeksi.kode}${res.temuanDibuat ? ` • ${res.temuanDibuat} temuan dibuat` : ""}`);
      }
      setMobileScreen("peta"); // kembali ke peta untuk memeriksa perumahan berikutnya
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMenyimpan(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader
        title="Pemeriksaan Baru"
        sub={`${namaBarakSingkat(namaBarak(barak.id), afdNama)} • ${master.kebuns.find((k) => k.id === master.afdelings.find((a) => a.id === barak.afdelingId)?.kebunId)?.nama ?? "-"} / ${afdNama}`}
        onBack={() => { setMobileScreen("inspect-new"); toast.info("Isian disimpan sebagai draf — pilih rumah yang sama untuk melanjutkan"); }}
        right={<span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-bold">DRAFT</span>}
      />
      <div className="flex-1 overflow-y-auto thin-scroll p-3">
        {/* TAG KOORDINAT — wajib sebelum simpan; cukup 1x per rumah */}
        <div className="rounded-xl border bg-white p-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold text-slate-500">KOORDINAT PEMERIKSAAN (TAG 1x)</p>
            {draft.gps && <span className="rounded bg-green-50 px-1.5 py-0.5 text-[10px] font-bold text-green-700">SUDAH DITAG</span>}
          </div>
          {draft.gps ? (
            <>
              <p className="mt-1 font-mono text-[13px] text-slate-700">{fmtKoor(draft.gps.lat, draft.gps.lng)}</p>
              <p className="text-[11px] text-slate-400">Akurasi ± {draft.gps.acc.toFixed(1)} m • ditag sekali untuk seluruh item &amp; foto rumah ini</p>
              {/* RE-TAGGING: ulangi pengambilan GPS bila akurasi rendah (di dalam gedung/
                  di bawah atap) — koordinat lama diganti dengan yang lebih presisi. */}
              <Button onClick={tagKoordinat} disabled={menandai} variant="outline" className="mt-2 h-9 w-full border-dashed text-[12px] text-forest hover:bg-forest-soft">
                {menandai ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Crosshair className="mr-1.5 h-3.5 w-3.5" />}
                {menandai ? `Mencari sinyal terbaik${akurasiGps === null ? "..." : ` ±${akurasiGps.toFixed(0)} m`}` : "Tag Ulang Koordinat (perbaiki akurasi)"}
              </Button>
            </>
          ) : (
            <>
              <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">Tekan tombol saat Anda berada di perumahan. Koordinat diambil <b>1 kali</b> per pemeriksaan rumah — bukan dari koordinat foto.</p>
              <Button onClick={tagKoordinat} disabled={menandai} className="mt-2 h-10 w-full bg-forest text-[13px] font-bold hover:bg-forest-deep">
                {menandai ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Crosshair className="mr-1.5 h-4 w-4" />}
                {menandai ? `Mencari sinyal terbaik${akurasiGps === null ? "..." : ` ±${akurasiGps.toFixed(0)} m`}` : "Tag Koordinat Sekarang"}
              </Button>
            </>
          )}
        </div>

        <div className="mt-3 rounded-xl border bg-white p-3">
          <div className="flex items-center justify-between text-[12px] text-slate-500">
            <span>Progres penilaian</span>
            <span className="font-bold text-forest">{dinilai}/{results.length} item</span>
          </div>
          <Progress value={(dinilai / Math.max(results.length, 1)) * 100} className="mt-2 h-2" />
          <div className="mt-2 flex gap-3 text-[12px]">
            <span className="flex items-center gap-1 text-green-700"><CheckCircle2 className="h-3.5 w-3.5" /> {hijau} layak</span>
            <span className="flex items-center gap-1 text-red-600"><X className="h-3.5 w-3.5" /> {merah} tidak layak</span>
            <span className="ml-auto text-slate-400">Auditor: {session.nama}</span>
          </div>
          {draft.temuan.length > 0 && (
            <p className="mt-2 flex items-center gap-1 rounded bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700">
              <Flag className="h-3 w-3 shrink-0" />
              {draft.temuan.length} temuan akan dibuat saat disimpan
            </p>
          )}
          {itemBerikutnya && dinilai > 0 && (
            <p className="mt-2 border-t pt-2 text-[11px] text-slate-400">Berikutnya: <b className="text-forest">{itemBerikutnya.id}</b> — {itemBerikutnya.label}</p>
          )}
        </div>

        <Accordion type="multiple" value={kartuTerbuka} onValueChange={(v) => setKartuTerbuka(v as string[])} className="mt-3 space-y-2">
          {master.kartu.map((k) => {
            const items = master.checklist.filter((c) => c.kartu === k.id);
            const nilai = results.filter((r) => items.some((it) => it.id === r.itemId) && r.status !== null);
            const merahKartu = results.filter((r) => items.some((it) => it.id === r.itemId) && r.status === "M");
            const gaya = GAYA_KARTU[k.id] ?? { judul: k.nama, Ikon: Flag, kotak: "bg-slate-100 text-slate-600", garis: "bg-slate-500" };
            return (
              <AccordionItem key={k.id} value={k.id} className="rounded-3xl border-b-0 bg-white shadow-[0_4px_16px_rgba(20,38,28,0.08)]">
                <AccordionTrigger className="items-center gap-2 px-4 py-4 hover:no-underline">
                  <div className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <span className={cn("flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl", gaya.kotak)}>
                      <gaya.Ikon className="h-7 w-7" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-bold leading-snug text-slate-800">{gaya.judul}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[12px] font-normal text-slate-500">
                        {nilai.length} dari {items.length} item dinilai
                        {merahKartu.length > 0 && <span className="rounded bg-red-100 px-1.5 text-[11px] font-bold text-red-600">{merahKartu.length} M</span>}
                      </span>
                      <span className="mt-2 block h-1 rounded-full bg-slate-100">
                        <span className={cn("block h-1 rounded-full", gaya.garis)} style={{ width: `${items.length ? (nilai.length / items.length) * 100 : 0}%` }} />
                      </span>
                    </span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pb-1">
                  <div className="divide-y border-t">
                    {items.map((it) => {
                      const r = results.find((x) => x.itemId === it.id);
                      const buka = () => { store.setActiveItem(it.id); setMobileScreen("inspect-item"); };
                      return (
                        <div key={it.id} ref={(el) => { refItem.current[it.id] = el; }} className="flex items-center gap-2 px-4 py-2.5">
                          <button onClick={buka} className="min-w-0 flex-1 text-left">
                            <span className="text-[13px] font-medium text-slate-700"><b className="mr-1.5 text-forest">{it.id}</b>{it.label}</span>
                            <span className="flex items-center gap-1.5 text-[11px]">
                              {r && r.fotos.length > 0 && <span className="text-forest">{r.fotos.length} foto</span>}
                              {r?.status === "M" && r.fotos.length === 0 && <span className="font-bold text-red-600">FOTO WAJIB</span>}
                              {r?.catatan ? <span className="h-1.5 w-1.5 rounded-full bg-gold" title="Ada catatan" /> : null}
                            </span>
                          </button>
                          <InfoStandar id={it.id} label={it.label} standar={it.standar} />
                          <button
                            aria-label={`${it.id} layak`}
                            aria-pressed={r?.status === "H"}
                            onClick={() => store.setDraftStatus(it.id, "H")}
                            className={cn("h-11 w-11 shrink-0 rounded-xl border-2 text-[13px] font-bold", r?.status === "H" ? "border-green-700 bg-green-700 text-white" : "border-green-700/60 text-green-700")}
                          >
                            H
                          </button>
                          <button
                            aria-label={`${it.id} tidak layak`}
                            aria-pressed={r?.status === "M"}
                            // Merah butuh foto & level → langsung buka detail item
                            onClick={() => { store.setDraftStatus(it.id, "M"); buka(); }}
                            className={cn("h-11 w-11 shrink-0 rounded-xl border-2 text-[13px] font-bold", r?.status === "M" ? "border-red-700 bg-red-700 text-white" : "border-red-700/60 text-red-700")}
                          >
                            M
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      </div>
      <div className="shrink-0 space-y-1.5 border-t bg-white p-3">
        <ul className="space-y-0.5 text-[12px]">
          <li className={gpsOk ? "text-green-700" : "font-semibold text-red-600"}>{gpsOk ? "✓" : "✗"} Koordinat sudah ditag</li>
          <li className={merahTanpaFoto.length === 0 ? "text-green-700" : "font-semibold text-red-600"}>
            {merahTanpaFoto.length === 0 ? "✓" : "✗"} {merah > 0 ? (merahTanpaFoto.length === 0 ? "Semua item merah sudah ada foto" : `${merahTanpaFoto.length} item merah belum difoto: ${merahTanpaFoto.map((r) => r.itemId).join(", ")}`) : "Tidak ada item merah"}
          </li>
          {merah > 0 && (
            <li className={merahTanpaLevel.length === 0 ? "text-green-700" : "font-semibold text-red-600"}>
              {merahTanpaLevel.length === 0 ? "✓ Semua item merah sudah dipilih level-nya" : `✗ ${merahTanpaLevel.length} item merah belum dipilih level: ${merahTanpaLevel.map((r) => r.itemId).join(", ")}`}
            </li>
          )}
          <li className={dinilai > 0 ? "text-green-700" : "font-semibold text-red-600"}>{dinilai > 0 ? "✓" : "✗"} {dinilai} dari {results.length} item dinilai (sisanya boleh kosong)</li>
        </ul>
        <Button onClick={simpan} disabled={menyimpan} className={cn("h-11 w-full text-[13px] font-bold", bisaSimpan ? "bg-forest hover:bg-forest-deep" : "bg-slate-400 hover:bg-slate-500")}>
          {menyimpan ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
          {menyimpan ? "Menyimpan..." : "Simpan Pemeriksaan"}
        </Button>
        <p className="text-center text-[11px] leading-relaxed text-slate-400">Data langsung AMAN di perangkat (tanpa menunggu server) — terkirim lewat tombol "Sinkron Sekarang" di menu Data atau otomatis saat online</p>
      </div>
    </div>
  );
}

// ============ DETAIL ITEM ============
const FORM_TEMUAN_KOSONG = { level: null as 1 | 2 | 3 | 4 | null, ubah: false, uraian: "", mitigasi: "", noWO: "" };

export function InspectItemScreen() {
  const store = useStore();
  const { session, master, draft, activeItemId, setMobileScreen, setActiveItem, setActiveFinding, setDraftStatus, setDraftNote, addDraftFoto, removeDraftFoto, addDraftTemuan } = store;
  // Level TIDAK punya nilai bawaan: semua tombol level mati sampai auditor memilih sendiri.
  // Isian temuan disimpan sebagai draf agar tidak hilang saat tombol kembali tertekan
  const kunciForm = `${session?.id}:t:${draft.barakId}:${activeItemId}`;
  const [form, ubahForm] = useDraf(kunciForm, FORM_TEMUAN_KOSONG);
  const { level, ubah, uraian, mitigasi, noWO } = form; // ubah = sedang mengubah temuan tercatat
  const setLevel = (v: 1 | 2 | 3 | 4 | null) => ubahForm({ level: v });
  const setUbah = (v: boolean) => ubahForm({ ubah: v });
  const setUraian = (v: string) => ubahForm({ uraian: v });
  const setMitigasi = (v: string) => ubahForm({ mitigasi: v });
  const setNoWO = (v: string) => ubahForm({ noWO: v });
  // Kamera bawaan aplikasi: overlay getUserMedia — judul/sub dipakai untuk watermark foto
  const [kamera, setKamera] = useState<{ judul: string; sub: string } | null>(null);

  if (!session || !master) return null;
  const item = master.checklist.find((c) => c.id === activeItemId);
  const barak = master.baraks.find((b) => b.id === draft.barakId);
  if (!item || !barak) {
    setMobileScreen("inspect");
    return null;
  }
  const r = draft.results[item.id];
  const kartu = master.kartu.find((k) => k.id === item.kartu);
  const temuanAda = draft.temuan.find((t) => t.itemId === item.id);
  const matriks = master.matriks;

  // Koordinat = hasil TAGGING sekali di depan rumah (draft.gps) — bukan dari foto.
  const koordinat = draft.gps ?? (barak.koordinat ? { lat: barak.koordinat.lat, lng: barak.koordinat.lng, acc: 5 } : null);

  // FOTO ASLI dari KAMERA BAWAAN APLIKASI (overlay getUserMedia) —
  // dikompres + watermark koordinat tag & waktu. Tidak lagi membuka
  // aplikasi kamera eksternal HP.
  const bukaKamera = () => {
    // Judul foto pakai NAMA KARTU (mis. "Hunian") — bukan kode internal "KMS-xx".
    setKamera({
      judul: `${kartu?.singkat ?? kartu?.nama ?? "Kartu"} • ${item.id} ${item.label}`,
      sub: `${namaBarakSingkat(namaBarak(barak.id), namaAfdeling(barak.afdelingId))} • ${fmtKoor(koordinat?.lat, koordinat?.lng)} • ${new Date().toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`,
    });
  };

  const simpanFoto = (dataUrl: string) => {
    addDraftFoto(item.id, { id: `f-${Date.now()}`, dataUrl, lat: koordinat?.lat ?? 0, lng: koordinat?.lng ?? 0, timestamp: new Date().toISOString(), label: item.label });
    setKamera(null);
    toast.success("Foto kamera bawaan aplikasi tersimpan dengan watermark koordinat tag & waktu");
  };

  const mulaiUbah = () => {
    if (!temuanAda) return;
    setLevel(temuanAda.level);
    setUraian(temuanAda.uraian);
    setMitigasi(temuanAda.mitigasiDarurat ?? "");
    setNoWO(temuanAda.noWO ?? "");
    setUbah(true);
  };

  const catatTemuan = () => {
    if (level === null) {
      toast.error("Pilih level penanganan dulu (Lv.1 – Lv.4).");
      return;
    }
    const isi = uraian.trim() || (r?.catatan ?? "").trim();
    if (!isi) {
      toast.error("Uraian temuan wajib diisi");
      return;
    }
    if (level >= 3 && !mitigasi.trim()) {
      toast.error("Mitigasi darurat wajib diisi untuk Level 3 dan 4.");
      return;
    }
    const lvl = matriks.find((a) => a.level === level)!;
    const t: DraftTemuan = {
      itemId: item.id,
      uraian: isi,
      level,
      mitigasiDarurat: level >= 3 ? mitigasi.trim() || undefined : undefined,
      noWO: noWO.trim() || undefined,
    };
    addDraftTemuan(t);
    hapusDraf(kunciForm);
    toast.success(`Level ${level} dipilih — ${lvl.jalur}, final approval: ${lvl.final}.`);
    setMobileScreen("inspect");
  };

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader
        title={`${item.id} — ${item.label}`}
        sub={kartu?.nama ?? ""}
        onBack={() => { setActiveItem(null); setMobileScreen("inspect"); }}
        right={<span className="flex items-center gap-1.5"><span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-bold">{kartu?.singkat}</span><InfoStandar id={item.id} label={item.label} standar={item.standar} tone="dark" /></span>}
      />
      <div className="flex-1 space-y-3 overflow-y-auto thin-scroll p-3">
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => { setDraftStatus(item.id, "H"); toast.success("Item dinilai LAYAK (Hijau)"); }} className={cn("rounded-xl border-2 p-3 text-center transition", r?.status === "H" ? "border-green-600 bg-green-50" : "border-slate-200 bg-white hover:border-green-400")}>
            <CheckCircle2 className={cn("mx-auto h-6 w-6", r?.status === "H" ? "text-green-600" : "text-slate-300")} />
            <p className={cn("mt-1 text-[13px] font-bold", r?.status === "H" ? "text-green-700" : "text-slate-500")}>HIJAU — Layak</p>
          </button>
          <button onClick={() => setDraftStatus(item.id, "M")} className={cn("rounded-xl border-2 p-3 text-center transition", r?.status === "M" ? "border-red-600 bg-red-50" : "border-slate-200 bg-white hover:border-red-400")}>
            <X className={cn("mx-auto h-6 w-6", r?.status === "M" ? "text-red-600" : "text-slate-300")} />
            <p className={cn("mt-1 text-[13px] font-bold", r?.status === "M" ? "text-red-700" : "text-slate-500")}>MERAH — Tidak Layak</p>
          </button>
        </div>

        <div className="rounded-xl border bg-white p-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold text-slate-500">KOORDINAT PEMERIKSAAN (TAG 1x)</p>
            {draft.gps ? <span className="rounded bg-green-50 px-1.5 py-0.5 text-[10px] font-bold text-green-700">TERKUNCI</span> : <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">BELUM DITAG</span>}
          </div>
          <p className="mt-1 font-mono text-[13px] text-slate-700">{fmtKoor(koordinat?.lat, koordinat?.lng)}</p>
          <p className="text-[11px] text-slate-400">Ditag sekali di depan rumah — otomatis menempel pada setiap foto (bukan koordinat foto)</p>
        </div>

        <div className="rounded-xl border bg-white p-3">
          <p className="text-[11px] font-bold text-slate-500">FOTO PEMERIKSAAN (WAJIB UNTUK STATUS MERAH)</p>
          <Button onClick={bukaKamera} variant="outline" className="mt-2 h-10 w-full border-dashed text-[13px] text-forest">
            <Camera className="mr-1.5 h-4 w-4" />
            Ambil Foto (Kamera Bawaan Aplikasi)
          </Button>
          {r?.fotos.length ? (
            <div className="mt-2 grid grid-cols-3 gap-2">
              {r.fotos.map((f) => (
                <div key={f.id} className="group relative">
                  <img src={f.dataUrl} alt={`Foto ${item.label}`} className="h-20 w-full rounded-lg border object-cover" />
                  <button onClick={() => removeDraftFoto(item.id, f.id)} aria-label="Hapus foto" className="absolute -right-1.5 -top-1.5 rounded-full bg-red-600 p-1 text-white"><Trash2 className="h-3 w-3" /></button>
                </div>
              ))}
            </div>
          ) : r?.status === "M" ? (
            <p className="mt-2 flex items-center gap-1 rounded-lg bg-red-50 px-2 py-1.5 text-[12px] font-semibold text-red-700"><ImageOff className="h-3.5 w-3.5" /> Item MERAH wajib ada foto — pemeriksaan tidak bisa disimpan tanpa foto</p>
          ) : (
            <p className="mt-2 flex items-center gap-1 text-[12px] text-slate-400"><ImageOff className="h-3 w-3" /> Belum ada foto pada item ini</p>
          )}
        </div>

        <div className="rounded-xl border bg-white p-3">
          <Label className="text-[11px] font-bold text-slate-500">CATATAN AUDITOR</Label>
          <Textarea value={r?.catatan ?? ""} onChange={(e) => setDraftNote(item.id, e.target.value)} placeholder="Kondisi lapangan, lokasi detail di perumahan, kebutuhan material..." className="mt-1.5 min-h-[70px] text-[13px]" />
        </div>

        {r?.status === "M" && (
          <div className="rounded-xl border-2 border-red-200 bg-red-50/60 p-3">
            {temuanAda && !ubah ? (
              <div className="rounded-lg bg-white p-2.5">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 shrink-0 text-red-600" />
                  <span className="flex-1 text-[12px] text-slate-700">
                    Level <b>{temuanAda.level}</b> — {matriks.find((a) => a.level === temuanAda.level)?.jalur}
                  </span>
                  <button onClick={mulaiUbah} className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-600">Ubah</button>
                </div>
                <p className="mt-1.5 text-[11.5px] leading-snug text-slate-500">{temuanAda.uraian}</p>
              </div>
            ) : (
              <>
                <p className="flex items-center gap-1.5 text-[12px] font-bold text-red-700"><Flag className="h-4 w-4" /> PILIH LEVEL PENANGANAN (WAJIB)</p>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {matriks.map((a) => (
                    <button
                      key={a.level}
                      type="button"
                      onClick={() => setLevel(a.level)}
                      aria-pressed={level === a.level}
                      className={cn("rounded-lg border-2 p-2 text-left transition", level === a.level ? "border-forest bg-forest-soft" : "border-slate-200 bg-white")}
                    >
                      <span className="text-[12px] font-bold text-forest">Lv.{a.level}</span>
                      <p className="text-[10.5px] leading-tight text-slate-600">{a.jalur}</p>
                      <p className="text-[10px] text-slate-400">{a.sla.split("(")[0]}</p>
                    </button>
                  ))}
                </div>
                {level === null && <p className="mt-1.5 text-[11px] text-red-600">Belum ada level dipilih.</p>}
                <div className="mt-2">
                  <Label className="text-[11px] font-bold text-slate-500">URAIAN TEMUAN</Label>
                  <Textarea value={uraian || r?.catatan || ""} onChange={(e) => setUraian(e.target.value)} placeholder="Jelaskan temuan, dampak, dan lokasi detail..." className="mt-1 min-h-[64px] bg-white text-[13px]" />
                </div>
                {level !== null && level >= 3 && (
                  <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2">
                    <p className="text-[11px] font-bold text-amber-700">MITIGASI DARURAT (WAJIB — Langkah 2 Guideline)</p>
                    <Textarea value={mitigasi} onChange={(e) => setMitigasi(e.target.value)} placeholder="Tindakan sementara hari itu juga: suplai air tangki, pasang terpal, genset cadangan..." className="mt-1 min-h-[54px] bg-white text-[12px]" />
                    <Label className="mt-1.5 block text-[11px] font-bold text-slate-500">NO. WO / RAB (opsional)</Label>
                    <input value={noWO} onChange={(e) => setNoWO(e.target.value)} placeholder="contoh: WO-014" className="mt-1 w-full rounded-md border bg-white px-2 py-1.5 text-[12px]" />
                  </div>
                )}
                <Button onClick={catatTemuan} disabled={level === null} className="mt-2 h-10 w-full bg-red-600 text-[13px] font-bold hover:bg-red-700 disabled:bg-slate-300">
                  <Flag className="mr-1.5 h-4 w-4" /> {temuanAda ? "Simpan Perubahan Level" : "Simpan Level & Temuan"}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      {/* Overlay kamera bawaan aplikasi (getUserMedia) — menutupi seluruh layar */}
      {kamera && <KameraBawaan judul={kamera.judul} sub={kamera.sub} onHasil={simpanFoto} onTutup={() => setKamera(null)} />}
    </div>
  );
}
