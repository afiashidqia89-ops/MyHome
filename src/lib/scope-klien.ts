// ============================================================
// RumahKita — Saringan TAMPILAN di HP sesuai unit terdaftar user
// HP menyimpan SEMUA data; yang tampil hanya milik unit akun.
// Aturannya cerminan muatScope() di server (lib/scope.ts).
// ============================================================
import type { MasterData, SessionUser } from "./types";

export function saringMaster(master: MasterData, user: SessionUser | null): MasterData {
  if (!user) return master;
  let unit = user.unit ?? [];
  if (unit.length === 0) {
    if (user.role === "ADMIN") return { ...master, scopeSemua: true, scopeKebunIds: [], scopeBarakIds: [] };
    // akun lama tanpa daftar binding → kolom kebun tunggal (sama dengan server)
    unit = user.kebunId ? [{ estateId: null, kebunId: user.kebunId, afdelingId: null, barakId: null }] : [];
  }

  // tiap baris binding dihitung pada unit PALING SPESIFIK
  const es = new Set<string>(), kb = new Set<string>(), af = new Set<string>(), br = new Set<string>();
  for (const u of unit) {
    if (u.barakId) br.add(u.barakId);
    else if (u.afdelingId) af.add(u.afdelingId);
    else if (u.kebunId) kb.add(u.kebunId);
    else if (u.estateId) es.add(u.estateId);
  }
  // ke bawah: estate → kebun → afdeling → perumahan
  master.kebuns.forEach((k) => { if (es.has(k.estateId)) kb.add(k.id); });
  master.afdelings.forEach((a) => { if (kb.has(a.kebunId)) af.add(a.id); });
  master.baraks.forEach((b) => { if (af.has(b.afdelingId)) br.add(b.id); });
  // ke atas: hanya agar pilihan induk tampil di form
  master.baraks.forEach((b) => { if (br.has(b.id)) af.add(b.afdelingId); });
  master.afdelings.forEach((a) => { if (af.has(a.id)) kb.add(a.kebunId); });
  master.kebuns.forEach((k) => { if (kb.has(k.id)) es.add(k.estateId); });

  return {
    ...master,
    scopeSemua: false,
    scopeKebunIds: [...kb],
    scopeBarakIds: [...br],
    estates: master.estates.filter((e) => es.has(e.id)),
    kebuns: master.kebuns.filter((k) => kb.has(k.id)),
    afdelings: master.afdelings.filter((a) => af.has(a.id)),
    baraks: master.baraks.filter((b) => br.has(b.id)),
  };
}
