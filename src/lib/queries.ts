"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, getToken } from "./api";
import { bacaAntrean, bacaSnapshot, hapusSnapshot, segarkanAkunOfflineDiam, sesiFallback, simpanSnapshot } from "./offline";
import { bacaMasterCache, bacaMasterCacheMilik, cacheKeMasterData, simpanMasterCache } from "./master-cache";
import { useStore } from "./store";
import { saringMaster } from "./scope-klien";
import type { AksiLog, Finding, Inspection, MasterData, SessionUser } from "./types";

export const qk = {
  session: ["session"] as const,
  master: ["master"] as const,
  inspeksi: ["inspeksi"] as const,
  temuan: ["temuan"] as const,
  users: ["users"] as const,
  aktivitas: ["aktivitas"] as const,
  health: ["health"] as const,
};

/** Boleh pakai data cadangan perangkat? Jaringan putus / server mati (5xx) — bukan penolakan 4xx. */
function bisaCadangan(e: unknown): boolean {
  const st = (e as { status?: number }).status ?? 0;
  return st === 0 || st >= 500;
}

/**
 * Gabungkan bukti TINDAK LANJUT yang masih di antrean perangkat (rl_outbox)
 * ke daftar temuan hasil GET server. Tanpa ini, temuan yang buktinya baru
 * disimpan offline tetap tampil "Belum Ditindak" padahal auditee sudah
 * mengerjakannya — bukti baru benar-benar tampil setelah Sinkron. Dengan
 * merge: status & timeline antrean tampil lokal (Menunggu Verifikasi),
 * dan otomatis hilang dari merge begitu antrean berhasil terkirim.
 */
function gabungAntreanTindakLanjut(temuan: Finding[]): Finding[] {
  const ops = bacaAntrean().filter((o) => o.metode === "POST" && /^\/api\/temuan\/[^/]+\/tindak-lanjut/.test(o.path));
  if (ops.length === 0 || temuan.length === 0) return temuan;
  const olehId = useStore.getState().session?.id ?? "perangkat";
  const map = new Map(temuan.map((t) => [t.id, t]));
  for (const o of ops) {
    const id = decodeURIComponent((o.path.match(/^\/api\/temuan\/([^/]+)\/tindak-lanjut/) ?? ["", ""])[1]);
    const b = (o.body ?? {}) as { uraian?: string; foto?: { dataUrl?: string } };
    const t = map.get(id);
    if (!t) continue; // temuan antrean tidak ada di hasil server (mis. scope berubah) — lewati
    map.set(id, {
      ...t,
      status: "SUBMITTED",
      followUps: [
        ...t.followUps,
        {
          id: o.id,
          findingId: id,
          tanggal: o.dibuat,
          uraian: (b.uraian ?? "").slice(0, 2000),
          fotoUrl: b.foto?.dataUrl || undefined,
          olehId,
          status: "SUBMITTED" as const,
        },
      ],
    });
  }
  return [...map.values()];
}

function gabungTemuan(data: { temuan: Finding[] }): { temuan: Finding[] } {
  return { temuan: gabungAntreanTindakLanjut(data.temuan) };
}

export function useSession() {
  return useQuery({
    queryKey: qk.session,
    queryFn: async () => {
      try {
        const data = await api.get<{ authenticated: true; user: SessionUser }>("/api/auth/me", 6000);
        simpanSnapshot("session", data);
        return data;
      } catch (e) {
        if ((e as { status?: number }).status === 401) {
          hapusSnapshot("session"); // server menolak token lama — jangan autologin offline
          return { authenticated: false as const, user: null };
        }
        // Offline: token perangkat + sesi cache → tetap masuk tanpa internet
        const fb = sesiFallback();
        if (fb) return fb;
        return { authenticated: false as const, user: null };
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

const modeHp = () => useStore.getState().mode === "mobile";

/** Gabungan unduhan lengkap + snapshot terakhir (yang terakhir menang: masih berfoto). */
function cadanganGabung<T extends { id: string }>(semua: T[] | undefined, terakhir: T[] | undefined): T[] {
  return [...new Map([...(semua ?? []), ...(terakhir ?? [])].map((x) => [x.id, x])).values()];
}

/** HP: hanya perumahan dalam unit akun. Portal web sudah dibatasi server. */
function dalamUnit<T extends { barakId: string; auditeeId?: string }>(daftar: T[], master: MasterData | null): T[] {
  if (!modeHp()) return daftar;
  const izin = new Set(master?.baraks.map((b) => b.id));
  const saya = useStore.getState().session?.id;
  // temuan yang PIC-nya akun ini tetap tampil (sama seperti server)
  return daftar.filter((x) => izin.has(x.barakId) || (!!saya && x.auditeeId === saya));
}

export function useMaster(enabled = true) {
  const sesi = useStore((s) => s.session);
  return useQuery({
    select: (d: MasterData) => (modeHp() ? saringMaster(d, sesi) : d),
    queryKey: qk.master,
    queryFn: async () => {
      try {
        const data = await api.get<MasterData>(modeHp() ? "/api/master-data?semua=1" : "/api/master-data", 30_000); // data ribuan perumahan butuh waktu di sinyal lemah
        try {
          const pemilik = useStore.getState().session?.id ?? null;
          // POLICY CACHE PERANGKAT (agar semua akun tetap bisa offline):
          //  • Master TANPA scope (scopeKebunId null = admin/semua kebun) → simpan
          //    sebagai cache PUBLIK (userId null) — dipakai semua akun perangkat.
          //  • Master TER-SCOPE binding → hanya menimpa cache bila belum ada cache
          //    publik; cache publik (hasil Set IP / unduh master) dipertahankan.
          const lengkap = data.scopeKebunId === null;
          const sudah = bacaMasterCache();
          if (lengkap || !sudah || (sudah.userId ?? null) !== null) {
            simpanMasterCache(data, "(server bawaan)", lengkap ? null : pemilik);
          }
          simpanSnapshot("master", { userId: pemilik, data }); // snapshot versi penuh (termasuk users), dicatat pemiliknya
        } catch {
          /* kuota penuh — cache lama tetap dipakai */
        }
        void segarkanAkunOfflineDiam(); // perbarui akun login-offline (sandi/user baru), maks 1x per 6 jam
        return data;
      } catch (e) {
        // Jaringan putus / server tidak menjawab / server error → pakai snapshot atau cache master perangkat,
        // sehingga aplikasi tetap terbuka & bisa dipakai tanpa internet.
        // Cache/snapshot HANYA dipakai bila pemiliknya user yang sedang login —
        // data master milik user lain (binding kebun berbeda) tidak boleh tampil.
        if (bisaCadangan(e)) {
          const pemilik = useStore.getState().session?.id ?? null;
          const snap = bacaSnapshot<{ userId: string | null; data: MasterData }>("master");
          if (snap?.data?.estates && ((modeHp() && snap.data.scopeKebunId === null) || (snap.userId ?? null) === (pemilik ?? null))) return snap.data;
          const cache = bacaMasterCacheMilik(pemilik);
          if (cache) return cacheKeMasterData(cache);
        }
        throw e;
      }
    },
    enabled,
    staleTime: 10 * 60_000,
  });
}

// ---------- Gabungkan pemeriksaan yang masih MENGANTRE di perangkat ----------
// Simpan = offline-first (masuk rl_outbox, terkirim lewat "Sinkron Sekarang").
// Agar pemeriksaan buatan lokal langsung terlihat di Riwayat/Peta SEBELUM
// sinkron, hasil antrean disisipkan sebagai baris Inspection sintetis
// (sync "queued") di depan daftar dari server — dedupe berdasarkan ID.
const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

function inspeksiDariAntrean(): Inspection[] {
  return bacaAntrean()
    .filter((o) => o.metode === "POST" && /^\/api\/inspeksi\/?$/.test(o.path))
    .map((o) => {
      const b = (o.body ?? {}) as {
        id?: string; kode?: string; barakId?: string; picLabel?: string;
        results?: Inspection["results"];
      };
      const { master, session } = useStore.getState();
      const barak = master?.baraks.find((x) => x.id === b.barakId);
      const waktu = new Date(o.dibuat);
      return {
        id: b.id ?? o.id,
        kode: b.kode ?? `OFFLINE-${o.id.slice(0, 6).toUpperCase()}`,
        tanggal: waktu.toISOString().slice(0, 10),
        minggu: Math.ceil(waktu.getDate() / 7),
        periode: `${BULAN[waktu.getMonth()]} ${waktu.getFullYear()}`,
        afdelingId: barak?.afdelingId ?? "",
        barakId: b.barakId ?? "",
        auditorId: session?.id ?? "",
        auditorNama: session?.nama,
        auditorJabatan: session?.jabatan ?? undefined,
        picLabel: b.picLabel === "GM" ? ("GM" as const) : ("EM" as const),
        results: b.results ?? [],
        sync: "queued" as const,
      } satisfies Inspection;
    });
}

function gabungAntrean(daftar: Inspection[]): Inspection[] {
  const antre = inspeksiDariAntrean();
  if (!antre.length) return daftar;
  const idsAntre = new Set(antre.map((a) => a.id));
  return [...antre, ...daftar.filter((i) => !idsAntre.has(i.id))];
}

export function useInspeksi(enabled = true) {
  const master = useStore((s) => s.master);
  return useQuery({
    queryKey: qk.inspeksi,
    queryFn: async () => {
      try {
        const data = await api.get<{ inspeksi: Inspection[] }>("/api/inspeksi", 30_000);
        const gabung = { inspeksi: gabungAntrean(data.inspeksi) };
        simpanSnapshot("inspeksi", gabung);
        return gabung;
      } catch (e) {
        const snap = bacaSnapshot<{ inspeksi: Inspection[] }>("inspeksi");
        // Belum pernah ada snapshot pun, pemeriksaan di HP tetap harus tampil
        const semua = modeHp() ? bacaSnapshot<{ inspeksi: Inspection[] }>("inspeksi_semua") : null;
        if (bisaCadangan(e)) {
          const gabung = cadanganGabung(semua?.inspeksi, snap?.inspeksi).sort((a, b) => b.tanggal.localeCompare(a.tanggal));
          return { inspeksi: gabungAntrean(gabung) };
        }
        throw e;
      }
    },
    enabled,
    select: (d) => dalamUnit(gabungAntrean(d.inspeksi), master), // antrean digabung saat dibaca → status peta langsung berubah
  });
}

export function useTemuan(enabled = true) {
  const master = useStore((s) => s.master);
  return useQuery({
    queryKey: qk.temuan,
    queryFn: async () => {
      try {
        const data = await api.get<{ temuan: Finding[] }>("/api/temuan", 30_000);
        simpanSnapshot("temuan", data); // snapshot = data ASLI server (tanpa merge antrean)
        return gabungTemuan(data); // tampilan = server + bukti yang masih mengantre
      } catch (e) {
        const snap = bacaSnapshot<{ temuan: Finding[] }>("temuan");
        const semua = modeHp() ? bacaSnapshot<{ temuan: Finding[] }>("temuan_semua") : null;
        if (bisaCadangan(e) && (snap || semua)) return gabungTemuan({ temuan: cadanganGabung(semua?.temuan, snap?.temuan) });
        throw e;
      }
    },
    enabled,
    select: (d) => dalamUnit(d.temuan, master),
  });
}

export function useUsers(enabled = true) {
  return useQuery({
    queryKey: qk.users,
    queryFn: async () => {
      try {
        const data = await api.get<{
          users: (import("./types").AppUser & {
            kebunNama: string | null;
            afdelingNama: string | null;
            bindings: string[];
            bindingIds: { estateId: string | null; kebunId: string | null; afdelingId: string | null; barakId: string | null }[];
          })[]
        }>("/api/users");
        simpanSnapshot("users", data);
        return data;
      } catch (e) {
        const snap = bacaSnapshot<{ users: (import("./types").AppUser & { kebunNama: string | null; afdelingNama: string | null; bindings: string[]; bindingIds: { estateId: string | null; kebunId: string | null; afdelingId: string | null; barakId: string | null }[] })[] }>("users");
        if (bisaCadangan(e) && snap) return snap;
        throw e;
      }
    },
    enabled,
    select: (d) => d.users,
  });
}

export function useAktivitas(enabled = true) {
  return useQuery({
    queryKey: qk.aktivitas,
    queryFn: async () => {
      try {
        const data = await api.get<{ aktivitas: AksiLog[] }>("/api/aktivitas");
        simpanSnapshot("aktivitas", data);
        return data;
      } catch (e) {
        const snap = bacaSnapshot<{ aktivitas: AksiLog[] }>("aktivitas");
        if (bisaCadangan(e) && snap) return snap;
        throw e;
      }
    },
    enabled,
    select: (d) => d.aktivitas,
  });
}

/** Unduh transaksi unit akun yang sedang login ke HP (tanpa foto agar ringan) untuk dipakai offline. */
export async function unduhTransaksi() {
  const i = await api.get<{ inspeksi: Inspection[] }>("/api/inspeksi?semua=1&ringan=1", 60_000);
  simpanSnapshot("inspeksi_semua", i);
  const t = await api.get<{ temuan: Finding[] }>("/api/temuan?semua=1&ringan=1", 60_000);
  simpanSnapshot("temuan_semua", t);
  return { pemeriksaan: i.inspeksi.length, temuan: t.temuan.length };
}

export function useRefresh() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: qk.inspeksi });
    qc.invalidateQueries({ queryKey: qk.temuan });
    qc.invalidateQueries({ queryKey: qk.aktivitas });
    qc.invalidateQueries({ queryKey: qk.master });
  };
}
