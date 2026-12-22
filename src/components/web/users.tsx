"use client";
import { useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { api, unduhExport } from "@/lib/api";
import { qk, useUsers } from "@/lib/queries";
import { fmtTanggal } from "@/lib/utils-rl";
import { StatCard } from "@/components/rl-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, Check, ChevronDown, ChevronRight, Download, Layers3, Loader2, ShieldCheck, Trash2, TreePalm, UserCheck, Upload, UserPlus, Warehouse, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { MENU_WEB } from "@/components/web/layout";
import type { MasterData } from "@/lib/types";
import type { Role, WebPage } from "@/lib/types";

const ROLE_STYLE: Record<Role, string> = {
  AUDITOR: "bg-forest text-white",
  AUDITEE: "bg-sky-600 text-white",
  ADMIN: "bg-gold text-forest-deep",
};

type BindingIds = { estateId: string | null; kebunId: string | null; afdelingId: string | null; barakId: string | null };

// ============ POHON CENTANG BINDING (multi estate/kebun/afdeling/perumahan) ============
interface SetBinding {
  e: Set<string>;
  k: Set<string>;
  a: Set<string>;
  b: Set<string>;
}

/** Centang satu node (eksplisit). Anak yang cocok tampil "ikut" otomatis oleh resolusi server. */
function toggleNode(kind: "e" | "k" | "a" | "b", id: string, cur: SetBinding): SetBinding {
  const s = new Set(cur[kind]);
  if (s.has(id)) s.delete(id);
  else s.add(id);
  return { ...cur, [kind]: s } as SetBinding;
}

function PohonBinding({ master, sel, setSel }: { master: MasterData; sel: SetBinding; setSel: (s: SetBinding) => void }) {
  const [terbuka, setTerbuka] = useState<Set<string>>(new Set(master.estates.map((e) => e.id)));
  const toggleBuka = (id: string) => {
    const t = new Set(terbuka);
    if (t.has(id)) t.delete(id);
    else t.add(id);
    setTerbuka(t);
  };

  const cb = (aktif: boolean, sebagian: boolean) => ({ checked: aktif ? true : sebagian ? ("indeterminate" as const) : false });

  // ===== CEKLIS SEMUA (ALL) =====
  // Seluruh estate tercentang = semua kebun/afdeling/perumahan di bawahnya ikut terikat
  // (resolusi scope server top-down: estate -> kebun -> afdeling -> barak).
  const semuaEstate = master.estates.length > 0 && master.estates.every((e) => sel.e.has(e.id));
  const jumlahPilihan = sel.e.size + sel.k.size + sel.a.size + sel.b.size;
  const pilihSemua = () => setSel({ e: new Set(master.estates.map((e) => e.id)), k: new Set(), a: new Set(), b: new Set() });
  const kosongkanSemua = () => setSel({ e: new Set(), k: new Set(), a: new Set(), b: new Set() });

  return (
    <div className="rounded-lg border bg-white">
      <div className="flex items-center gap-2 border-b px-2 py-1.5">
        <Checkbox
          id="binding-semua-unit"
          checked={semuaEstate ? true : jumlahPilihan > 0 ? ("indeterminate" as const) : false}
          onCheckedChange={() => (semuaEstate ? kosongkanSemua() : pilihSemua())}
          className="h-3.5 w-3.5"
        />
        <label htmlFor="binding-semua-unit" className="cursor-pointer text-[11px] font-bold text-slate-700">
          Ceklis Semua Unit (ALL)
        </label>
        <span className="rounded bg-forest-soft px-1.5 py-0.5 text-[9.5px] font-bold text-forest">{jumlahPilihan} tercentang</span>
        <button type="button" onClick={kosongkanSemua} className="ml-auto text-[10px] font-bold text-slate-400 hover:underline">
          Kosongkan
        </button>
      </div>
      <div className="max-h-64 overflow-y-auto p-2 thin-scroll">
      {master.estates.map((e) => {
        const kebuns = master.kebuns.filter((k) => k.estateId === e.id);
        const anakTerpilih = kebuns.some((k) => sel.k.has(k.id)) || kebuns.some((k) => master.afdelings.some((a) => a.kebunId === k.id && (sel.a.has(a.id) || master.baraks.some((bb) => bb.afdelingId === a.id && sel.b.has(bb.id)))));
        return (
          <div key={e.id}>
            <div className="flex items-center gap-2 py-1">
              <button onClick={() => toggleBuka(e.id)} aria-label="Buka/tutup estate" className="text-slate-400 hover:text-forest">
                {terbuka.has(e.id) ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              <Checkbox
                id={`e-${e.id}`}
                {...cb(sel.e.has(e.id), !sel.e.has(e.id) && anakTerpilih)}
                onCheckedChange={() => setSel(toggleNode("e", e.id, sel))}
                className="h-3.5 w-3.5"
              />
              <label htmlFor={`e-${e.id}`} className="flex items-center gap-1 text-[12px] font-bold text-slate-700">
                <Building2 className="h-3.5 w-3.5 text-forest" /> {e.nama}
                <span className="text-[9px] font-medium text-slate-400">(semua kebun di bawahnya)</span>
              </label>
            </div>
            {terbuka.has(e.id) && (
              <div className="ml-7 border-l border-slate-200 pl-3">
                {kebuns.map((k) => {
                  const afdelings = master.afdelings.filter((a) => a.kebunId === k.id);
                  const anakK = afdelings.some((a) => sel.a.has(a.id)) || afdelings.some((a) => master.baraks.some((bb) => bb.afdelingId === a.id && sel.b.has(bb.id)));
                  return (
                    <div key={k.id}>
                      <div className="flex items-center gap-2 py-1">
                        <button onClick={() => toggleBuka(k.id)} aria-label="Buka/tutup kebun" className="text-slate-400 hover:text-forest">
                          {terbuka.has(k.id) ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </button>
                        <Checkbox
                          id={`k-${k.id}`}
                          {...cb(sel.k.has(k.id), !sel.k.has(k.id) && anakK)}
                          onCheckedChange={() => setSel(toggleNode("k", k.id, sel))}
                          className="h-3.5 w-3.5"
                        />
                        <label htmlFor={`k-${k.id}`} className="flex items-center gap-1 text-[11.5px] font-semibold text-slate-600">
                          <TreePalm className="h-3.5 w-3.5 text-forest" /> {k.nama}
                        </label>
                      </div>
                      {terbuka.has(k.id) && (
                        <div className="ml-6 border-l border-slate-200 pl-3">
                          {afdelings.map((a) => {
                            const baraks = master.baraks.filter((bb) => bb.afdelingId === a.id);
                            const anakA = baraks.some((bb) => sel.b.has(bb.id));
                            return (
                              <div key={a.id}>
                                <div className="flex items-center gap-2 py-1">
                                  <button onClick={() => toggleBuka(a.id)} aria-label="Buka/tutup afdeling" className="text-slate-400 hover:text-forest">
                                    {baraks.length > 0 ? (terbuka.has(a.id) ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />) : <span className="inline-block h-3.5 w-3.5" />}
                                  </button>
                                  <Checkbox
                                    id={`a-${a.id}`}
                                    {...cb(sel.a.has(a.id), !sel.a.has(a.id) && anakA)}
                                    onCheckedChange={() => setSel(toggleNode("a", a.id, sel))}
                                    className="h-3.5 w-3.5"
                                  />
                                  <label htmlFor={`a-${a.id}`} className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                                    <Layers3 className="h-3.5 w-3.5 text-forest" /> {a.nama}
                                  </label>
                                </div>
                                {terbuka.has(a.id) && baraks.length > 0 && (
                                  <div className="ml-6 border-l border-slate-200 pl-3">
                                    {baraks.map((bb) => (
                                      <div key={bb.id} className="flex items-center gap-2 py-0.5">
                                        <Checkbox
                                          id={`b-${bb.id}`}
                                          {...cb(sel.b.has(bb.id), false)}
                                          onCheckedChange={() => setSel(toggleNode("b", bb.id, sel))}
                                          className="h-3.5 w-3.5"
                                        />
                                        <label htmlFor={`b-${bb.id}`} className="flex items-center gap-1 text-[10.5px] text-slate-500">
                                          <Warehouse className="h-3 w-3 text-forest" /> {bb.nama}
                                        </label>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {master.estates.length === 0 && <p className="p-2 text-[11px] text-slate-400">Belum ada estate pada data master.</p>}
      </div>
    </div>
  );
}

function jadiPayload(sel: SetBinding): BindingIds[] {
  const out: BindingIds[] = [];
  sel.e.forEach((id) => out.push({ estateId: id, kebunId: null, afdelingId: null, barakId: null }));
  sel.k.forEach((id) => out.push({ estateId: null, kebunId: id, afdelingId: null, barakId: null }));
  sel.a.forEach((id) => out.push({ estateId: null, kebunId: null, afdelingId: id, barakId: null }));
  sel.b.forEach((id) => out.push({ estateId: null, kebunId: null, afdelingId: null, barakId: id }));
  return out;
}

function dariIds(ids: BindingIds[] | undefined): SetBinding {
  const sel: SetBinding = { e: new Set(), k: new Set(), a: new Set(), b: new Set() };
  (ids ?? []).forEach((b) => {
    if (b.estateId) sel.e.add(b.estateId);
    if (b.kebunId) sel.k.add(b.kebunId);
    if (b.afdelingId) sel.a.add(b.afdelingId);
    if (b.barakId) sel.b.add(b.barakId);
  });
  return sel;
}

// ---------- Pilihan akses menu portal web (dipakai dialog tambah & ubah) ----------
const SEMUA_MENU_WEB: WebPage[] = MENU_WEB.map((m) => m.id);

/** Buang menu yang tidak sesuai peran (terkunci) dari kumpulan pilihan. */
function menuValidUntuk(role: Role, ids: Iterable<WebPage>): Set<WebPage> {
  return new Set(
    [...ids].filter((id) => {
      const m = MENU_WEB.find((x) => x.id === id);
      return !!m && !(m.adminOnly && role !== "ADMIN") && !(m.bukanAuditee && role === "AUDITEE");
    }),
  );
}

function toggleMenu(id: WebPage, cur: Set<WebPage>): Set<WebPage> {
  const s = new Set(cur);
  if (s.has(id)) s.delete(id);
  else s.add(id);
  return s;
}

function PilihMenuWeb({ sel, setSel, role }: { sel: Set<WebPage>; setSel: (s: Set<WebPage>) => void; role: Role }) {
  return (
    <div>
      <div className="flex items-center justify-between">
        <Label className="text-[11px]">Akses Menu Portal Web</Label>
        <div className="flex items-center gap-2">
          <span className="rounded bg-forest-soft px-1.5 py-0.5 text-[9.5px] font-bold text-forest">{sel.size}/{SEMUA_MENU_WEB.length} menu</span>
          <button type="button" onClick={() => setSel(new Set(SEMUA_MENU_WEB))} className="text-[10px] font-bold text-forest hover:underline">Cek Semua</button>
          <button type="button" onClick={() => setSel(menuValidUntuk(role, []))} className="text-[10px] font-bold text-slate-400 hover:underline">Kosongkan</button>
        </div>
      </div>
      <div className="mt-1 grid gap-1.5 sm:grid-cols-2">
        {MENU_WEB.map((m) => {
          const terkunci = (m.adminOnly && role !== "ADMIN") || (m.bukanAuditee && role === "AUDITEE");
          return (
            <label key={m.id} className={cn("flex items-center gap-2 rounded-lg border px-2.5 py-1.5 transition", sel.has(m.id) ? "border-forest/40 bg-forest-soft/50" : "border-slate-200 bg-white", terkunci && "opacity-50")}>
              <Checkbox checked={sel.has(m.id)} disabled={terkunci} onCheckedChange={() => setSel(toggleMenu(m.id, sel))} className="h-3.5 w-3.5" />
              <span className="shrink-0 text-forest">{m.icon}</span>
              <span className="min-w-0 text-[11px] font-semibold text-slate-700">
                {m.label}
                {terkunci && <span className="ml-1 text-[9px] font-medium text-slate-400">{m.adminOnly ? "(khusus ADMIN)" : "(bukan AUDITEE)"}</span>}
              </span>
            </label>
          );
        })}
      </div>
      <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
        Tentukan halaman portal web yang boleh dibuka user ini — menu yang tidak sesuai peran terkunci otomatis.
      </p>
    </div>
  );
}

// ============ HALAMAN PENDAFTARAN USER ============
export function WebUsers() {
  const { master } = useStore();
  const { data: users = [], isLoading } = useUsers(true);
  const qc = useQueryClient();
  const pending = users.filter((u) => u.status === "PENDING");
  const aktif = users.filter((u) => u.status === "ACTIVE");

  const [open, setOpen] = useState(false);
  const [nama, setNama] = useState("");
  const [jabatan, setJabatan] = useState("");
  const [sandi, setSandi] = useState("");
  const [role, setRole] = useState<Role>("AUDITEE");
  const [sel, setSel] = useState<SetBinding>({ e: new Set(), k: new Set(), a: new Set(), b: new Set() });
  const [menyimpan, setMenyimpan] = useState(false);
  const [menuSel, setMenuSel] = useState<Set<WebPage>>(new Set(SEMUA_MENU_WEB));

  // Dialog UBAH DATA user eksisting (nama, jabatan, role, kata sandi, binding)
  const [editTarget, setEditTarget] = useState<{ id: string; nama: string; role: string } | null>(null);
  const [editNama, setEditNama] = useState("");
  const [editJabatan, setEditJabatan] = useState("");
  const [editRole, setEditRole] = useState<Role>("AUDITEE");
  const [editSandi, setEditSandi] = useState("");
  const [selEdit, setSelEdit] = useState<SetBinding>({ e: new Set(), k: new Set(), a: new Set(), b: new Set() });
  const [menuSelEdit, setMenuSelEdit] = useState<Set<WebPage>>(new Set(SEMUA_MENU_WEB));

  // Dialog HAPUS user permanen (tombol di kolom Aksi tabel)
  const [hapusTarget, setHapusTarget] = useState<{ id: string; nama: string; username: string } | null>(null);
  const [menghapus, setMenghapus] = useState(false);

  // Unggah user massal dari template XLSX
  const inputFile = useRef<HTMLInputElement>(null);
  const [mengunggah, setMengunggah] = useState(false);

  const unduhTemplate = async () => {
    try {
      await unduhExport("/api/users/template", "template-user-rumahkita.xlsx");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const unggah = async (file: File) => {
    setMengunggah(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api.upload<{ dibuat: { nama: string; username: string }[] }>("/api/users/import", fd);
      qc.invalidateQueries({ queryKey: qk.users });
      qc.invalidateQueries({ queryKey: qk.aktivitas });
      toast.success(`${res.dibuat.length} user ditambahkan — nama pengguna tampil di Daftar Pengguna`, { duration: 15000 });
    } catch (e) {
      toast.error((e as Error).message, { duration: 30000 });
    } finally {
      setMengunggah(false);
    }
  };

  // Filter nama, halaman (10 baris) & hapus banyak
  const PER_HALAMAN = 10;
  const [cari, setCari] = useState("");
  const [halaman, setHalaman] = useState(1);
  const [dipilih, setDipilih] = useState<Set<string>>(new Set());
  const [konfirmasiBanyak, setKonfirmasiBanyak] = useState(false);
  const [menghapusBanyak, setMenghapusBanyak] = useState(false);

  const q = cari.trim().toLowerCase();
  const tersaring = users.filter((u) => !q || u.nama.toLowerCase().includes(q) || u.username.toLowerCase().includes(q));
  const jumlahHalaman = Math.max(1, Math.ceil(tersaring.length / PER_HALAMAN));
  const halamanAktif = Math.min(halaman, jumlahHalaman); // tetap valid setelah data berkurang
  const awal = (halamanAktif - 1) * PER_HALAMAN;
  const tampil = tersaring.slice(awal, awal + PER_HALAMAN);
  // ADMIN tidak bisa dihapus dari tabel; yang dihapus hanya pilihan yang lolos filter
  const bisaDipilih = tersaring.filter((u) => u.role !== "ADMIN");
  const terpilih = bisaDipilih.filter((u) => dipilih.has(u.id));
  const semuaTerpilih = bisaDipilih.length > 0 && terpilih.length === bisaDipilih.length;

  const pilihSemua = () => setDipilih(semuaTerpilih ? new Set() : new Set(bisaDipilih.map((u) => u.id)));
  const pilihSatu = (id: string) => {
    const s = new Set(dipilih);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setDipilih(s);
  };

  const hapusBanyak = async () => {
    setMenghapusBanyak(true);
    const gagal: string[] = [];
    // Satu per satu: server menolak akun yang masih punya data pemeriksaan/temuan
    for (const u of terpilih) {
      try {
        await api.del(`/api/users/${u.id}`);
      } catch (e) {
        gagal.push((e as Error).message);
      }
    }
    qc.invalidateQueries({ queryKey: qk.users });
    qc.invalidateQueries({ queryKey: qk.aktivitas });
    const berhasil = terpilih.length - gagal.length;
    if (berhasil) toast.success(`${berhasil} akun dihapus permanen`);
    if (gagal.length) toast.error(`${gagal.length} akun tidak dihapus. ${gagal.slice(0, 3).join(" | ")}`, { duration: 30000 });
    setDipilih(new Set());
    setKonfirmasiBanyak(false);
    setMenghapusBanyak(false);
  };

  const totalPilihan = sel.e.size + sel.k.size + sel.a.size + sel.b.size;
  const totalEditPilihan = selEdit.e.size + selEdit.k.size + selEdit.a.size + selEdit.b.size;

  const bukaDialogBaru = () => {
    setNama("");
    setJabatan("");
    setSandi("");
    setRole("AUDITEE");
    setSel({ e: new Set(), k: new Set(), a: new Set(), b: new Set() });
    setMenuSel(new Set(SEMUA_MENU_WEB));
    setOpen(true);
  };

  const simpan = async () => {
    if (!nama.trim() || !jabatan.trim()) {
      toast.error("Nama dan jabatan wajib diisi");
      return;
    }
    if (sandi.trim().length < 6) {
      toast.error("Kata sandi wajib dibuat saat pendaftaran — minimal 6 karakter");
      return;
    }
    if (role !== "ADMIN" && totalPilihan === 0) {
      toast.error("Centang minimal satu estate/kebun/afdeling/perumahan — user diikat pada unit terdaftar");
      return;
    }
    if (menuSel.size === 0) {
      toast.error("Pilih minimal satu menu portal web yang boleh dibuka user ini");
      return;
    }
    setMenyimpan(true);
    try {
      const res = await api.post<{ user: { username: string }; sandiAwal: string }>("/api/users", {
        nama: nama.trim(),
        jabatan: jabatan.trim(),
        role,
        password: sandi.trim(),
        bindings: jadiPayload(sel),
        menuAkses: [...menuSel],
      });
      qc.invalidateQueries({ queryKey: qk.users });
      qc.invalidateQueries({ queryKey: qk.aktivitas });
      toast.success(`User ${nama} ditambahkan sebagai ${role}. Nama pengguna untuk login: ${res.user.username} — sandi: ${res.sandiAwal}`, { duration: 30000 });
      setOpen(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMenyimpan(false);
    }
  };

  /** Buka dialog UBAH DATA — semua isian diprefill dari data user terpilih. */
  const bukaUbah = (u: { id: string; nama: string; jabatan?: string; role: string; bindingIds?: BindingIds[]; menuAkses?: string | null }) => {
    setEditTarget({ id: u.id, nama: u.nama, role: u.role });
    setEditNama(u.nama);
    setEditJabatan(u.jabatan ?? "");
    setEditRole((u.role as Role) ?? "AUDITEE");
    setEditSandi("");
    setSelEdit(dariIds(u.bindingIds));
    const menuUser = (u.menuAkses ?? "").split(",").map((s) => s.trim()).filter(Boolean) as WebPage[];
    const menuValid = menuValidUntuk((u.role as Role) ?? "AUDITEE", menuUser);
    setMenuSelEdit(menuValid.size ? menuValid : new Set(menuValidUntuk((u.role as Role) ?? "AUDITEE", SEMUA_MENU_WEB)));
  };

  /** Simpan perubahan data user (PATCH /api/users/[id]): nama, jabatan,
   *  role, kata sandi baru (opsional), binding unit & akses menu web. */
  const simpanEdit = async () => {
    if (!editTarget) return;
    if (!editNama.trim()) {
      toast.error("Nama tidak boleh kosong");
      return;
    }
    if (!editJabatan.trim()) {
      toast.error("Jabatan wajib diisi");
      return;
    }
    if (editSandi.trim() && editSandi.trim().length < 6) {
      toast.error("Kata sandi baru minimal 6 karakter");
      return;
    }
    if (editRole !== "ADMIN" && totalEditPilihan === 0) {
      toast.error("User lapangan wajib punya minimal satu binding unit");
      return;
    }
    if (menuSelEdit.size === 0) {
      toast.error("Pilih minimal satu menu portal web yang boleh dibuka user ini");
      return;
    }
    setMenyimpan(true);
    try {
      await api.patch(`/api/users/${editTarget.id}`, {
        nama: editNama.trim(),
        jabatan: editJabatan.trim(),
        role: editRole,
        ...(editSandi.trim() ? { password: editSandi.trim() } : {}),
        bindings: editRole === "ADMIN" ? [] : jadiPayload(selEdit),
        menuAkses: [...menuSelEdit],
      });
      qc.invalidateQueries({ queryKey: qk.users });
      qc.invalidateQueries({ queryKey: qk.aktivitas });
      toast.success(`Data user ${editNama} diperbarui${editSandi.trim() ? " — kata sandi baru berlaku pada login berikutnya" : ""}`);
      setEditTarget(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMenyimpan(false);
    }
  };

  const setStatus = async (id: string, status: "ACTIVE" | "REJECTED", namaU: string) => {
    try {
      await api.patch(`/api/users/${id}`, { status });
      qc.invalidateQueries({ queryKey: qk.users });
      qc.invalidateQueries({ queryKey: qk.aktivitas });
      toast.success(status === "ACTIVE" ? `${namaU} disetujui — akun aktif` : `${namaU} ditolak`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  /** HAPUS PERMANEN akun user (API DELETE /api/users/[id]) —
   *  server menolak bila akun masih terkait data pemeriksaan/temuan. */
  const hapusUser = async () => {
    if (!hapusTarget) return;
    setMenghapus(true);
    try {
      await api.del(`/api/users/${hapusTarget.id}`);
      qc.invalidateQueries({ queryKey: qk.users });
      qc.invalidateQueries({ queryKey: qk.aktivitas });
      toast.success(`Akun ${hapusTarget.nama} dihapus permanen dari sistem`);
      setHapusTarget(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMenghapus(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Responsif: 1 kolom di layar sempit, 3 kolom di layar lebar —
          dulu grid-cols-3 paksaan membuat kartu terpotong di kanan. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard title="Total Pengguna" value={users.length} icon={<UserPlus className="h-4 w-4" />} />
        <StatCard title="Aktif" value={aktif.length} sub="auditor, auditee & admin" icon={<UserCheck className="h-4 w-4" />} accent="sky" />
        <StatCard title="Menunggu Persetujuan" value={pending.length} sub="perlu keputusan admin" icon={<ShieldCheck className="h-4 w-4" />} accent="gold" />
      </div>

      {pending.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-amber-800">Persetujuan Pendaftaran ({pending.length})</h3>
          <p className="text-[11px] text-amber-700">Pengguna yang mendaftar perlu disetujui admin sebelum akses aktif. Binding unit mengikuti data pendaftaran.</p>
          <div className="mt-3 grid gap-2 md:grid-cols-3">
            {pending.map((u) => (
              <div key={u.id} className="rounded-lg border border-amber-200 bg-white p-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-forest text-[11px] font-bold text-white">{u.nama.split(" ").map((w) => w[0]).join("")}</span>
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-bold text-slate-800">{u.nama}</p>
                    <p className="truncate text-[10px] text-slate-500">{u.jabatan}</p>
                  </div>
                  <span className={cn("ml-auto rounded px-1.5 py-0.5 text-[9px] font-bold", ROLE_STYLE[u.role])}>{u.role}</span>
                </div>
                <p className="mt-1.5 truncate text-[10px] text-slate-400">@{u.username}</p>
                <p className="text-[10px] text-slate-400">Mendaftar: {fmtTanggal(u.createdAt)}</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" onClick={() => setStatus(u.id, "ACTIVE", u.nama)} className="h-8 flex-1 bg-forest text-[11px] hover:bg-forest-deep">
                    <Check className="mr-1 h-3.5 w-3.5" /> Setujui
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setStatus(u.id, "REJECTED", u.nama)} className="h-8 flex-1 border-red-200 text-[11px] text-red-600">
                    <X className="mr-1 h-3.5 w-3.5" /> Tolak
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13px] font-bold text-slate-800">Daftar Pengguna</h3>
            <p className="text-[11px] text-slate-500">Pendaftaran hanya oleh admin — tanpa email, kata sandi dibuat saat pendaftaran; user bisa diberi lebih dari satu estate/kebun/afdeling/perumahan (centang)</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={unduhTemplate} className="text-[12px] font-semibold text-forest">
            <Download className="mr-1.5 h-4 w-4" /> Unduh Template
          </Button>
          <Button variant="outline" disabled={mengunggah} onClick={() => inputFile.current?.click()} className="text-[12px] font-semibold text-forest">
            {mengunggah ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />} Upload User
          </Button>
          <input
            ref={inputFile}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ""; // file yang sama bisa dipilih lagi
              if (f) unggah(f);
            }}
          />
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button onClick={bukaDialogBaru} className="bg-forest text-[12px] font-semibold hover:bg-forest-deep"><UserPlus className="mr-1.5 h-4 w-4" /> Tambah User</Button>
            </DialogTrigger>
            <DialogContent className="rounded-xl sm:max-w-[520px]">
              <DialogHeader>
                <DialogTitle className="text-[15px]">Tambah Pengguna Baru</DialogTitle>
                <DialogDescription className="text-[12px]">
                  Tanpa email — nama pengguna dibuat otomatis dari nama. Akun langsung aktif; <b>kata sandi dibuat sendiri di form ini</b> (minimal 6 karakter). Centang unit yang boleh diakses — boleh lebih dari satu (centang induk mencakup seluruh isinya; centang level lebih rinci untuk membatasi).
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-3 py-2">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-[11px]">Nama Lengkap</Label>
                    <Input value={nama} onChange={(e) => setNama(e.target.value)} className="mt-1 h-9 text-[12px]" placeholder="cth: Samsul Bahri" />
                  </div>
                  <div>
                    <Label className="text-[11px]">Jabatan</Label>
                    <Input value={jabatan} onChange={(e) => setJabatan(e.target.value)} className="mt-1 h-9 text-[12px]" placeholder="cth: Asisten Afdeling I" />
                  </div>
                </div>
                <div>
                  <Label className="text-[11px]">Role / Akses</Label>
                  <Select value={role} onValueChange={(v) => { const r = v as Role; setRole(r); setMenuSel((cur) => menuValidUntuk(r, cur)); }}>
                    <SelectTrigger className="mt-1 h-9 text-[12px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AUDITOR">AUDITOR — pemeriksa</SelectItem>
                      <SelectItem value="AUDITEE">AUDITEE — tindak lanjut</SelectItem>
                      <SelectItem value="ADMIN">ADMIN — portal web</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-[11px]">Kata Sandi (wajib)</Label>
                  <Input type="password" value={sandi} onChange={(e) => setSandi(e.target.value)} className="mt-1 h-9 text-[12px]" placeholder="Minimal 6 karakter — dibuat oleh admin, catat untuk user" />
                </div>
                <PilihMenuWeb sel={menuSel} setSel={setMenuSel} role={role} />
                {role !== "ADMIN" ? (
                  <div>
                    <div className="flex items-center justify-between">
                      <Label className="text-[11px]">Binding Unit (boleh pilih banyak)</Label>
                      <span className="rounded bg-forest-soft px-1.5 py-0.5 text-[9.5px] font-bold text-forest">{totalPilihan} tercentang</span>
                    </div>
                    {master ? (
                      <div className="mt-1">
                        <PohonBinding master={master} sel={sel} setSel={setSel} />
                      </div>
                    ) : (
                      <p className="mt-1 text-[11px] text-slate-400">Memuat data master...</p>
                    )}
                  </div>
                ) : (
                  <div className="rounded-md border bg-slate-50 px-2.5 py-2 text-[11px] text-slate-500">ADMIN corporate — tanpa binding (melihat seluruh kebun)</div>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)} className="h-9 text-[12px]">Batal</Button>
                <Button onClick={simpan} disabled={menyimpan} className="h-9 bg-forest text-[12px] hover:bg-forest-deep">
                  {menyimpan ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null} Simpan User
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Input
            value={cari}
            onChange={(e) => { setCari(e.target.value); setHalaman(1); setDipilih(new Set()); }}
            placeholder="Cari nama atau nama pengguna..."
            className="h-9 w-full text-[12px] sm:w-72"
          />
          {terpilih.length > 0 && (
            <Button variant="outline" onClick={() => setKonfirmasiBanyak(true)} className="h-9 border-red-200 text-[12px] text-red-600 hover:bg-red-50">
              <Trash2 className="mr-1.5 h-4 w-4" /> Hapus Terpilih ({terpilih.length})
            </Button>
          )}
        </div>

        <div className="mt-3 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50">
                <TableHead className="w-8">
                  <Checkbox
                    aria-label="Pilih semua user"
                    checked={semuaTerpilih ? true : terpilih.length ? "indeterminate" : false}
                    onCheckedChange={pilihSemua}
                  />
                </TableHead>
                <TableHead className="text-[11px]">Nama</TableHead>
                <TableHead className="text-[11px]">Nama Pengguna</TableHead>
                <TableHead className="text-[11px]">Role</TableHead>
                <TableHead className="text-[11px]">Akses Menu</TableHead>
                <TableHead className="text-[11px]">Jabatan</TableHead>
                <TableHead className="text-[11px]">Terdaftar</TableHead>
                <TableHead className="text-[11px]">Status</TableHead>
                <TableHead className="text-[11px]">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow><TableCell colSpan={9} className="py-6 text-center text-[12px] text-slate-400"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Memuat...</TableCell></TableRow>
              )}
              {!isLoading && !tersaring.length && (
                <TableRow><TableCell colSpan={9} className="py-6 text-center text-[12px] text-slate-400">Tidak ada user yang cocok</TableCell></TableRow>
              )}
              {tampil.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    {u.role !== "ADMIN" && (
                      <Checkbox aria-label={`Pilih ${u.nama}`} checked={dipilih.has(u.id)} onCheckedChange={() => pilihSatu(u.id)} />
                    )}
                  </TableCell>
                  <TableCell className="text-[12px] font-semibold text-slate-700">{u.nama}</TableCell>
                  <TableCell className="font-mono text-[11.5px] text-slate-500">@{u.username}</TableCell>
                  <TableCell><span className={cn("rounded px-1.5 py-0.5 text-[10px] font-bold", ROLE_STYLE[u.role])}>{u.role}</span></TableCell>
                  <TableCell className="whitespace-normal text-[11px] text-slate-500">
                    {u.menuAkses ? `${u.menuAkses.split(",").filter(Boolean).length} menu dipilih` : "Semua (default peran)"}
                  </TableCell>
                  <TableCell className="whitespace-normal text-[11.5px] text-slate-600">{u.jabatan}</TableCell>
                  <TableCell className="text-[11.5px] text-slate-500">{fmtTanggal(u.createdAt)}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={cn("text-[10px]", u.status === "ACTIVE" ? "border-green-200 bg-green-50 text-green-700" : u.status === "PENDING" ? "border-amber-200 bg-amber-50 text-amber-700" : "border-red-200 bg-red-50 text-red-600")}>
                      {u.status === "ACTIVE" ? "AKTIF" : u.status === "PENDING" ? "MENUNGGU" : "DITOLAK"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {u.role !== "ADMIN" && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[10px] text-forest"
                          onClick={() => bukaUbah(u)}
                        >
                          Ubah
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 border-red-200 px-2 text-[10px] text-red-600 hover:bg-red-50"
                          onClick={() => setHapusTarget({ id: u.id, nama: u.nama, username: u.username })}
                        >
                          <Trash2 className="mr-1 h-3 w-3" /> Hapus
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            {tersaring.length ? `${awal + 1}–${awal + tampil.length} dari ${tersaring.length} user` : "0 user"}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" className="h-8 text-[11px]" disabled={halamanAktif <= 1} onClick={() => setHalaman(halamanAktif - 1)}>
              Sebelumnya
            </Button>
            <span>Halaman {halamanAktif} / {jumlahHalaman}</span>
            <Button size="sm" variant="outline" className="h-8 text-[11px]" disabled={halamanAktif >= jumlahHalaman} onClick={() => setHalaman(halamanAktif + 1)}>
              Selanjutnya
            </Button>
          </div>
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
          Tombol <b>Ubah</b> mengubah data akun (nama, jabatan, role, binding unit, kata sandi, akses menu web). Tombol <b>Hapus</b> menghapus akun secara permanen (hanya akun tanpa data pemeriksaan/temuan). Akun yang masih terkait data sebaiknya nonaktifkan lewat status DITOLAK agar riwayat papan &amp; audit trail tetap utuh.
        </p>
      </div>

      {/* Konfirmasi HAPUS banyak user */}
      <AlertDialog open={konfirmasiBanyak} onOpenChange={(v) => !menghapusBanyak && setKonfirmasiBanyak(v)}>
        <AlertDialogContent className="rounded-xl sm:max-w-[430px]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[15px]">Hapus {terpilih.length} akun?</AlertDialogTitle>
            <AlertDialogDescription className="text-[12px]">
              Akun terpilih beserta binding unitnya dihapus permanen dan tidak dapat dibatalkan. Akun yang masih terkait data pemeriksaan/temuan tidak akan dihapus.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={menghapusBanyak} className="h-9 text-[12px]">Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); hapusBanyak(); }}
              disabled={menghapusBanyak}
              className="h-9 bg-red-600 text-[12px] hover:bg-red-700"
            >
              {menghapusBanyak ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-1 h-3.5 w-3.5" />}
              {menghapusBanyak ? "Menghapus..." : "Ya, Hapus Permanen"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog konfirmasi HAPUS user permanen */}
      <AlertDialog open={!!hapusTarget} onOpenChange={(v) => !v && setHapusTarget(null)}>
        <AlertDialogContent className="rounded-xl sm:max-w-[430px]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[15px]">Hapus Akun — {hapusTarget?.nama}?</AlertDialogTitle>
            <AlertDialogDescription className="text-[12px]">
              Akun <b>@{hapusTarget?.username}</b> beserta binding unitnya akan dihapus permanen dari sistem. Tindakan ini tidak dapat dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-9 text-[12px]">Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={hapusUser}
              disabled={menghapus}
              className="h-9 bg-red-600 text-[12px] hover:bg-red-700"
            >
              {menghapus ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-1 h-3.5 w-3.5" />}
              {menghapus ? "Menghapus..." : "Ya, Hapus Permanen"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog UBAH DATA user eksisting — nama, jabatan, role, kata sandi & binding */}
      <Dialog open={!!editTarget} onOpenChange={(v) => !v && setEditTarget(null)}>
        <DialogContent className="rounded-xl sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="text-[15px]">Ubah Data User — {editTarget?.nama}</DialogTitle>
            <DialogDescription className="text-[12px]">
              Perbarui nama, jabatan, role, binding unit, atau ganti kata sandi. Biarkan kolom kata sandi kosong bila tidak ingin mengganti; perubahan berlaku pada login berikutnya.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-[11px]">Nama Lengkap</Label>
                <Input value={editNama} onChange={(e) => setEditNama(e.target.value)} className="mt-1 h-9 text-[12px]" />
              </div>
              <div>
                <Label className="text-[11px]">Jabatan</Label>
                <Input value={editJabatan} onChange={(e) => setEditJabatan(e.target.value)} className="mt-1 h-9 text-[12px]" />
              </div>
            </div>
            <div>
              <Label className="text-[11px]">Role / Akses</Label>
              <Select value={editRole} onValueChange={(v) => { const r = v as Role; setEditRole(r); setMenuSelEdit((cur) => menuValidUntuk(r, cur)); }}>
                <SelectTrigger className="mt-1 h-9 text-[12px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="AUDITOR">AUDITOR — pemeriksa</SelectItem>
                  <SelectItem value="AUDITEE">AUDITEE — tindak lanjut</SelectItem>
                  <SelectItem value="ADMIN">ADMIN — portal web</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {editRole !== "ADMIN" ? (
              <div>
                <div className="flex items-center justify-between">
                  <Label className="text-[11px]">Binding Unit (boleh pilih banyak)</Label>
                  <span className="rounded bg-forest-soft px-1.5 py-0.5 text-[9.5px] font-bold text-forest">{totalEditPilihan} tercentang</span>
                </div>
                {master ? (
                  <div className="mt-1">
                    <PohonBinding master={master} sel={selEdit} setSel={setSelEdit} />
                  </div>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-400">Memuat data master...</p>
                )}
              </div>
            ) : (
              <div className="rounded-md border bg-slate-50 px-2.5 py-2 text-[11px] text-slate-500">ADMIN corporate — tanpa binding (melihat seluruh kebun)</div>
            )}
            <div>
              <Label className="text-[11px]">Kata Sandi Baru (opsional)</Label>
              <Input type="password" value={editSandi} onChange={(e) => setEditSandi(e.target.value)} className="mt-1 h-9 text-[12px]" placeholder="Kosongkan bila tidak diganti — minimal 6 karakter" />
            </div>
            <PilihMenuWeb sel={menuSelEdit} setSel={setMenuSelEdit} role={editRole} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)} className="h-9 text-[12px]">Batal</Button>
            <Button onClick={simpanEdit} disabled={menyimpan} className="h-9 bg-forest text-[12px] hover:bg-forest-deep">
              {menyimpan ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null} Simpan Perubahan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
