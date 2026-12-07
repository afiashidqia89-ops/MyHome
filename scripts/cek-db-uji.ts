import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const temuan = await db.temuan.findMany({ orderBy: { createdAt: "desc" }, take: 12, select: { kode: true, status: true, auditeeId: true, barakId: true, itemId: true, level: true, inspeksiId: true } });
console.log("=== TEMUAN ===");
for (const t of temuan) console.log(t.kode, t.status, "PIC:", t.auditeeId ?? "-", "barak:", t.barakId, "item:", t.itemId, "lvl:", t.level, "insp:", t.inspeksiId.slice(-6));
const insp = await db.inspeksi.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { kode: true, id: true, barakId: true } });
console.log("=== INSPEKSI TERAKHIR ===");
for (const i of insp) {
  const hasil = await db.hasilItem.findMany({ where: { inspeksiId: i.id }, select: { itemId: true, status: true } });
  const merah = hasil.filter((h) => h.status === "M");
  const temuanCount = await db.temuan.count({ where: { inspeksiId: i.id } });
  console.log(i.kode, "barak:", i.barakId, "merah:", merah.length, "temuan:", temuanCount);
}
const users = await db.user.findMany({ where: { role: { in: ["AUDITEE", "AUDITOR"] } }, select: { id: true, username: true, role: true, status: true, kebunId: true, afdelingId: true, bindings: true } });
console.log("=== USERS ===");
for (const u of users) console.log(u.username, u.role, u.status, "kebun:", u.kebunId ?? "-", "afd:", u.afdelingId ?? "-", "bindings:", JSON.stringify(u.bindings.map((b) => ({ e: b.estateId?.slice(-4), k: b.kebunId?.slice(-4), a: b.afdelingId?.slice(-4), b: b.barakId?.slice(-4) }))));
await db.$disconnect();
