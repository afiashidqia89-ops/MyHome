// ============================================================
// Rumah Kita — Pembaruan item checklist: 27 item lama → 20 item (Excel Kartu Kamishibai)
//
// Aplikasi membaca item pemeriksaan dari tabel ChecklistItem di database,
// jadi perubahan di kode (src/lib/data.ts) TIDAK otomatis mengubah database
// yang sudah berjalan. Skrip ini menyamakan database dengan 20 item baru
// TANPA menghapus riwayat pemeriksaan:
//
//   • Tabel ChecklistItem  → diisi 20 item baru (A1–A5, B1–B5, C1–C5, D1–D5),
//                            item lama yang tidak dipakai dihapus.
//   • HasilItem (riwayat)  → hasil item lama dipindah ke item baru yang
//                            menggabungkannya (lihat PETA di bawah). Bila
//                            beberapa item lama digabung jadi satu:
//                              status  = MERAH bila ada yang merah, selain itu
//                                        HIJAU bila ada yang hijau, selain itu kosong
//                              catatan = gabungan catatan (dipisah " | ")
//                              foto    = semua foto ikut dipindah ke item gabungan
//   • Temuan               → itemId dipindah ke item baru yang sepadan.
//
// Aman: berjalan sebagai SATU transaksi (gagal di tengah = tidak ada yang berubah)
// dan secara bawaan hanya SIMULASI (dry-run).
//
// Cara jalankan (di folder proyek, DATABASE_URL di .env menunjuk database tujuan):
//   1) Simulasi  : bun run scripts/perbarui-item-checklist.ts
//   2) Terapkan  : bun run scripts/perbarui-item-checklist.ts --terapkan
//
// SEBELUM --terapkan: buat cadangan (Neon: buat Branch / backup), dan pastikan
// semua HP sudah sinkron (antrean offline kosong) — pemeriksaan offline yang
// belum terkirim masih memakai nomor item lama.
// Skrip menolak berjalan dua kali (cek: A2 sudah berlabel item baru).
// ============================================================
import { PrismaClient } from "@prisma/client";
import { CHECKLIST } from "../src/lib/data";

const db = new PrismaClient();
const TERAPKAN = process.argv.includes("--terapkan");

// item lama → item baru
const PETA: Record<string, string> = {
  A1: "A1", A2: "A1", A3: "A1",   // Atap + Dinding + Lantai
  A4: "A2", A5: "A2", A6: "A2",   // Pintu + Jendela + Ventilasi
  A7: "A3",                       // Kapasitas & kepadatan kamar
  A8: "A5",                       // Fasilitas penerangan   (A4 baru = Kebersihan lingkungan pondok, belum punya riwayat)
  B1: "B1", B2: "B2", B3: "B3", B4: "B4", B5: "B5",
  C1: "C1", C2: "C1",             // Jam nyala + Kestabilan listrik
  C3: "C2", C4: "C3", C5: "C4", C6: "C5",
  D1: "D1", D2: "D1",             // P3K + APAR
  D3: "D2", D4: "D3",
  D5: "D4", D6: "D4",             // AJK pemanen + AJK anak sekolah
  D7: "D5", D8: "D5",             // Sarana ibadah + Pos keamanan
};
const URUTAN_LAMA = Object.keys(PETA); // untuk memilih baris "induk" saat penggabungan
const BARU = new Set(CHECKLIST.map((c) => c.id));
const LABEL_A2_BARU = CHECKLIST.find((c) => c.id === "A2")!.label;

const lama = await db.checklistItem.findMany({ select: { id: true, label: true } });
if (lama.find((x) => x.id === "A2")?.label === LABEL_A2_BARU) {
  console.log("Database SUDAH memakai 20 item baru — tidak ada yang dilakukan.");
  await db.$disconnect();
  process.exit(0);
}
const idLamaTakDikenal = lama.map((x) => x.id).filter((id) => !(id in PETA));
if (idLamaTakDikenal.length) {
  console.log(`BERHENTI: ada item di database yang tidak dikenal peta: ${idLamaTakDikenal.join(", ")}`);
  await db.$disconnect();
  process.exit(1);
}

type Hasil = { id: string; inspeksiId: string; itemId: string; status: string | null; catatan: string | null };
const semuaHasil: Hasil[] = await db.hasilItem.findMany({ select: { id: true, inspeksiId: true, itemId: true, status: true, catatan: true } });
const tidakDikenal = semuaHasil.filter((h) => !(h.itemId in PETA));
if (tidakDikenal.length) {
  console.log(`BERHENTI: ${tidakDikenal.length} hasil pemeriksaan memakai itemId di luar peta (contoh: ${tidakDikenal[0].itemId}).`);
  await db.$disconnect();
  process.exit(1);
}

// kelompokkan per (pemeriksaan, item baru)
const kelompok = new Map<string, Hasil[]>();
for (const h of semuaHasil) {
  const k = `${h.inspeksiId}|${PETA[h.itemId]}`;
  (kelompok.get(k) ?? kelompok.set(k, []).get(k)!).push(h);
}
let digabung = 0, dihapus = 0, dipindah = 0;
for (const baris of kelompok.values()) {
  if (baris.length > 1) { digabung++; dihapus += baris.length - 1; }
  if (baris.some((b) => b.itemId !== PETA[b.itemId])) dipindah++;
}
const temuan = await db.temuan.findMany({ select: { itemId: true } });
const temuanBerubah = temuan.filter((t) => PETA[t.itemId] !== t.itemId).length;

console.log("=== RENCANA ===");
console.log(`ChecklistItem : ${lama.length} item lama → ${BARU.size} item baru`);
console.log(`HasilItem     : ${semuaHasil.length} baris → ${semuaHasil.length - dihapus} baris (${digabung} kelompok digabung, ${dipindah} kelompok berganti nomor item)`);
console.log(`Temuan        : ${temuanBerubah} dari ${temuan.length} temuan berganti itemId`);
if (!TERAPKAN) {
  console.log("\nIni hanya SIMULASI. Tambahkan --terapkan untuk benar-benar mengubah database.");
  await db.$disconnect();
  process.exit(0);
}

await db.$transaction(
  async (tx) => {
    // 1) Riwayat pemeriksaan: gabung → tandai sementara "~ID" → lepas tanda
    for (const [k, baris] of kelompok) {
      const idBaru = k.split("|")[1];
      baris.sort((a, b) => URUTAN_LAMA.indexOf(a.itemId) - URUTAN_LAMA.indexOf(b.itemId));
      const induk = baris[0];
      const lain = baris.slice(1);
      const status = baris.some((b) => b.status === "M") ? "M" : baris.some((b) => b.status === "H") ? "H" : null;
      const catatan = [...new Set(baris.map((b) => (b.catatan ?? "").trim()).filter(Boolean))].join(" | ") || null;
      if (lain.length) {
        const idLain = lain.map((b) => b.id);
        await tx.foto.updateMany({ where: { hasilId: { in: idLain } }, data: { hasilId: induk.id } });
        await tx.hasilItem.deleteMany({ where: { id: { in: idLain } } });
      }
      await tx.hasilItem.update({ where: { id: induk.id }, data: { itemId: `~${idBaru}`, status, catatan } });
    }
    for (const id of BARU) await tx.hasilItem.updateMany({ where: { itemId: `~${id}` }, data: { itemId: id } });

    // 2) Temuan
    for (const idLama of Object.keys(PETA)) await tx.temuan.updateMany({ where: { itemId: idLama }, data: { itemId: `~${PETA[idLama]}` } });
    for (const id of BARU) await tx.temuan.updateMany({ where: { itemId: `~${id}` }, data: { itemId: id } });

    // 3) Tabel item: pasang 20 item baru, buang yang lama
    await tx.checklistItem.deleteMany({ where: { id: { notIn: [...BARU] } } });
    for (const c of CHECKLIST) {
      const data = { kartuId: c.kartu, nomor: c.nomor, label: c.label, standar: c.standar };
      await tx.checklistItem.upsert({ where: { id: c.id }, update: data, create: { id: c.id, ...data } });
    }
  },
  { timeout: 10 * 60_000, maxWait: 60_000 },
);

console.log(`SELESAI: ${await db.checklistItem.count()} item di ChecklistItem, ${await db.hasilItem.count()} baris HasilItem.`);
await db.$disconnect();
