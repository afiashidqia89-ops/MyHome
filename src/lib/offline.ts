"use client";
// ============================================================
// RumahKita — Lapisan OFFLINE-FIRST (inti sinkronisasi)
//
// Prinsip kerja (sama seperti aplikasi Cek Blok):
//   1. APK membawa aplikasi + data terakhir di dalam perangkat,
//      jadi selalu bisa dibuka & dipakai TANPA internet.
//   2. Setiap data yang berhasil diambil dari server disimpan
//      sebagai "snapshot" perangkat (localStorage) — dipakai
//      otomatis saat sinyal hilang.
//   3. Setiap data yang DISIMPAN saat offline (pemeriksaan,
//      temuan, tindak lanjut, verifikasi) masuk ANTREAN KIRIM.
//   4. Saat online (login / tombol Sinkron / buka aplikasi),
//      antrean dikirim berurutan ke server, lalu data terbaru
//      ditarik untuk menggantikan snapshot.
// ============================================================

import { apiUrl, getToken, serverTerpasang } from "./server";
import { pulihkanSesiOnline } from "./sesi-online";

// ---------------- ANTREAN KIRIM (OUTBOX) ----------------

const KEY_OUTBOX = "rl_outbox";

export interface OpAntrean {
  id: string;
  metode: "POST" | "PATCH" | "DELETE";
  path: string;
  body?: unknown;
  label: string; // deskripsi manusiawi untuk daftar antrean
  dibuat: string; // ISO
}

/** Endpoint yang AMAN diantrekan offline (idempotent / ber-ID client). */
export function bisaAntre(metode: string, path: string): boolean {
  if (metode === "POST" && /^\/api\/inspeksi\/?$/.test(path)) return true;
  if (metode === "DELETE" && /^\/api\/inspeksi\/[^/]+$/.test(path)) return true;
  if (metode === "PATCH" && /^\/api\/temuan\/[^/]+$/.test(path)) return true;
  if (metode === "POST" && /^\/api\/temuan\/[^/]+\/(tindak-lanjut|verifikasi)$/.test(path)) return true;
  return false;
}

export function bacaAntrean(): OpAntrean[] {
  try {
    const raw = window.localStorage.getItem(KEY_OUTBOX);
    const arr = raw ? (JSON.parse(raw) as OpAntrean[]) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function simpanAntrean(list: OpAntrean[]): boolean {
  try {
    window.localStorage.setItem(KEY_OUTBOX, JSON.stringify(list));
    return true;
  } catch {
    return false; // kuota penuh — pemanggil WAJIB tahu agar tidak mengaku "tersimpan"
  }
}

/** Tambah ke antrean. Return false bila penyimpanan perangkat penuh (data TIDAK tersimpan). */
export function tambahAntrean(op: Omit<OpAntrean, "id" | "dibuat">): boolean {
  const list = bacaAntrean();
  list.push({ ...op, id: idBaru(), dibuat: new Date().toISOString() });
  if (simpanAntrean(list)) return true;
  // Kuota penuh: kosongkan foto di riwayat dulu (teks & status tetap bisa dilihat offline)
  for (const nama of ["inspeksi", "temuan"] as const) {
    const snap = bacaSnapshot(nama);
    if (snap) simpanSnapshot(nama, potongFoto(snap));
    if (simpanAntrean(list)) return true;
  }
  // Masih penuh: buang cache baca (snapshot) yang bisa ditarik ulang dari server, coba lagi
  for (const nama of ["aktivitas", "users", "temuan", "inspeksi", "temuan_semua", "inspeksi_semua"] as const) {
    hapusSnapshot(nama);
    if (simpanAntrean(list)) return true;
  }
  return false;
}

/** Hapus pemeriksaan yang MASIH di antrean perangkat (belum sampai server) — tanpa menghubungi server. */
export function batalkanAntreanInspeksi(id: string): boolean {
  const list = bacaAntrean();
  const sisa = list.filter(
    (op) => !(op.metode === "POST" && /^\/api\/inspeksi\/?$/.test(op.path) && (op.body as { id?: string } | undefined)?.id === id),
  );
  if (sisa.length === list.length) return false;
  simpanAntrean(sisa);
  const snap = bacaSnapshot<{ inspeksi: { id: string }[] }>("inspeksi");
  if (snap?.inspeksi) simpanSnapshot("inspeksi", { ...snap, inspeksi: snap.inspeksi.filter((i) => i.id !== id) });
  return true;
}

export function hitungAntrean(): number {
  return bacaAntrean().length;
}

export function labelAntrean(): string {
  const n = hitungAntrean();
  if (!n) return "Tidak ada data yang menunggu dikirim";
  return `${n} data menunggu dikirim saat online`;
}

/**
 * KODE TRANSAKSI pemeriksaan: PRM-<tanggal YYYYMMDD>-<5 karakter acak>, mis. PRM-20261128-7K3QX.
 * Dibuat di perangkat saat simpan (juga saat offline) dan dibawa ke server, sehingga kode
 * di HP, web, dan ekspor sama — tidak ada data yang tertimpa walau banyak HP menyimpan bersamaan.
 */
export function buatKodeTransaksi(waktu = new Date()): string {
  const dua = (n: number) => String(n).padStart(2, "0");
  const tgl = `${waktu.getFullYear()}${dua(waktu.getMonth() + 1)}${dua(waktu.getDate())}`;
  const abjad = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const buf = new Uint8Array(5);
  try {
    crypto.getRandomValues(buf);
  } catch {
    for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  let acak = "";
  buf.forEach((b) => { acak += abjad[b % abjad.length]; });
  return `PRM-${tgl}-${acak}`;
}

/** ID unik perangkat (UUID v4) — dipakai ID pemeriksaan buatan offline. */
export function idBaru(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch {
    /* webview lama — fallback di bawah */
  }
  return `xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ---------------- SNAPSHOT DATA (cache baca offline) ----------------

const PREFIK_SNAP = "rl_snap_";

export type NamaSnap = "session" | "master" | "inspeksi" | "temuan" | "inspeksi_semua" | "temuan_semua" | "users" | "aktivitas";

/** Buang isi foto (dataUrl besar) agar snapshot muat di kuota localStorage. */
function potongFoto(data: unknown): unknown {
  if (typeof data === "string") return data.startsWith("data:") ? "" : data;
  if (Array.isArray(data)) return data.map(potongFoto);
  if (data && typeof data === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) out[k] = potongFoto(v);
    return out;
  }
  return data;
}

export function simpanSnapshot(nama: NamaSnap, data: unknown) {
  if (typeof window === "undefined") return;
  const tulis = (d: unknown) => window.localStorage.setItem(PREFIK_SNAP + nama, JSON.stringify(d));
  try {
    tulis(data);
  } catch {
    // Kuota penuh → coba lagi tanpa foto (peta/list tetap tampil, foto kosong)
    try {
      tulis(potongFoto(data));
    } catch {
      /* kuota tetap penuh — snapshot lama dipertahankan */
    }
  }
}

export function bacaSnapshot<T>(nama: NamaSnap): T | null {
  try {
    const raw = window.localStorage.getItem(PREFIK_SNAP + nama);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function hapusSnapshot(nama: NamaSnap) {
  try {
    window.localStorage.removeItem(PREFIK_SNAP + nama);
  } catch {
    /* abaikan */
  }
}

// ---------------- AKUN CACHE (login offline) ----------------

const KEY_AKUN = "rl_akun";

export interface AkunCache {
  username: string;
  hashPw: string; // SHA-256(password) — hanya untuk cocokkan login offline lokal
  user: import("./types").SessionUser;
  waktu: string;
}

async function sha256Hex(teks: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(teks));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Simpan akun terakhir yang BERHASIL login online (untuk login offline). */
export async function simpanAkun(user: import("./types").SessionUser, password: string) {
  try {
    const hashPw = await sha256Hex(password);
    const akun: AkunCache = { username: user.username, hashPw, user, waktu: new Date().toISOString() };
    window.localStorage.setItem(KEY_AKUN, JSON.stringify(akun));
  } catch {
    /* crypto tidak tersedia — login offline tidak aktif, login online tetap normal */
  }
}

export function hapusAkun() {
  try {
    window.localStorage.removeItem(KEY_AKUN);
  } catch {
    /* abaikan */
  }
}

// ---------------- AKUN SEMUA PENGGUNA (login offline antar-user) ----------------
// Diunduh bersama Data Master. Berisi hash bcrypt per akun — sandi asli tidak pernah disimpan.

const KEY_AKUN_SEMUA = "rl_akun_semua";
const KEY_AKUN_SEMUA_WAKTU = "rl_akun_semua_waktu";
const KEY_KODE_PERANGKAT = "rl_kode_perangkat";

export interface AkunOfflineItem {
  username: string;
  nama: string;
  hash: string;
  user: import("./types").SessionUser;
}

export function bacaAkunSemua(): AkunOfflineItem[] {
  try {
    const raw = window.localStorage.getItem(KEY_AKUN_SEMUA);
    const arr = raw ? (JSON.parse(raw) as AkunOfflineItem[]) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function jumlahAkunOffline(): number {
  return bacaAkunSemua().length;
}

export function hapusAkunSemua() {
  try {
    window.localStorage.removeItem(KEY_AKUN_SEMUA);
    window.localStorage.removeItem(KEY_AKUN_SEMUA_WAKTU);
  } catch {
    /* abaikan */
  }
}

export function bacaKodePerangkat(): string {
  try {
    return window.localStorage.getItem(KEY_KODE_PERANGKAT) ?? "";
  } catch {
    return "";
  }
}

export function simpanKodePerangkat(kode: string) {
  try {
    if (kode.trim()) window.localStorage.setItem(KEY_KODE_PERANGKAT, kode.trim());
    else window.localStorage.removeItem(KEY_KODE_PERANGKAT);
  } catch {
    /* abaikan */
  }
}

/** Unduh daftar akun untuk login offline. Return jumlah akun; lempar Error berisi sebab bila gagal. */
export async function unduhAkunOffline(): Promise<number> {
  praMuatModulOffline(); // sekalian siapkan bcrypt + peta agar offline pertama langsung mulus
  const kode = bacaKodePerangkat();
  let res: Response;
  try {
    res = await fetch(apiUrl("/api/public/akun-offline"), {
      cache: "no-store",
      headers: kode ? { "x-kode-perangkat": kode } : {},
    });
  } catch {
    throw new Error("server tidak terjangkau");
  }
  const body = (await res.json().catch(() => ({}))) as { akun?: AkunOfflineItem[]; error?: string };
  if (!res.ok) throw new Error(body.error ?? `gagal (${res.status})`);
  const akun = Array.isArray(body.akun) ? body.akun : [];
  try {
    window.localStorage.setItem(KEY_AKUN_SEMUA, JSON.stringify(akun));
    window.localStorage.setItem(KEY_AKUN_SEMUA_WAKTU, String(Date.now()));
  } catch {
    throw new Error("penyimpanan perangkat penuh");
  }
  return akun.length;
}

/** Segarkan akun offline diam-diam (sandi/user baru) — maksimal sekali per 6 jam kecuali dipaksa. */
export async function segarkanAkunOfflineDiam(paksa = false): Promise<void> {
  try {
    const terakhir = Number(window.localStorage.getItem(KEY_AKUN_SEMUA_WAKTU) ?? 0);
    if (!paksa && Date.now() - terakhir < 6 * 3_600_000) return;
    await unduhAkunOffline();
  } catch {
    /* senyap — daftar lama tetap dipakai */
  }
}

function cocokkanAkun(daftar: AkunOfflineItem[], masukan: string): AkunOfflineItem | null {
  // Urutan sama dengan server (api/auth/login): username persis → bentuk baku → nama lengkap (hanya bila unik)
  const persis = daftar.find((a) => a.username.toLowerCase() === masukan);
  if (persis) return persis;
  const baku = masukan.replace(/[^a-z0-9]+/g, "").slice(0, 20);
  if (baku) {
    const b = daftar.find((a) => a.username.toLowerCase() === baku);
    if (b) return b;
  }
  const rapi = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  const cocok = daftar.filter((a) => rapi(a.nama) === rapi(masukan));
  return cocok.length === 1 ? cocok[0] : null;
}

async function bcryptCocok(sandi: string, hash: string): Promise<boolean> {
  try {
    const mod = (await import("bcryptjs")) as unknown as { default?: typeof import("bcryptjs") };
    const bc = (mod.default ?? (mod as unknown as typeof import("bcryptjs")));
    if (await bc.compare(sandi, hash)) return true;
    // keyboard ponsel sering menambah spasi di akhir kata
    return sandi !== sandi.trim() ? await bc.compare(sandi.trim(), hash) : false;
  } catch {
    // Chunk bcrypt belum terpasang (dipertama kali dipakai saat offline) → gagal.
    // praMuatBcrypt() mencegah ini dengan memuat modul selagi online.
    return false;
  }
}

// ---- PRA-MUAT MODUL BCRYPT (krusial utk login offline) ----
// import("bcryptjs") adalah chunk terpisah yang baru diunduh browser saat
// PERTAMA kali dipakai. Bila pemakaian pertama terjadi SAAT OFFLINE, unduhan
// chunk gagal → login offline selalu gagal walau akun & sandi benar.
// praMuatBcrypt() memaksa chunk terpasang selagi online (dipanggil saat
// login screen muncul, setelah unduh master/akun, dan saat sesi aktif online).
let bcryptSiap = false;
export function praMuatBcrypt(): void {
  if (bcryptSiap) return;
  void import("bcryptjs")
    .then(() => { bcryptSiap = true; })
    .catch(() => { /* offline — dicoba lagi di pemanggilan berikutnya */ });
}

// ---- PRA-MUAT MODUL PETA (leaflet) ----
// Peta dimuat via next/dynamic — chunk-nya baru diunduh saat layar Peta Rumah
// PERTAMA kali dibuka. Bila itu terjadi saat offline, chunk gagal diunduh →
// peta error (ChunkLoadError). Pra-muat selagi online menyiapkannya di awal.
let petaSiap = false;
export function praMuatPeta(): void {
  if (petaSiap) return;
  void import("../components/mobile/peta-mobile-klien")
    .then(() => { petaSiap = true; })
    .catch(() => { /* offline — dicoba lagi di pemanggilan berikutnya */ });
}

/** Pra-muat SEMUA modul malas yang dibutuhkan offline (bcrypt + peta). */
export function praMuatModulOffline(): void {
  praMuatBcrypt();
  praMuatPeta();
}

/**
 * Cocokkan username+sandi untuk login OFFLINE. Urutan:
 *  1. daftar SEMUA akun yang diunduh bersama Data Master (siapa pun bisa login);
 *  2. akun terakhir yang pernah login online di HP ini (cadangan HP lama).
 * Return user atau null.
 */
export async function verifikasiAkunOffline(username: string, password: string): Promise<import("./types").SessionUser | null> {
  const masukan = username.trim().toLowerCase();
  if (!masukan || !password) return null;

  const akun = cocokkanAkun(bacaAkunSemua(), masukan);
  if (akun && (await bcryptCocok(password, akun.hash))) return akun.user;

  try {
    const raw = window.localStorage.getItem(KEY_AKUN);
    if (!raw) return null;
    const cache = JSON.parse(raw) as AkunCache;
    if (cache.username !== masukan) return null;
    const hash = await sha256Hex(password);
    return hash === cache.hashPw ? cache.user : null;
  } catch {
    return null;
  }
}

const PREFIK_TOKEN = "rl_token_akun:";

/** Simpan sesi & token hasil login ONLINE agar login offline tidak menghilangkan hak kirim. */
export function ingatSesiOnline(user: import("./types").SessionUser, token: string) {
  simpanSnapshot("session", { authenticated: true as const, user });
  try {
    window.localStorage.setItem(PREFIK_TOKEN + user.id, token);
  } catch {
    /* penyimpanan penuh — login online berikutnya akan mencoba lagi */
  }
}

export function tokenTersimpan(userId: string): string | null {
  try {
    return window.localStorage.getItem(PREFIK_TOKEN + userId);
  } catch {
    return null;
  }
}

/** Sesi fallback saat /api/auth/me tidak terjangkau: hanya jika ada token di perangkat. */
export function sesiFallback(): { authenticated: true; user: import("./types").SessionUser } | null {
  if (!getToken()) return null;
  const snap = bacaSnapshot<{ authenticated: true; user: import("./types").SessionUser }>("session");
  return snap && snap.user ? snap : null;
}

// ---------------- SINKRONISASI ----------------

const KEY_SINKRON = "rl_sinkron_terakhir";

export interface HasilSinkron {
  waktu: string;
  kirim: number; // berhasil dikirim
  gagal: number; // ditolak server (tidak diulang)
  sisa: number; // masih mengantre (jaringan putus di tengah jalan)
  catatan: string[];
}

export function bacaSinkronTerakhir(): HasilSinkron | null {
  try {
    const raw = window.localStorage.getItem(KEY_SINKRON);
    return raw ? (JSON.parse(raw) as HasilSinkron) : null;
  } catch {
    return null;
  }
}

function catatSinkron(h: HasilSinkron) {
  try {
    window.localStorage.setItem(KEY_SINKRON, JSON.stringify(h));
  } catch {
    /* abaikan */
  }
}

interface KlienQuery {
  invalidateQueries: (o: { queryKey: readonly unknown[] }) => Promise<void>;
}

// Batas isi satu permintaan. Hosting (Vercel) menolak > ~4,5 MB dengan 413 —
// pemeriksaan lebih besar dari ini dikirim 2 tahap: data dulu, foto satu per satu.
const BATAS_BODY = 3_000_000;
const WAKTU_KIRIM_MS = 90_000;

type HasilKirim = "ok" | "tolak" | "tunda" | "putus" | "auth";

async function kirimJson(path: string, metode: string, body: unknown, token: string): Promise<Response> {
  const kontrol = new AbortController();
  const timer = setTimeout(() => kontrol.abort(), WAKTU_KIRIM_MS);
  try {
    return await fetch(apiUrl(path), {
      method: metode,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: kontrol.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function sebabServer(res: Response): Promise<string> {
  const teks = await res.text().catch(() => "");
  try {
    const j = JSON.parse(teks) as { error?: string };
    if (j.error) return j.error;
  } catch {
    /* bukan JSON */
  }
  if (res.status === 413) return "isi terlalu besar untuk server";
  return `kode ${res.status}`;
}

interface FotoAntre { id?: string; dataUrl?: string; lat?: number; lng?: number; label?: string }
interface HasilAntre { itemId: string; fotos?: FotoAntre[]; [k: string]: unknown }

/** Kirim 1 operasi antrean. Mengisi `catatan` dengan sebab bila gagal. */
async function kirimOp(op: OpAntrean, token: string, catatan: string[]): Promise<HasilKirim> {
  const sebabJaringan = () => catatan.push(`${op.label}: tidak dapat menghubungi server — periksa internet / alamat server (Set IP). Data tetap aman di perangkat.`);
  const tanganiGagal = async (res: Response): Promise<HasilKirim> => {
    if (res.status === 401) {
      catatan.push("Sesi berakhir — login ulang (saat ada sinyal) untuk melanjutkan pengiriman.");
      return "auth";
    }
    const sebab = await sebabServer(res);
    // 5xx / 408 (timeout) / 413 (terlalu besar) / 429 (terlalu sering) = SEMENTARA → data JANGAN dibuang
    if (res.status >= 500 || res.status === 408 || res.status === 413 || res.status === 429) {
      catatan.push(`${op.label}: server menolak sementara (${sebab}) — data tetap AMAN di perangkat, coba sinkron lagi.`);
      return "tunda";
    }
    // 4xx lain = penolakan PERMANEN (validasi/binding) — tidak diulang agar antrean tidak macet
    catatan.push(`${op.label}: ditolak server (${sebab}).`);
    return "tolak";
  };

  const body = op.body as { results?: HasilAntre[] } | undefined;
  const inspeksiPost = op.metode === "POST" && /^\/api\/inspeksi\/?$/.test(op.path);
  const besar = inspeksiPost && JSON.stringify(op.body ?? {}).length > BATAS_BODY;

  try {
    if (!besar) {
      const res = await kirimJson(op.path, op.metode, op.body, token);
      return res.ok ? "ok" : await tanganiGagal(res);
    }

    // ---- 2 TAHAP: (1) data tanpa foto, (2) foto satu per satu ----
    const ringan = {
      ...(op.body as Record<string, unknown>),
      results: (body?.results ?? []).map((r) => ({ ...r, fotos: [] })),
    };
    const res1 = await kirimJson(op.path, op.metode, ringan, token);
    if (!res1.ok) return await tanganiGagal(res1);
    const j = (await res1.json().catch(() => ({}))) as { inspeksi?: { id?: string } };
    const idServer = j.inspeksi?.id ?? (op.body as { id?: string }).id;
    if (!idServer) {
      catatan.push(`${op.label}: balasan server tidak lengkap — data tetap AMAN di perangkat.`);
      return "tunda";
    }
    for (const r of body?.results ?? []) {
      for (const f of r.fotos ?? []) {
        const resF = await kirimJson(`/api/inspeksi/${idServer}/foto`, "POST", { itemId: r.itemId, fotos: [f] }, token);
        if (!resF.ok) return await tanganiGagal(resF); // ulang dari awal nanti — server melewati foto yang sudah ada
      }
    }
    return "ok";
  } catch {
    sebabJaringan();
    return "putus";
  }
}

/** Kirim seluruh antrean ke server, berurutan. Aman dipanggil berkali-kali. */
let sinkronBerjalan: Promise<HasilSinkron> | null = null;
export function sinkronAntrean(): Promise<HasilSinkron> {
  // Tombol Sinkron + sinkron otomatis bisa terpicu bersamaan → pakai proses yang sama
  sinkronBerjalan ??= jalankanSinkron().finally(() => { sinkronBerjalan = null; });
  return sinkronBerjalan;
}

async function jalankanSinkron(): Promise<HasilSinkron> {
  const hasil: HasilSinkron = { waktu: new Date().toISOString(), kirim: 0, gagal: 0, sisa: 0, catatan: [] };
  if (!hitungAntrean()) {
    catatSinkron(hasil); // tidak ada yang perlu dikirim → bersihkan laporan lama
    return hasil;
  }
  await pulihkanSesiOnline();
  const token = getToken();
  if (!token || token === "offline") {
    hasil.catatan.push("Belum login online — login ulang saat ada sinyal agar data antrean bisa dikirim.");
    hasil.sisa = hitungAntrean();
    catatSinkron(hasil);
    return hasil;
  }
  if (!serverTerpasang()) {
    hasil.catatan.push("Alamat server belum diatur — isi kolom SET IP di Pengaturan (ikon gerigi) layar login.");
    hasil.sisa = hitungAntrean();
    catatSinkron(hasil);
    return hasil;
  }
  const antreanAwal = bacaAntrean();
  const awalIds = new Set(antreanAwal.map((o) => o.id));
  const masih: OpAntrean[] = [];

  for (let i = 0; i < antreanAwal.length; i++) {
    const op = antreanAwal[i];
    const r = await kirimOp(op, token, hasil.catatan);
    if (r === "ok") { hasil.kirim++; continue; }
    if (r === "tolak") { hasil.gagal++; continue; }
    if (r === "tunda") { masih.push(op); continue; } // server bermasalah untuk op ini — coba op lain
    // putus / auth: sisanya pasti gagal juga. Simpan SEMUA yang belum terkirim
    // (dulu hanya op yang gagal — sisanya ikut terhapus dari antrean!).
    masih.push(...antreanAwal.slice(i));
    break;
  }

  // Pertahankan: op yang masih mengantre + op BARU yang muncul selama proses
  const antreanKini = bacaAntrean();
  const masihIds = new Set(masih.map((o) => o.id));
  simpanAntrean(antreanKini.filter((op) => masihIds.has(op.id) || !awalIds.has(op.id)));
  hasil.sisa = hitungAntrean();
  catatSinkron(hasil);
  return hasil;
}

/** Sinkron senyap + segarkan data — dipanggil setelah login / buka aplikasi. */
export async function autoSinkron(qc: KlienQuery): Promise<HasilSinkron | null> {
  if (!hitungAntrean()) return null;
  const hasil = await sinkronAntrean();
  if (hasil.kirim > 0) {
    await qc.invalidateQueries({ queryKey: ["inspeksi"] });
    await qc.invalidateQueries({ queryKey: ["temuan"] });
    await qc.invalidateQueries({ queryKey: ["aktivitas"] });
    await qc.invalidateQueries({ queryKey: ["users"] });
    await qc.invalidateQueries({ queryKey: ["master"] });
  }
  return hasil;
}
