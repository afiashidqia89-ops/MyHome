import { db } from "@/lib/db";
import { badRequest, forbidden, getSessionUser, hashPassword, normalisasiUsername, unauthorized } from "@/lib/auth";
import { bacaUser } from "@/lib/impor-user";
import * as XLSX from "xlsx";

export const runtime = "nodejs";
export const maxDuration = 60; // hash kata sandi ratusan user

/** POST multipart field "file": daftarkan banyak user sekaligus (semua atau tidak sama sekali). */
export async function POST(req: Request) {
  const me = await getSessionUser();
  if (!me) return unauthorized();
  if (me.role !== "ADMIN") return forbidden("Unggah user hanya untuk ADMIN");

  let file: unknown;
  try {
    file = (await req.formData()).get("file");
  } catch {
    return badRequest("Kirim file XLSX pada field 'file'");
  }
  if (!(file instanceof File) || !/\.xlsx?$/i.test(file.name)) return badRequest("Lampirkan file .xlsx");
  if (file.size > 4 * 1024 * 1024) return badRequest("File terlalu besar (maks. 4 MB)");

  let rows: Record<string, unknown>[];
  let lokasi: unknown[][] = [];
  try {
    const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: "buffer" });
    const sheet = wb.Sheets["Users"];
    if (!sheet) return badRequest("Sheet \"Users\" tidak ada — gunakan template dari tombol Unduh Template");
    rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "", raw: false });
    const unit = wb.Sheets["Lokasi"];
    if (unit) lokasi = XLSX.utils.sheet_to_json<unknown[]>(unit, { header: 1, defval: "" });
  } catch {
    return badRequest("File tidak dapat dibaca");
  }

  const [estates, kebuns, afdelings, baraks, lama] = await Promise.all([
    db.estate.findMany(),
    db.kebun.findMany(),
    db.afdeling.findMany(),
    db.barak.findMany(),
    db.user.findMany({ select: { nama: true, username: true } }),
  ]);
  const { users, galat } = bacaUser(rows, { estates, kebuns, afdelings, baraks }, lama.map((u) => u.nama), lokasi);
  if (galat.length) {
    const sisa = galat.length > 8 ? ` (+${galat.length - 8} kesalahan lain)` : "";
    return badRequest(`Tidak ada user disimpan. ${galat.slice(0, 8).join(" | ")}${sisa}`);
  }

  const dipakai = new Set(lama.map((u) => u.username));
  const siap = await Promise.all(
    users.map(async (u) => {
      const dasar = normalisasiUsername(u.nama) || "user";
      let username = dasar;
      for (let n = 2; dipakai.has(username); n++) username = `${dasar}${n}`;
      dipakai.add(username); // sebelum await pertama → tidak bentrok antar baris
      return { ...u, username, passwordHash: await hashPassword(u.sandi) };
    }),
  );

  // Satu transaksi: gagal di tengah → semuanya batal
  await db.$transaction(
    siap.map((u) =>
      db.user.create({
        data: {
          nama: u.nama,
          username: u.username,
          jabatan: u.jabatan,
          role: u.role,
          passwordHash: u.passwordHash,
          status: "ACTIVE",
          menuAkses: u.menu.length ? u.menu.join(",") : null,
          kebunId: u.bindings.find((b) => b.kebunId)?.kebunId ?? null,
          afdelingId: u.bindings.find((b) => b.afdelingId)?.afdelingId ?? null,
          bindings: { create: u.bindings },
        },
      }),
    ),
  );
  await db.aksiLog.create({
    data: { userId: me.id, aktor: me.nama, aksi: `Unggah massal ${siap.length} user baru: ${siap.map((u) => u.username).join(", ")}`.slice(0, 500) },
  });

  return Response.json({ dibuat: siap.map((u) => ({ nama: u.nama, username: u.username })) }, { status: 201 });
}
