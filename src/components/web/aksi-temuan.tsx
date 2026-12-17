"use client";
// ============================================================
// Aksi temuan di PORTAL WEB — dulu portal web hanya bisa MELIHAT
// temuan (tindak lanjut & verifikasi hanya ada di APK). Kini:
//   • Auditee : "Mulai Kerjakan" + "Kirim Bukti Perbaikan"
//   • Auditor : "Verifikasi & Tutup Temuan"
// Aturan hak akses sama dengan APK: server yang memutuskan
// (bisaFollowUp dari binding unit; verifikasi hanya AUDITOR/ADMIN).
// ============================================================
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { lokasiSaatIni } from "@/lib/perangkat";
import { fmtKoor } from "@/lib/utils-rl";
import { qk, useRefresh } from "@/lib/queries";
import type { Finding } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Camera, CheckCircle2, Hammer, Loader2, MapPin, ShieldCheck, X } from "lucide-react";

// ---------- 1) Auditee: tandai temuan sedang dikerjakan ----------
export function TombolMulaiKerjakan({ temuan }: { temuan: Finding }) {
  const qc = useQueryClient();
  const refresh = useRefresh();
  const [jalan, setJalan] = useState(false);
  const kerjakan = async () => {
    setJalan(true);
    try {
      await api.patch(`/api/temuan/${temuan.id}`, { status: "IN_PROGRESS" });
      qc.invalidateQueries({ queryKey: qk.temuan });
      refresh();
      toast.info(`${temuan.kode} ditandai sedang dikerjakan`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setJalan(false);
    }
  };
  return (
    <Button variant="outline" disabled={jalan} onClick={kerjakan}
      className="h-8 shrink-0 gap-1.5 border-forest px-3 text-[11px] text-forest hover:bg-forest hover:text-white">
      {jalan ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Hammer className="h-3.5 w-3.5" />}
      Mulai Kerjakan
    </Button>
  );
}

// ---------- 2) Auditee: kirim bukti perbaikan (uraian + foto opsional) ----------
export function DialogBuktiAuditee({ temuan }: { temuan: Finding }) {
  const qc = useQueryClient();
  const refresh = useRefresh();
  const [buka, setBuka] = useState(false);
  const [uraian, setUraian] = useState("");
  const [foto, setFoto] = useState<{ dataUrl: string; lat: number; lng: number; label: string } | undefined>(undefined);
  const [kirim, setKirim] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [tag, setTag] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [menandai, setMenandai] = useState(false);

  const tagLokasi = async () => {
    setMenandai(true);
    try {
      setTag(await lokasiSaatIni(20_000));
      setFoto(undefined); // foto lama memakai tag lama → pilih ulang
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMenandai(false);
    }
  };

  const pilihFoto = (file: File | undefined) => {
    if (!file || !tag) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Lampiran harus berupa gambar (JPG/PNG)");
      return;
    }
    const pembaca = new FileReader();
    pembaca.onload = () => {
      const dataUrl = String(pembaca.result ?? "");
      if (dataUrl.length > 2_800_000) {
        toast.error("Foto terlalu besar (maks ±2 MB) — kompres/foto ulang");
        return;
      }
      setFoto({ dataUrl, lat: tag.lat, lng: tag.lng, label: `Bukti perbaikan ${temuan.kode} (portal web)` });
      toast.success("Foto bukti terlampir");
    };
    pembaca.readAsDataURL(file);
  };

  const kirimBukti = async () => {
    if (!uraian.trim()) {
      toast.error("Uraian tindak lanjut wajib diisi");
      return;
    }
    setKirim(true);
    try {
      // Temuan masih BARU → tandai dulu sedang dikerjakan agar alur status rapi
      if (temuan.status === "OPEN") {
        await api.patch(`/api/temuan/${temuan.id}`, { status: "IN_PROGRESS" }).catch(() => null);
      }
      await api.post(`/api/temuan/${temuan.id}/tindak-lanjut`, { uraian: uraian.trim(), foto });
      qc.invalidateQueries({ queryKey: qk.temuan });
      qc.invalidateQueries({ queryKey: qk.aktivitas });
      refresh();
      toast.success(`${temuan.kode}: bukti perbaikan terkirim — menunggu verifikasi auditor`);
      setBuka(false);
      setUraian("");
      setFoto(undefined);
      setTag(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setKirim(false);
    }
  };

  return (
    <>
      <Button disabled={kirim} onClick={() => setBuka(true)}
        className="h-8 shrink-0 gap-1.5 bg-forest px-3 text-[11px] hover:bg-forest-deep">
        <Camera className="h-3.5 w-3.5" /> Kirim Bukti Perbaikan
      </Button>
      <Dialog open={buka} onOpenChange={setBuka}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[15px]">Bukti Perbaikan — {temuan.kode}</DialogTitle>
            <DialogDescription className="text-[11.5px]">
              {temuan.uraian}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor={`uraian-${temuan.id}`} className="text-[11.5px]">Uraian tindak lanjut <span className="text-red-600">*</span></Label>
              <Textarea id={`uraian-${temuan.id}`} value={uraian} onChange={(e) => setUraian(e.target.value)}
                rows={3} placeholder="Contoh: Plafon sudah dikeringkan, bocoran atap ditambal, rumah kembali layak…"
                className="text-[12px]" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11.5px]">Foto bukti (opsional — disarankan)</Label>
              <Button type="button" variant="outline" onClick={() => void tagLokasi()} disabled={menandai} className="h-8 w-full gap-1.5 text-[11.5px]">
                {menandai ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
                {menandai ? "Mencari GPS..." : tag ? "Tag Ulang Lokasi" : "Tag Lokasi"}
              </Button>
              <p className="text-[11px] text-slate-500">
                {tag ? `${fmtKoor(tag.lat, tag.lng)} • akurasi ±${Math.round(tag.acc)} m` : "Lokasi wajib ditandai sebelum memilih foto."}
              </p>
              {foto ? (
                <div className="relative overflow-hidden rounded-lg border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={foto.dataUrl} alt="Bukti" className="max-h-40 w-full object-cover" />
                  <button onClick={() => setFoto(undefined)}
                    className="absolute right-1.5 top-1.5 rounded-full bg-red-600 p-1 text-white hover:bg-red-700" title="Hapus foto">
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <button onClick={() => fileRef.current?.click()} disabled={!tag || menandai}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 p-4 text-[11.5px] text-slate-500 hover:border-forest hover:text-forest disabled:cursor-not-allowed disabled:opacity-50">
                  <Camera className="h-4 w-4" /> Pilih foto bukti
                </button>
              )}
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => { pilihFoto(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBuka(false)} className="h-8 text-[11.5px]">Batal</Button>
            <Button onClick={kirimBukti} disabled={kirim || !uraian.trim()} className="h-8 gap-1.5 bg-forest text-[11.5px] hover:bg-forest-deep">
              {kirim ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
              Kirim ke Auditor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ---------- 3) Auditor/Admin: verifikasi & tutup temuan ----------
export function TombolVerifikasiAuditor({ temuan, kecil }: { temuan: Finding; kecil?: boolean }) {
  const qc = useQueryClient();
  const refresh = useRefresh();
  const [buka, setBuka] = useState(false);
  const [jalan, setJalan] = useState(false);
  const verifikasi = async () => {
    setJalan(true);
    try {
      await api.post(`/api/temuan/${temuan.id}/verifikasi`);
      qc.invalidateQueries({ queryKey: qk.temuan });
      qc.invalidateQueries({ queryKey: qk.aktivitas });
      refresh();
      toast.success(`${temuan.kode} terverifikasi & ditutup — kartu kembali HIJAU`);
      setBuka(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setJalan(false);
    }
  };
  return (
    <>
      <Button onClick={() => setBuka(true)} disabled={jalan}
        className={(kecil ? "h-7 px-2 text-[10.5px]" : "h-8 shrink-0 px-3 text-[11px]") + " shrink-0 gap-1.5 bg-green-700 text-white hover:bg-green-800"}>
        {jalan ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
        Verifikasi &amp; Tutup
      </Button>
      <AlertDialog open={buka} onOpenChange={setBuka}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[15px]">Verifikasi Penutupan — {temuan.kode}</AlertDialogTitle>
            <AlertDialogDescription className="text-[12px]">
              Pastikan perbaikan benar-benar selesai. Setelah diverifikasi, semua bukti tindak lanjut berstatus TERVERIFIKASI dan kartu pemeriksaan kembali HIJAU.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-8 text-[12px]">Batal</AlertDialogCancel>
            <AlertDialogAction onClick={verifikasi} className="h-8 bg-green-700 text-[12px] hover:bg-green-800">
              Ya, Verifikasi &amp; Tutup
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
