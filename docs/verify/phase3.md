# TeRacer: verifikasi Fase 3

Gunakan Node 24 dan pnpm 12.30.1 dari `D:\game`. Jika versi global berbeda, gunakan `npx --yes pnpm@12.30.1` sebagai pengganti `pnpm`. Hentikan server lama sebelum membuka port yang sama.

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm start
```

## Uji lokal tanpa HP

1. Buka `http://127.0.0.1:8443/` dengan WebGL 2 aktif. Pastikan tampilan awal memuat mobil dan lintasan. Desktop sekarang berfungsi sebagai host, jadi jangan jalankan `pnpm host` untuk sesi ini.
2. Klik Mulai. Cek QR dan empat digit, termasuk nol awal. Buka `http://127.0.0.1:8443/controller` di jendela kedua. Letakkan kedua jendela berdampingan agar keduanya tetap terlihat. Masukkan kode. Tolak permintaan di PC, ulangi lalu setujui. Sebelum disetujui HP tidak boleh mengendalikan mobil.
3. Pilih Setir Sentuh. Tahan Gas, geser setir ke kiri dan kanan, lepas, lalu tekan Rem. Pastikan arah berubah, marka bergerak relatif terhadap mobil, kamera mengikuti, dan mobil berhenti. Coba Reset. Uji Jeda dan Lanjutkan dari kedua sisi.
4. Ulangi dengan room baru dan tautan QR, tanpa mengetik kode. Pastikan halaman HP tidak lagi memuat token di bilah alamat setelah terbuka. Jangan bagikan tautan atau foto QR aktif.
5. Coba keyboard tanpa HP: W atau panah atas untuk gas, A/D atau panah kiri/kanan untuk belok, S atau panah bawah untuk rem, R untuk reset dan Esc untuk jeda. Lepaskan semua tombol dan periksa tidak ada input tertahan.

## HP asli melalui Wi-Fi

Gunakan konfigurasi TLS terminal pertama di [Fase 2](phase2.md#uji-hp-fisik), bukan host terminal kedua. PC dan HP harus mempercayai sertifikat untuk alamat IP LAN PC. Buka `PUBLIC_ORIGIN` di PC, misalnya `https://192.168.1.20:8443/`. QR dari `127.0.0.1` tidak menunjuk ke PC bila dipindai dari HP.

1. Scan QR dengan kamera HP. Uji juga kode manual di `/controller` memakai room baru. Verifikasi hanya satu HP mendapat kontrol.
2. Ketuk Aktifkan Sensor, izinkan akses, pegang mendatar seperti setir lalu Set Netral. Tekan Gas dan miringkan HP ke dua arah. Periksa respons kiri, tengah dan kanan; ulangi setelah Re-center.
3. Ulangi dengan koneksi langsung dan jaringan yang hanya mengizinkan relay WebSocket. Keduanya harus dapat mengendalikan mobil. Matikan Wi-Fi HP selama 10 detik: mobil harus berhenti merespons input lama. Hubungkan kembali dan lanjutkan secara eksplisit.

Catat browser, perangkat, jenis koneksi dan hasil tiap langkah. Uji desktop tidak membuktikan izin OS, pembacaan sensor fisik, pemindaian QR atau latensi Wi-Fi. Fisika balap, putaran dan hasil lomba bukan kriteria Fase 3.

## Bukti uji lokal

Chromium, dua halaman pada `http://127.0.0.1:8443`, controller 844 x 390. [Menu](phase3-home.png) dan [kamera belakang](phase3-drive.png). Kode manual diuji dengan penolakan lalu persetujuan. Tautan QR dibuka langsung tanpa kamera. Gerakan diuji dengan membandingkan area lintasan sebelum dan sesudah gas dan input setir. Pada jalur relay, WebRTC dinonaktifkan di halaman controller.

```json
[{"rtc":true,"transport":"WebRTC","host":"HP · WebRTC\nJeda Esc","motion":true,"hashCleared":true,"pauseResume":true},{"rtc":false,"transport":"Mode Relay","host":"HP · Mode Relay\nJeda Esc","motion":true,"hashCleared":true,"pauseResume":true}]
```

Uji berikut memuat ulang desktop, melanjutkan dari controller, menjeda dari desktop, lalu menutup controller. Urutan kolom `widths`: lebar viewport, panel tanpa luapan horizontal, lebar kanvas QR, jumlah nilai kanal piksel berbeda. Ini bukan uji decoding QR.

```json
{"widths":[[390,true,216,2],[1440,true,216,2],[1920,true,216,2]],"refreshResume":true,"desktopPause":true,"controllerLoss":true}
```

Ulangi cek geometri, belok kanan, prioritas rem dan reset dari root:

```powershell
node --input-type=module -e "import assert from 'node:assert/strict';import {track} from './apps/game/src/course.ts';import {advance} from './apps/game/src/engine.ts';assert(track.closed && track.getLength()>=1500 && track.getLength()<=2000);const p={x:0,z:0,yaw:0,speed:0},u={throttle:255,brake:0,steer:1,buttons:0};advance(p,u);assert(p.x>0 && p.z<0);advance(p,{...u,brake:255});assert.equal(p.speed,0);advance(p,{...u,buttons:4});assert.deepEqual(p,{x:0,z:0,yaw:0,speed:0});console.log('PASS',track.getLength())"
```

Cuplikan keluaran cek, build dan konsol:

```text
PASS 1762.6862264011863
$ tsc --noEmit
apps/controller build: Done
apps/game build: dist/assets/index-qZUMYF7l.js   812.96 kB │ gzip: 220.75 kB
apps/game build: (!) Some chunks are larger than 500 kB after minification. Consider:
apps/game build: Done
Total messages: 1 (Errors: 0, Warnings: 1)
```

Peringatan Chromium muncul saat skrip uji membaca piksel QR berulang dengan `getImageData`. Uji LAN dan perangkat fisik belum dilakukan.
