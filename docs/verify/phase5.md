# TeRacer: verifikasi Fase 5

Pengujian lokal memakai Windows, Node 24.22.1, pnpm 12.30.1 dan dua halaman Chromium. Satu halaman menjalankan game asli, satu lagi menjalankan pengendali asli melalui relay WebSocket. Sampel orientasi, izin dan gangguan jaringan disimulasikan. Belum ada uji perangkat fisik, Wi-Fi asli atau tunnel publik. Angka di bawah ini hasil satu sesi, bukan jaminan latensi.

## Hasil dan regresi

| Kondisi | Hasil lokal |
|---|---|
| `npx --offline --yes pnpm@12.30.1 build` | `tsc --noEmit` dan kedua build Vite lulus. Peringatan lama: JS desktop 5.156,60 kB (gzip 1.893,99 kB). Belum mengukur target 3 detik pada 20 Mbps. |
| `/`, `/controller`, `/c` | HTTP 200. Kode manual dan persetujuan PC berhasil. |
| Tidak ada paket input, koneksi masih terbuka | Desktop mengabaikan input berumur lebih dari 250 ms; watchdog setelah 1 detik. Jeda terlihat dalam 1.343 ms, di bawah batas 1.500 ms. |
| Jaringan controller offline 10 detik dan WebSocket ditutup eksplisit | Tampilan putus dalam 8 ms setelah penutupan, tersambung lagi tanpa kode 11.843 ms sejak awal gangguan. Timer sama saat hitung mundur. Uji terpisah saat bergerak: 16 km/jam sebelum dan saat pemulihan. |
| Jeda sebelum GAS; putus saat ganti setir setelah GAS | Sebelumnya bisa mulai terlalu dini atau tertahan di lobi. Kini sebelum GAS tetap di lobi; sesudah GAS pilih setir kembali untuk melanjutkan dengan hitung mundur. |
| Izin ditolak atau sampel awal tidak tersedia | Setir Sentuh bisa dipilih. Tanpa sampel, pilihan muncul setelah 1.506 ms pada percobaan lokal. |
| Pergeseran netral | Sebelum perbaikan, belokan tersisa 5809/32767. Filter kini kembali ke nol saat masuk deadzone. Re-center terukur 17032 menjadi 0. Nilai null langsung menetralkan setir dan memblokir kalibrasi. HP datar dengan sampel valid mempertahankan sudut terakhir dan memberi peringatan. |
| Sensor berhenti saat belok | Sebelumnya belokan tetap terkirim. Dengan timer 1.500 ms, controller melepas input, menjeda balapan dan menawarkan sentuh. Timer tidak kedaluwarsa di posisi netral. Bila perangkat berhenti mengirim sampel saat ditahan miring, jeda juga bisa terjadi; pilih sentuh jika berulang. |
| Antrean pengiriman saat jeda | Paket rutin boleh dilewati saat antrean terisi. Paket pelepasan terakhir kini tetap dikirim sebelum event jeda. Desktop juga menghapus input saat jeda, tanpa bergantung pada pengiriman paket terakhir. |
| Tunnel simulasi lokal | Listener `127.0.0.1:18443`, halaman 200, upgrade `/ws` 101 dengan origin yang dikonfigurasi. Host atau Origin tidak cocok: 403. Tidak membuka akses internet. |

Keluaran Playwright pada build terakhir. `frame` = `[setir,gas,rem,bit tombol]`. `last` = `[ms sejak sampel,byte antrean sebelum kirim,frame atau event]`. `still` diambil 1.750 ms sesudah re-center; `true` berarti panel kontrol tetap aktif.

```json
{"pauseMs":1343,"lost":8,"reconnect":11843,"before":"00:14.950","after":"00:14.950","count":"3","frame":[0,0,0,0]}
{"still":[[0,0,0,0],true],"log":{"last":[[1498,0,[-31832,0,0,0]],[1515,0,[-31832,0,0,0]],[1515,87,[0,0,0,0]],[1515,174,"pause"]],"choice":true,"slider":"0"},"resumed":"3","fresh":[0,0,0,0]}
```

## Uji ulang dari PC

PowerShell baru di `D:\game`. Gunakan Node 24.x. Hentikan server lama dengan Ctrl+C sebelum mengganti mode koneksi. Instalasi membutuhkan akses registry jika paket belum tersedia.

```powershell
npx --yes pnpm@12.30.1 install --frozen-lockfile --ignore-scripts
npx --yes pnpm@12.30.1 build
node apps/server/src/index.ts
```

Buka `http://127.0.0.1:8443/` dan `http://127.0.0.1:8443/controller` di dua jendela yang sama-sama terlihat. Pilih **Mulai**, masukkan empat digit, klik **Izinkan** di PC. Pilih **Setir Sentuh**, tekan GAS. Menyembunyikan jendela bisa memicu jeda, jadi jangan gunakan perpindahan tab untuk mengukur putus jaringan. Alamat loopback hanya untuk PC itu sendiri.

Uji batas sudut tanpa server di PowerShell kedua, dari direktori yang sama. Harapan: `PASS` dan exit 0.

```powershell
@'
import assert from 'node:assert/strict'
import {oneEuro,roll,steering} from './apps/controller/src/steering.ts'
for (const g of [-90,90]) {
  const z=roll(0,g)
  let last=-1
  for (let d=-60;d<=60;d++) {
    const s=steering(roll(-Math.sign(g)*d,g),z)
    assert.ok(s>=last)
    last=s
    if (Math.abs(d)<=3) assert.equal(s,0)
    if (Math.abs(d)>=45) assert.equal(s,Math.sign(d))
  }
}
const f=oneEuro()
assert.ok(f(1)>0)
assert.equal(f(0),0)
assert.equal(roll(null,0),null)
assert.equal(roll(0,0),null)
console.log('PASS: 242 angles, neutral, saturation, monotonicity, filter reset, null, flat')
'@ | node --input-type=module
```

## HP asli: HTTPS lewat Wi-Fi

1. Sambungkan PC dan HP ke Wi-Fi privat yang sama tanpa isolasi antarklien. Gunakan `ipconfig` untuk melihat IPv4 adaptor Wi-Fi PC. Izinkan TCP 8443 hanya dari jaringan privat setempat. Jangan membuka port router.
2. Pasang [mkcert](https://github.com/FiloSottile/mkcert) di PC uji. `mkcert -install` menambahkan otoritas sertifikat lokal ke penyimpanan kepercayaan PC. Lakukan hanya di perangkat yang Anda kelola. Jika tidak ingin mengubah kepercayaan sertifikat, gunakan opsi tunnel di bawah.
3. Dari PowerShell baru di direktori proyek setelah build, jalankan:

```powershell
$ip = Read-Host 'IPv4 Wi-Fi PC'
mkcert -install
New-Item -ItemType Directory -Force certs | Out-Null
mkcert -cert-file certs/lan.pem -key-file certs/lan-key.pem $ip
Join-Path (mkcert -CAROOT) 'rootCA.pem'
$env:PUBLIC_ORIGIN = "https://${ip}:8443"
$env:TLS_CERT = (Resolve-Path certs/lan.pem).Path
$env:TLS_KEY = (Resolve-Path certs/lan-key.pem).Path
node apps/server/src/index.ts
```

4. Pindahkan **hanya `rootCA.pem`** dari lokasi yang dicetak ke HP milik sendiri melalui saluran tepercaya. Jangan membagikan `rootCA-key.pem`, `lan-key.pem` atau seluruh folder CA. Android: pasang sebagai sertifikat CA pengguna melalui pengaturan keamanan, lalu gunakan Chrome. iPhone: pasang profil unduhan melalui Pengaturan, lalu aktifkan kepercayaan penuh untuk CA tersebut di Umum > Mengenai > Pengaturan Kepercayaan Sertifikat. Gunakan Safari. Hapus CA uji dari HP setelah selesai bila tidak dipakai lagi.
5. Buka alamat `PC:` yang dicetak server pada PC. Di HP, pindai QR dari **Mulai** atau buka alamat `HP:` dan ketik kode. Kedua browser harus memakai origin HTTPS yang sama tanpa peringatan sertifikat. Jika IP berubah, buat ulang sertifikat untuk IP baru dan mulai ulang server. Jangan abaikan peringatan TLS.
6. Pilih **Aktifkan Sensor**, izinkan gerak jika diminta, pegang HP mendatar dalam orientasi landscape dengan layar menghadap pemain, bukan telentang di meja. Tekan **Set Netral**, lalu GAS. Jika izin ditolak, ubah izin gerak situs di browser atau pilih **Setir Sentuh**.

## Alternatif: tunnel HTTPS sementara

Hanya untuk uji singkat jika LAN tidak tersedia. Alamat akan **publik** dan lalu lintas relay melewati penyedia tunnel. Jangan bagikan URL, QR atau kode. Batas percobaan kode per IP bisa berlaku bersama karena server melihat alamat proxy. Jangan gunakan jalur ini untuk menilai latensi Wi-Fi lokal.

1. Pastikan port 18443 kosong. Pasang [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/). Terminal A: `cloudflared tunnel --url http://127.0.0.1:18443`. Biarkan proses aktif dan catat origin HTTPS sementara yang dicetak.
2. Terminal B, PowerShell baru di `D:\game` setelah build, tanpa `TLS_CERT` atau `TLS_KEY`:

```powershell
$env:TUNNEL_PORT = '18443'
$env:PUBLIC_ORIGIN = Read-Host 'Origin HTTPS dari terminal A tanpa garis miring akhir'
node apps/server/src/index.ts
```

3. Buka origin publik yang sama di PC dan HP. Server HTTP hanya mendengar di `127.0.0.1:18443`; HTTPS berakhir di tunnel. Untuk `/ws`, Host dan Origin harus cocok dengan domain publik. Bila 403, periksa domain, port dan penerusan Host; jangan nonaktifkan validasi. Jika domain berubah, jalankan ulang terminal B dengan origin baru.
4. Akhiri kedua proses dengan Ctrl+C setelah uji. Tutup kedua terminal untuk membuang konfigurasi sesi.

## Checklist penerimaan perangkat fisik

Jalankan tiap kasus pada Android Chrome dan iPhone Safari. Untuk pengukuran, rekam kedua layar dengan jam yang sama. Catat model, OS, browser, LAN/tunnel, WebRTC/relay, waktu terukur, lulus/gagal dan bukti. Tutupi QR, kode dan URL pribadi. Kotak di bawah belum menyatakan hasil perangkat fisik.

- [ ] NET-01/02: klik Mulai. QR dan kode empat digit tampil dalam 2 detik. Scan langsung masuk, kode manual perlu persetujuan. Tolak satu permintaan lalu coba lagi. HP kedua tidak boleh mengambil alih. Pada sesi uji terpisah, percobaan manual keenam dari IP sama dalam satu menit ditolak.
- [ ] NET-03: jalankan dengan WebRTC tersedia lalu ulangi di jaringan uji yang tidak mendukung UDP. Saat koneksi langsung gagal, Mode Relay tetap menerima gas, rem dan setir.
- [ ] CTL-01: tolak izin, lalu pilih sentuh. Ulangi pada perangkat tanpa data orientasi; setelah sekitar 1,5 detik tersedia pilihan sentuh. Geser setir kiri/kanan lalu lepas; kembali nol.
- [ ] CTL-02/03: kalibrasi kedua arah landscape satu per satu. Periksa netral, kemiringan kecil sampai 3 derajat, arah belok dan batas 45 derajat. Ubah posisi tangan lalu tekan Re-center sekali. Coba posisi terlalu datar: muncul instruksi tegakkan HP dan kalibrasi diblokir.
- [ ] CTL-04: tahan GAS dan NITRO bersamaan. Lepas satu, pastikan yang lain tetap aktif. Uji interupsi sentuhan dan pindah aplikasi; tidak ada pedal tertahan saat kembali. Saat diam sebelum GAS pertama, jeda dan lanjut tidak boleh memulai lomba.
- [ ] NET-04/GAME-04: saat mobil melaju matikan data seluler, lalu Wi-Fi HP selama 10 detik tanpa menutup atau memuat ulang halaman. Ukur dari hilangnya koneksi sampai jeda PC, target maksimal 1,5 detik. Hidupkan Wi-Fi. Sambung tanpa pindai ulang; tekan lanjut di HP. Hitung mundur 3-2-1, waktu dan kecepatan dipertahankan, pedal lama tidak aktif. Ulangi ketika sedang mengganti setir.
- [ ] NET-04: ulangi melebihi 60 detik sejak server mendeteksi putus. Sesi lama berakhir; buat room baru atau kembali ke menu untuk keyboard. Jangan mengharapkan pemulihan lewat muat ulang tab HP.
- [ ] GAME-04/CTL-05: sembunyikan tab PC, lalu kunci HP pada percobaan terpisah. Balapan harus jeda. Sesudah kembali, cek layar tetap menyala selama 10 menit aktif pada perangkat yang mendukung Wake Lock; catat bila OS menolak.
- [ ] GAME-01/02/03 dan UI-01: coba nitro dan benturan pembatas. Periksa getaran bila didukung atau kilatan saat tidak didukung. Coba lewati checkpoint, lalu selesaikan tiga lap sah. Cocokkan HUD dan hasil, ulangi pada origin dan profil browser yang sama untuk melihat ghost rekor lokal.
- [ ] PERF-01: nonaktifkan cache dan batasi unduhan ke 20 Mbps di browser PC. Ukur dari navigasi sampai Mulai dapat ditekan, target maksimal 3 detik. Pisahkan dari pengukuran klik Mulai sampai QR muncul.

Jika satu skenario wajib belum dijalankan, catat sebagai belum diverifikasi, bukan lulus. Lihat juga [Fase 3](phase3.md) dan [Fase 4](phase4.md) untuk pembanding kontrol dan balapan.
