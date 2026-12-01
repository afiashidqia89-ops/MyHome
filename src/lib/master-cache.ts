// ============================================================
// MyHome — Cache data master offline per perangkat (localStorage)
// Diunduh pra-login dari tombol gear (endpoint publik) atau otomatis
// saat master data berhasil diambil setelah login.
// ============================================================

import type { MasterData } from "./types";

const KEY = "rl_master_cache";

export interface MasterCache {
  diunduh: string; // ISO waktu unduh terakhir
  sumber: string; // alamat server sumber
  /** id user pemilik cache — cache hanya dipakai ulang oleh user yang sama
   *  agar data master yang terikat kebun user lain tidak terpakai lintas akun. */
  userId?: string | null;
  data: Omit<MasterData, "users"> & { users?: MasterData["users"] };
}

export function bacaMasterCache(): MasterCache | null {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MasterCache;
    return parsed && parsed.data && Array.isArray(parsed.data.baraks) ? parsed : null;
  } catch {
    return null;
  }
}

/** Cache HANYA untuk pemiliknya: null bila cache dibuat user lain / pra-login
 *  sedangkan sesi sudah ada (mencegah data kebun user lain tampil lintas akun). */
export function bacaMasterCacheMilik(userId: string | null | undefined): MasterCache | null {
  const cache = bacaMasterCache();
  if (!cache) return null;
  if ((cache.userId ?? null) !== (userId ?? null)) return null;
  return cache;
}

/** Simpan cache; kembalikan ukuran JSON dalam byte (0 = gagal, mis. kuota penuh). */
export function simpanMasterCache(
  data: MasterData | (Omit<MasterData, "users"> & { users?: MasterData["users"] }),
  sumber = "(server bawaan)",
  userId: string | null = null,
): number {
  const payload: MasterCache = { diunduh: new Date().toISOString(), sumber, userId, data };
  try {
    const json = JSON.stringify(payload);
    window.localStorage.setItem(KEY, json);
    return json.length;
  } catch {
    return 0;
  }
}

export function hapusMasterCache() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* abaikan */
  }
}

/** Cache pra-login tidak memuat daftar users (privasi) — lengkapi agar cocok tipe MasterData. */
export function cacheKeMasterData(c: MasterCache): MasterData {
  return { ...(c.data as MasterData), users: c.data.users ?? [] };
}
