import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
// Simulasi inspeksi LAMA: item merah TANPA temuan (format data produksi lama)
const barak = await db.barak.findUnique({ where: { id: "B-I1" }, include: { afdeling: true } });
if (!barak) throw new Error("barak tidak ada");
const budi = await db.user.findUnique({ where: { username: "budi" } });
if (!budi) throw new Error("budi tidak ada");
const insp = await db.inspeksi.create({
  data: {
    kode: "PRM-20261110-OLD01", tanggal: new Date("2026-11-10"), minggu: 2, periode: "November 2026",
    barakId: "B-I1", auditorId: budi.id, picLabel: "EM", status: "TERKIRIM",
    kesimpulan: "Inspeksi lama (simulasi data produksi)",
    hasil: {
      create: [
        { itemId: "A3", status: "M", catatan: "Kamar mandi 3 bocor di sudut plafon (data lama)" },
        { itemId: "B5", status: "M", catatan: "Saluran air tersumbat daun (data lama)" },
        { itemId: "A1", status: "H" },
      ],
    },
  },
});
console.log("Inspeksi lama dibuat:", insp.kode, insp.id, "— 2 item merah TANPA temuan");
await db.$disconnect();
