#!/usr/bin/env node
// ============================================================
// RumahKita — pasang plugin native "Unduh" (simpan berkas ke folder Download HP)
//
// Dijalankan oleh .github/workflows/build-apk.yml SETELAH `npx cap add android`
// + `npx cap sync android`. Folder android/ dibuat ulang oleh Capacitor, jadi
// kode native ditulis oleh skrip ini (idempoten — aman dijalankan berulang):
//   1) android/.../UnduhPlugin.java  → menulis lewat MediaStore.Downloads
//      (Android 10+ tanpa izin tambahan; Android 9 ke bawah minta izin simpan)
//   2) MainActivity.java             → mendaftarkan plugin
//   3) AndroidManifest.xml           → izin WRITE_EXTERNAL_STORAGE (maks. API 28)
// ============================================================
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const javaRoot = join(root, "android", "app", "src", "main", "java");
const manifestPath = join(root, "android", "app", "src", "main", "AndroidManifest.xml");
if (!existsSync(javaRoot) || !existsSync(manifestPath)) {
  console.error("Folder android/ belum ada — jalankan `npx cap add android` dulu.");
  process.exit(1);
}

function cari(dir, nama) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { const h = cari(p, nama); if (h) return h; }
    else if (f === nama) return p;
  }
  return null;
}
const mainJava = cari(javaRoot, "MainActivity.java");
if (!mainJava) { console.error("MainActivity.java tidak ditemukan."); process.exit(1); }
const paket = /package\s+([\w.]+)\s*;/.exec(readFileSync(mainJava, "utf8"))?.[1];
if (!paket) { console.error("Nama package MainActivity tidak terbaca."); process.exit(1); }
const dir = join(mainJava, "..");

writeFileSync(join(dir, "UnduhPlugin.java"), `package ${paket};

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** Simpan berkas ke folder Download publik HP (terlihat di aplikasi File/Unduhan). */
@CapacitorPlugin(
    name = "Unduh",
    permissions = {
        @Permission(alias = "penyimpanan", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE })
    }
)
public class UnduhPlugin extends Plugin {

    @PluginMethod
    public void simpan(PluginCall call) {
        // Android 9 (API 28) ke bawah: butuh izin tulis penyimpanan. Android 10+ tidak.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState("penyimpanan") != com.getcapacitor.PermissionState.GRANTED) {
            requestPermissionForAlias("penyimpanan", call, "izinPenyimpanan");
            return;
        }
        tulis(call);
    }

    @PermissionCallback
    private void izinPenyimpanan(PluginCall call) {
        if (getPermissionState("penyimpanan") == com.getcapacitor.PermissionState.GRANTED) {
            tulis(call);
        } else {
            call.reject("Izin penyimpanan ditolak — tidak bisa menyimpan ke folder Download.");
        }
    }

    private void tulis(PluginCall call) {
        String nama = call.getString("nama");
        String base64 = call.getString("base64");
        String mime = call.getString("mime", "application/octet-stream");
        if (nama == null || nama.isEmpty() || base64 == null) {
            call.reject("Nama berkas atau isi berkas kosong.");
            return;
        }
        nama = nama.replaceAll("[\\\\\\\\/:*?\\"<>|]", "_");
        try {
            byte[] data = Base64.decode(base64, Base64.DEFAULT);
            String namaAkhir = nama;
            String lokasi;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = getContext().getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, nama);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) { call.reject("Gagal membuat berkas di folder Download."); return; }
                try (OutputStream os = cr.openOutputStream(uri)) {
                    if (os == null) { call.reject("Gagal membuka berkas di folder Download."); return; }
                    os.write(data);
                    os.flush();
                }
                ContentValues selesai = new ContentValues();
                selesai.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(uri, selesai, null, null);
                lokasi = uri.toString();
            } else {
                File folder = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!folder.exists() && !folder.mkdirs()) { call.reject("Folder Download tidak bisa dibuat."); return; }
                File tujuan = new File(folder, nama);
                int n = 1;
                while (tujuan.exists()) {
                    int titik = nama.lastIndexOf('.');
                    namaAkhir = titik > 0 ? nama.substring(0, titik) + " (" + n + ")" + nama.substring(titik) : nama + " (" + n + ")";
                    tujuan = new File(folder, namaAkhir);
                    n++;
                }
                try (FileOutputStream fos = new FileOutputStream(tujuan)) {
                    fos.write(data);
                    fos.flush();
                }
                lokasi = tujuan.getAbsolutePath();
            }
            JSObject res = new JSObject();
            res.put("nama", namaAkhir);
            res.put("lokasi", lokasi);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Gagal menyimpan berkas: " + e.getMessage());
        }
    }
}
`);

writeFileSync(mainJava, `package ${paket};

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UnduhPlugin.class); // plugin lokal harus didaftarkan SEBELUM super.onCreate
        super.onCreate(savedInstanceState);
    }
}
`);

let manifest = readFileSync(manifestPath, "utf8");
const izin = "android.permission.WRITE_EXTERNAL_STORAGE";
if (!manifest.includes(izin)) {
  const idx = manifest.indexOf("<application");
  manifest = `${manifest.slice(0, idx).trimEnd()}\n\n    <uses-permission android:name="${izin}" android:maxSdkVersion="28" />\n\n    ${manifest.slice(idx).trimStart()}`;
  writeFileSync(manifestPath, manifest);
}
console.log(`Plugin Unduh terpasang (package ${paket}).`);
