// ============================================================
// RumahKita — Pengisi Temuan dari Item MERAH Lama (backfill)
//
// Jalankan SEKALI di server bila sudah ada pemeriksaan lama yang
// itemnya MERAH tetapi belum menjadi temuan (sehingga auditee
// tidak bisa follow up). Idempoten: aman dijalankan berulang —
// pasangan (inspeksiId + itemId) yang sudah punya temuan dilewati.
//
// Cara jalankan (di folder proyek):
//   bun run scripts/buat-temuan-dari-merah.ts
// Mengikuti DATABASE_URL di .env (SQLite lokal / Neon produksi).
// ============================================================
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

const LEVEL_OTOMATIS = 2; // Swakelola Internal — SLA maks 7 hari
const SLA_HARI = 7;

async function pilihAuditee(barak: { id: string; afdelingId: string; afdeling: { kebunId: string; kebun: { estateId: string } } }): Promise<string | null> {
  const sama = { role: "AUDITEE", status: "ACTIVE" } as const;
  const u =
    (await db.user.findFirst({ where: { ...sama, afdelingId: barak.afdelingId } }))
    ?? (await db.user.findFirst({ where: { ...sama, bindings: { some: { afdelingId: barak.afdelingId } } } }))
    ?? (await db.user.findFirst({ where: { ...sama, bindings: { some: { barakId: barak.id } } } }))
    ?? (await db.user.findFirst({ where: { ...sama, bindings: { some: { kebunId: barak.afdeling.kebunId } } } }))
    ?? (await db.user.findFirst({ where: { ...sama, bindings: { some: { estateId: barak.afdeling.kebun.estateId } } } }))
    ?? (await db.user.findFirst({ where: { ...sama, kebunId: barak.afdeling.kebunId, jabatan: { contains: "KTU" } } }))
    ?? (await db.user.findFirst({ where: { ...sama, kebunId: barak.afdeling.kebunId } }));
  return u?.id ?? null;
}

const kodeAda = await db.temuan.findMany({ select: { kode: true }, where: { kode: { startsWith: "TND-" } } });
let nomor = kodeAda.reduce((m, t) => {
  const n = parseInt(t.kode.slice(4), 10);
  return Number.isFinite(n) && n > m ? n : m;
}, 0);

const temuanAda = new Set((await db.temuan.findMany({ select: { inspeksiId: true, itemId: true } })).map((t) => `${t.inspeksiId}:${t.itemId}`));
const items = new Map((await db.checklistItem.findMany({ select: { id: true, label: true } })).map((x) => [x.id, x.label]));
const merah = await db.hasilItem.findMany({
  where: { status: "M" },
  include: { inspeksi: { include: { barak: { include: { afdeling: { include: { kebun: true } } } } } } },
});

const now = new Date();
const target = new Date(now);
target.setDate(target.getDate() + SLA_HARI);

const rows: { kode: string; inspeksiId: string; barakId: string; afdelingId: string; itemId: string; uraian: string; level: number; targetSelesai: Date; status: string; auditeeId: string | null }[] = [];
const picCache = new Map<string, string | null>();

for (const h of merah) {
  const kunci = `${h.inspeksiId}:${h.itemId}`;
  if (temuanAda.has(kunci)) continue;
  temuanAda.add(kunci);
  if (!picCache.has(h.inspeksi.barakId)) picCache.set(h.inspeksi.barakId, await pilihAuditee(h.inspeksi.barak));
  const label = items.get(h.itemId) ?? h.itemId;
  nomor++;
  rows.push({
    kode: `TND-${String(nomor).padStart(3, "0")}`,
    inspeksiId: h.inspeksiId,
    barakId: h.inspeksi.barakId,
    afdelingId: h.inspeksi.barak.afdelingId,
    itemId: h.itemId,
    uraian: (h.catatan?.trim() || `${label}: kondisi MERAH (tidak layak) — perlu tindak lanjut perbaikan`).slice(0, 2000),
    level: LEVEL_OTOMATIS,
    targetSelesai: target,
    status: "OPEN",
    auditeeId: picCache.get(h.inspeksi.barakId) ?? null,
  });
}

if (rows.length) await db.temuan.createMany({ data: rows });
console.log(`Item MERAH: ${merah.length} — temuan baru dibuat: ${rows.length}`);
rows.forEach((r) => console.log(`  ${r.kode} • ${r.inspeksiId.slice(0, 10)}… • ${r.itemId} • PIC: ${r.auditeeId ?? "-"}`));
if (!rows.length) console.log("Semua item MERAH sudah punya temuan — tidak ada yang perlu dibuat.");
await db.$disconnect();
