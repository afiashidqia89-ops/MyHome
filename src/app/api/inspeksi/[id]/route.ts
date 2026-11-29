import { db } from "@/lib/db";
import { badRequest, forbidden, getSessionUser, unauthorized } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * DELETE /api/inspeksi/{id} — hapus pemeriksaan (khusus ADMIN).
 * Dipakai tombol "Hapus" (multi-centang) pada menu Rekap Report portal web.
 * Hapus berantai manual (transaksi): foto bukti → tindak lanjut → temuan
 * → hasil item → pemeriksaan, lalu catat audit trail.
 */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getSessionUser();
  if (!me) return unauthorized();
  if (me.role !== "ADMIN") {
    return forbidden("Hanya ADMIN yang dapat menghapus data pemeriksaan");
  }

  const { id } = await params;
  const insp = await db.inspeksi.findUnique({ where: { id } });
  // Sudah tidak ada (mis. terhapus lebih dulu) → anggap berhasil, bukan error
  if (!insp) return Response.json({ ok: true, sudahTerhapus: true });

  try {
    // Kumpulkan ID dulu, lalu hapus dengan daftar ID dalam SATU transaksi batch.
    // Dulu: transaksi interaktif + filter relasi bersarang di tiap deleteMany → pada Neon
    // dengan banyak foto sering melewati batas 5 detik Prisma (P2028) dan gagal 500.
    const temuanIds = (await db.temuan.findMany({ where: { inspeksiId: id }, select: { id: true } })).map((t) => t.id);
    const tindakIds = temuanIds.length
      ? (await db.tindakLanjut.findMany({ where: { temuanId: { in: temuanIds } }, select: { id: true } })).map((t) => t.id)
      : [];
    const hasilIds = (await db.hasilItem.findMany({ where: { inspeksiId: id }, select: { id: true } })).map((h) => h.id);

    await db.$transaction([
      db.foto.deleteMany({ where: { tindakId: { in: tindakIds } } }), // foto bukti perbaikan
      db.tindakLanjut.deleteMany({ where: { id: { in: tindakIds } } }),
      db.temuan.deleteMany({ where: { inspeksiId: id } }),
      db.foto.deleteMany({ where: { hasilId: { in: hasilIds } } }), // foto hasil pemeriksaan
      db.hasilItem.deleteMany({ where: { inspeksiId: id } }),
      db.inspeksi.delete({ where: { id } }),
      db.aksiLog.create({
        data: { userId: me.id, aktor: me.nama, aksi: `Hapus pemeriksaan ${insp.kode} beserta temuan & tindak lanjutnya` },
      }),
    ]);
  } catch (e) {
    console.error("DELETE /api/inspeksi gagal:", e);
    return Response.json({ error: `Server gagal menghapus ${insp.kode}: ${(e as Error).message?.slice(0, 200) ?? "kesalahan tak dikenal"}` }, { status: 500 });
  }

  return Response.json({ ok: true, kode: insp.kode });
}
