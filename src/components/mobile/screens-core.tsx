"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { api, apiUrl, clearToken, getServerUrl, normalisasiServerUrl, setServerUrl, setToken, unduhExport } from "@/lib/api";
import { bacaMasterCache, hapusMasterCache, simpanMasterCache } from "@/lib/master-cache";
import type { MasterCache } from "@/lib/master-cache";
import { autoSinkron, bacaSinkronTerakhir, bacaSnapshot, hapusAkunSemua, hapusSnapshot, hitungAntrean, ingatSesiOnline, tokenTersimpan, jumlahAkunOffline, praMuatModulOffline, segarkanAkunOfflineDiam, simpanAkun, simpanSnapshot, sinkronAntrean, unduhAkunOffline, verifikasiAkunOffline } from "@/lib/offline";
import type { HasilSinkron } from "@/lib/offline";
import { VERSI_APLIKASI, bandingkanVersi } from "@/lib/version";
import { cn } from "@/lib/utils";
import { qk, unduhTransaksi, useRefresh } from "@/lib/queries";
import { hapusSandiTertunda, pulihkanSesiOnline, simpanSandiTertunda } from "@/lib/sesi-online";
import { fmtTanggalWaktu, ringkasBinding } from "@/lib/utils-rl";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { CheckCircle2, Database, Download, ExternalLink, FileJson, FileSpreadsheet, Loader2, LogOut, RefreshCw, Server, Settings, Upload, Wifi, X } from "lucide-react";
import { ScreenHeader, layarAwal } from "@/components/mobile/frame";
import type { MasterData, SessionUser } from "@/lib/types";

// Logo aplikasi = gambar ikon aplikasi (public/icon-192.png) — dipakai di semua
// tempat yang dulu menampilkan logo rumah kecil (login, header, sidebar web).
export function LogoMark({ size = 56 }: { size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/icon-192.png"
      alt="Logo RumahKita"
      width={size}
      height={size}
      className="shrink-0 select-none"
      style={{ width: size, height: size, borderRadius: "22%" }}
      draggable={false}
    />
  );
}

// ============ LOGIN (tanpa pemilihan kebun — binding dari pendaftaran) ============
// Tampilan produksi: TANPA blok "AKUN DEMO" / tombol akses cepat /
// sandi terisi otomatis — user memasukkan akun sendiri.
export function LoginScreen() {
  const setSession = useStore((s) => s.setSession);
  const setMobileScreen = useStore((s) => s.setMobileScreen);
  const qc = useQueryClient();
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState("");
  const [kirim, setKirim] = useState(false);
  const [pengaturan, setPengaturan] = useState(false);

  // Pra-muat modul bcrypt & peta SELAGI ONLINE — tanpa ini chunk-nya baru
  // diunduh saat pertama dipakai (biasanya saat offline) dan login offline /
  // layar Peta Rumah selalu gagal (ChunkLoadError).
  useEffect(() => { praMuatModulOffline(); }, []);

  const masuk = async (pengguna?: string, sandi?: string) => {
    setKirim(true);
    const nama = pengguna ?? username;
    const sandiEfektif = sandi ?? pw;
    try {
      const res = await api.post<{ user: SessionUser; token: string }>(
        "/api/auth/login",
        { username: nama, password: sandiEfektif },
        8000, // server tak menjawab >8 dtk → langsung coba login offline (tidak menunggu 60 dtk)
      );
      setToken(res.token); // sesi Bearer — tetap hidup di iframe preview & WebView Capacitor
      ingatSesiOnline(res.user, res.token);
      void hapusSandiTertunda();
      // Data transaksi ikut diunduh begitu login online, tidak menunggu layar dibuka
      void unduhTransaksi()
        .then(() => Promise.all([qc.invalidateQueries({ queryKey: qk.inspeksi }), qc.invalidateQueries({ queryKey: qk.temuan })]))
        .catch(() => toast.warning("Data transaksi belum terunduh — tekan Unduh Master Data Terbaru di menu Data."));
      void simpanAkun(res.user, sandiEfektif); // cache utk login OFFLINE berikutnya
      void segarkanAkunOfflineDiam(); // daftar semua akun utk login offline user lain (maks 1x/6 jam)
      qc.setQueryData(qk.session, { authenticated: true as const, user: res.user });
      qc.invalidateQueries({ queryKey: qk.master });
      setMobileScreen(layarAwal(res.user.role)); // langsung ke layar kerja utama sesuai peran
      toast.success(
        res.user.bindings?.length
          ? `Selamat datang, ${res.user.nama} — terikat ${ringkasBinding(res.user.bindings)}`
          : `Selamat datang, ${res.user.nama}`,
      );
      // Antrean offline (pemeriksaan/temuan saat sinyal hilang) dikirim otomatis
      const hasil = await autoSinkron(qc);
      if (hasil && hasil.kirim > 0) {
        toast.success(`${hasil.kirim} data offline berhasil dikirim ke server`);
        qc.invalidateQueries({ queryKey: qk.inspeksi });
        qc.invalidateQueries({ queryKey: qk.temuan });
      }
    } catch (e) {
      const status = (e as { status?: number }).status ?? 0;
      if (status === 0) {
        // Server tak terjangkau → login OFFLINE. SIAPA PUN yang akunnya ikut terunduh bersama
        // Data Master bisa masuk; syaratnya HP sudah mengunduh Data Master.
        const adaMaster = !!(bacaMasterCache() || bacaSnapshot("master"));
        if (!adaMaster) {
          toast.error("Data master belum diunduh di HP ini. Saat online: ikon gerigi (kanan atas) → Unduh Master, lalu login offline bisa dipakai semua akun.");
          return;
        }
        const u = await verifikasiAkunOffline(nama, sandiEfektif);
        if (u) {
          await simpanSandiTertunda(u.username, sandiEfektif); // dipakai otomatis saat ada sinyal
          setToken(tokenTersimpan(u.id) ?? "offline"); // pakai lagi token online akun ini bila ada
          // Simpan sesi agar aplikasi tetap membuka akun INI saat dimuat ulang tanpa internet
          simpanSnapshot("session", { authenticated: true as const, user: u });
          qc.setQueryData(qk.session, { authenticated: true as const, user: u });
          setMobileScreen(layarAwal(u.role));
          toast.info(`MODE OFFLINE — halo ${u.nama}. Data baru disimpan di perangkat; untuk mengirim ke server akan tersambung otomatis saat ada sinyal.`);
          return;
        }
        toast.error(
          jumlahAkunOffline() > 0
            ? "Nama pengguna atau kata sandi salah (mode offline)."
            : "Akun belum tersedia untuk login offline di HP ini. Saat online: ikon gerigi → Unduh Master (sekali) agar semua akun bisa login offline.",
        );
        return;
      }
      toast.error((e as Error).message);
    } finally {
      setKirim(false);
    }
  };

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-forest-deep text-white">
      {/* Latar foto perumahan kebun + lapisan gelap agar judul tetap terbaca */}
      <img src="/login-cover-mobile.jpg" alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/60 via-black/15 to-black/35" />
      {/* Gear kanan-atas: Set IP, data master offline, update aplikasi */}
      <button
        onClick={() => setPengaturan(true)}
        aria-label="Pengaturan perangkat"
        className="absolute right-3 top-3 z-20 rounded-full bg-white/15 p-2 text-white/90 backdrop-blur transition hover:bg-white/25"
      >
        <Settings className="h-4 w-4" />
      </button>
      <div className="relative z-10 flex-1 overflow-y-auto thin-scroll px-5 py-6">
      <div className="flex flex-col items-center pt-6 text-center">
        <LogoMark size={64} />
        <h1 className="mt-2 text-xl font-extrabold">RumahKita</h1>
        <p className="text-[12px] text-white/90">Kamishibai Emplasemen Perumahan — Sistem Produksi</p>
      </div>

      <div className="mt-6 rounded-2xl bg-white/95 p-4 text-slate-800 shadow-xl">
        <p className="text-[15px] font-bold text-forest">Masuk ke Akun Anda</p>
        <div className="mt-3 space-y-3">
          <div>
            <Label className="text-[13px] text-slate-500">Nama Pengguna</Label>
            <Input value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1 h-11 text-[15px]" placeholder="username Anda" autoCapitalize="none" />
          </div>
          <div>
            <Label className="text-[13px] text-slate-500">Kata Sandi</Label>
            <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} className="mt-1 h-11 text-[15px]" onKeyDown={(e) => e.key === "Enter" && masuk()} />
          </div>
          <Button onClick={() => masuk()} disabled={kirim} className="h-12 w-full bg-forest text-[15px] font-bold hover:bg-forest-deep">
            {kirim ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Memverifikasi...</> : "Masuk"}
          </Button>
        </div>
      </div>
      </div>
      <p className="relative z-10 shrink-0 pb-3 text-center text-[10px] font-medium tracking-wide text-white/75">Created By Iqbal A.Support</p>
      {pengaturan && <PengaturanPerangkat onTutup={() => setPengaturan(false)} />}
    </div>
  );
}

// ============ PENGATURAN PERANGKAT (gear layar login — pra-authentikasi) ============
type StatusAksi = "idle" | "jalan" | "ok" | "gagal";

export function PengaturanPerangkat({ onTutup }: { onTutup: () => void }) {
  const [ip, setIp] = useState(getServerUrl() ?? "");
  const [uji, setUji] = useState<StatusAksi>("idle");
  const [infoUji, setInfoUji] = useState("");
  const [unduh, setUnduh] = useState<StatusAksi>("idle");
  const [infoUnduh, setInfoUnduh] = useState("");
  const [cache, setCache] = useState<MasterCache | null>(null);
  const [update, setUpdate] = useState<StatusAksi | "tersedia">("idle");
  const [infoUpdate, setInfoUpdate] = useState("");
  const [versiServer, setVersiServer] = useState<{ versi: string; urlUnduh: string | null } | null>(null);
  const [sink, setSink] = useState<StatusAksi>("idle");
  const [infoSink, setInfoSink] = useState("");
  const [sinkronTerakhir, setSinkronTerakhir] = useState<HasilSinkron | null>(null);

  useEffect(() => {
    setCache(bacaMasterCache());
    setSinkronTerakhir(bacaSinkronTerakhir());
  }, []);

  const simpanIp = async () => {
    const bersih = ip.trim();
    if (!bersih) {
      setServerUrl(null);
      setUji("idle");
      setInfoUji("Kembali ke server bawaan (tempat aplikasi ini dilayani).");
      return;
    }
    const url = normalisasiServerUrl(bersih);
    if (!url) {
      setUji("gagal");
      setInfoUji("Format tidak valid — contoh yang benar: 192.168.1.10:3000");
      return;
    }
    setServerUrl(url);
    setUji("jalan");
    try {
      // 401 = server TERCAPAI, hanya meminta login untuk cek status → bukan kegagalan
      // koneksi; lanjutkan mengunduh data master (endpoint publik).
      const h = await api
        .get<{ status: string; database: string; waktu: string }>("/api/health")
        .catch((e: { status?: number }) => {
          if (e.status === 401) return { database: "server terjangkau" };
          throw e;
        });
      // ---- OTOMATIS UNDUH DATA MASTER + AKUN (permintaan: "saat pertama set IP
      //      aplikasi langsung membawa data master & user, lalu bisa dipakai offline") ----
      // Koneksi berhasil → data langsung di-bundel ke perangkat TANPA perlu menekan
      // "Unduh Master". Setelah ini login offline & transaksi offline siap dipakai.
      setUji("ok");
      setInfoUji(`Terhubung ${url} — ${h.database} • mengunduh data master & akun...`);
      try {
        const pesan = await unduhMasterInti(url);
        setUnduh("ok");
        setInfoUnduh(pesan ?? "");
        setUji("ok");
        setInfoUji(`Terhubung ${url} — DATA MASTER + AKUN tersimpan di perangkat. Login & transaksi offline siap dipakai.`);
      } catch (e) {
        setUnduh("gagal");
        setInfoUnduh(`Terhubung, tetapi unduh master gagal: ${(e as Error).message} — tekan "Unduh Master" untuk mencoba lagi.`);
        setUji("ok");
        setInfoUji(`Terhubung ${url} — unduh data master gagal (lihat bagian di bawah).`);
      }
    } catch (e) {
      setUji("gagal");
      setInfoUji(`Gagal terhubung: ${(e as Error).message} — cek IP/port & jaringan`);
    }
  };

  /** INTI unduh master + akun — dipakai tombol "Unduh Master" DAN otomatis
   *  setelah Set IP berhasil. Return pesan ringkas; null bila gagal. */
  const unduhMasterInti = async (sumber: string): Promise<string | null> => {
    const res = await fetch(apiUrl("/api/public/master"), { cache: "no-store" }); // endpoint publik, tanpa token
    const body = (await res.json()) as Record<string, unknown> & { baraks?: unknown[]; afdelings?: unknown[]; checklist?: unknown[] };
    if (!res.ok) throw new Error((body.error as string) ?? `Gagal (${res.status})`);
    const ukuran = simpanMasterCache(body as never, sumber);
    if (!ukuran) throw new Error("Penyimpanan HP penuh — data master BARU belum tersimpan. Sinkronkan data, lalu unduh ulang.");
    hapusSnapshot("master"); // snapshot lama tidak boleh mengalahkan unduhan baru saat offline
    setCache(bacaMasterCache());
    // Akun semua pengguna untuk login offline (terpisah dari master agar tidak ikut tertimpa)
    let infoAkun = "";
    try {
      const n = await unduhAkunOffline();
      infoAkun = ` • ${n} akun siap login offline`;
    } catch (e) {
      infoAkun = ` • akun login-offline GAGAL diunduh (${(e as Error).message})`;
    }
    return `Tersimpan: ${body.baraks?.length ?? 0} perumahan • ${body.afdelings?.length ?? 0} afdeling • ${body.checklist?.length ?? 0} item checklist • ${(ukuran / 1024).toFixed(1)} KB${infoAkun}`;
  };

  const unduhMaster = async () => {
    setUnduh("jalan");
    setInfoUnduh("");
    try {
      const pesan = await unduhMasterInti(getServerUrl() ?? "(server bawaan)");
      setUnduh("ok");
      setInfoUnduh(pesan ?? "");
    } catch (e) {
      setUnduh("gagal");
      setInfoUnduh(`Gagal mengunduh: ${(e as Error).message}`);
    }
  };

  const hapusCache = () => {
    hapusMasterCache();
    hapusAkunSemua();
    setCache(null);
    setUnduh("idle");
    setInfoUnduh("Cache data master & daftar akun offline dihapus dari perangkat.");
  };

  const sinkronSekarang = async () => {
    setSink("jalan");
    setInfoSink("");
    if (hitungAntrean() === 0) {
      setSink("ok");
      setInfoSink(`Tidak ada data menunggu dikirim${sinkronTerakhir ? ` — sinkron terakhir ${fmtTanggalWaktu(sinkronTerakhir.waktu)}` : ""}.`);
      return;
    }
    try {
      const h = await sinkronAntrean();
      setSinkronTerakhir(h);
      if (h.kirim > 0) {
        setSink("ok");
        setInfoSink(`${h.kirim} data terkirim ke server${h.gagal ? `, ${h.gagal} ditolak` : ""}${h.sisa ? `, ${h.sisa} masih mengantre` : ""}.`);
      } else if (h.sisa > 0) {
        setSink("gagal");
        setInfoSink(`Server tidak terjangkau — ${h.sisa} data tetap AMAN di perangkat, coba lagi saat online.`);
      } else {
        setSink("gagal");
        setInfoSink(h.catatan[0] ?? "Sinkron belum selesai — login ulang lalu coba lagi.");
      }
      if (h.catatan.length && h.kirim > 0) setInfoSink((prev) => `${prev} ${h.catatan.join(" · ")}`);
    } catch {
      setSink("gagal");
      setInfoSink("Sinkron gagal — periksa alamat IP (Set IP) dan koneksi, lalu coba lagi.");
    }
  };

  const cekUpdate = async () => {
    setUpdate("jalan");
    setInfoUpdate("");
    try {
      const v = await (await fetch(apiUrl("/api/app-version"), { cache: "no-store" })).json() as { versi: string; urlUnduh: string | null; catatan: string };
      setVersiServer({ versi: v.versi, urlUnduh: v.urlUnduh });
      if (bandingkanVersi(v.versi, VERSI_APLIKASI) > 0) {
        setUpdate("tersedia");
        setInfoUpdate(`v${v.versi} tersedia — ${v.catatan}`);
      } else {
        setUpdate("ok");
        setInfoUpdate(`Server: v${v.versi} — aplikasi sudah versi terbaru.`);
      }
    } catch (e) {
      setUpdate("gagal");
      setInfoUpdate(`Gagal memeriksa: ${(e as Error).message}`);
    }
  };

  const unduhUpdate = () => {
    if (versiServer?.urlUnduh) {
      window.open(versiServer.urlUnduh, "_blank");
      toast.info("Unduhan dimulai — instal setelah selesai, lalu buka ulang aplikasi.");
    } else {
      toast.info("Tautan APK belum diatur server — hubungi IT / muat ulang aplikasi PWA.");
    }
  };

  const garisStatus = (info: string, status: StatusAksi | "tersedia") =>
    info ? (
      <p className={cn(
        "mt-2 rounded-lg px-2 py-1.5 text-[12.5px] leading-relaxed",
        status === "ok" && "bg-green-50 text-green-700",
        status === "gagal" && "bg-red-50 text-red-600",
        status === "jalan" && "bg-slate-50 text-slate-500",
        (status === "idle" || status === "tersedia") && "bg-amber-50 text-amber-800",
      )}>{info}</p>
    ) : null;

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-slate-100 text-slate-800">
      <header className="flex shrink-0 items-center gap-2 bg-gradient-to-r from-forest to-forest-deep px-4 py-3 text-white">
        <button onClick={onTutup} aria-label="Tutup pengaturan" className="rounded-full bg-white/15 p-1.5 text-white hover:bg-white/25">
          <X className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <h2 className="text-[17px] font-bold leading-tight">Pengaturan Perangkat</h2>
          <p className="text-[13px] text-white/70">Server, data offline & pembaruan — tersedia sebelum login</p>
        </div>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto thin-scroll p-3">
        {/* ---------- SET IP ---------- */}
        <section className="rounded-xl border bg-white p-3">
          <p className="flex items-center gap-1.5 text-[13px] font-bold text-slate-500"><Server className="h-3.5 w-3.5 text-forest" /> ALAMAT SERVER (SET IP)</p>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-400">
            Alamat API yang dipakai perangkat lapangan. Kosong = server bawaan tempat aplikasi dilayani.
          </p>
          <div className="mt-2 flex gap-2">
            <Input
              value={ip}
              onChange={(e) => setIp(e.target.value)}
              placeholder="contoh: 192.168.1.10:3000"
              className="h-10 flex-1 font-mono text-[14px]"
              aria-label="Alamat server"
            />
            <Button onClick={simpanIp} disabled={uji === "jalan"} className="h-10 shrink-0 bg-forest px-3 text-[13.5px] font-bold hover:bg-forest-deep">
              {uji === "jalan" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Wifi className="mr-1 h-3.5 w-3.5" />} Simpan & Uji
            </Button>
          </div>
          {garisStatus(infoUji, uji)}
        </section>

        {/* ---------- AKSI DATA OFFLINE (tombol unduh & sinkron) ---------- */}
        <section className="rounded-xl border bg-white p-3">
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={unduhMaster} disabled={unduh === "jalan"} className="h-10 bg-forest text-[13.5px] font-bold hover:bg-forest-deep">
              {unduh === "jalan" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-1 h-3.5 w-3.5" />} Unduh Master
            </Button>
            <Button onClick={sinkronSekarang} disabled={sink === "jalan"} className="h-10 bg-forest text-[13.5px] font-bold hover:bg-forest-deep">
              {sink === "jalan" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1 h-3.5 w-3.5" />} Sinkron
            </Button>
          </div>
          {cache && (
            <button onClick={hapusCache} className="mt-1 w-full rounded-lg py-1.5 text-[13px] font-semibold text-red-600 hover:bg-red-50">
              Hapus Cache Master
            </button>
          )}
          {garisStatus(infoUnduh, unduh)}
          {garisStatus(infoSink, sink)}
        </section>

        {/* ---------- UPDATE APLIKASI ---------- */}
        <section className="rounded-xl border bg-white p-3">
          <p className="flex items-center gap-1.5 text-[13px] font-bold text-slate-500"><RefreshCw className="h-3.5 w-3.5 text-forest" /> APLIKASI</p>
          <p className="mt-1 text-[12.5px] text-slate-600">Versi terpasang: <b>v{VERSI_APLIKASI}</b></p>
          <Button onClick={cekUpdate} disabled={update === "jalan"} variant="outline" className="mt-2 h-10 w-full text-[13.5px] text-forest">
            {update === "jalan" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />} Periksa Update
          </Button>
          {garisStatus(infoUpdate, update)}
          {update === "tersedia" && (
            <Button onClick={unduhUpdate} className="mt-2 h-10 w-full bg-gold text-[13.5px] font-bold text-forest-deep hover:bg-gold-soft">
              <Download className="mr-1.5 h-3.5 w-3.5" /> Unduh Update (v{versiServer?.versi})
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => window.open("https://github.com/afiashidqia89-ops/MyHome/releases/latest", "_blank")}
            className="mt-1.5 h-10 w-full text-[13.5px] text-forest"
          >
            <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Buka Halaman Rilis APK (GitHub)
          </Button>
        </section>
      </div>
    </div>
  );
}

// ============ PROFIL ============
export function ProfileScreen() {
  const { session, master, setMobileScreen } = useStore();
  const refresh = useRefresh();
  const qc = useQueryClient();
  const [cekKoneksi, setCekKoneksi] = useState<"idle" | "cek" | "ok" | "gagal">("idle");
  const [serverInfo, setServerInfo] = useState<string>("");
  const [antre, setAntre] = useState(0);
  const [sinkronJalan, setSinkronJalan] = useState(false);
  const [mUnduh, setMUnduh] = useState(false);
  const [catatanSinkron, setCatatanSinkron] = useState<string[]>([]);
  useEffect(() => {
    setAntre(hitungAntrean());
    setCatatanSinkron(bacaSinkronTerakhir()?.catatan ?? []);
  }, []);
  if (!session) return null;

  // ---------- DATA & EKSPOR (dipindah dari tab "Data" yang lama — menu diringkas) ----------
  const eksporXlsx = async () => {
    try {
      await unduhExport("/api/export/xlsx", `RumahKita_Kamishibai_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success("File XLSX diunduh (4 sheet: Papan, Riwayat, Temuan, Pengguna)");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const eksporJson = async () => {
    try {
      await unduhExport("/api/export/json", `RumahKita_data_${new Date().toISOString().slice(0, 10)}.json`);
      toast.success("File JSON (paket sync) diunduh dari server");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const unduhMaster = async () => {
    setMUnduh(true);
    try {
      // Ambil langsung dari server: bila gagal harus tampil gagal, bukan diam-diam pakai data lama
      await pulihkanSesiOnline();
      const baru = await api.get<MasterData>("/api/master-data?semua=1", 60_000);
      simpanSnapshot("master", { userId: session?.id ?? null, data: baru });
      if (baru.scopeKebunId === null && !simpanMasterCache(baru, "(server bawaan)", null)) hapusMasterCache();
      qc.setQueryData(qk.master, baru);
      await segarkanAkunOfflineDiam(true); // perbarui juga daftar akun login-offline
      const trx = await unduhTransaksi();
      await qc.invalidateQueries({ queryKey: qk.inspeksi });
      await qc.invalidateQueries({ queryKey: qk.temuan });
      toast.success(`Terunduh: ${baru.baraks.length} perumahan (${baru.baraks.filter((b) => b.koordinat).length} berkoordinat), ${trx.pemeriksaan} pemeriksaan, ${trx.temuan} temuan`);
    } catch (e) {
      toast.error(`Unduh master GAGAL: ${(e as Error).message}`);
    } finally {
      setMUnduh(false);
    }
  };

  const sinkron = async () => {
    setSinkronJalan(true);
    try {
      const h = await sinkronAntrean();
      setAntre(h.sisa);
      setCatatanSinkron(h.catatan);
      if (h.kirim > 0) {
        toast.success(`${h.kirim} data offline terkirim ke server`);
        refresh();
      }
      if (h.catatan.length > 0) {
        // Tampilkan SEBAB sebenarnya (jaringan / sesi / ditolak server), bukan pesan generik
        toast.warning(h.catatan[0], { duration: 9000 });
      } else if (h.kirim === 0 && h.sisa > 0) {
        toast.warning(`${h.sisa} data masih menunggu — coba sinkron lagi.`);
      } else if (h.kirim === 0) {
        toast.info("Tidak ada data yang menunggu dikirim.");
      }
    } catch (e) {
      toast.error(`Sinkron gagal: ${(e as Error).message || "cek koneksi / Set IP lalu coba lagi."}`);
    } finally {
      setSinkronJalan(false);
    }
  };

  const ujiServer = async () => {
    setCekKoneksi("cek");
    try {
      const h = await api.get<{ status: string; database: string; waktu: string }>("/api/health");
      setServerInfo(`${h.database} • ${h.status.toUpperCase()} • ${fmtTanggalWaktu(h.waktu)}`);
      setCekKoneksi("ok");
    } catch {
      setCekKoneksi("gagal");
    }
  };

  const keluar = async () => {
    try { await api.post("/api/auth/logout"); } catch { /* abaikan */ }
    await hapusSandiTertunda();
    clearToken();
    setMobileScreen("login");
    window.location.reload();
  };

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title="Data" />
      <div className="flex-1 overflow-y-auto thin-scroll p-3">
        <div className="rounded-xl border bg-white p-3">
          <div className="flex gap-2">
            <Button variant="outline" onClick={ujiServer} className="h-10 flex-1 text-[13.5px] text-forest">
              {cekKoneksi === "cek" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1 h-3.5 w-3.5" />} Uji Koneksi
            </Button>
            <Button variant="outline" onClick={refresh} className="h-10 flex-1 text-[13.5px] text-forest"><Database className="mr-1 h-3.5 w-3.5" /> Refresh Data</Button>
          </div>
          {(cekKoneksi === "ok" || cekKoneksi === "gagal") && (
            <p className={cn(
              "mt-2 rounded-lg px-2 py-1.5 text-[12.5px]",
              cekKoneksi === "ok" ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600",
            )}>
              {cekKoneksi === "ok" ? `Koneksi baik — ${serverInfo}` : "Tidak terhubung ke server — cek alamat IP (Set IP) & jaringan."}
            </p>
          )}
          <div className="mt-2 rounded-lg bg-slate-50 p-2 text-[12.5px] text-slate-600">
            <p><b>{antre}</b> data menunggu dikirim saat online{antre > 0 ? " — pemeriksaan/temuan buatan offline aman di perangkat" : ""}.</p>
          </div>
          {catatanSinkron.length > 0 && (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[12.5px] leading-relaxed text-amber-900">
              <p className="font-bold">Laporan sinkron terakhir</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                {catatanSinkron.slice(0, 5).map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            </div>
          )}
          <Button onClick={sinkron} disabled={sinkronJalan} className="mt-2 h-10 w-full bg-forest text-[13.5px] font-bold hover:bg-forest-deep">
            {sinkronJalan ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1 h-3.5 w-3.5" />} Sinkron Sekarang
          </Button>
        </div>

        <div className="mt-3 rounded-xl border bg-white p-3">
          <p className="text-[13px] font-bold text-slate-500">DATA &amp; EKSPOR</p>
          <p className="mt-1 text-[12.5px] text-slate-500">Ekspor dibangun di server dari database — konsisten dengan papan web.</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button onClick={eksporXlsx} variant="outline" className="h-11 border-forest text-[13.5px] font-semibold text-forest hover:bg-forest-soft">
              <FileSpreadsheet className="mr-1 h-4 w-4" /> Export XLSX
            </Button>
            <Button onClick={eksporJson} variant="outline" className="h-11 border-forest text-[13.5px] font-semibold text-forest hover:bg-forest-soft">
              <FileJson className="mr-1 h-4 w-4" /> Export JSON
            </Button>
          </div>
          <Button onClick={unduhMaster} disabled={mUnduh} className="mt-2 h-11 w-full bg-gold text-[14px] font-bold text-forest-deep hover:bg-gold-deep hover:text-white">
            {mUnduh ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Mengunduh...</> : <><Download className="mr-1.5 h-4 w-4" /> Unduh Master Data Terbaru</>}
          </Button>
          <div className="mt-2 grid grid-cols-2 gap-1.5 text-[12px] text-slate-600">
            <span className="rounded bg-slate-50 px-2 py-1">Checklist: {master?.kartu.length ?? 4} kartu / {master?.checklist.length ?? 20} item</span>
            <span className="rounded bg-slate-50 px-2 py-1">Perumahan: {master?.baraks.length ?? 0} lokasi</span>
            <span className="rounded bg-slate-50 px-2 py-1">Afdeling: {master?.afdelings.length ?? 0}</span>
            <span className="rounded bg-slate-50 px-2 py-1">Kebun: {master?.kebuns.length ?? 0} • Estate: {master?.estates.length ?? 0}</span>
          </div>
        </div>

        <div className="mt-3 rounded-xl border bg-white p-3">
          <p className="text-[13px] font-bold text-slate-500">AKSI</p>
          <Button variant="outline" onClick={keluar} className="mt-2 h-10 w-full justify-start text-[14px]"><LogOut className="mr-2 h-4 w-4" /> Keluar (akhiri sesi)</Button>
        </div>
      </div>
    </div>
  );
}
