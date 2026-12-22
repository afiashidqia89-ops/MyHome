"use client";
// ============================================================
// RumahKita — Login OFFLINE → sesi ONLINE otomatis
// Sandi yang dipakai login offline disimpan SEMENTARA, terenkripsi AES
// (kunci non-extractable di IndexedDB). Saat ada sinyal, dipakai sekali
// untuk login ke server lalu langsung dihapus. Keluar = dihapus.
// ============================================================
import { apiUrl, serverTerpasang, setToken } from "./server";
import { ingatSesiOnline } from "./offline";

const KUNCI = "sandi";

function buka(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open("rl_sesi", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("s");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function toko<T>(mode: IDBTransactionMode, aksi: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await buka();
  try {
    return await new Promise<T>((res, rej) => {
      const t = db.transaction("s", mode);
      const r = aksi(t.objectStore("s"));
      t.oncomplete = () => res(r.result);
      t.onerror = () => rej(t.error);
    });
  } finally {
    db.close();
  }
}

type Tertunda = { username: string; kunci: CryptoKey; iv: Uint8Array<ArrayBuffer>; isi: ArrayBuffer };

export async function simpanSandiTertunda(username: string, sandi: string) {
  try {
    const kunci = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const isi = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, kunci, new TextEncoder().encode(sandi));
    await toko("readwrite", (s) => s.put({ username, kunci, iv, isi } satisfies Tertunda, KUNCI));
  } catch {
    /* tidak didukung — pengguna login ulang manual saat online */
  }
}

export async function hapusSandiTertunda() {
  try {
    await toko("readwrite", (s) => s.delete(KUNCI));
  } catch {
    /* abaikan */
  }
}

let berjalan: Promise<boolean> | null = null;
let jedaSampai = 0;

/** true = baru saja berhasil login ke server memakai sandi yang tertunda. */
export function pulihkanSesiOnline(): Promise<boolean> {
  berjalan ??= jalankan().finally(() => { berjalan = null; });
  return berjalan;
}

async function jalankan(): Promise<boolean> {
  if (Date.now() < jedaSampai || !navigator.onLine || !serverTerpasang()) return false;
  const kontrol = new AbortController();
  const timer = setTimeout(() => kontrol.abort(), 10_000);
  try {
    const t = await toko<Tertunda | undefined>("readonly", (s) => s.get(KUNCI));
    if (!t) return false;
    const sandi = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: t.iv }, t.kunci, t.isi));
    const res = await fetch(apiUrl("/api/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: t.username, password: sandi }),
      signal: kontrol.signal,
    });
    if (res.status === 401 || res.status === 403) await hapusSandiTertunda(); // sandi/akun sudah berubah
    if (!res.ok) { jedaSampai = Date.now() + 30_000; return false; }
    const body = (await res.json()) as { user: import("./types").SessionUser; token: string };
    setToken(body.token);
    ingatSesiOnline(body.user, body.token);
    await hapusSandiTertunda();
    return true;
  } catch {
    jedaSampai = Date.now() + 30_000; // sinyal belum benar-benar ada
    return false;
  } finally {
    clearTimeout(timer);
  }
}
