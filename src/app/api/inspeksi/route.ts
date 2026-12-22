import { db } from "@/lib/db";
import { badRequest, forbidden, getSessionUser, unauthorized } from "@/lib/auth";
import { muatScope } from "@/lib/scope";
import { pilihPicAuditee, nomorTemuanBerikutnya, kodeTemuan } from "@/lib/temuan-auto";
import type { Prisma } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";

export const runtime = "nodejs";
export const maxDuration = 60; // simpan 20 item + foto butuh lebih dari batas bawaan

// KODE TRANSAKSI: PRM-<tanggal YYYYMMDD WIB>-<5 karakter acak> — mis. PRM-20261128-7K3QX.
// Memuat tanggal + kode unik sehingga dua perangkat yang menyimpan di hari/minggu yang
// sama tidak pernah memakai kode yang sama (dulu urut PRM-W#-## → bisa bentrok).
const POLA_KODE = /^PRM-\d{8}-[A-Z0-9]{5}$/;
const ABJAD_KODE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // tanpa 0/O/1/I agar mudah dibaca
function buatKodeTransaksi(waktu: Date) {
  const wib = new Date(waktu.getTime() + 7 * 3_600_000);
  const tgl = wib.toISOString().slice(0, 10).replace(/-/g, "");
  let acak = "";
  for (const b of randomBytes(5)) acak += ABJAD_KODE[b % ABJAD_KODE.length];
  return `PRM-${tgl}-${acak}`;
}

const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

const includeBarak = {
  barak: { include: { afdeling: true } },
  auditor: true,
  hasil: { include: { fotos: true }, orderBy: { itemId: "asc" as const } },
};

type Row = Prisma.InspeksiGetPayload<{ include: typeof includeBarak }>;

function serialize(i: Row) {
  return {
    id: i.id,
    kode: i.kode,
    tanggal: i.tanggal.toISOString().slice(0, 10),
    minggu: i.minggu,
    periode: i.periode,
    afdelingId: i.barak.afdelingId,
    barakId: i.barakId,
    auditorId: i.auditorId,
    auditorNama: i.auditor.nama,
    auditorJabatan: i.auditor.jabatan ?? undefined,
    picLabel: i.picLabel,
    kesimpulan: i.kesimpulan ?? undefined,
    sync: (i.status === "DRAFT" ? "draft" : "synced") as "draft" | "synced",
    statusDb: i.status,
    createdAt: i.createdAt.toISOString(),
    results: i.hasil.map((h) => ({
      itemId: h.itemId,
      status: (h.status as "H" | "M" | null) ?? null,
      catatan: h.catatan ?? undefined,
      fotos: h.fotos.map((f) => ({
        id: f.id, dataUrl: f.dataUrl, lat: f.lat, lng: f.lng,
        timestamp: f.createdAt.toISOString(), label: f.label,
      })),
    })),
  };
}

/** GET: daftar pemeriksaan (ter-scope binding pengguna). */
export async function GET(req: Request) {
  const me = await getSessionUser();
  if (!me) return unauthorized();

  const url = new URL(req.url);
  const kebunId = url.searchParams.get("kebunId");
  // ?semua=1 = unduhan offline HP: batas baris lebih besar, TETAP dibatasi unit akun
  const semua = url.searchParams.get("semua") === "1";
  const ringan = url.searchParams.get("ringan") === "1"; // tanpa isi foto
  const scope = await muatScope(me);
  const dalamUnit: Prisma.InspeksiWhereInput = { barak: { id: { in: [...scope.barakIds] } } };
  const where: Prisma.InspeksiWhereInput = scope.semua
    ? kebunId ? { barak: { afdeling: { kebunId } } } : {}
    : me.role === "AUDITEE"
      // AUDITEE juga menerima pemeriksaan yang temuannya ditugaskan kepadanya
      ? { OR: [dalamUnit, { temuan: { some: { auditeeId: me.id } } }] }
      : dalamUnit;

  const rows = await db.inspeksi.findMany({
    where,
    include: ringan ? { ...includeBarak, hasil: { ...includeBarak.hasil, include: { fotos: { take: 0 } } } } : includeBarak,
    orderBy: [{ tanggal: "desc" }, { kode: "desc" }],
    take: semua ? 500 : 120,
  });
  return Response.json({ inspeksi: rows.map(serialize) });
}

/** POST: simpan pemeriksaan (auditor) — atomik via transaksi. */
export async function POST(req: Request) {
  const me = await getSessionUser();
  if (!me) return unauthorized();
  if (me.role !== "AUDITOR") return forbidden("Hanya auditor yang dapat menyimpan pemeriksaan");

  let body: {
    id?: string; // ID buatan perangkat saat offline → agar kirim-ulang antrean tidak menduplikasi
    barakId?: string;
    picLabel?: string;
    kesimpulan?: string;
    kode?: string; // kode transaksi buatan perangkat (offline) — dipakai bila formatnya sah & belum terpakai
    lat?: number;
    lng?: number;
    results?: { itemId: string; status: "H" | "M" | null; catatan?: string; fotos?: { dataUrl: string; lat: number; lng: number; label: string }[] }[];
    temuan?: { itemId: string; uraian: string; level: number; mitigasiDarurat?: string; noWO?: string }[];
  };
  try {
    body = await req.json();
  } catch {
    return badRequest("Format permintaan tidak valid");
  }

  // --- IDEMPOTEN (sinkron offline): bila pemeriksaan dengan ID client
  // sudah pernah diterima, jangan buat lagi — balas data yang sudah ada.
  if (body.id) {
    const ada = await db.inspeksi.findUnique({
      where: { id: body.id },
      include: includeBarak,
    });
    if (ada) return Response.json({ inspeksi: serialize(ada), temuanDibuat: 0, sudahTersinkron: true });
  }

  const barakId = body.barakId;
  const picLabel = body.picLabel === "GM" ? "GM" : "EM";
  if (!barakId) return badRequest("Perumahan wajib dipilih");
  const barak = await db.barak.findUnique({ where: { id: barakId }, include: { afdeling: { include: { kebun: true } } } });
  if (!barak) return badRequest("Perumahan tidak ditemukan");
  // Binding pengguna: auditor hanya bisa memeriksa perumahan yang terikat dengannya
  const scope = await muatScope(me);
  if (!scope.semua && !scope.barakIds.has(barakId)) {
    return forbidden("Perumahan berada di luar unit tempat Anda terdaftar");
  }

  const results = Array.isArray(body.results) ? body.results : [];
  if (results.length === 0) return badRequest("Belum ada penilaian item yang disimpan");

  const now = new Date();
  const periode = `${BULAN[now.getMonth()]} ${now.getFullYear()}`;
  const minggu = Math.ceil(now.getDate() / 7);

  // Kode transaksi: pakai kode dari perangkat (agar sama dengan yang tampil di HP) bila sah;
  // bila bentrok / tidak sah buat baru sampai unik.
  let kode = body.kode && POLA_KODE.test(body.kode) ? body.kode : buatKodeTransaksi(now);
  for (let i = 0; i < 50 && (await db.inspeksi.findUnique({ where: { kode } })); i++) {
    kode = buatKodeTransaksi(now);
  }

  const temuanList = Array.isArray(body.temuan) ? body.temuan : [];
  const jumlahMerah = results.filter((r) => r.status === "M").length;

  // Penugasan PIC auditee: rantai unit terkait (paling spesifik dulu) —
  // logika bersama dipakai juga oleh backfill temuan (lihat src/lib/temuan-auto.ts)
  const auditee = await pilihPicAuditee({
    barakId: barak.id,
    namaBarak: barak.nama,
    afdelingId: barak.afdelingId,
    kebunId: barak.afdeling.kebunId,
    estateId: barak.afdeling.kebun.estateId,
  });

  // Nomor temuan berikutnya = angka TERBESAR yang ada + 1 (bukan count()): setelah
  // ada temuan yang dihapus, count()+1 menabrak kode lama (unique) → 500.
  let nomorTemuan = await nomorTemuanBerikutnya();
  const items = await db.checklistItem.findMany({ select: { id: true, label: true } });
  const itemSah = new Set(items.map((x) => x.id));
  const labelItem = new Map(items.map((x) => [x.id, x.label]));

  let created: Row;
  let temuanDibuat = 0;
  try {
    created = await db.$transaction(async (tx) => {
      const insp = await tx.inspeksi.create({
        data: {
          ...(body.id && body.id.length <= 36 ? { id: body.id } : {}), // ID client (offline) bila ada
          kode, tanggal: now, minggu, periode,
          barakId, auditorId: me.id, picLabel,
          kesimpulan: body.kesimpulan?.trim() || null,
          status: "TERKIRIM",
          // Koordinat hasil TAGGING auditor di lokasi (1x per pemeriksaan),
          // bukan koordinat foto — fallback ke titik perumahan bila ada (bisa kosong/NULL).
          lat: Number.isFinite(body.lat) ? (body.lat as number) : barak.lat,
          lng: Number.isFinite(body.lng) ? (body.lng as number) : barak.lng,
        },
      });

      // Penulisan MASSAL (createMany) — dulu 27x findUnique + create satu per satu
      // di dalam transaksi sehingga melewati batas 5 detik Prisma (P2028) → 500.
      const hasilRows: { id: string; inspeksiId: string; itemId: string; status: string | null; catatan: string | null }[] = [];
      const fotoRows: { id: string; hasilId: string; dataUrl: string; lat: number; lng: number; label: string }[] = [];
      const itemDipakai = new Set<string>();
      for (const r of results) {
        if (!r.itemId || !itemSah.has(r.itemId) || itemDipakai.has(r.itemId)) continue;
        itemDipakai.add(r.itemId);
        const hid = randomUUID();
        hasilRows.push({
          id: hid, inspeksiId: insp.id, itemId: r.itemId,
          status: r.status === "H" || r.status === "M" ? r.status : null,
          catatan: r.catatan?.trim() || null,
        });
        (r.fotos ?? []).forEach((f, idx) => {
          if (!f.dataUrl || f.dataUrl.length > 3_000_000) return;
          const cid = (f as { id?: string }).id;
          fotoRows.push({
            // ID foto deterministik → unggah ulang foto (sinkron terputus) tidak menggandakan
            id: cid ? `${insp.id}:${r.itemId}:${cid}`.slice(0, 190) : randomUUID(),
            hasilId: hid, dataUrl: f.dataUrl,
            lat: Number.isFinite(f.lat) ? f.lat : barak.lat ?? 0,
            lng: Number.isFinite(f.lng) ? f.lng : barak.lng ?? 0,
            label: (f.label ?? `Foto audit ${idx + 1}`).slice(0, 120),
          });
        });
      }
      if (hasilRows.length) await tx.hasilItem.createMany({ data: hasilRows });
      if (fotoRows.length) await tx.foto.createMany({ data: fotoRows });

      const temuanRows: Prisma.TemuanCreateManyInput[] = [];
      for (const t of temuanList) {
        if (!t.itemId || !t.uraian?.trim()) continue;
        const level = [1, 2, 3, 4].includes(t.level) ? t.level : 1;
        const target = new Date(now);
        target.setDate(target.getDate() + (level <= 2 ? 7 : 14));
        nomorTemuan++;
        temuanRows.push({
          kode: kodeTemuan(nomorTemuan),
          inspeksiId: insp.id, barakId, afdelingId: barak.afdelingId, itemId: t.itemId,
          uraian: t.uraian.trim().slice(0, 2000), level,
          mitigasiDarurat: level >= 3 ? t.mitigasiDarurat?.trim() || null : null,
          noWO: t.noWO?.trim() || null,
          targetSelesai: target, status: "OPEN",
          auditeeId: auditee?.id ?? null,
        });
      }
      // ITEM MERAH OTOMATIS JADI TEMUAN — inti alur follow up auditee:
      // pemeriksaan berstatus MERAH WAJIB menghasilkan tugas tindak lanjut,
      // walau auditor tidak mencatat temuan eksplisit di form item (dulu
      // bocor: item merah tanpa temuan tidak pernah bisa di-follow up
      // auditee). Uraian diambil dari catatan auditor; bila kosong dari
      // label item. Level 2 (Swakelola Internal — SLA 7 hari) & PIC otomatis
      // dari unit terkait. Temuan eksplisit auditor tetap diutamakan.
      const temuanDipakai = new Set(temuanRows.map((t) => t.itemId));
      for (const r of results) {
        if (r.status !== "M" || !r.itemId || !itemSah.has(r.itemId) || temuanDipakai.has(r.itemId)) continue;
        temuanDipakai.add(r.itemId);
        const label = labelItem.get(r.itemId) ?? r.itemId;
        const target = new Date(now);
        target.setDate(target.getDate() + 7); // Level 2 → SLA maks 7 hari
        nomorTemuan++;
        temuanRows.push({
          kode: kodeTemuan(nomorTemuan),
          inspeksiId: insp.id, barakId, afdelingId: barak.afdelingId, itemId: r.itemId,
          uraian: (r.catatan?.trim() || `${label}: kondisi MERAH (tidak layak) — perlu tindak lanjut perbaikan`).slice(0, 2000),
          level: 2,
          mitigasiDarurat: null,
          noWO: null,
          targetSelesai: target, status: "OPEN",
          auditeeId: auditee?.id ?? null,
        });
      }
      if (temuanRows.length) await tx.temuan.createMany({ data: temuanRows });
      temuanDibuat = temuanRows.length;

      await tx.aksiLog.create({
        data: {
          userId: me.id, aktor: me.nama,
          aksi: `Pemeriksaan ${kode} di ${barak.nama} (Minggu ${minggu}) — ${jumlahMerah} item MERAH${temuanRows.length ? `, ${temuanRows.length} temuan dibuat` : ""}`,
        },
      });
      return tx.inspeksi.findUniqueOrThrow({ where: { id: insp.id }, include: includeBarak });
    }, { maxWait: 15_000, timeout: 55_000 });
  } catch (e) {
    // Balas JSON berisi sebab asli agar terbaca di laporan sinkron aplikasi
    // (sebelumnya 500 kosong tanpa petunjuk).
    // Kiriman ganda bersamaan: permintaan lain sudah menyimpan ID ini lebih dulu → anggap berhasil.
    if ((e as { code?: string }).code === "P2002" && body.id) {
      const ada = await db.inspeksi.findUnique({ where: { id: body.id }, include: includeBarak });
      if (ada) return Response.json({ inspeksi: serialize(ada), temuanDibuat: 0, sudahTersinkron: true });
    }
    console.error("POST /api/inspeksi gagal:", e);
    return Response.json({ error: `Server gagal menyimpan pemeriksaan: ${(e as Error).message?.slice(0, 200) ?? "kesalahan tak dikenal"}` }, { status: 500 });
  }

  return Response.json({ inspeksi: serialize(created), temuanDibuat }, { status: 201 });
}
