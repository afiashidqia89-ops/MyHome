#!/usr/bin/env python3
# ============================================================
# MyHome — Renderer aset brand + pelengkap rename (GitHub Actions).
#
# Menghasilkan file BINER secara deterministik dari kode:
#   - assets/icon.png        1024x1024  (sumber ikon launcher APK —
#                             dipakai @capacitor/assets di workflow Build APK)
#   - assets/splash.png      2732x2732  (sumber splash screen APK)
#   - public/icon-512.png    ikon web/PWA (sudut membulat)
#   - public/icon-192.png    idem
#   - www/icon-192.png       ikon shell APK (salinan 192)
#   - public/login-cover.webp  sampul login portal web
#                                (ilustrasi perumahan asri)
#
# Sekaligus menerapkan rename "RumahLayak" -> "MyHome" pada semua
# string yang tampil ke pengguna (UI, judul, metadata, config, docs).
# Idempoten: dijalankan ulang -> tidak ada perubahan.
#
# Jalankan: python3 scripts/apk/gambar-aset.py   (butuh Pillow >= 10)
# ============================================================
import math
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

def gambar_motif(ukuran):
    """Rumah emas + cincin di atas gradien hijau emerald."""
    S = ukuran
    k = S / 512  # skala dari koordinat viewBox 512
    im = gradien_vertikal((S, S), HIJAU_ATAS, HIJAU_TENGAH, HIJAU_BAWAH, 0.55)
    glow_radial(im, (256 * k, 238 * k), 185 * k, HIJAU_GLOW, kekuatan=0.5)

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

    return Image.alpha_composite(im.convert("RGBA"), lapis)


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


# ---------------- sampul login: ilustrasi perumahan asri ----------------

def gambar_sampul(W, H):
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)

    # --- langit pagi ---
    for y in range(H):
        t = y / (H - 1)
        if t < 0.30:
            k = t / 0.30
            c = tuple(int(a + (b - a) * k) for a, b in zip((124, 186, 227), (168, 214, 238)))
        elif t < 0.62:
            k = (t - 0.30) / 0.32
            c = tuple(int(a + (b - a) * k) for a, b in zip((168, 214, 238), (252, 240, 213)))
        else:
            k = (t - 0.62) / 0.38
            c = tuple(int(a + (b - a) * k) for a, b in zip((252, 240, 213), (250, 233, 195)))
        d.line([(0, y), (W, y)], fill=c)

    # --- matahari + halo ---
    sx, sy, sr = W * 0.74, H * 0.16, W * 0.10
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for i in range(40, 0, -1):
        r = sr * i / 20
        a = int(90 * (1 - i / 40) ** 2)
        gd.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(255, 244, 205, min(a, 120)))
    glow = glow.filter(ImageFilter.GaussianBlur(W * 0.02))
    im = Image.alpha_composite(im.convert("RGBA"), glow).convert("RGB")
    d = ImageDraw.Draw(im)
    d.ellipse([sx - sr * 0.42, sy - sr * 0.42, sx + sr * 0.42, sy + sr * 0.42], fill=(255, 247, 214))

    # --- awan lembut ---
    awan = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ad = ImageDraw.Draw(awan)
    for cx, cy, skala, a in [(0.18, 0.14, 1.0, 200), (0.44, 0.24, 0.7, 170), (0.86, 0.34, 0.8, 160)]:
        rx, ry = W * 0.11 * skala, H * 0.018 * skala
        ad.ellipse([W * cx - rx * 1.6, H * cy - ry, W * cx + rx * 1.6, H * cy + ry], fill=(255, 255, 255, a))
        ad.ellipse([W * cx - rx * 0.8, H * cy - ry * 2.1, W * cx + rx * 0.8, H * cy + ry * 0.6], fill=(255, 255, 255, a))
    awan = awan.filter(ImageFilter.GaussianBlur(W * 0.008))
    im = Image.alpha_composite(im.convert("RGBA"), awan).convert("RGB")
    d = ImageDraw.Draw(im)

    # --- pepohonan jauh (garis cakrawala) ---
    jarak = int(H * 0.60)
    d.rectangle([0, jarak - H * 0.012, W, jarak + H * 0.02], fill=(88, 134, 101))
    for x in range(-20, W + 40, 34):
        r = H * 0.018
        d.ellipse([x - r, jarak - r * 1.6, x + r, jarak + r * 0.4], fill=(88, 134, 101))

    # --- palem siluet di belakang rumah ---
    def palem(px, py, tinggi, warna, skala=1.0):
        ujung = (px + W * 0.012 * skala, py - tinggi)
        batang = kurva_bezier((px, py), (px - W * 0.02 * skala, py - tinggi * 0.55), ujung, 30)
        garis_dengan_ujung_bulat(d, batang, warna, max(3, int(W * 0.008 * skala)))
        for sudut, panjang in [(-165, 1.0), (-135, 1.1), (-100, 1.05), (-70, 1.0), (-40, 0.9), (-15, 0.8)]:
            akhir = (
                ujung[0] + math.cos(math.radians(sudut)) * W * 0.075 * panjang * skala,
                ujung[1] + math.sin(math.radians(sudut)) * W * 0.055 * panjang * skala,
            )
            kendali = (
                ujung[0] + math.cos(math.radians(sudut)) * W * 0.045 * skala,
                ujung[1] + math.sin(math.radians(sudut)) * W * 0.030 * skala - W * 0.012,
            )
            garis_dengan_ujung_bulat(d, kurva_bezier(ujung, kendali, akhir, 24), warna, max(2, int(W * 0.007 * skala)))

    palem(W * 0.10, H * 0.635, H * 0.24, (38, 92, 62))
    palem(W * 0.885, H * 0.645, H * 0.20, (38, 92, 62))
    palem(W * 0.30, H * 0.62, H * 0.16, (46, 104, 70), 0.8)
    palem(W * 0.70, H * 0.625, H * 0.17, (46, 104, 70), 0.8)

    # --- deretan rumah (terakota, dinding krem) ---
    def rumah(x, y, lebar, tinggi_dinding, warna_dinding, warna_atap):
        tinggi_atap = lebar * 0.30
        d.polygon([
            (x - lebar * 0.06, y),
            (x + lebar * 0.50, y - tinggi_atap),
            (x + lebar * 1.06, y),
        ], fill=warna_atap)
        d.polygon([
            (x + lebar * 0.44, y - tinggi_atap * 0.86),
            (x + lebar * 0.50, y - tinggi_atap),
            (x + lebar * 0.56, y - tinggi_atap * 0.86),
        ], fill=(255, 244, 214))
        d.rectangle([x, y, x + lebar, y + tinggi_dinding], fill=warna_dinding)
        d.rectangle([x, y + tinggi_dinding - H * 0.004, x + lebar, y + tinggi_dinding],
                    fill=tuple(int(c * 0.92) for c in warna_dinding))
        pw, ph = lebar * 0.14, tinggi_dinding * 0.52
        d.rounded_rectangle([x + lebar * 0.43, y + tinggi_dinding - ph, x + lebar * 0.43 + pw, y + tinggi_dinding],
                            radius=lebar * 0.03, fill=(94, 70, 52))
        ww, wh = lebar * 0.13, tinggi_dinding * 0.30
        for wx in (x + lebar * 0.12, x + lebar * 0.72):
            d.rectangle([wx, y + tinggi_dinding * 0.24, wx + ww, y + tinggi_dinding * 0.24 + wh], fill=(255, 222, 130))
            d.rectangle([wx, y + tinggi_dinding * 0.24, wx + ww, y + tinggi_dinding * 0.24 + wh],
                        outline=(255, 255, 255), width=max(1, int(W * 0.004)))
            d.line([(wx + ww / 2, y + tinggi_dinding * 0.24), (wx + ww / 2, y + tinggi_dinding * 0.24 + wh)],
                   fill=(255, 255, 255), width=max(1, int(W * 0.003)))

    dasar = H * 0.735
    tinggi_dinding = H * 0.075
    rumah(W * 0.035, dasar - tinggi_dinding, W * 0.30, tinggi_dinding, (245, 235, 220), (201, 111, 74))
    rumah(W * 0.375, dasar - tinggi_dinding - H * 0.006, W * 0.28, tinggi_dinding, (238, 226, 205), (184, 92, 59))
    rumah(W * 0.685, dasar - tinggi_dinding, W * 0.285, tinggi_dinding, (247, 239, 226), (209, 122, 82))

    # --- halaman berlapis ---
    d.ellipse([W * -0.2, dasar - H * 0.012, W * 1.2, dasar + H * 0.16], fill=(127, 191, 106))
    d.ellipse([W * -0.3, dasar + H * 0.05, W * 1.3, dasar + H * 0.34], fill=(95, 168, 79))
    d.rectangle([0, dasar + H * 0.22, W, H], fill=(76, 148, 64))

    # --- jalan setapak ---
    d.polygon([(W * 0.46, H), (W * 0.54, H), (W * 0.585, dasar + H * 0.045), (W * 0.415, dasar + H * 0.045)],
              fill=(226, 220, 205))
    d.polygon([(W * 0.478, H), (W * 0.522, H), (W * 0.545, dasar + H * 0.045), (W * 0.455, dasar + H * 0.045)],
              fill=(238, 233, 220))

    # --- semak & bunga ---
    for x, y, s, c in [(0.12, 0.855, 1.0, (63, 143, 61)), (0.30, 0.885, 0.8, (56, 132, 55)),
                       (0.86, 0.85, 0.9, (63, 143, 61)), (0.68, 0.9, 0.7, (56, 132, 55))]:
        r = W * 0.05 * s
        d.ellipse([W * x - r, H * y - r * 0.7, W * x + r, H * y + r * 0.7], fill=c)
        for bx, by in [(0.3, 0.3), (0.7, 0.5), (0.45, 0.75)]:
            rr = W * 0.006
            d.ellipse([W * x + r * (bx - 0.5) * 1.4 - rr, H * y + r * (by - 0.5) - rr,
                       W * x + r * (bx - 0.5) * 1.4 + rr, H * y + r * (by - 0.5) + rr], fill=(231, 106, 106))
    return im


# ---------------- tulis semua aset ----------------

def tulis_aset():
    # ikon launcher 1024 (full-bleed, sumber @capacitor/assets)
    ikon1024 = gambar_motif(1024).convert("RGB")
    ikon1024.quantize(colors=96, method=Image.MEDIANCUT, dither=Image.NONE).save(AKAR / "assets/icon.png", optimize=True)

    # ikon web (sudut membulat) 512 & 192
    i512q = sudut_membulat(gambar_motif(512)).quantize(colors=128, method=Image.FASTOCTREE, dither=Image.NONE)
    i512q.save(AKAR / "public/icon-512.png", optimize=True)
    i192q = sudut_membulat(gambar_motif(192)).quantize(colors=128, method=Image.FASTOCTREE, dither=Image.NONE)
    i192q.save(AKAR / "public/icon-192.png", optimize=True)
    i192q.save(AKAR / "www/icon-192.png", optimize=True)

    # splash 2732: latar flat + glow halus + ikon bulat + wordmark
    S = 2732
    splash = Image.new("RGB", (S, S), HIJAU_TENGAH)
    glow_radial(splash, (S / 2, S / 2), S * 0.20, HIJAU_GLOW, kekuatan=0.16, langkah=60)
    ikon = sudut_membulat(gambar_motif(520))
    splash.paste(ikon, ((S - 520) // 2, (S - 520) // 2 - 60), ikon)
    d = ImageDraw.Draw(splash)
    f = font_wordmark(158)
    teks = "MyHome"
    tb = d.textbbox((0, 0), teks, font=f)
    d.text(((S - tb[2] + tb[0]) / 2, (S + 520) / 2 - 60 + 64), teks, font=f, fill=EMAS_CERAH)
    splash.quantize(colors=64, method=Image.MEDIANCUT, dither=Image.NONE).save(AKAR / "assets/splash.png", optimize=True)

    # sampul login (ilustrasi perumahan asri) — WebP agar ringan
    sampul = gambar_sampul(720, 960)
    sampul.save(AKAR / "public/login-cover.webp", quality=85, method=6)

    print("Aset selesai:")
    for p in ["assets/icon.png", "assets/splash.png", "public/icon-512.png",
              "public/icon-192.png", "www/icon-192.png", "public/login-cover.webp"]:
        f = AKAR / p
        print(f"  {p}: {f.stat().st_size // 1024} KB")


# ---------------- rename RumahLayak -> MyHome (string tampil ke pengguna) ----------------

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
          <img src="/login-cover.webp" alt="Perumahan &amp; fasilitas karyawan yang asri" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-black/25" />
          <div className="absolute left-6 top-6 flex items-center gap-3 rounded-2xl bg-black/35 px-4 py-3 text-white ring-1 ring-white/20 backdrop-blur-sm">
            <LogoMark size={44} />
            <div>
              <p className="text-[18px] font-extrabold leading-tight">MyHome</p>
              <p className="text-[10.5px] text-gold">Portal Web — Kamishibai Emplasemen</p>
            </div>
          </div>
        </div>"""),
    ("src/app/page.tsx",
     '              <p className="text-[16px] font-extrabold text-slate-800">RumahLayak</p>',
     '              <p className="text-[16px] font-extrabold text-slate-800">MyHome</p>'),
    ("src/app/page.tsx",
     '          <p className="mt-3 text-[13px] font-bold">RumahLayak — menghubungkan ke server...</p>',
     '          <p className="mt-3 text-[13px] font-bold">MyHome — menghubungkan ke server...</p>'),
    # --- metadata & tema ---
    ("src/app/layout.tsx",
     '  title: "RumahLayak — Sistem Pemeriksaan Kelayakan Perumahan & Fasilitas Karyawan",',
     '  title: "MyHome — Sistem Pemeriksaan Kelayakan Perumahan & Fasilitas Karyawan",'),
    ("src/app/layout.tsx",
     '  keywords: ["RumahLayak", "Kamishibai", "kelayakan hunian", "estate", "audit emplasemen"],',
     '  keywords: ["MyHome", "Kamishibai", "kelayakan hunian", "estate", "audit emplasemen"],'),
    # --- portal web ---
    ("src/components/web/layout.tsx",
     '            <p className="text-[14px] font-extrabold text-white">RumahLayak</p>',
     '            <p className="text-[14px] font-extrabold text-white">MyHome</p>'),
    ("src/components/web/layout.tsx",
     "          RumahLayak — Sistem pemeriksaan kelayakan perumahan & fasilitas karyawan",
     "          MyHome — Sistem pemeriksaan kelayakan perumahan & fasilitas karyawan"),
    ("src/components/web/pengaturan.tsx",
     'nilai="RumahLayak — Kamishibai Digital v1"', 'nilai="MyHome — Kamishibai Digital v1"'),
    ("src/components/web/rekap.tsx",
     "`RumahLayak_Kamishibai_${new Date().toISOString().slice(0, 10)}.xlsx`",
     "`MyHome_Kamishibai_${new Date().toISOString().slice(0, 10)}.xlsx`"),
    ("src/components/web/master.tsx",
     'a.download = "Template_Data_Master_RumahLayak.xlsx";',
     'a.download = "Template_Data_Master_MyHome.xlsx";'),
    ("src/components/web/docs.tsx",
     "RumahLayak v1 produksi", "MyHome v1 produksi"),
    # --- aplikasi mobile (APK) ---
    ("src/components/mobile/screens-core.tsx",
     '        <h1 className="mt-2 text-xl font-extrabold">RumahLayak</h1>',
     '        <h1 className="mt-2 text-xl font-extrabold">MyHome</h1>'),
    ("src/components/mobile/screens-core.tsx",
     "`RumahLayak_Kamishibai_${new Date().toISOString().slice(0, 10)}.xlsx`",
     "`MyHome_Kamishibai_${new Date().toISOString().slice(0, 10)}.xlsx`"),
    ("src/components/mobile/screens-core.tsx",
     "`RumahLayak_data_${new Date().toISOString().slice(0, 10)}.json`",
     "`MyHome_data_${new Date().toISOString().slice(0, 10)}.json`"),
    ("src/components/mobile/screens-beranda.tsx",
     'sub={`${periode ? `Periode ${periode}` : "RumahLayak"} — Kamishibai Emplasemen`}',
     'sub={`${periode ? `Periode ${periode}` : "MyHome"} — Kamishibai Emplasemen`}'),
    ("src/components/mobile/kamera.tsx",
     "Kamera RumahLayak", "Kamera MyHome"),
    ("src/lib/perangkat.ts",
     "Aplikasi → RumahLayak → izinkan Lokasi.", "Aplikasi → MyHome → izinkan Lokasi."),
    ("src/lib/utils-rl.ts",
     "`RumahLayak_Kamishibai_Nov2026.xlsx`", "`MyHome_Kamishibai_Nov2026.xlsx`"),
    ("src/lib/utils-rl.ts",
     '"RumahLayak_data_Nov2026.json"', '"MyHome_data_Nov2026.json"'),
    # --- API ---
    ("src/app/api/export/xlsx/route.ts",
     '"RumahLayak_Kamishibai_${periode}.xlsx"', '"MyHome_Kamishibai_${periode}.xlsx"'),
    ("src/app/api/export/json/route.ts",
     '"RumahLayak_data_${new Date().toISOString().slice(0, 10)}.json"',
     '"MyHome_data_${new Date().toISOString().slice(0, 10)}.json"'),
    ("src/app/api/health/route.ts",
     '      server: "RumahLayak API v1 (produksi)",',
     '      server: "MyHome API v1 (produksi)",'),
    # --- konfigurasi APK / PWA / shell ---
    ("capacitor.config.ts",
     "// RumahLayak (MyHome) — Konfigurasi APK Android (Capacitor 8)",
     "// MyHome — Konfigurasi APK Android (Capacitor 8)"),
    ("capacitor.config.ts",
     'appName: process.env.APP_NAME || "RumahLayak",',
     'appName: process.env.APP_NAME || "MyHome",'),
    (".github/workflows/build-apk.yml",
     "# RumahLayak (MyHome) — Build APK Android OTOMATIS (OFFLINE-FIRST)",
     "# MyHome — Build APK Android OTOMATIS (OFFLINE-FIRST)"),
    (".github/workflows/build-apk.yml",
     "#   Nilai : nama di bawah ikon + nama file APK (bila kosong: RumahLayak)",
     "#   Nilai : nama di bawah ikon + nama file APK (bila kosong: MyHome)"),
    (".github/workflows/build-apk.yml",
     "# nama file APK, dan judul Release. Bila kosong: RumahLayak.",
     "# nama file APK, dan judul Release. Bila kosong: MyHome."),
    (".github/workflows/build-apk.yml",
     "APP_NAME: ${{ vars.APP_NAME || 'RumahLayak' }}",
     "APP_NAME: ${{ vars.APP_NAME || 'MyHome' }}"),
    (".github/workflows/build-apk.yml",
     "          name: RumahLayak-debug-apk",
     "          name: MyHome-debug-apk"),
    ("public/manifest.webmanifest",
     '"name": "RumahLayak",', '"name": "MyHome",'),
    ("public/manifest.webmanifest",
     '"short_name": "RumahLayak",', '"short_name": "MyHome",'),
    ("www/index.html",
     "<title>RumahLayak</title>", "<title>MyHome</title>"),
    ("www/index.html",
     'alt="Logo RumahLayak"', 'alt="Logo MyHome"'),
    ("www/index.html",
     "<h1>RumahLayak</h1>", "<h1>MyHome</h1>"),
    # --- dokumentasi & nama paket ---
    ("README.md", "# RumahLayak\n", "# MyHome\n"),
    ("DEPLOY.md",
     "# RumahLayak — Panduan Deployment (GitHub + Neon + Vercel)",
     "# MyHome — Panduan Deployment (GitHub + Neon + Vercel)"),
    ("DEPLOY.md", "`RumahLayak-debug-apk`", "`MyHome-debug-apk`"),
    ("DEPLOY.md", "`RumahLayak-v<versi>-debug.apk`", "`MyHome-v<versi>-debug.apk`"),
    ("DEPLOY.md", "`RumahLayak-v0.2.7-debug.apk`", "`MyHome-v0.2.7-debug.apk`"),
    ("DEPLOY.md", '`appName: "RumahLayak"`', '`appName: "MyHome"`'),
    ("DEPLOY.md", "kosong = `RumahLayak`", "kosong = `MyHome`"),
    ("package.json",
     '"name": "nextjs_tailwind_shadcn_ts",', '"name": "myhome",'),
]


def terapkan_rename():
    print("Rename RumahLayak -> MyHome:")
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
    tulis_aset()
    terapkan_rename()
    sapu_sisa()
    print("gambar-aset.py: SELESAI")
