"use client";
import { create } from "zustand";
import { ambilDraf, hapusDraf, simpanDraf } from "./draf";
import type {
  Afdeling, Barak, ChecklistItem, DraftTemuan, Foto, MasterData, Mode, MobileScreen,
  SessionUser, StatusNilai, WebPage,
} from "./types";

interface StoreState {
  // UI
  mode: Mode;
  mobileScreen: MobileScreen;
  webPage: WebPage;
  activeInspectionBarakId: string | null;
  activeItemId: string | null;
  activeFindingId: string | null;
  inspectPreselect: { afdelingId: string; barakId: string } | null;
  rekapKebunId: string | null;
  // Tab aktif layar Guideline/Panduan (jalur | level | langkah) — hilang saat
  // upload store.ts lama sehingga tombol tab Panduan di APK crash (bukan fungsi).
  guidelineTab: "jalur" | "level" | "langkah";

  // Sesi & master data (dari server)
  session: SessionUser | null;
  master: MasterData | null;

  // Draft pemeriksaan berjalan (disimpan ke server saat "Simpan")
  draft: {
    barakId: string | null;
    picLabel: "EM" | "GM";
    gps: { lat: number; lng: number; acc: number } | null; // HASIL TAGGING — 1x per pemeriksaan rumah
    results: Record<string, { status: StatusNilai | null; catatan: string; fotos: Foto[] }>;
    temuan: DraftTemuan[];
    kesimpulan: string;
    lastGradedId: string | null; // item terakhir dinilai — acuan lanjut ke item berikutnya
  };

  // Actions
  setMode: (m: Mode) => void;
  setMobileScreen: (s: MobileScreen) => void;
  setWebPage: (p: WebPage) => void;
  setActiveItem: (id: string | null) => void;
  setActiveFinding: (id: string | null) => void;
  setInspectPreselect: (p: { afdelingId: string; barakId: string } | null) => void;
  setRekapKebun: (id: string | null) => void;
  setGuidelineTab: (t: "jalur" | "level" | "langkah") => void;

  setSession: (s: SessionUser | null) => void;
  setMaster: (m: MasterData | null) => void;

  startDraft: (barakId: string, picLabel?: "EM" | "GM") => void;
  discardDraft: () => void;
  setDraftGps: (g: { lat: number; lng: number; acc: number }) => void;
  setDraftStatus: (itemId: string, status: StatusNilai) => void;
  setDraftNote: (itemId: string, note: string) => void;
  addDraftFoto: (itemId: string, foto: Foto) => void;
  removeDraftFoto: (itemId: string, fotoId: string) => void;
  addDraftTemuan: (t: DraftTemuan) => void; // simpan/ganti temuan untuk item yang sama (1 item = 1 temuan)
  removeDraftTemuan: (itemId: string) => void;
  setDraftKesimpulan: (s: string) => void;
}

const kosong: StoreState["draft"] = {
  barakId: null,
  picLabel: "EM",
  gps: null,
  results: {},
  temuan: [],
  kesimpulan: "",
  lastGradedId: null,
};

export const useStore = create<StoreState>()((set) => ({
  mode: "mobile",
  mobileScreen: "login",
  webPage: "dashboard",
  activeInspectionBarakId: null,
  activeItemId: null,
  activeFindingId: null,
  inspectPreselect: null,
  rekapKebunId: null,
  guidelineTab: "jalur",

  session: null,
  master: null,

  draft: kosong,

  setMode: (m) => set({ mode: m }),
  setMobileScreen: (s) => set({ mobileScreen: s }),
  setWebPage: (p) => set({ webPage: p }),
  setActiveItem: (id) => set({ activeItemId: id }),
  setActiveFinding: (id) => set({ activeFindingId: id }),
  setInspectPreselect: (p) => set({ inspectPreselect: p }),
  setRekapKebun: (id) => set({ rekapKebunId: id }),
  setGuidelineTab: (t) => set({ guidelineTab: t }),

  setSession: (s) => set({ session: s }),
  setMaster: (m) => set({ master: m }),

  startDraft: (barakId, picLabel = "EM") =>
    set((s) => ({
      // Lanjutkan draf rumah ini bila ada
      draft: ambilDraf<StoreState["draft"]>(kunciDraf(s.session?.id, barakId)) ?? { ...kosong, barakId, picLabel, results: {} },
      activeItemId: null,
      mobileScreen: "inspect",
    })),
  discardDraft: () =>
    set((s) => {
      if (s.draft.barakId) {
        hapusDraf(kunciDraf(s.session?.id, s.draft.barakId));
        hapusDraf(`${s.session?.id}:t:${s.draft.barakId}:`);
      }
      return { draft: kosong, activeItemId: null };
    }),
  setDraftGps: (g) => set((s) => ({ draft: { ...s.draft, gps: g } })),
  setDraftStatus: (itemId, status) =>
    set((s) => ({
      draft: {
        ...s.draft,
        lastGradedId: itemId, // catat item terakhir dinilai → daftar lanjut ke item di bawahnya
        // Temuan hanya berlaku untuk item MERAH: dinilai ulang jadi HIJAU → temuannya ikut dibuang.
        temuan: status === "M" ? s.draft.temuan : s.draft.temuan.filter((t) => t.itemId !== itemId),
        results: { ...s.draft.results, [itemId]: { ...(s.draft.results[itemId] ?? { status: null, catatan: "", fotos: [] }), status } },
      },
    })),
  setDraftNote: (itemId, note) =>
    set((s) => ({
      draft: {
        ...s.draft,
        results: { ...s.draft.results, [itemId]: { ...(s.draft.results[itemId] ?? { status: null, catatan: "", fotos: [] }), catatan: note } },
      },
    })),
  addDraftFoto: (itemId, foto) =>
    set((s) => {
      const cur = s.draft.results[itemId] ?? { status: null, catatan: "", fotos: [] };
      return {
        draft: {
          ...s.draft,
          results: { ...s.draft.results, [itemId]: { ...cur, fotos: [...cur.fotos, foto] } },
        },
      };
    }),
  removeDraftFoto: (itemId, fotoId) =>
    set((s) => {
      const cur = s.draft.results[itemId];
      if (!cur) return {};
      return {
        draft: {
          ...s.draft,
          results: { ...s.draft.results, [itemId]: { ...cur, fotos: cur.fotos.filter((f) => f.id !== fotoId) } },
        },
      };
    }),
  addDraftTemuan: (t) => set((s) => ({ draft: { ...s.draft, temuan: [...s.draft.temuan.filter((x) => x.itemId !== t.itemId), t] } })),
  removeDraftTemuan: (itemId) => set((s) => ({ draft: { ...s.draft, temuan: s.draft.temuan.filter((x) => x.itemId !== itemId) } })),
  setDraftKesimpulan: (kes) => set((s) => ({ draft: { ...s.draft, kesimpulan: kes } })),
}));

// ---------- Draf pemeriksaan otomatis tersimpan setiap berubah ----------
function kunciDraf(userId: string | undefined, barakId: string) {
  return `${userId}:p:${barakId}`;
}
useStore.subscribe((s, lama) => {
  const d = s.draft;
  if (d === lama.draft || !d.barakId || !s.session) return;
  if (d.gps || d.temuan.length || d.kesimpulan || Object.keys(d.results).length) simpanDraf(kunciDraf(s.session.id, d.barakId), d);
});

// ---------- Helper nama (baca master data aktif) ----------
export function namaAfdeling(id: string) {
  return useStore.getState().master?.afdelings.find((a: Afdeling) => a.id === id)?.nama ?? id;
}
export function namaKebunAfdeling(afdelingId: string) {
  const m = useStore.getState().master;
  const kebunId = m?.afdelings.find((a: Afdeling) => a.id === afdelingId)?.kebunId;
  return m?.kebuns.find((k) => k.id === kebunId)?.nama ?? "-";
}
export function namaBarak(id: string) {
  return useStore.getState().master?.baraks.find((b: Barak) => b.id === id)?.nama ?? id;
}
export function labelItem(id: string) {
  return useStore.getState().master?.checklist.find((c: ChecklistItem) => c.id === id)?.label ?? id;
}
