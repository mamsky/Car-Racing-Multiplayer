# TeRacer: verifikasi Fase 2

Target: kontrol HP sampai ke penerima terminal. Bukan uji kendaraan atau lobby 3D. Gunakan room baru untuk setiap skenario, kecuali saat menguji reconnect. Jangan bagikan URL berisi token atau kunci TLS ke pihak lain.

## Uji lokal

Gunakan Node.js 24 dan pnpm 12.30.1. Jika pnpm global berbeda, ganti `pnpm` dengan `npx --yes pnpm@12.30.1` pada perintah berikut. Host terminal hanya memakai relay, jadi indikator **Mode Relay** normal. Jangan tutup atau muat ulang tab saat menguji pemulihan sesi: token pemulihan hanya disimpan di memori.

1. Dari root jalankan `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm build`, lalu `pnpm start`. Di terminal kedua jalankan `pnpm host`. Pastikan muncul kode empat digit dan URL join.
2. Buka `http://127.0.0.1:8443/controller` pada PC. Masukkan kode sebagai empat digit termasuk nol awal. Sebelum disetujui tidak boleh ada input. Tolak dengan `n`, ulangi lalu setujui dengan `y` di terminal host.
3. Dengan room baru, buka URL `/c#t=...` dari host. Harus terhubung tanpa mengetik kode. Buka URL yang sama di sesi privat lain: tidak boleh mengambil alih controller.
4. Pilih setir sentuh. Geser kiri/kanan lalu lepas: nilai kembali ke nol. Tahan gas, tekan rem dan lepas keduanya: rem mengalahkan gas; setelah dilepas kedua pedal nol. Tahan gas dan nitro bersamaan, lalu pindah aplikasi: tidak boleh ada gas yang tertahan.
5. Dengan server baru, lakukan enam percobaan kode manual dalam satu menit dari IP sama. Tolak setiap permintaan valid. Percobaan keenam harus dibatasi. Jalankan ini terakhir agar tidak memengaruhi skenario lain.

## Uji HP fisik

Setelah build, hentikan server lokal sebelum beralih ke LAN. Contoh PowerShell dari `D:\game`; sesuaikan IP dan lokasi sertifikat yang sudah tersedia. Terminal pertama:

```powershell
$env:PUBLIC_ORIGIN = 'https://192.168.1.20:8443'
$env:TLS_CERT = 'D:\certs\tiltracer.pem'
$env:TLS_KEY = 'D:\certs\tiltracer-key.pem'
node apps/server/src/index.ts
```

Terminal kedua, jika menggunakan CA lokal, tunjuk ke sertifikat publik CA tersebut:

```powershell
$env:PUBLIC_ORIGIN = 'https://192.168.1.20:8443'
$env:NODE_EXTRA_CA_CERTS = 'D:\certs\rootCA.pem'
node apps/server/src/host.ts
```

Buka `https://192.168.1.20:8443/controller` di HP (sesuaikan IP). `127.0.0.1` di HP mengarah ke HP sendiri, bukan PC.

1. PC dan HP di Wi-Fi yang sama. Gunakan sertifikat dengan IP LAN PC pada Subject Alternative Name, dari CA yang dipercaya HP dan PC. Jangan salin private key ke HP atau melewati peringatan TLS. Izinkan TCP 8443 hanya di jaringan privat. Gunakan origin HTTPS yang sama untuk host dan server.
2. Di Safari iOS dan Chrome Android, buka `/controller` dari IP PC, lakukan pairing, ketuk **Aktifkan Sensor**. Tolak izin pada satu percobaan: setir sentuh tetap tersedia. Uji lagi dengan izin diberikan. Jika izin diblokir, periksa pengaturan situs.
3. Pegang HP hampir rata: netral tidak boleh dikalibrasi. Pegang seperti setir, tekan **Set Netral**. Periksa setir nol saat diam dan dalam deadzone 3 derajat, negatif ke kiri, positif ke kanan, penuh sekitar 45 derajat. Ulangi dengan orientasi landscape sebaliknya. Ubah posisi nyaman, tekan re-center, periksa nol lagi.
4. Selama 10 menit di halaman aktif periksa layar tetap menyala bila Wake Lock tersedia dan diizinkan. Pindah aplikasi, kembali, periksa bahwa penguncian layar diminta lagi dan pedal tidak tersangkut.
5. Matikan Wi-Fi HP selama 10 detik. Host harus berhenti menerima input lama. Nyalakan lagi: sesi yang sama harus pulih dalam jendela 60 detik tanpa scan ulang. Catat model HP, versi browser, arah setir, waktu pemulihan, dan hasil tiap skenario.

Pengujian sintetis tidak membuktikan arah sensor perangkat nyata, izin OS, ketahanan Wake Lock, atau latensi LAN.

## Bukti lokal

Keluaran `npx --yes pnpm@12.30.1 build`, `npx --yes pnpm@12.30.1 audit` dan pemeriksaan HTTP dengan curl (cuplikan):

```text
$ tsc --noEmit
$ vite build --base=/c/
✓ 9 modules transformed.
✓ built in 264ms
No known vulnerabilities found
200 http://127.0.0.1:8443/controller
200 http://127.0.0.1:8443/c
```

Playwright, Chromium lokal. Host uji menerima frame relay `[byte, setir int16, gas, rem, tombol]`:

```json
{"results":[["gas",[12,0,255,0,0]],["brake",[12,0,0,255,0]],["handbrake",[12,0,0,0,2]],["nitro",[12,0,0,0,1]],["reset",[12,0,0,0,4]],["slider",[12,20643,0,0,0]]],"state":{"eventsIn":["hello","input_mode","ready","pause","input_mode","resume"],"last":[12,0,0,0,0],"text":"3 ms\nMode Relay\nRE-CENTER\nRESET\nHANDBRAKE\nREM\nSETIR SENTUH \nLayar tetap aktif\nNITRO\nGAS"}}
```

Uji kedua memakai dua tab Chromium di PC yang sama. Controller membuka tautan bertoken, mengirim gas melalui WebRTC, lalu kembali ke relay WebSocket setelah host uji menutup koneksi WebRTC. Angka `rtc` dan `relay` menghitung frame yang diterima saat pengujian, bukan laju frame atau latensi LAN.

```json
{"hashCleared":true,"direct":"WebRTC","fallback":"Mode Relay","hello":true,"rtc":1,"relay":4,"bytes":12,"gas":255}
```

Tangkapan layar: [kode](join.png), [pilihan setir](choice.png), [kalibrasi](calibration.png), [pedal](pad.png), [jeda](paused.png), [rotasi](portrait.png). Data orientasi dan izin sensor di Chromium disimulasikan. Uji HP fisik di atas belum dilakukan.
