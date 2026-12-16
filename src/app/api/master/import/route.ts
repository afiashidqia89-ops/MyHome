import { db } from "@/lib/db";
import { badRequest, forbidden, getSessionUser, unauthorized } from "@/lib/auth";
import { bacaKoordinat } from "@/lib/koordinat";
import * as XLSX from "xlsx";

export const runtime = "nodejs";

// ============================================================
// POST /api/master/import — unggah XLSX data master (ADMIN)
// Kolom wajib   : ESTATE, KEBUN, AFDELING, PERUMAHAN
// Kolom opsional: TIPE, KAPASITAS, LAT, LNG (koordinat Perumahan)
//
// ATURAN BARIS (versi "SEMUA BARIS MASUK" — perbaikan laporan user
// "setelah upload tidak naik semua datanya", file 4.753 baris):
//   1. SETIAP baris dianggap SATU Perumahan (rumah).
//   2. PERUMAHAN terisi → nama = isi kolom.
//      • Kemunculan pertama yang belum ada di database → dibuat.
//      • Kemunculan kedua dst. dalam file yang sama (blok kedua/ketiga
//        dengan nomor rumah sama) → dipetakan deterministik ke akhiran
//        "-2", "-3", … mengikuti urutan kemunculan. Nama blok yang
//        sudah ada di database ikut DIPERBARUI dari baris sumbernya;
//        belum ada → dibuat (tidak tumbuh saat file diunggah ulang).
//      • Nama yang sudah ada di database sebelum impor → DIPERBARUI
//        (tipe, kapasitas & koordinat disamakan dengan isi file — file
//        adalah sumber kebenaran, jadi "template untuk update data
//        master" benar-benar memperbarui data lama). Bila isi file
//        sama persis dengan database → dilewati tanpa menulis.
//   3. PERUMAHAN KOSONG → TIDAK lagi dilewati! Baris tetap diimpor
//      sebagai rumah tanpa nomor dengan nama otomatis "Rumah-1",
//      "Rumah-2", … per afdeling (mengikuti urutan baris di file).
//      Nama otomatis yang sudah ada di database → DIPERBARUI juga.
//      Dulu 4.600+ baris seperti ini hilang karena di-skip sehingga
//      estate/afdeling lain tidak terbentuk.
//   4. Baris kosong total (tidak ada kolom terisi) → dilewati.
//   5. ESTATE/KEBUN/AFDELING kosong mewarisi nilai baris di atasnya
//      (carry-down ala sel merge Excel).
//   6. KAPASITAS OPSIONAL — kolom kosong → NULL (tampil "—"), BUKAN
//      lagi diisi angka default 16. Dulu semua baris kosong otomatis
//      menjadi "16 org" sehingga tampak seperti data penghuni fiktif
//      padahal template tidak memuat kapasitas apa pun.
//   7. PEMBARUAN MASSAL: baris lama yang berubah dikelompokkan per
//      kombinasi (tipe, kapasitas, lat, lng) lalu ditulis dengan
//      updateMany — ribuan pembaruan selesai dalam hitungan detik.
//
// KINERJA: semua data direncanakan di memori lalu ditulis MASSAL
// (createMany per keping) — ribuan baris selesai dalam hitungan detik.
// Versi lama menulis per baris (query beruntun) sehingga file besar
// sering melewati batas waktu dan hanya sebagian data yang masuk.
// ============================================================

const TIPE_DEFAULT = "Perumahan";
const KOLOM_WAJIB = ["ESTATE", "KEBUN", "AFDELING", "PERUMAHAN"] as const;
const UKURAN_KEPING = 500; // baris per createMany

function idBaru(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function bersih(v: unknown): string {
  return String(v ?? "").trim();
}

/** Angka toleran: terima "-0,05" (koma desimal) maupun "-0.05". */
function angka(v: unknown): number | null {
  if (v === undefined || v === null || bersih(v) === "") return null;
  const n = Number(bersih(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Ambil nilai kolom dari baris tanpa memedulikan huruf besar/kecil & spasi header. */
function ambil(row: Record<string, unknown>, kolom: string): unknown {
  const kunci = Object.keys(row).find((k) => k.trim().toUpperCase() === kolom);
  return kunci === undefined ? undefined : row[kunci];
}

/** Tulis massal per keping agar aman dari batas parameter database. */
async function tulisMassal<T>(data: T[], tulis: (keping: T[]) => Promise<unknown>) {
  for (let i = 0; i < data.length; i += UKURAN_KEPING) {
    await tulis(data.slice(i, i + UKURAN_KEPING));
  }
}

export async function POST(req: Request) {
  const me = await getSessionUser();
  if (!me) return unauthorized();
  if (me.role !== "ADMIN") return forbidden("Impor data master hanya untuk ADMIN");

  let file: unknown;
  try {
    const form = await req.formData();
    file = form.get("file");
  } catch {
    return badRequest("Kirim file XLSX sebagai multipart/form-data pada field 'file'");
  }
  if (!(file instanceof File)) return badRequest("Lampirkan file XLSX pada field 'file'");
  if (file.size === 0) return badRequest("File kosong (0 KB) — pilih file XLSX yang benar");
  if (file.size > 10 * 1024 * 1024) return badRequest("File terlalu besar (maks. 10 MB)");
  if (!/\.(xlsx|xls)$/i.test(file.name)) return badRequest("Format file harus .xlsx atau .xls");

  let wb: XLSX.WorkBook;
  try {
    const buf = Buffer.from(await file.arrayBuffer());
    wb = XLSX.read(buf, { type: "buffer" });
  } catch {
    return badRequest("File tidak dapat dibaca — pastikan berformat XLSX/XLS yang valid");
  }

  const namaSheet = wb.SheetNames[0];
  const sheet = wb.Sheets[namaSheet];
  if (!sheet) return badRequest("File Excel tidak memiliki sheet apa pun");

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  if (!rows.length) return badRequest(`Sheet "${namaSheet}" kosong — tidak ada baris data untuk diimpor`);

  // Validasi header: baris pertama harus memuat keempat kolom wajib
  const headerAda = KOLOM_WAJIB.filter((k) => Object.keys(rows[0]).some((rk) => rk.trim().toUpperCase() === k));
  if (headerAda.length < KOLOM_WAJIB.length) {
    const kurang = KOLOM_WAJIB.filter((k) => !headerAda.includes(k));
    return badRequest(`Kolom wajib tidak lengkap: ${kurang.join(", ")}. Header yang diharapkan: ${KOLOM_WAJIB.join(", ")}`);
  }

  // ---------- Muat data existing (baca sekali, semua di memori) ----------
  const [estates, kebuns, afdelings, baraks] = await Promise.all([
    db.estate.findMany(),
    db.kebun.findMany(),
    db.afdeling.findMany(),
    db.barak.findMany(),
  ]);

  // Kandidat induk: gabungan data lama + yang direncanakan baru pada impor ini
  type Entitas = { id: string; nama: string; baru: boolean };
  const petaEstate = new Map<string, Entitas>(estates.map((e) => [e.nama.toLowerCase(), { id: e.id, nama: e.nama, baru: false }]));
  const petaKebun = new Map<string, Entitas>(kebuns.map((k) => [`${k.estateId}|${k.nama.toLowerCase()}`, { id: k.id, nama: k.nama, baru: false }]));
  const petaAfd = new Map<string, Entitas>(afdelings.map((a) => [`${a.kebunId}|${a.nama.toLowerCase()}`, { id: a.id, nama: a.nama, baru: false }]));

  // Nama Perumahan yang sudah ada di database, per afdeling (kunci normalisasi lowercase)
  const namaDB = new Map<string, Set<string>>();
  for (const b of baraks) {
    const set = namaDB.get(b.afdelingId) ?? new Set<string>();
    set.add(b.nama.toLowerCase());
    namaDB.set(b.afdelingId, set);
  }
  // Data lengkap perumahan yang sudah ada — dipakai untuk PEMBARUAN saat impor ulang
  const petaBarak = new Map<string, { id: string; tipe: string; kapasitas: number | null; lat: number | null; lng: number | null }>();
  for (const b of baraks) {
    petaBarak.set(`${b.afdelingId}|${b.nama.toLowerCase()}`, { id: b.id, tipe: b.tipe, kapasitas: b.kapasitas, lat: b.lat, lng: b.lng });
  }
  // Penghitung kemunculan per (afdeling|nama): kemunculan ke-2 dst. → "X-2", "X-3", …
  const hitungOcc = new Map<string, number>();

  // Urutan nama otomatis "Rumah-N" per afdeling: NOMOR URUT BARIS di file
  // (bukan lanjutan database) — baris ke-k tanpa nomor selalu dipetakan ke
  // "Rumah-k", sehingga mengunggah ulang file yang sama tidak menduplikasi.
  const urutRumah = new Map<string, number>();

  const hasil = {
    ok: true as const,
    namaFile: file.name,
    sheet: namaSheet,
    barisTerbaca: rows.length,
    berhasil: 0,
    estateBaru: 0,
    kebunBaru: 0,
    afdelingBaru: 0,
    perumahanBaru: 0,
    rumahOtomatis: 0,
    rumahBlok: 0,
    diperbarui: 0,
    dilewati: 0,
    dilewatiKosong: 0,
    gagal: 0,
    errors: [] as { baris: number; pesan: string }[],
  };

  const gagalkan = (barisKe: number, pesan: string) => {
    hasil.gagal++;
    if (hasil.errors.length < 10) hasil.errors.push({ baris: barisKe, pesan });
    else if (hasil.errors.length === 10) hasil.errors.push({ baris: 0, pesan: "…dan lebih banyak error lainnya (lihat ringkasan)" });
  };

  // ---------- FASE 1: rencanakan semua baris di memori ----------
  type BarakPlan = {
    id: string;
    afdelingId: string;
    nama: string;
    tipe: string;
    kapasitas: number | null;
    lat: number | null;
    lng: number | null;
  };
  const barakPlan: BarakPlan[] = [];

  // Rencanakan (atau temukan) rantai induk Estate › Kebun › Afdeling — tanpa menulis DB
  const planInduk = (estNama: string, kebNama: string, afdNama: string) => {
    let estate = petaEstate.get(estNama.toLowerCase());
    if (!estate) {
      estate = { id: idBaru("EST"), nama: estNama, baru: true };
      petaEstate.set(estNama.toLowerCase(), estate);
      hasil.estateBaru++;
    }
    let kebun = petaKebun.get(`${estate.id}|${kebNama.toLowerCase()}`);
    if (!kebun) {
      kebun = { id: idBaru("KB"), nama: kebNama, baru: true };
      petaKebun.set(`${estate.id}|${kebNama.toLowerCase()}`, kebun);
      hasil.kebunBaru++;
    }
    let afd = petaAfd.get(`${kebun.id}|${afdNama.toLowerCase()}`);
    if (!afd) {
      afd = { id: idBaru("AF"), nama: afdNama, baru: true };
      petaAfd.set(`${kebun.id}|${afdNama.toLowerCase()}`, afd);
      hasil.afdelingBaru++;
    }
    return { estate, kebun, afd };
  };

  // Status kemunculan pertama per (afdeling|nama) — dasar perilaku idempoten
  const statusPertama = new Map<string, "buat" | "perbarui">();

  // Kelompok pembaruan per kombinasi nilai → SATU updateMany per kelompok
  const kelompokPerbarui = new Map<string, { data: { tipe: string; kapasitas: number | null; lat: number | null; lng: number | null }; ids: string[] }>();

  /** Rencanakan pembaruan baris lama (yang sudah ada di DB) bila isinya berubah dari file. */
  const rencanakanPerbarui = (
    afdId: string, namaLower: string,
    tipe: string, kapasitas: number | null, lat: number | null, lng: number | null,
  ): boolean => {
    const lama = petaBarak.get(`${afdId}|${namaLower}`);
    if (!lama) return false;
    const berubah =
      lama.tipe !== tipe ||
      lama.kapasitas !== kapasitas ||
      (lama.lat ?? null) !== lat ||
      (lama.lng ?? null) !== lng;
    if (!berubah) return false;
    const kunci = `${tipe}|${kapasitas}|${lat}|${lng}`;
    const g = kelompokPerbarui.get(kunci) ?? { data: { tipe, kapasitas, lat, lng }, ids: [] };
    g.ids.push(lama.id);
    kelompokPerbarui.set(kunci, g);
    return true;
  };

  let carryEstate = "", carryKebun = "", carryAfd = "";

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const barisKe = i + 2; // baris 1 = header
    let estateNama = bersih(ambil(row, "ESTATE"));
    let kebunNama = bersih(ambil(row, "KEBUN"));
    let afdNama = bersih(ambil(row, "AFDELING"));
    const perumNama = bersih(ambil(row, "PERUMAHAN"));
    const tipeStr = bersih(ambil(row, "TIPE"));
    const kapCek = angka(ambil(row, "KAPASITAS"));
    const latStr = bersih(ambil(row, "LAT"));
    const lngStr = bersih(ambil(row, "LNG"));

    // Baris benar-benar kosong (tidak ada satu kolom pun terisi) → dilewati.
    if (!estateNama && !kebunNama && !afdNama && !perumNama && !tipeStr && kapCek === null && !latStr && !lngStr) {
      hasil.dilewatiKosong++;
      continue;
    }

    // Carry-down induk kosong (sel merge / salin-turun ala Excel)
    if (!estateNama && carryEstate) estateNama = carryEstate;
    if (!kebunNama && carryKebun) kebunNama = carryKebun;
    if (!afdNama && carryAfd) afdNama = carryAfd;
    if (estateNama) carryEstate = estateNama;
    if (kebunNama) carryKebun = kebunNama;
    if (afdNama) carryAfd = afdNama;

    const kurang = [
      !estateNama && "ESTATE", !kebunNama && "KEBUN",
      !afdNama && "AFDELING",
    ].filter(Boolean) as string[];
    if (kurang.length) {
      gagalkan(barisKe, `Kolom wajib kosong: ${kurang.join(", ")} (induk Perumahan)`);
      continue;
    }

    // Koordinat divalidasi lebih dulu (opsional: kosong → NULL)
    const koor = bacaKoordinat(ambil(row, "LAT"), ambil(row, "LNG"));
    if (!koor.ok) {
      gagalkan(barisKe, koor.error);
      continue;
    }

    const { afd } = planInduk(estateNama, kebunNama, afdNama);
    const kap = angka(ambil(row, "KAPASITAS"));
    const tipeFinal = tipeStr || TIPE_DEFAULT;
    // KAPASITAS kosong → NULL (bukan 16!) — kolom opsional, tampil "—"
    const kapasitasFinal: number | null = kap && kap >= 1 ? Math.round(kap) : null;

    if (!perumNama) {
      // === PERUMAHAN KOSONG → rumah tanpa nomor, NAMA OTOMATIS "Rumah-N" ===
      // N = urutan baris tanpa nomor pada afdeling itu di dalam file ini.
      const urut = (urutRumah.get(afd.id) ?? 0) + 1;
      urutRumah.set(afd.id, urut);
      const nama = `Rumah-${urut}`;
      const setDB = namaDB.get(afd.id);
      if (setDB?.has(nama.toLowerCase())) {
        // Sudah ada di database → samakan tipe/kapasitas/koordinat bila berubah
        if (rencanakanPerbarui(afd.id, nama.toLowerCase(), tipeFinal, kapasitasFinal, koor.lat, koor.lng)) hasil.diperbarui++;
        else hasil.dilewati++;
        continue;
      }
      barakPlan.push({
        id: idBaru("B"), afdelingId: afd.id, nama,
        tipe: tipeFinal, kapasitas: kapasitasFinal, lat: koor.lat, lng: koor.lng,
      });
      hasil.rumahOtomatis++;
      continue;
    }

    // === PERUMAHAN TERISI ===
    const kunci = `${afd.id}|${perumNama.toLowerCase()}`;
    const sudahAdaDB = namaDB.get(afd.id)?.has(perumNama.toLowerCase()) ?? false;
    const status = statusPertama.get(kunci);
    if (!status) {
      // Kemunculan pertama di file ini
      statusPertama.set(kunci, sudahAdaDB ? "perbarui" : "buat");
      hitungOcc.set(kunci, 1);
      if (sudahAdaDB) {
        // Sudah ada di database → samakan tipe/kapasitas/koordinat bila berubah
        if (rencanakanPerbarui(afd.id, perumNama.toLowerCase(), tipeFinal, kapasitasFinal, koor.lat, koor.lng)) hasil.diperbarui++;
        else hasil.dilewati++;
        continue;
      }
      barakPlan.push({
        id: idBaru("B"), afdelingId: afd.id, nama: perumNama,
        tipe: tipeFinal, kapasitas: kapasitasFinal, lat: koor.lat, lng: koor.lng,
      });
      continue;
    }
    // Kemunculan ke-2 dst. dalam file = blok berikut: "X-2", "X-3", …
    // dipetakan deterministik per urutan kemunculan — unggah ulang file
    // yang sama selalu menghasilkan pemetaan nama yang identik.
    const occ = (hitungOcc.get(kunci) ?? 1) + 1;
    hitungOcc.set(kunci, occ);
    const nama = `${perumNama}-${occ}`;
    const blokAdaDB = namaDB.get(afd.id)?.has(nama.toLowerCase()) ?? false;
    if (blokAdaDB) {
      // Nama blok sudah ada di database → diperbarui dari baris sumbernya
      if (rencanakanPerbarui(afd.id, nama.toLowerCase(), tipeFinal, kapasitasFinal, koor.lat, koor.lng)) hasil.diperbarui++;
      else hasil.dilewati++;
    } else {
      barakPlan.push({
        id: idBaru("B"), afdelingId: afd.id, nama,
        tipe: tipeFinal, kapasitas: kapasitasFinal, lat: koor.lat, lng: koor.lng,
      });
      hasil.rumahBlok++;
    }
  }

  // ---------- FASE 2: tulis massal (estate › kebun › afdeling › perumahan) ----------
  const estateBaruList = [...petaEstate.values()].filter((e) => e.baru);
  await tulisMassal(estateBaruList, (keping) =>
    db.estate.createMany({ data: keping.map((e) => ({ id: e.id, nama: e.nama })) }),
  );

  // Kebun membutuhkan estateId — ambil dari peta (kunci "estateId|nama" tidak menyimpan
  // estateId pada value, jadi susun dari kunci map).
  const kebunData = [...petaKebun.entries()]
    .filter(([, k]) => k.baru)
    .map(([kunci, k]) => ({ id: k.id, estateId: kunci.split("|")[0], nama: k.nama }));
  await tulisMassal(kebunData, (keping) =>
    db.kebun.createMany({ data: keping }),
  );

  const afdData = [...petaAfd.entries()]
    .filter(([, a]) => a.baru)
    .map(([kunci, a]) => ({ id: a.id, kebunId: kunci.split("|")[0], nama: a.nama }));
  await tulisMassal(afdData, (keping) =>
    db.afdeling.createMany({ data: keping }),
  );

  await tulisMassal(barakPlan, (keping) =>
    db.barak.createMany({ data: keping }),
  );

  // ---------- FASE 3: perbarui baris lama yang isinya berubah ----------
  // Tiap kelompok kombinasi (tipe, kapasitas, lat, lng) = SATU updateMany,
  // jadi ribuan baris pun hanya puluhan statement — cepat dan aman waktu.
  for (const g of kelompokPerbarui.values()) {
    for (let i = 0; i < g.ids.length; i += UKURAN_KEPING) {
      await db.barak.updateMany({
        where: { id: { in: g.ids.slice(i, i + UKURAN_KEPING) } },
        data: g.data,
      });
    }
  }

  hasil.perumahanBaru = barakPlan.length;
  hasil.berhasil = barakPlan.length + hasil.diperbarui;

  await db.aksiLog.create({
    data: {
      userId: me.id,
      aktor: me.nama,
      aksi: `Impor XLSX data master "${file.name}": ${hasil.barisTerbaca} baris — ${hasil.perumahanBaru} perumahan baru (${hasil.rumahOtomatis} nama otomatis tanpa nomor, ${hasil.rumahBlok} blok duplikat)${hasil.diperbarui ? `, ${hasil.diperbarui} diperbarui dari file` : ""}, ${hasil.estateBaru} estate, ${hasil.kebunBaru} kebun, ${hasil.afdelingBaru} afdeling baru${hasil.dilewati ? `, ${hasil.dilewati} dilewati (sama)` : ""}${hasil.dilewatiKosong ? `, ${hasil.dilewatiKosong} baris kosong dilewati` : ""}${hasil.gagal ? `, ${hasil.gagal} gagal` : ""}`,
    },
  });

  return Response.json(hasil);
}
