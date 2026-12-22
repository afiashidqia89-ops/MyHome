// Aturan unggah user massal — sama dengan form "Tambah User":
// role, kata sandi min. 6, akses menu per peran, dan binding unit multi level.

export const KOLOM_MENU = [
  { id: "dashboard", judul: "Dashboard" },
  { id: "detail", judul: "Detail Pemeriksaan" },
  { id: "rekap", judul: "Rekap Report" },
  { id: "peta", judul: "Peta Lokasi" },
  { id: "master", judul: "Data Master" },
  { id: "users", judul: "Pendaftaran User" },
  { id: "pengaturan", judul: "Pengaturan" },
] as const;

export const KOLOM_USER = [
  "Nama Lengkap", "Jabatan", "Role", "Kata Sandi",
  ...KOLOM_MENU.map((m) => m.judul),
];

/** Indeks kolom user pertama pada sheet Lokasi (A=kode, B=level, C..F=unit, G=user 1). */
export const KOLOM_CENTANG = 6;

export const MAKS_USER = 200;

export interface Master {
  estates: { id: string; nama: string }[];
  kebuns: { id: string; estateId: string; nama: string }[];
  afdelings: { id: string; kebunId: string; nama: string }[];
  baraks: { id: string; afdelingId: string; nama: string }[];
}

export interface Binding {
  estateId: string | null;
  kebunId: string | null;
  afdelingId: string | null;
  barakId: string | null;
}

export interface UserImpor {
  baris: number;
  nama: string;
  jabatan: string;
  role: string;
  sandi: string;
  menu: string[]; // kosong = ikut default peran
  bindings: Binding[];
}

const teks = (v: unknown) => String(v ?? "").trim();
const kunci = (v: unknown) => teks(v).replace(/\s+/g, " ").toLowerCase();

/** `baris` = hasil sheet_to_json (header baris 1), sehingga data pertama = baris Excel 2. */
export function bacaUser(baris: Record<string, unknown>[], master: Master, namaTerdaftar: string[], lokasi: unknown[][] = []) {
  const users: UserImpor[] = [];
  const galat: string[] = [];
  const terpakai = new Set(namaTerdaftar.map(kunci));
  let aktif: UserImpor | null = null;

  baris.forEach((mentah, i) => {
    const no = (typeof mentah.__rowNum__ === "number" ? mentah.__rowNum__ : i + 1) + 1;
    const row = new Map(Object.entries(mentah).map(([k, v]) => [kunci(k), teks(v)]));
    const sel = (judul: string) => row.get(kunci(judul)) ?? "";
    if (!KOLOM_USER.some((k) => sel(k))) return; // baris kosong
    const salah = (pesan: string) => galat.push(`Baris ${no}: ${pesan}`);

    const nama = sel("Nama Lengkap");
    if (nama) {
      const role = sel("Role").toUpperCase();
      const u: UserImpor = { baris: no, nama, jabatan: sel("Jabatan"), role, sandi: sel("Kata Sandi"), menu: [], bindings: [] };
      if (!u.jabatan) salah("Jabatan wajib diisi");
      if (!["AUDITOR", "AUDITEE", "ADMIN"].includes(role)) salah("Role harus AUDITOR, AUDITEE, atau ADMIN");
      if (u.sandi.length < 6) salah("Kata Sandi minimal 6 karakter");
      if (terpakai.has(kunci(nama))) salah(`Nama "${nama}" sudah terdaftar atau ditulis dua kali`);
      terpakai.add(kunci(nama));

      for (const m of KOLOM_MENU) {
        const v = kunci(sel(m.judul));
        if (!v || v === "tidak") continue;
        if (v !== "ya") { salah(`Kolom ${m.judul} hanya boleh YA, TIDAK, atau kosong`); continue; }
        if ((m.id === "master" || m.id === "users") && role !== "ADMIN") salah(`Menu ${m.judul} khusus ADMIN`);
        else if (m.id === "peta" && role === "AUDITEE") salah("Menu Peta Lokasi tidak untuk AUDITEE");
        else u.menu.push(m.id);
      }
      // Ada kolom menu diisi tetapi tidak satu pun YA → jangan diam-diam diberi semua menu
      if (!u.menu.length && KOLOM_MENU.some((m) => sel(m.judul))) salah("Pilih minimal satu menu (YA), atau kosongkan semua kolom menu");
      users.push(u);
      aktif = u;
    } else {
      // Baris lanjutan: hanya menambah unit untuk user di atasnya
      if (!aktif) return void salah("Nama Lengkap kosong");
      if (["Jabatan", "Role", "Kata Sandi", ...KOLOM_MENU.map((m) => m.judul)].some((k) => sel(k))) {
        return void salah("Nama Lengkap kosong — baris tambahan unit hanya boleh mengisi Estate/Kebun/Afdeling/Perumahan");
      }
    }

    const hasil = bacaUnit(sel("Estate"), sel("Kebun"), sel("Afdeling"), sel("Perumahan"), master);
    if (typeof hasil === "string") return void salah(hasil);
    if (aktif.role === "ADMIN") return; // ADMIN tanpa binding
    for (const b of hasil) {
      if (!aktif.bindings.some((x) => JSON.stringify(x) === JSON.stringify(b))) aktif.bindings.push(b);
    }
  });

  bacaCentang(lokasi, master, users, galat);

  for (const u of users) {
    if (u.role !== "ADMIN" && !u.bindings.length) galat.push(`Baris ${u.baris}: ${u.nama} wajib punya minimal satu unit`);
  }
  if (!users.length && !galat.length) galat.push("Tidak ada data user pada sheet Users");
  if (users.length > MAKS_USER) galat.push(`Maksimal ${MAKS_USER} user per unggah`);
  return { users, galat };
}

/** Sheet "Lokasi": baris = unit (kolom A = kode), kolom G dst. = user. Sel terisi = tercentang.
 *  Kolom dicocokkan lewat nama di judul; bila judul belum terhitung, lewat urutan baris di sheet Users. */
function bacaCentang(lokasi: unknown[][], m: Master, users: UserImpor[], galat: string[]) {
  const [judul, ...isi] = lokasi;
  if (!judul) return;
  const peta = {
    e: ["estateId", new Set(m.estates.map((x) => x.id))],
    k: ["kebunId", new Set(m.kebuns.map((x) => x.id))],
    a: ["afdelingId", new Set(m.afdelings.map((x) => x.id))],
    b: ["barakId", new Set(m.baraks.map((x) => x.id))],
  } as const;
  const lebar = lokasi.reduce((n, r) => Math.max(n, r?.length ?? 0), 0);

  for (let c = KOLOM_CENTANG; c < lebar; c++) {
    const baris = isi.filter((r) => r && teks(r[c]) && kunci(r[c]) !== "tidak");
    if (!baris.length) continue;
    const nama = kunci(judul[c]);
    const u = nama && !/^user baris \d+$/.test(nama)
      ? users.find((x) => kunci(x.nama) === nama)
      : users.find((x) => x.baris === c - KOLOM_CENTANG + 2);
    if (!u) {
      galat.push(`Sheet Lokasi: ada centang pada kolom "${teks(judul[c]) || c + 1}" tetapi user-nya tidak ada di sheet Users`);
      continue;
    }
    if (u.role === "ADMIN") continue;
    for (const r of baris) {
      const [jenis, ...sisa] = teks(r[0]).split(":");
      const id = sisa.join(":");
      const cocok = peta[jenis as keyof typeof peta];
      if (!cocok || !cocok[1].has(id)) {
        galat.push("Sheet Lokasi: daftar unit sudah tidak sesuai data master — unduh template baru");
        return;
      }
      const b: Binding = { estateId: null, kebunId: null, afdelingId: null, barakId: null, [cocok[0]]: id };
      if (!u.bindings.some((x) => JSON.stringify(x) === JSON.stringify(b))) u.bindings.push(b);
    }
  }
}

/** Level terdalam yang diisi = level binding. Di level itu boleh banyak nama (dipisah koma). */
function bacaUnit(estate: string, kebun: string, afdeling: string, perumahan: string, m: Master): Binding[] | string {
  const isi = [estate, kebun, afdeling, perumahan];
  const dalam = isi.reduce((d, v, i) => (v ? i : d), -1);
  if (dalam < 0) return [];
  const kosong: Binding = { estateId: null, kebunId: null, afdelingId: null, barakId: null };
  if (dalam === 0 && kunci(estate) === "all") return m.estates.map((e) => ({ ...kosong, estateId: e.id }));

  const level = [
    { label: "Estate", field: "estateId", daftar: m.estates.map((x) => ({ ...x, induk: "" })) },
    { label: "Kebun", field: "kebunId", daftar: m.kebuns.map((x) => ({ ...x, induk: x.estateId })) },
    { label: "Afdeling", field: "afdelingId", daftar: m.afdelings.map((x) => ({ ...x, induk: x.kebunId })) },
    { label: "Perumahan", field: "barakId", daftar: m.baraks.map((x) => ({ ...x, induk: x.afdelingId })) },
  ] as const;

  let induk = [""];
  for (let i = 0; i <= dalam; i++) {
    const { label, daftar } = level[i];
    if (!isi[i]) return `${label} wajib diisi bila level di bawahnya diisi`;
    // Nama yang memang mengandung koma tetap dikenali utuh
    const utuh = daftar.some((x) => induk.includes(x.induk) && kunci(x.nama) === kunci(isi[i]));
    const nama = utuh ? [isi[i]] : isi[i].split(/[,;]/).map(teks).filter(Boolean);
    if (i < dalam && nama.length > 1) return `${label} hanya boleh satu bila level di bawahnya diisi`;
    const ids: string[] = [];
    for (const n of nama) {
      const cocok = daftar.filter((x) => induk.includes(x.induk) && kunci(x.nama) === kunci(n));
      if (!cocok.length) return `${label} "${n}" tidak ditemukan${i ? " di bawah unit induknya" : ""}`;
      ids.push(...cocok.map((x) => x.id));
    }
    induk = ids;
  }
  return induk.map((id) => ({ ...kosong, [level[dalam].field]: id }));
}
