// ============================================================
// RumahKita — Helper bersama Tindak Lanjut Otomatis (temuan MERAH)
//
// Dipakai dua tempat:
//   1. POST /api/inspeksi      — saat auditor menyimpan pemeriksaan
//   2. GET  /api/temuan        — BACKFILL: inspeksi LAMA (dibuat sebelum
//      fitur "item merah otomatis jadi temuan" ada) yang punya item
//      berstatus MERAH tetapi belum punya baris temuan — dibuatkan
//      temuannya otomatis agar bisa di-follow up auditee.
// ============================================================
import { db } from "@/lib/db";
import type { Scope } from "@/lib/scope";

export interface RefUnit {
  barakId: string;
  namaBarak: string;
  afdelingId: string;
  kebunId: string;
  estateId: string | null;
}

/** Muat perumahan + induknya (afdeling → kebun → estate) untuk rantai PIC. */
export async function muatRefUnit(barakId: string): Promise<RefUnit | null> {
  const b = await db.barak.findUnique({
    where: { id: barakId },
    include: { afdeling: { include: { kebun: true } } },
  });
  if (!b) return null;
  return { barakId: b.id, namaBarak: b.nama, afdelingId: b.afdelingId, kebunId: b.afdeling.kebunId, estateId: b.afdeling.kebun.estateId };
}

/**
 * Penugasan PIC auditee: unit terkait pada binding user (paling spesifik dulu)
 * afdeling -> perumahan -> kebun -> estate (akun ALL) -> kompat akun lama
 * (kolom kebunId; jabatan KTU diprioritaskan).
 */
export async function pilihPicAuditee(ref: RefUnit) {
  return (
    (await db.user.findFirst({ where: { role: "AUDITEE", status: "ACTIVE", afdelingId: ref.afdelingId } }))
    ?? (await db.user.findFirst({
        where: { role: "AUDITEE", status: "ACTIVE", bindings: { some: { afdelingId: ref.afdelingId } } },
      }))
    ?? (await db.user.findFirst({ where: { role: "AUDITEE", status: "ACTIVE", bindings: { some: { barakId: ref.barakId } } } }))
    ?? (await db.user.findFirst({
        where: { role: "AUDITEE", status: "ACTIVE", bindings: { some: { kebunId: ref.kebunId } } },
      }))
    ?? (await db.user.findFirst({
        where: { role: "AUDITEE", status: "ACTIVE", bindings: { some: { estateId: ref.estateId ?? "___tidak_ada___" } } },
      }))
    ?? (await db.user.findFirst({ where: { role: "AUDITEE", status: "ACTIVE", kebunId: ref.kebunId, jabatan: { contains: "KTU" } } }))
    ?? (await db.user.findFirst({ where: { role: "AUDITEE", status: "ACTIVE", kebunId: ref.kebunId } }))
  );
}

/** Nomor temuan berikutnya = angka TERBESAR yang ada + 1 (bukan count()). */
export async function nomorTemuanBerikutnya(): Promise<number> {
  const kodeAda = await db.temuan.findMany({ select: { kode: true }, where: { kode: { startsWith: "TND-" } } });
  return kodeAda.reduce((m, t) => {
    const n = parseInt(t.kode.slice(4), 10);
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
}

/** Kode temuan TND-001 dst. dari nomor. */
export function kodeTemuan(nomor: number): string {
  return `TND-${String(nomor).padStart(3, "0")}`;
}

// ---------- BACKFILL: temuan MERAH yang terlewat pada inspeksi lama ----------
// Berjalan maksimal sekali per 60 detik per instance server (throttle), idempoten:
// hanya membuat temuan untuk pasangan (inspeksi, item) yang BELUM punya temuan.
let BACKFILL_TERAKHIR = 0;

export async function isiTemuanMerahTerlewat(scope: Scope): Promise<number> {
  if (Date.now() - BACKFILL_TERAKHIR < 60_000) return 0;
  BACKFILL_TERAKHIR = Date.now();
  try {
    // 1) Inspeksi terkirim dalam scope yang punya hasil MERAH (dibatasi 150 terakhir)
    const whereIns = scope.semua ? {} : { barakId: { in: [...scope.barakIds] } };
    const insps = await db.inspeksi.findMany({
      where: { ...whereIns, status: "TERKIRIM", hasil: { some: { status: "M" } } },
      orderBy: { createdAt: "desc" },
      take: 150,
      select: { id: true, barakId: true },
    });
    if (!insps.length) return 0;
    const idIns = insps.map((i) => i.id);

    // 2) Semua hasil MERAH + semua temuan yang sudah ada (2 query, bukan per inspeksi)
    const merah = await db.hasilItem.findMany({
      where: { inspeksiId: { in: idIns }, status: "M" },
      select: { inspeksiId: true, itemId: true, catatan: true },
    });
    const temuanAda = await db.temuan.findMany({
      where: { inspeksiId: { in: idIns } },
      select: { inspeksiId: true, itemId: true },
    });

    // 3) Pasangan (inspeksi, item) MERAH yang belum punya temuan
    const adaSet = new Set(temuanAda.map((t) => `${t.inspeksiId}|${t.itemId}`));
    const inspMap = new Map(insps.map((i) => [i.id, i]));
    const kurang = merah.filter((m) => !adaSet.has(`${m.inspeksiId}|${m.itemId}`) && inspMap.has(m.inspeksiId));
    if (!kurang.length) return 0;

    // 4) Data pendukung: label item, PIC per perumahan, nomor kode
    const items = await db.checklistItem.findMany({ select: { id: true, label: true } });
    const labelItem = new Map(items.map((x) => [x.id, x.label]));
    const picCache = new Map<string, string | null>();
    let nomor = await nomorTemuanBerikutnya();

    const rows: { kode: string; inspeksiId: string; barakId: string; afdelingId: string; itemId: string; uraian: string; level: number; targetSelesai: Date; status: string; auditeeId: string | null }[] = [];
    for (const m of kurang) {
      const insp = inspMap.get(m.inspeksiId)!;
      if (!picCache.has(insp.barakId)) {
        const ref = await muatRefUnit(insp.barakId);
        const pic = ref ? await pilihPicAuditee(ref) : null;
        picCache.set(insp.barakId, pic?.id ?? null);
      }
      const label = labelItem.get(m.itemId) ?? m.itemId;
      const target = new Date();
      target.setDate(target.getDate() + 7); // level 2 → SLA maks 7 hari
      nomor++;
      rows.push({
        kode: kodeTemuan(nomor),
        inspeksiId: m.inspeksiId,
        barakId: insp.barakId,
        afdelingId: "",
        itemId: m.itemId,
        uraian: (m.catatan?.trim() || `${label}: kondisi MERAH (tidak layak) — perlu tindak lanjut perbaikan`).slice(0, 2000),
        level: 2,
        targetSelesai: target,
        status: "OPEN",
        auditeeId: picCache.get(insp.barakId) ?? null,
      });
    }
    if (!rows.length) return 0;

    // 5) afdelingId wajib terisi (kolom not-null) — ambil dari perumahan
    const barakIds = [...new Set(rows.map((r) => r.barakId))];
    const barakRows = await db.barak.findMany({ where: { id: { in: barakIds } }, select: { id: true, afdelingId: true } });
    const afdMap = new Map(barakRows.map((b) => [b.id, b.afdelingId]));
    for (const r of rows) r.afdelingId = afdMap.get(r.barakId) ?? "";

    try {
      await db.temuan.createMany({ data: rows });
    } catch {
      // Tabrakan kode (race antar instance) → nomor baru, coba sekali lagi
      const ulang = await isiUlangDenganKodeBaru(rows);
      return ulang;
    }
    // Log aktivitas sekali per batch agar admin tahu backfill berjalan
    await db.aksiLog.create({
      data: {
        userId: rows[0].auditeeId, // boleh null (FK opsional) bila belum ada PIC
        aktor: "Sistem",
        aksi: `Sinkronisasi otomatis: ${rows.length} temuan dibuat dari item MERAH pemeriksaan lama yang belum punya tugas follow up`,
      },
    }).catch(() => null);
    return rows.length;
  } catch (e) {
    console.error("isiTemuanMerahTerlewat gagal (dibiarkan berjalan lagi nanti):", e);
    return 0;
  }
}

/** Coba ulang simpan temuan backfill dengan kode baru (anti tabrakan unique). */
async function isiUlangDenganKodeBaru(rows: { inspeksiId: string; barakId: string; afdelingId: string; itemId: string; uraian: string; level: number; targetSelesai: Date; status: string; auditeeId: string | null }[]): Promise<number> {
  let nomor = await nomorTemuanBerikutnya();
  const data = rows.map((r) => ({ ...r, kode: kodeTemuan(++nomor) }));
  try {
    await db.temuan.createMany({ data });
    return data.length;
  } catch (e) {
    console.error("isiTemuanMerahTerlewat: ulang juga gagal:", e);
    return 0;
  }
}
