import { db } from "@/lib/db";
import { getSessionUser, unauthorized } from "@/lib/auth";
import { muatScope } from "@/lib/scope";
import { isiTemuanMerahTerlewat } from "@/lib/temuan-auto";
import type { Prisma } from "@prisma/client";

export const runtime = "nodejs";

const include = {
  tindakLanjut: { include: { fotos: true, oleh: true }, orderBy: { createdAt: "asc" as const } },
};

type Row = Prisma.TemuanGetPayload<{ include: typeof include }>;

function serialize(f: Row) {
  return {
    id: f.id,
    kode: f.kode,
    inspectionId: f.inspeksiId,
    barakId: f.barakId,
    afdelingId: f.afdelingId,
    itemId: f.itemId,
    uraian: f.uraian,
    level: f.level as 1 | 2 | 3 | 4,
    mitigasiDarurat: f.mitigasiDarurat ?? undefined,
    noWO: f.noWO ?? undefined,
    targetSelesai: f.targetSelesai.toISOString().slice(0, 10),
    status: f.status as "OPEN" | "IN_PROGRESS" | "SUBMITTED" | "VERIFIED" | "CLOSED",
    auditeeId: f.auditeeId ?? undefined,
    createdAt: f.createdAt.toISOString(),
    followUps: f.tindakLanjut.map((t) => ({
      id: t.id,
      findingId: f.id,
      tanggal: t.createdAt.toISOString().slice(0, 10),
      uraian: t.uraian,
      fotoUrl: t.fotos[0]?.dataUrl,
      olehId: t.olehId,
      status: t.status as "SUBMITTED" | "VERIFIED",
    })),
  };
}

/** GET: daftar temuan ter-scope peran & binding pengguna. */
export async function GET(req: Request) {
  const me = await getSessionUser();
  if (!me) return unauthorized();

  const url = new URL(req.url);
  const kebunId = url.searchParams.get("kebunId");
  const status = url.searchParams.get("status");

  const scope = await muatScope(me);
  // BACKFILL: inspeksi LAMA yang item MERAH-nya belum punya temuan → buatkan
  // temuannya otomatis (idempoten, throttle 60 detik). Tanpa ini, temuan dari
  // pemeriksaan yang dibuat SEBELUM fitur "item merah otomatis jadi temuan"
  // tidak pernah muncul di daftar follow up auditee.
  await isiTemuanMerahTerlewat(scope);
  // ?semua=1 = unduhan offline HP: seluruh temuan (disaring saat ditampilkan)
  const semua = url.searchParams.get("semua") === "1";
  const ringan = url.searchParams.get("ringan") === "1";
  const where: Prisma.TemuanWhereInput = {};
  if (semua) {
    // tanpa batasan unit
  } else if (me.role === "AUDITEE") {
    // AUDITEE: temuan yang ditugaskan kepadanya ATAU temuan pada unit tempat
    // dia terdaftar (binding estate/kebun/afdeling/perumahan) — "auditee terkait"
    // selalu bisa melihat & menindaklanjuti temuan di unitnya, walau PIC belum
    // ditugaskan saat pemeriksaan.
    where.OR = [{ auditeeId: me.id }];
    if (scope.barakIds.size) where.OR.push({ barak: { id: { in: [...scope.barakIds] } } });
  } else if (!scope.semua) {
    // AUDITOR & ADMIN dengan binding: hanya temuan pada perumahan terikat
    where.barak = { id: { in: [...scope.barakIds] } };
    if (kebunId) where.barak = { id: { in: [...scope.barakIds] }, afdeling: { kebunId } };
  } else if (kebunId) {
    where.barak = { afdeling: { kebunId } };
  }
  if (status) where.status = status;

  const rows = await db.temuan.findMany({
    where,
    include: ringan ? { tindakLanjut: { ...include.tindakLanjut, include: { fotos: { take: 0 }, oleh: true } } } : include,
    orderBy: { createdAt: "desc" },
    take: semua ? 1000 : 200,
  });
  return Response.json({
    temuan: rows.map((f) => ({
      ...serialize(f),
      // Server yang memutuskan apakah user ini boleh mengirim tindak lanjut
      // (auditee PIC atau auditee yang terikat pada unit temuan).
      bisaFollowUp: me.role === "AUDITEE" && (f.auditeeId === me.id || scope.barakIds.has(f.barakId)),
    })),
  });
}
