#!/usr/bin/env python3
# ============================================================
# RumahKita — Renderer aset brand + pelengkap rename (GitHub Actions).
#
# Menghasilkan file BINER secara deterministik dari kode:
#   - assets/icon.png        1024x1024  (sumber ikon launcher APK lama —
#                             dipakai @capacitor/assets di workflow Build APK)
#   - assets/icon-foreground.png  1024x1024 RGBA  (lapis DEPAN ikon adaptif
#                             Android — motif di dalam zona aman 66/108,
#                             latar transparan; launcher memotong LINGKARAN
#                             rapi di semua HP Android 8+)
#   - assets/icon-background.png  1024x1024 RGB   (lapis BELAKANG ikon adaptif)
#   - assets/splash.png      2732x2732  (sumber splash screen APK)
#   - public/icon-512.png    ikon web/PWA (sudut membulat)
#   - public/icon-192.png    idem
#   - public/icon-maskable-512.png  ikon maskable PWA (motif di zona aman 80%)
#   - www/icon-192.png       ikon shell APK (salinan 192)
#
# Sampul login (public/login-cover.svg) adalah file SVG statis yang
# di-commit langsung di repo — bukan hasil render script ini.
#
# Sekaligus menerapkan rename "RumahLayak" -> "RumahKita" pada semua
# string yang tampil ke pengguna (UI, judul, metadata, config, docs).
# Idempoten: dijalankan ulang -> tidak ada perubahan.
#
# Jalankan: python3 scripts/apk/gambar-aset.py   (butuh Pillow >= 10)
# ============================================================
import pathlib
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageColor

AKAR = pathlib.Path(__file__).resolve().parents[2]

# ---------------- palet brand ----------------
HIJAU_ATAS = (30, 122, 68)      # #1E7A44
HIJAU_TENGAH = (20, 83, 45)     # #14532D (forest-deep, tema aplikasi)
HIJAU_BAWAH = (11, 53, 28)      # #0B351C
HIJAU_GLOW = (46, 155, 90)      # #2E9B5A
EMAS = (212, 175, 55)           # #D4AF37
EMAS_MUDA = (243, 221, 150)     # #F3DD96
EMAS_ATAP = (221, 181, 69)      # #DDB545
EMAS_CERAH = (229, 199, 96)     # #E5C760
PUTIH_RUMAH = (247, 251, 248)   # #F7FBF8
HIJAU_JENDELA = (31, 122, 65)   # #1F7A41

# ---------------- util gambar ----------------

def gradien_vertikal(ukuran, atas, tengah, bawah, pos_tengah=0.55):
    w, h = ukuran
    im = Image.new("RGB", (w, 1))
    d = ImageDraw.Draw(im)
    for x in range(w):
        t = x / max(1, w - 1)
        if t < pos_tengah:
            k = t / pos_tengah
            c = tuple(int(atas[i] + (tengah[i] - atas[i]) * k) for i in range(3))
        else:
            k = (t - pos_tengah) / (1 - pos_tengah)
            c = tuple(int(tengah[i] + (bawah[i] - tengah[i]) * k) for i in range(3))
        d.point((x, 0), fill=c)
    return im.resize((w, h))


def glow_radial(im, pusat, radius, warna, kekuatan=0.55, langkah=90):
    """Lingkaran cahaya lembut (digambar bertingkat supaya halus)."""
    w, h = im.size
    lapis = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(lapis)
    cx, cy = pusat
    for i in range(langkah):
        k = 1 - i / langkah
        r = radius * k
        a = int(255 * kekuatan * (k ** 2))
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=warna + (a,))
    lapis = lapis.filter(ImageFilter.GaussianBlur(radius * 0.04))
    im.paste(Image.alpha_composite(im.convert("RGBA"), lapis).convert("RGB"), (0, 0))


def kurva_bezier(p0, p1, p2, n=40):
    return [(
        (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0],
        (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1],
    ) for t in [i / (n - 1) for i in range(n)]]


def garis_dengan_ujung_bulat(d, titik, warna, lebar):
    d.line(titik, fill=warna, width=lebar, joint="curve")
    r = lebar / 2
    for p in (titik[0], titik[-1]):
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=warna)


# ---------------- ikon (geometri = logo.svg) ----------------

def lapis_motif(ukuran):
    """Lapisan MOTIF saja (cincin + palem + rumah) di atas transparan.
    Geometri sama dengan logo.svg (viewBox 512). Ukuran bebas —
    semua koordinat diskalakan k = ukuran/512."""
    S = ukuran
    k = S / 512
    lapis = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(lapis)

    # cincin emas
    r = 152 * k
    d.ellipse([256 * k - r, 256 * k - r, 256 * k + r, 256 * k + r],
              outline=EMAS_CERAH + (217,), width=max(2, round(6 * k)))

    # daun palem kanan (di dalam zona aman ikon adaptif)
    for p0, p1, p2 in [
        ((379, 342), (379, 292), (379, 244)),
        ((379, 342), (356, 312), (379, 244)),
        ((379, 342), (402, 312), (379, 244)),
        ((379, 342), (362, 320), (352, 276)),
        ((379, 342), (396, 320), (406, 276)),
    ]:
        pts = kurva_bezier(tuple(v * k for v in p0), tuple(v * k for v in p1), tuple(v * k for v in p2))
        garis_dengan_ujung_bulat(d, pts, EMAS_MUDA + (255,), max(2, round(8 * k)))

    # cerobong
    d.rounded_rectangle([304 * k, 178 * k, 324 * k, 222 * k], radius=5 * k, fill=EMAS_MUDA + (255,))
    # atap
    garis_dengan_ujung_bulat(d, [(162 * k, 252 * k), (256 * k, 164 * k), (350 * k, 252 * k)],
                             EMAS_ATAP + (255,), max(3, round(24 * k)))
    # badan rumah
    d.rounded_rectangle([184 * k, 250 * k, 328 * k, 348 * k], radius=9 * k, fill=PUTIH_RUMAH + (255,))
    d.rounded_rectangle([184 * k, 250 * k, 328 * k, 348 * k], radius=9 * k, outline=EMAS + (255,), width=max(2, round(3 * k)))
    # jendela
    d.rounded_rectangle([203 * k, 268 * k, 238 * k, 299 * k], radius=5 * k, fill=HIJAU_JENDELA + (255,))
    d.rounded_rectangle([274 * k, 268 * k, 309 * k, 299 * k], radius=5 * k, fill=HIJAU_JENDELA + (255,))
    # pintu
    d.rounded_rectangle([241 * k, 292 * k, 271 * k, 348 * k], radius=7 * k, fill=EMAS_MUDA + (255,))
    return lapis


def latar_gradien(ukuran):
    """Latar gradien hijau + glow — dipakai ikon utama, ikon adaptif, maskable."""
    S = ukuran
    k = S / 512
    im = gradien_vertikal((S, S), HIJAU_ATAS, HIJAU_TENGAH, HIJAU_BAWAH, 0.55)
    glow_radial(im, (256 * k, 238 * k), 185 * k, HIJAU_GLOW, kekuatan=0.5)
    return im


def motif_ditengah(ukuran, skala):
    """Lapisan motif di-skala `skala` (relatif koordinat 512) lalu dipotong &
    dipusatkan di kanvas `ukuran`. Menggambar di 512*skala agar rasio motif
    TIDAK ikut membesar bersama kanvas, lalu crop tengah — sisa di luar gambar
    jadi transparan (padding aman)."""
    S = int(512 * skala)
    lapis = lapis_motif(S)
    kotak = ((S - ukuran) // 2, (S - ukuran) // 2)
    return lapis.crop((kotak[0], kotak[1], kotak[0] + ukuran, kotak[1] + ukuran))


def gambar_motif(ukuran):
    """Rumah emas + cincin di atas gradien hijau emerald."""
    im = latar_gradien(ukuran).convert("RGBA")
    return Image.alpha_composite(im, lapis_motif(ukuran))


def sudut_membulat(im, radius_persen=0.225):
    S = im.size[0]
    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * radius_persen), fill=255)
    im.putalpha(mask)
    return im


def font_wordmark(ukuran):
    kandidat = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for jalur in kandidat:
        try:
            return ImageFont.truetype(jalur, ukuran)
        except Exception:
            continue
    try:
        return ImageFont.load_default(size=ukuran)  # Pillow >= 10.1
    except Exception:
        return ImageFont.load_default()


# ---------------- tulis semua aset ----------------

def tulis_aset():
    # ikon launcher 1024 (full-bleed, sumber ikon lama @capacitor/assets)
    ikon1024 = gambar_motif(1024).convert("RGB")
    ikon1024.quantize(colors=96, method=Image.MEDIANCUT, dither=Image.NONE).save(AKAR / "assets/icon.png", optimize=True)

    # ikon ADAPTIF Android (lingkaran benar di semua launcher Android 8+)
    #   - foreground: motif di dalam zona aman 66/108 = 61% → radius aman
    #     312px (kanvas 1024). Radius konten motif ~155 (koordinat 512) →
    #     skala 1.85 → radius 287px, di dalam zona aman & lingkar terlihat.
    #   - background: gradien hijau penuh (full-bleed)
    depan = motif_ditengah(1024, 1.85)
    depan.save(AKAR / "assets/icon-foreground.png", optimize=True)
    latar_gradien(1024).save(AKAR / "assets/icon-background.png", optimize=True)

    # ikon web (sudut membulat) 512 & 192
    i512q = sudut_membulat(gambar_motif(512)).quantize(colors=128, method=Image.FASTOCTREE, dither=Image.NONE)
    i512q.save(AKAR / "public/icon-512.png", optimize=True)
    i192q = sudut_membulat(gambar_motif(192)).quantize(colors=128, method=Image.FASTOCTREE, dither=Image.NONE)
    i192q.save(AKAR / "public/icon-192.png", optimize=True)
    i192q.save(AKAR / "www/icon-192.png", optimize=True)

    # ikon maskable PWA (dipakai manifest.webmanifest "purpose": "maskable")
    # motif di dalam zona aman lingkaran 80% → radius aman 205px (kanvas 512);
    # skala 1.28 → radius konten ~198px, utuh saat launcher memotong lingkaran
    mask512 = latar_gradien(512).convert("RGBA")
    mask512 = Image.alpha_composite(mask512, motif_ditengah(512, 1.28)).convert("RGB")
    mask512.quantize(colors=128, method=Image.FASTOCTREE, dither=Image.NONE).save(
        AKAR / "public/icon-maskable-512.png", optimize=True)

    # splash
    S = 2732
    splash = Image.new("RGB", (S, S), HIJAU_TENGAH)
    glow_radial(splash, (S / 2, S / 2), S * 0.20, HIJAU_GLOW, kekuatan=0.16, langkah=60)
    ikon = sudut_membulat(gambar_motif(520))
    splash.paste(ikon, ((S - 520) // 2, (S - 520) // 2 - 60), ikon)
    d = ImageDraw.Draw(splash)
    f = font_wordmark(158)
    teks = "RumahKita"
    tb = d.textbbox((0, 0), teks, font=f)
    d.text(((S - tb[2] + tb[0]) / 2, (S + 520) / 2 - 60 + 64), teks, font=f, fill=EMAS_CERAH)
    splash.quantize(colors=64, method=Image.MEDIANCUT, dither=Image.NONE).save(AKAR / "assets/splash.png", optimize=True)

    print("Aset selesai:")
    for p in ["assets/icon.png", "assets/icon-foreground.png", "assets/icon-background.png",
              "assets/splash.png", "public/icon-512.png", "public/icon-192.png",
              "public/icon-maskable-512.png", "www/icon-192.png"]:
        f = AKAR / p
        print(f"  {p}: {f.stat().st_size // 1024} KB")


# ---------------- rename RumahLayak -> RumahKita (string tampil ke pengguna) ----------------

RENAME = [
    # --- sampul login web: teks diganti gambar perumahan asri ---
    ("src/app/page.tsx",
     "/** Login untuk mode Web — SAMPUL dua panel (kiri: brand/fitur, kanan: form).",
     "/** Login untuk mode Web — SAMPUL dua panel (kiri: gambar perumahan asri, kanan: form)."),
    ("src/app/page.tsx",
     """  const fitur = [
    { judul: "Papan Kamishibai Digital", isi: "Status layak/tidak layak 27 item per perumahan, langsung dari lapangan" },
    { judul: "GPS & Foto Tergeotag", isi: "Koordinat ditag 1x di depan rumah + foto kamera bawaan ber-watermark" },
    { judul: "Temuan & Jalur Approval", isi: "Level 1–4: Swakelola kebun hingga GS Project / Corporate (Capex)" },
    { judul: "Offline-First", isi: "Pemeriksaan disimpan aman di perangkat, dikirim lewat Sinkron Sekarang" },
  ];

""",
     ""),
    ("src/app/page.tsx",
     """        {/* ---- PANEL BRAND (desktop) ---- */}
        <div className="relative hidden flex-col justify-between bg-gradient-to-br from-forest via-forest-deep to-[#0b2416] p-8 text-white lg:flex">
          <div>
            <div className="flex items-center gap-3">
              <LogoMark size={52} />
              <div>
                <p className="text-[20px] font-extrabold leading-tight">RumahLayak</p>
                <p className="text-[11px] text-gold">Portal Web — Kamishibai Emplasemen</p>
              </div>
            </div>
            <p className="mt-6 text-[12.5px] leading-relaxed text-white/80">
              Sistem pemeriksaan kelayakan perumahan &amp; fasilitas karyawan. Satu sumber data untuk papan audit, tindak lanjut perbaikan, dan pelaporan corporate.
            </p>
            <div className="mt-6 space-y-3">
              {fitur.map((f) => (
                <div key={f.judul} className="rounded-xl bg-white/10 px-3.5 py-2.5 ring-1 ring-white/15">
                  <p className="text-[12px] font-bold text-gold">{f.judul}</p>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-white/75">{f.isi}</p>
                </div>
              ))}
            </div>
          </div>
          <p className="mt-6 text-[9.5px] text-white/50">Sesi JWT ter-enkripsi 7 hari • bcrypt password • audit trail penuh • PostgreSQL Neon</p>
        </div>""",
     """        {/* ---- PANEL SAMPUL (desktop): gambar perumahan asri ---- */}
        <div className="relative hidden lg:block">
          <img src="/login-cover.svg" alt="Perumahan &amp; fasilitas karyawan yang asri" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-black/25" />
          <div className="absolute left-6 top-6 flex items-center gap-3 rounded-2xl bg-black/35 px-4 py-3 text-white ring-1 ring-white/20 backdrop-blur-sm">
            <LogoMark size={44} />
            <div>
              <p className="text-[18px] font-extrabold leading-tight">RumahKita</p>
              <p className="text-[10.5px] text-gold">Portal Web — Kamishibai Emplasemen</p>
            </div>
          </div>
        </div>"""),
    ("src/app/page.tsx",
     '              <p className="text-[16px] font-extrabold text-slate-800">RumahLayak</p>',
     '              <p className="text-[16px] font-extrabold text-slate-800">RumahKita</p>'),
    ("src/app/page.tsx",
     '          <p className="mt-3 text-[13px] font-bold">RumahLayak — menghubungkan ke server...</p>',
     '          <p className="mt-3 text-[13px] font-bold">RumahKita — menghubungkan ke server...</p>'),
    # --- metadata & tema ---
    ("src/app/layout.tsx",
     '  title: "RumahLayak — Sistem Pemeriksaan Kelayakan Perumahan & Fasilitas Karyawan",',
     '  title: "RumahKita — Sistem Pemeriksaan Kelayakan Perumahan & Fasilitas Karyawan",'),
    ("src/app/layout.tsx",
     '  keywords: ["RumahLayak", "Kamishibai", "kelayakan hunian", "estate", "audit emplasemen"],',
     '  keywords: ["RumahKita", "Kamishibai", "kelayakan hunian", "estate", "audit emplasemen"],'),
    # --- portal web ---
    ("src/components/web/layout.tsx",
     '            <p className="text-[14px] font-extrabold text-white">RumahLayak</p>',
     '            <p className="text-[14px] font-extrabold text-white">RumahKita</p>'),
    ("src/components/web/layout.tsx",
     "          RumahLayak — Sistem pemeriksaan kelayakan perumahan & fasilitas karyawan",
     "          RumahKita — Sistem pemeriksaan kelayakan perumahan & fasilitas karyawan"),
    ("src/components/web/pengaturan.tsx",
     'nilai="RumahLayak — Kamishibai Digital v1"', 'nilai="RumahKita — Kamishibai Digital v1"'),
    ("src/components/web/rekap.tsx",
     "`RumahLayak_Kamishibai_${new Date().toISOString().slice(0, 10)}.xlsx`",
     "`RumahKita_Kamishibai_${new Date().toISOString().slice(0, 10)}.xlsx`"),
    ("src/components/web/master.tsx",
     'a.download = "Template_Data_Master_RumahLayak.xlsx";',
     'a.download = "Template_Data_Master_RumahKita.xlsx";'),
    ("src/components/web/docs.tsx",
     "RumahLayak v1 produksi", "RumahKita v1 produksi"),
    # --- aplikasi mobile (APK) ---
    ("src/components/mobile/screens-core.tsx",
     '        <h1 className="mt-2 text-xl font-extrabold">RumahLayak</h1>',
     '        <h1 className="mt-2 text-xl font-extrabold">RumahKita</h1>'),
    ("src/components/mobile/screens-core.tsx",
     "`RumahLayak_Kamishibai_${new Date().toISOString().slice(0, 10)}.xlsx`",
     "`RumahKita_Kamishibai_${new Date().toISOString().slice(0, 10)}.xlsx`"),
    ("src/components/mobile/screens-core.tsx",
     "`RumahLayak_data_${new Date().toISOString().slice(0, 10)}.json`",
     "`RumahKita_data_${new Date().toISOString().slice(0, 10)}.json`"),
    ("src/components/mobile/screens-beranda.tsx",
     'sub={`${periode ? `Periode ${periode}` : "RumahLayak"} — Kamishibai Emplasemen`}',
     'sub={`${periode ? `Periode ${periode}` : "RumahKita"} — Kamishibai Emplasemen`}'),
    ("src/components/mobile/kamera.tsx",
     "Kamera RumahLayak", "Kamera RumahKita"),
    ("src/lib/perangkat.ts",
     "Aplikasi → RumahLayak → izinkan Lokasi.", "Aplikasi → RumahKita → izinkan Lokasi."),
    ("src/lib/utils-rl.ts",
     "`RumahLayak_Kamishibai_Nov2026.xlsx`", "`RumahKita_Kamishibai_Nov2026.xlsx`"),
    ("src/lib/utils-rl.ts",
     '"RumahLayak_data_Nov2026.json"', '"RumahKita_data_Nov2026.json"'),
    # --- API ---
    ("src/app/api/export/xlsx/route.ts",
     '"RumahLayak_Kamishibai_${periode}.xlsx"', '"RumahKita_Kamishibai_${periode}.xlsx"'),
    ("src/app/api/export/json/route.ts",
     '"RumahLayak_data_${new Date().toISOString().slice(0, 10)}.json"',
     '"RumahKita_data_${new Date().toISOString().slice(0, 10)}.json"'),
    ("src/app/api/health/route.ts",
     '      server: "RumahLayak API v1 (produksi)",',
     '      server: "RumahKita API v1 (produksi)",'),
    # --- konfigurasi APK / PWA / shell ---
    ("capacitor.config.ts",
     "// RumahLayak (RumahKita) — Konfigurasi APK Android (Capacitor 8)",
     "// RumahKita — Konfigurasi APK Android (Capacitor 8)"),
    ("capacitor.config.ts",
     'appName: process.env.APP_NAME || "RumahLayak",',
     'appName: process.env.APP_NAME || "RumahKita",'),
    (".github/workflows/build-apk.yml",
     "# RumahLayak (RumahKita) — Build APK Android OTOMATIS (OFFLINE-FIRST)",
     "# RumahKita — Build APK Android OTOMATIS (OFFLINE-FIRST)"),
    (".github/workflows/build-apk.yml",
     "#   Nilai : nama di bawah ikon + nama file APK (bila kosong: RumahLayak)",
     "#   Nilai : nama di bawah ikon + nama file APK (bila kosong: RumahKita)"),
    (".github/workflows/build-apk.yml",
     "# nama file APK, dan judul Release. Bila kosong: RumahLayak.",
     "# nama file APK, dan judul Release. Bila kosong: RumahKita."),
    (".github/workflows/build-apk.yml",
     "APP_NAME: ${{ vars.APP_NAME || 'RumahLayak' }}",
     "APP_NAME: ${{ vars.APP_NAME || 'RumahKita' }}"),
    (".github/workflows/build-apk.yml",
     "          name: RumahLayak-debug-apk",
     "          name: RumahKita-debug-apk"),
    ("public/manifest.webmanifest",
     '"name": "RumahLayak",', '"name": "RumahKita",'),
    ("public/manifest.webmanifest",
     '"short_name": "RumahLayak",', '"short_name": "RumahKita",'),
    ("www/index.html",
     "<title>RumahLayak</title>", "<title>RumahKita</title>"),
    ("www/index.html",
     'alt="Logo RumahLayak"', 'alt="Logo RumahKita"'),
    ("www/index.html",
     "<h1>RumahLayak</h1>", "<h1>RumahKita</h1>"),
    # --- dokumentasi & nama paket ---
    ("README.md", "# RumahLayak\n", "# RumahKita\n"),
    ("DEPLOY.md",
     "# RumahLayak — Panduan Deployment (GitHub + Neon + Vercel)",
     "# RumahKita — Panduan Deployment (GitHub + Neon + Vercel)"),
    ("DEPLOY.md", "`RumahLayak-debug-apk`", "`RumahKita-debug-apk`"),
    ("DEPLOY.md", "`RumahLayak-v<versi>-debug.apk`", "`RumahKita-v<versi>-debug.apk`"),
    ("DEPLOY.md", "`RumahLayak-v0.2.7-debug.apk`", "`RumahKita-v0.2.7-debug.apk`"),
    ("DEPLOY.md", '`appName: "RumahLayak"`', '`appName: "RumahKita"`'),
    ("DEPLOY.md", "kosong = `RumahLayak`", "kosong = `RumahKita`"),
    ("package.json",
     '"name": "nextjs_tailwind_shadcn_ts",', '"name": "myhome",'),
]


def terapkan_rename():
    print("Rename RumahLayak -> RumahKita:")
    dipakai = 0
    for rel, lama, baru in RENAME:
        p = AKAR / rel
        if not p.exists():
            print(f"  [!] {rel} tidak ditemukan — lewati")
            continue
        t = p.read_text(encoding="utf-8")
        if lama in t:
            p.write_text(t.replace(lama, baru), encoding="utf-8")
            dipakai += 1
        elif baru in t:
            pass  # sudah diterapkan sebelumnya (idempoten)
        else:
            print(f"  [!] {rel}: pola tidak ditemukan — periksa manual: {lama[:60]!r}")
    print(f"  diterapkan: {dipakai} penggantian (sisanya sudah ada)")


def sapu_sisa():
    """Laporkan sisa 'RumahLayak' yang masih ada (harusnya hanya komentar kode)."""
    sisa = []
    for dasar in ["src", "capacitor.config.ts", "public", "www", "README.md", "DEPLOY.md", ".github", "package.json"]:
        p = AKAR / dasar
        if p.is_file():
            for i, baris in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
                if "RumahLayak" in baris:
                    sisa.append(f"{dasar}:{i}")
        elif p.is_dir():
            for f in p.rglob("*"):
                if f.is_file() and f.suffix in {".ts", ".tsx", ".md", ".html", ".json", ".yml", ".webmanifest", ".mjs"}:
                    try:
                        for i, baris in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
                            if "RumahLayak" in baris:
                                sisa.append(f"{f.relative_to(AKAR)}:{i}")
                    except Exception:
                        pass
    print(f"Sisa 'RumahLayak' ({len(sisa)} baris — idealnya hanya komentar kode internal):")
    for s in sisa[:40]:
        print(f"  {s}")


if __name__ == "__main__":
    # Ikon & splash kini memakai gambar brand HPI yang di-commit langsung
    # (assets/*.png, public/icon-*.png, www/icon-192.png). Render motif lama
    # DIMATIKAN agar tidak menimpa gambar tersebut; setel RENDER_ASET_LAMA=1
    # bila ingin kembali ke motif rumah emas bawaan script ini.
    import os
    if os.environ.get("RENDER_ASET_LAMA") == "1":
        tulis_aset()
    terapkan_rename()
    sapu_sisa()
    print("gambar-aset.py: SELESAI")
