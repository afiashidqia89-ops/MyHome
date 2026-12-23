"use client";
// Draf isian di perangkat (IndexedDB, muat untuk foto) — tidak hilang saat
// tombol kembali tertekan atau aplikasi tertutup. Dihapus setelah berhasil disimpan.
import { useCallback, useSyncExternalStore } from "react";

const isi = new Map<string, unknown>();
const pendengar = new Set<() => void>();
const kabari = () => pendengar.forEach((f) => f());

function toko(mode: IDBTransactionMode, aksi: (s: IDBObjectStore) => void) {
  if (typeof indexedDB === "undefined") return;
  try {
    const r = indexedDB.open("rl_draf", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("d");
    r.onsuccess = () => {
      const t = r.result.transaction("d", mode);
      aksi(t.objectStore("d"));
      t.oncomplete = () => r.result.close();
    };
  } catch {
    /* penyimpanan tidak tersedia — draf tetap ada selama aplikasi terbuka */
  }
}

// Muat semua draf saat aplikasi dibuka
toko("readonly", (s) => {
  s.openCursor().onsuccess = (e) => {
    const c = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
    if (!c) return kabari();
    if (!isi.has(String(c.key))) isi.set(String(c.key), c.value);
    c.continue();
  };
});

export function ambilDraf<T>(kunci: string) {
  return isi.get(kunci) as T | undefined;
}

export function simpanDraf(kunci: string, nilai: unknown) {
  isi.set(kunci, nilai);
  toko("readwrite", (s) => s.put(nilai, kunci));
  kabari();
}

/** Hapus draf yang kuncinya diawali `awalan`. */
export function hapusDraf(awalan: string) {
  for (const k of [...isi.keys()]) {
    if (!k.startsWith(awalan)) continue;
    isi.delete(k);
    toko("readwrite", (s) => s.delete(k));
  }
  kabari();
}

const langganan = (f: () => void) => {
  pendengar.add(f);
  return () => void pendengar.delete(f);
};

/** Pengganti useState untuk isian form yang harus bertahan sebagai draf. */
export function useDraf<T extends object>(kunci: string, awal: T) {
  const tersimpan = useSyncExternalStore(langganan, () => ambilDraf<T>(kunci), () => undefined);
  const nilai = tersimpan ?? awal;
  const ubah = useCallback(
    (bagian: Partial<T>) => simpanDraf(kunci, { ...(ambilDraf<T>(kunci) ?? awal), ...bagian }),
    [kunci, awal],
  );
  return [nilai, ubah] as const;
}
