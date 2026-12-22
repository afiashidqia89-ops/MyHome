"use client";
import { useStore } from "@/lib/store";
import { api, clearToken } from "@/lib/api";
import { LogoMark } from "@/components/mobile/screens-core";
import { cn } from "@/lib/utils";
import { ClipboardCheck, ClipboardList, LayoutDashboard, LogOut, MapPinned, Settings, Table2, UserPlus } from "lucide-react";
import type { WebPage } from "@/lib/types";

// ---------- Menu web per peran (fungsi & kebutuhan masing-masing) ----------
// adminOnly  : hanya ADMIN corporate
// bukanAuditee : disembunyikan dari AUDITEE (alat perencanaan inspeksi auditor)
export const MENU_WEB: { id: WebPage; label: string; icon: React.ReactNode; desc: string; descAuditee?: string; adminOnly?: boolean; bukanAuditee?: boolean }[] = [
  { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" />, desc: "Ringkasan kinerja kelayakan", descAuditee: "Tugas tindak lanjut saya" },
  { id: "detail", label: "Detail Pemeriksaan", icon: <ClipboardCheck className="h-4 w-4" />, desc: "Rincian hasil inspeksi & status perbaikan" },
  { id: "rekap", label: "Rekap Report", icon: <ClipboardList className="h-4 w-4" />, desc: "Papan Rekap Kamishibai" },
  { id: "peta", label: "Peta Lokasi", icon: <MapPinned className="h-4 w-4" />, desc: "Sebaran titik pemeriksaan GPS", bukanAuditee: true },
  { id: "master", label: "Data Master", icon: <Table2 className="h-4 w-4" />, desc: "Kelola estate, kebun, afdeling & perumahan", adminOnly: true },
  { id: "users", label: "Pendaftaran User", icon: <UserPlus className="h-4 w-4" />, desc: "Kelola akses & binding kebun", adminOnly: true },
  { id: "pengaturan", label: "Pengaturan", icon: <Settings className="h-4 w-4" />, desc: "Profil, ganti sandi & info aplikasi" },
];

/** Menu portal web per peran + pembatasan akses menu (menuAkses user —
 *  dipilih admin saat pendaftaran/ubah data). menuAkses null/kosong =
 *  ikut default peran; berisi id halaman ("dashboard,detail,...") =
 *  hanya halaman tersebut yang tampil (tetap dicek peran). */
export function menuWebPerPeran(role: string | undefined, menuAkses?: string | null) {
  const diizinkan = new Set((menuAkses ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  const dibatasi = diizinkan.size > 0;
  return MENU_WEB.filter((m) => {
    if (m.adminOnly && role !== "ADMIN") return false;
    if (m.bukanAuditee && role === "AUDITEE") return false;
    if (dibatasi && !diizinkan.has(m.id)) return false;
    return true;
  });
}

export function WebLayout({ children }: { children: React.ReactNode }) {
  const { webPage, setWebPage, session, master } = useStore();
  const auditee = session?.role === "AUDITEE";
  const menu = menuWebPerPeran(session?.role, session?.menuAkses);
  const aktif = menu.find((m) => m.id === webPage) ?? menu[0];

  /** Keluar sesi: panggil logout server, bersihkan token Bearer lokal,
   *  muat ulang halaman → kembali ke sampul login portal web. */
  const keluar = async () => {
    try { await api.post("/api/auth/logout"); } catch { /* abaikan — token tetap dibuang */ }
    clearToken();
    window.location.reload();
  };

  return (
    <div className="flex min-h-screen min-w-0 flex-col bg-[#F5F7F4]">
      <div className="relative bg-forest-deep bg-cover bg-center text-white" style={{ backgroundImage: "url(/login-cover.jpg)" }}>
        <div className="absolute inset-0 bg-gradient-to-r from-forest-deep/95 via-forest-deep/80 to-forest-deep/45" />
        <header className="relative flex flex-wrap items-center gap-3 px-4 py-4 md:px-10">
          <div className="flex items-center gap-2.5">
            <LogoMark size={34} />
            <p className="text-[17px] font-bold">RumahKita</p>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <div className="text-right">
              <p className="text-[12px] font-semibold">{session?.nama}</p>
              <p className="text-[10px] text-white/70">{session?.role} • {session?.jabatan}</p>
            </div>
            <button onClick={keluar} aria-label="Keluar dari Portal" title="Keluar dari Portal" className="rounded-full border border-white/30 p-2.5 transition hover:bg-white/15">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          <nav className="flex w-full gap-1 overflow-x-auto pb-1 thin-scroll">
            {menu.map((m) => (
              <button
                key={m.id}
                onClick={() => setWebPage(m.id)}
                className={cn("flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[12px] font-semibold transition", webPage === m.id ? "bg-white text-forest-deep" : "text-white/85 hover:bg-white/15")}
              >
                {m.icon}
                {m.label}
              </button>
            ))}
          </nav>
        </header>
        <div className="relative px-4 pb-10 pt-4 md:px-10">
          <h1 className="text-[28px] font-medium tracking-tight md:text-[34px]">{aktif?.label}</h1>
          <p className="mt-1 text-[12px] text-white/80">{auditee && aktif?.descAuditee ? aktif.descAuditee : aktif?.desc} — Periode {master?.periodeAktif ?? ""}</p>
        </div>
      </div>

        <main className="min-w-0 flex-1 p-4 md:px-10 md:py-6">{children}</main>
        <footer className="mt-auto border-t bg-white px-6 py-3 text-center text-[10px] text-slate-400">
          RumahKita — Sistem pemeriksaan kelayakan perumahan & fasilitas karyawan • Stack: Next.js + PostgreSQL (Neon) + Vercel + Capacitor
        </footer>
    </div>
  );
}
