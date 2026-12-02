import { db } from "@/lib/db";
import { badRequest, forbidden, getSessionUser, unauthorized } from "@/lib/auth";
import { muatScope } from "@/lib/scope";

export const runtime = "nodejs";

/** PATCH: perbarui status temuan (auditee menandai sedang dikerjakan). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getSessionUser();
  if (!me) return unauthorized();

  const { id } = await params;
  let body: { status?: string };
  try {
    body = await req.json();
  } catch {
    return badRequest("Format permintaan tidak valid");
  }

  const temuan = await db.temuan.findUnique({ where: { id } });
  if (!temuan) return badRequest("Temuan tidak ditemukan");

  if (body.status === "IN_PROGRESS") {
    if (me.role !== "AUDITEE") {
      return forbidden("Hanya auditee yang dapat menandai progres");
    }
    // Auditee terkait = PIC temuan ATAU auditee yang terikat pada unit temuan
    // (binding estate/kebun/afdeling/perumahan).
    const scope = await muatScope(me);
    if (temuan.auditeeId !== me.id && !scope.barakIds.has(temuan.barakId)) {
      return forbidden("Temuan berada di luar unit tempat Anda terdaftar");
    }
    if (temuan.status !== "OPEN") return badRequest("Temuan sudah dalam proses/ditutup");
    // Bila PIC belum ditugaskan, auditee yang menindaklanjuti menjadi PIC.
    const updated = await db.temuan.update({
      where: { id },
      data: { status: "IN_PROGRESS", ...(temuan.auditeeId ? {} : { auditeeId: me.id }) },
    });
    await db.aksiLog.create({
      data: { userId: me.id, aktor: me.nama, aksi: `Menandai temuan ${temuan.kode} sedang dikerjakan` },
    });
    return Response.json({ temuan: { id: updated.id, status: updated.status } });
  }

  return badRequest("Aksi status tidak dikenal");
}
