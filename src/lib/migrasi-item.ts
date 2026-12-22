// ============================================================
// RumahKita — Migrasi otomatis item checklist: 27 item lama → 20 item baru
//
// Aplikasi membaca item pemeriksaan dari tabel ChecklistItem (database), bukan
// dari kode. Fungsi ini menyamakan database dengan CHECKLIST (src/lib/data.ts)
// TANPA menghapus riwayat pemeriksaan, dengan aturan yang SAMA dengan
// scripts/perbarui-item-checklist.ts:
//   • HasilItem lama digabung ke item baru (status MERAH > HIJAU > kosong,
//     catatan digabung " | ", semua foto ikut dipindah)
//   • Temuan.itemId dipindah ke item baru yang sepadan
//   • ChecklistItem diisi 20 item baru, item lama dibuang
//
// Dipanggil dari /api/master-data & /api/public/master. Aman:
//   • idempoten — bila database sudah 20 item, tidak berbuat apa-apa
//   • SATU transaksi — gagal di tengah = tidak ada yang berubah
//   • kunci baris (updateMany pada A2) mencegah dua permintaan bersamaan
//     menjalankan migrasi dua kali
//   • tidak pernah melempar error ke pemanggil (gagal = dicatat di log saja)
// ============================================================
import { db } from "@/lib/db";
import { CHECKLIST } from "@/lib/data";

// item lama → item baru
const PETA: Record<string, string> = {
  A1: "A1", A2: "A1", A3: "A1", // Atap + Dinding + Lantai
  A4: "A2", A5: "A2", A6: "A2", // Pintu + Jendela + Ventilasi
  A7: "A3",                     // Kapasitas & kepadatan kamar
  A8: "A5",                     // Fasilitas penerangan
  B1: "B1", B2: "B2", B3: "B3", B4: "B4", B5: "B5",
  C1: "C1", C2: "C1",           // Jam nyala + Kestabilan listrik
  C3: "C2", C4: "C3", C5: "C4", C6: "C5",
  D1: "D1", D2: "D1",           // P3K + APAR
  D3: "D2", D4: "D3",
  D5: "D4", D6: "D4",           // AJK pemanen + AJK anak sekolah
  D7: "D5", D8: "D5",           // Sarana ibadah + Pos keamanan
};
const URUTAN_LAMA = Object.keys(PETA);
const BARU = new Set(CHECKLIST.map((c) => c.id));
const LABEL_A2_BARU = CHECKLIST.find((c) => c.id === "A2")!.label;

class SudahDimigrasi extends Error {}

async function jalankan(): Promise<void> {
  const lama = await db.checklistItem.findMany({ select: { id: true, label: true } });
  if (lama.length === 0) return; // database kosong: biarkan seed yang mengisi
  if (lama.find((x) => x.id === "A2")?.label === LABEL_A2_BARU) return; // sudah 20 item baru
  const takDikenal = lama.map((x) => x.id).filter((id) => !(id in PETA));
  if (takDikenal.length) {
    console.warn(`[migrasi-item] DIBATALKAN: item tak dikenal di database: ${takDikenal.join(", ")}`);
    return;
  }
  const semuaHasil = await db.hasilItem.findMany({ select: { id: true, inspeksiId: true, itemId: true, status: true, catatan: true } });
  if (semuaHasil.some((h) => !(h.itemId in PETA))) {
    console.warn("[migrasi-item] DIBATALKAN: ada hasil pemeriksaan dengan itemId di luar peta.");
    return;
  }

  const kelompok = new Map<string, typeof semuaHasil>();
  for (const h of semuaHasil) {
    const k = `${h.inspeksiId}|${PETA[h.itemId]}`;
    (kelompok.get(k) ?? kelompok.set(k, []).get(k)!).push(h);
  }

  try {
    await db.$transaction(
      async (tx) => {
        // Kunci: hanya satu transaksi yang bisa "mengubah" A2 dari label lama ke baru.
        const kunci = await tx.checklistItem.updateMany({ where: { id: "A2", label: { not: LABEL_A2_BARU } }, data: { label: LABEL_A2_BARU } });
        if (kunci.count === 0) throw new SudahDimigrasi();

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

        // 3) Tabel item: buang yang lama, pasang 20 item baru
        await tx.checklistItem.deleteMany({ where: { id: { notIn: [...BARU] } } });
        for (const c of CHECKLIST) {
          const data = { kartuId: c.kartu, nomor: c.nomor, label: c.label, standar: c.standar };
          await tx.checklistItem.upsert({ where: { id: c.id }, update: data, create: { id: c.id, ...data } });
        }
      },
      { timeout: 55_000, maxWait: 15_000 },
    );
    console.log(`[migrasi-item] SELESAI: ${semuaHasil.length} hasil item diproses, checklist sekarang ${BARU.size} item.`);
  } catch (e) {
    if (e instanceof SudahDimigrasi) return; // permintaan lain sudah menyelesaikannya
    throw e;
  }
}

let proses: Promise<void> | null = null;

/** Pastikan database memakai 20 item baru. Aman dipanggil di setiap permintaan master. */
export function pastikanItemChecklistBaru(): Promise<void> {
  if (!proses) {
    proses = jalankan().catch((e) => {
      console.error("[migrasi-item] GAGAL (database tidak diubah):", e);
      proses = null; // coba lagi pada permintaan berikutnya
    });
  }
  return proses;
}
