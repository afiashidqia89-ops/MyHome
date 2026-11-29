import { db } from "@/lib/db";
import { serializeUser } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Daftar akun AKTIF untuk LOGIN OFFLINE antar-pengguna di satu HP.
 * Diunduh bersama Data Master (ikon gerigi layar login) — setelah itu SIAPA PUN yang
 * akunnya terdaftar bisa login walau HP tanpa internet.
 *
 * Isi per akun: username, nama, hash bcrypt sandi (BUKAN sandi asli) dan profil sesi.
 * Verifikasi sandi dilakukan di HP (bcrypt) — hash tidak pernah menjadi sandi.
 *
 * KEAMANAN (atur di Vercel → Environment Variables):
 *  • KODE_PERANGKAT=<kode rahasia>  → unduhan wajib mengirim kode itu (diisi di layar
 *    Pengaturan HP). SANGAT DISARANKAN agar daftar hash tidak terbuka untuk umum.
 *  • AKUN_OFFLINE=off               → matikan fitur ini sepenuhnya.
 */
export async function GET(req: Request) {
  if (process.env.AKUN_OFFLINE === "off") {
    return Response.json({ error: "Login offline antar-pengguna dinonaktifkan oleh server" }, { status: 403 });
  }
  const kodeWajib = process.env.KODE_PERANGKAT;
  if (kodeWajib && req.headers.get("x-kode-perangkat") !== kodeWajib) {
    return Response.json({ error: "Kode perangkat salah atau belum diisi (Pengaturan → Kode perangkat)" }, { status: 403 });
  }

  const users = await db.user.findMany({
    where: { status: "ACTIVE" },
    include: {
      kebun: { include: { estate: true } },
      afdeling: true,
      bindings: { include: { estate: true, kebun: true, afdeling: true, barak: true } },
    },
  });

  return Response.json(
    {
      dibuat: new Date().toISOString(),
      akun: users.map((u) => ({
        username: u.username,
        nama: u.nama,
        hash: u.passwordHash,
        user: serializeUser(u as never),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
