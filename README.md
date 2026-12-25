# TeRacer

Balapan 3D melawan waktu di Sirkuit Arunika. Selesaikan tiga lap di browser PC. Gunakan keyboard atau jadikan HP sebagai setir tanpa memasang aplikasi game di HP.

**Pertama kali?** Jalankan [instalasi](#instalasi) sekali, lalu pilih [main di PC](#main-di-pc), [HP sebagai setir solo](#main-lewat-wi-fi), atau [multiplayer LAN](#multiplayer-lan). Tanpa Node di PC? Gunakan [Docker](#docker-lan-multiplayer). Mode bawaan hanya bisa diakses dari PC itu sendiri. Sensor gerak HP memerlukan HTTPS; tombol sentuh multiplayer tidak. Untuk satu HP gyro per pemain di multiplayer, jalankan server HTTPS dan ikuti [pairing per pemain](#pasangkan-hp-tiap-pemain-gyro-multiplayer).

## Docker (LAN multiplayer)

Dengan [Docker Desktop](https://www.docker.com/products/docker-desktop/) untuk Windows, gunakan kontainer Linux dan Docker Compose. Tidak perlu memasang Node di PC. Ada dua mode:

- **HTTP `8444`:** multiplayer dan solo dengan keyboard atau kontrol sentuh.
- **HTTPS `8443` (profil `gyro`):** sama seperti HTTP, plus sensor gerak HP, termasuk satu HP gyro per pemain di multiplayer. Room di `8443` terpisah dari room di `8444`; semua pemain harus membuka alamat yang sama.

### Docker HTTP (port 8444)

1. Sambungkan PC dan semua perangkat ke Wi-Fi/LAN privat yang sama. Jalankan `ipconfig`, catat **IPv4 Address** adaptor aktif, bukan gateway.
2. Di PowerShell:

```powershell
Set-Location D:\game
$env:LAN_IP = '192.168.1.36'   # ganti dengan IPv4 privat PC Anda
docker compose up -d --build --wait
```

`--wait` menunggu healthcheck kontainer hijau. Periksa status dengan `docker compose ps`, lihat log dengan `docker compose logs game`, dan hentikan dengan `docker compose down`.

3. Buka `http://192.168.1.36:8444/` di semua perangkat (sesuaikan IP). Pilih **Multiplayer** dan isi nama. Host memilih **Buat room**; pemain lain memasukkan kode **enam digit** lalu memilih **Gabung room**. Setelah 2-4 pemain masuk, host menekan **Mulai balapan**. Pada HTTP LAN, `/controller` hanya mendukung setir sentuh. Untuk sensor, gunakan HTTPS di semua perangkat.

Catatan:

- Tetapkan `$env:LAN_IP` di setiap terminal PowerShell baru sebelum menjalankan perintah Compose, termasuk `ps`, `logs` dan `down`. Tidak perlu file `.env`.
- Docker menerbitkan port hanya pada IPv4 yang dipilih. HTTP tidak terenkripsi. Gunakan jaringan privat tepercaya dan jangan teruskan port di router.
- Jika IP PC berubah, jalankan `docker compose down`, tetapkan `$env:LAN_IP` baru, lalu jalankan `docker compose up -d` lagi.
- Jika firewall Windows meminta izin, izinkan Docker Desktop pada jaringan privat saja.

### Docker HTTPS dengan gyro (port 8443)

Untuk sensor gerak lewat LAN, gunakan HTTPS tepercaya. Jika ketiga berkas `certs/lan.pem`, `certs/lan-key.pem` dan `certs/rootCA.pem` sudah tersedia untuk IP yang sama, lewati perintah pembuatan sertifikat. Skrip membutuhkan OpenSSL 3 dan menolak menimpa berkas lama.

```powershell
Set-Location D:\game
$env:LAN_IP = '192.168.1.36'   # ganti dengan IPv4 privat PC Anda
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/lan-cert.ps1 -LanIp $env:LAN_IP
```

Lalu jalankan stack dengan profil gyro:

```powershell
docker compose --profile gyro up -d --build --wait
```

`--wait` memeriksa layanan, bukan kepercayaan sertifikat pada perangkat. Gunakan `docker compose --profile gyro ps` untuk melihat kedua layanan. Semua pemain membuka `https://192.168.1.36:8443/` (sesuaikan IP). Room di port `8443` berbeda dari room di port `8444`.

Saat IP berubah atau sertifikat server kedaluwarsa (90 hari), hentikan kedua layanan dengan `docker compose --profile gyro down`. Pindahkan ketiga berkas lama ke tempat privat di luar proyek. Atur ulang `LAN_IP`, buat sertifikat baru, jalankan ulang Compose dan ganti CA lama di perangkat. Skrip menghapus kunci CA setelah menandatangani sertifikat, sehingga CA baru berbeda setiap kali.

Aturan sertifikat:

- Pindahkan **hanya `certs/rootCA.pem`** ke HP lewat saluran tepercaya, misalnya kabel USB atau drive milik sendiri. Bukan aplikasi chat atau layanan cloud publik.
- Sebelum memasang, cocokkan sidik jari sertifikat: di PC jalankan `openssl x509 -in certs/rootCA.pem -noout -fingerprint -sha256`, lalu bandingkan dengan yang tampil di HP saat pemasangan. Jika berbeda, jangan pasang.
- Percayai hanya CA milik sendiri pada perangkat yang Anda kelola. Windows: buka `certmgr.msc` untuk pengguna saat ini, pilih **Trusted Root Certification Authorities > Certificates > All Tasks > Import**, pilih `rootCA.pem` (tampilkan semua berkas), lalu buka ulang browser. Untuk HP ikuti langkah Android/iPhone di [bagian solo](#siapkan-https) dengan CA Docker ini, **tanpa menjalankan mkcert**. Hapus CA saat tidak digunakan lagi.
- **Jangan bagikan `rootCA-key.pem`, `lan-key.pem`, atau folder CA.** Pemegang kunci privat CA dapat membuat sertifikat yang dipercaya perangkat Anda.
- Jangan melewati peringatan TLS di browser. Perbaiki sertifikat atau CA-nya, bukan peringatannya.

### Pasangkan HP tiap pemain (gyro multiplayer)

Tiap pemain memakai satu tampilan (PC) dan satu HP sebagai setir gyro-nya sendiri. Semua tampilan bergabung ke room **enam digit** yang sama.

1. Di setiap tampilan, buka `https://192.168.1.36:8443/`, pilih **Multiplayer**, isi nama, lalu gabung ke room enam digit yang sama: host memilih **Buat room**, pemain lain memasukkan kode lalu **Gabung room**.
2. Di lobi **masing-masing** pemain, tekan **Hubungkan HP**. Jangan bagikan QR atau kode setir kepada pemain lain.
3. Pindai QR dari tampilan sendiri untuk tersambung langsung. Alternatif manual: di HP buka `https://192.168.1.36:8443/controller`, masukkan kode setir **empat digit** (termasuk nol di depan), tekan **Gabung**, lalu tekan **Izinkan** di tampilan sendiri dalam 30 detik.
4. Di HP pilih **Aktifkan Sensor** dan izinkan akses gerak. Pegang HP horizontal seperti setir, layar menghadap Anda.
5. Tunggu angka sudut muncul dan tombol **Set Netral** aktif. Pegang HP di posisi lurus, lalu tekan tombol itu. Gunakan **Re-center** bila posisi tangan berubah.
6. Tekan **GAS** sebentar di tiap HP. Di tiap tampilan, tekan **Kembali** untuk menutup panel tanpa memutus HP. Pastikan status **Setir HP aktif**, lalu host menekan **Mulai balapan**.

Jika HP dijeda atau putus, balapan multiplayer tetap berjalan. Gunakan keyboard atau tombol sentuh di tampilan sendiri. Biarkan halaman HP terbuka, pulihkan Wi-Fi dalam 60 detik sejak server mendeteksi putus, tunggu sambungan kembali, lalu tekan **Lanjutkan** di HP. Jika sesi hilang, pilih **Hubungkan HP** dan **Pakai keyboard saja** untuk memutus sesi lama, lalu ulangi pemasangan dari langkah 2. Jika sesi kedaluwarsa, pilih **Coba lagi**.

## VPS (domain publik, HTTPS)

Untuk mengakses game dan multiplayer lewat domain publik, jalankan server di VPS Linux yang punya Docker. Ada tiga mode, dipilih lewat profil Compose:

| Mode | Layanan | Port host yang dipakai | Cocok untuk |
| --- | --- | --- | --- |
| Caddy (default) | `game` + `proxy` | 80, 443 | VPS yang port 80 dan 443-nya bebas |
| TLS langsung | `game` + `tls` | 443 | VPS yang port 80 dipakai layanan lain (nginx/Apache/IIS) dan sertifikat sudah diurus di luar |
| Tunnel | `game` | hanya 127.0.0.1:18443 | Pakai `cloudflared` atau reverse proxy yang sudah ada |

Prasyarat dasar: Docker + Docker Compose di VPS, dan DNS domain sudah mengarah ke IP VPS sebelum menjalankan Compose.

Pilih mode, salin proyek ke VPS (misalnya lewat `git clone`), lalu di folder proyek:

### Mode Caddy (port 80 dan 443 bebas)

Sertifikat Let's Encrypt dibuat dan diperbarui otomatis oleh Caddy, jadi HP tidak perlu memasang CA lokal seperti di LAN. Port 80 dan 443 harus terbuka dan tidak dipakai layanan lain.

```bash
export DOMAIN=car-racing.contoh.id
export ACME_EMAIL=email-anda@contoh.id   # opsional
docker compose -f compose.vps.yaml --profile proxy up -d --build --wait
docker compose -f compose.vps.yaml ps
docker compose -f compose.vps.yaml logs proxy
```

### Mode TLS langsung (port 80 sudah dipakai)

Server HTTPS dimasukkan ke jaringan Docker tanpa memakai port 80. Anda menyiapkan sertifikatnya sendiri (misalnya dari `certbot certonly --standalone` atau penyedia lain), lalu letakkan sebagai `vps/tls/fullchain.pem` dan `vps/tls/privkey.pem`:

```bash
mkdir -p vps/tls
# salin sertifikat domain ke vps/tls/fullchain.pem dan kunci privat ke vps/tls/privkey.pem
export DOMAIN=car-racing.contoh.id
docker compose -f compose.vps.yaml --profile tls up -d --build --wait
docker compose -f compose.vps.yaml ps
docker compose -f compose.vps.yaml logs tls
```

Cek di VPS tidak ada proses lain yang memegang port 443 sebelum menjalankan ini:

```bash
sudo ss -ltnp '( sport = :443 )'
```

Jika sertifikat diperbarui, salin ulang ke `vps/tls/` lalu jalankan `docker compose -f compose.vps.yaml --profile tls up -d` agar kontainer memuat berkas baru.

### Mode tunnel (tanpa membuka port publik)

Hanya `game` yang berjalan, mendengarkan di `127.0.0.1:18443`. Arahkan reverse proxy yang sudah ada atau `cloudflared` ke port itu:

```bash
export DOMAIN=car-racing.contoh.id
docker compose -f compose.vps.yaml up -d --build --wait
```

Reverse proxy di host harus meneruskan header `Host` dan `Origin` asli ke `127.0.0.1:18443`, karena server memeriksanya saat upgrade WebSocket.

### Semua mode

Buka `https://car-racing.contoh.id/` di PC dan HP. Semua peserta memakai domain yang sama; room berada di proses server yang sama. Untuk sensor gerak, buka alamat bagian `https://` di semua perangkat.

Catatan:

- `compose.vps.yaml` tidak memakai `LAN_IP`. Pada mode Caddy dan tunnel, server mendengarkan di `127.0.0.1:18443` dan proxy meneruskan trafik publik ke sana; pada mode TLS langsung, server mendengarkan di port 443 kontainer. Port 8444/8443 tidak perlu dibuka ke internet.
- Variabel `DOMAIN` harus diisi di setiap terminal baru sebelum perintah Compose, termasuk `ps`, `logs` dan `down`. Mode `proxy`, `tls` dan tunnel dipilih lewat `--profile`; tanpa `--profile` hanya layanan `game` yang dijalankan.
- `PUBLIC_ORIGIN` = `https://$DOMAIN` (mode Caddy/tunnel) atau `https://$DOMAIN:443` (mode TLS langsung). Server memeriksa `Host` dan `Origin` saat upgrade WebSocket, jadi `https://` harus diakses persis dengan domain itu; jangan lewat IP mentah.
- Pada mode Caddy, data sertifikat disimpan di volume Docker `tiltracer-vps_caddy-data`. Saat ganti domain, hentikan stack lalu hapus volume `tiltracer-vps_caddy-data` dan `tiltracer-vps_caddy-config` sebelum menjalankan ulang dengan domain baru.
- Setelah perubahan kode, jalankan lagi perintah `up -d --build --wait` yang sama dengan profil mode Anda.
- Hentikan dengan `docker compose -f compose.vps.yaml --profile <mode> down` (untuk mode tunnel tanpa `--profile`).

## Instalasi

- PC: [Node.js 24.x](https://nodejs.org/en/download) dengan npm dan npx, serta browser dengan WebGL 2 dan WebAssembly. Contoh di bawah menggunakan PowerShell di Windows.
- HP (opsional): Chrome di Android atau Safari di iPhone. Jika sensor gerak tidak tersedia, gunakan setir sentuh.
- Gunakan folder proyek yang berisi `package.json` dan `pnpm-lock.yaml`. Sesuaikan `D:\game` jika lokasinya berbeda. Instalasi awal memerlukan internet bila paket belum tersedia di cache.

```powershell
Set-Location D:\game
node --version
npx --yes pnpm@12.30.1 --version
npx --yes pnpm@12.30.1 install --frozen-lockfile --ignore-scripts
npx --yes pnpm@12.30.1 build
```

Versi yang diharapkan: `v24.x.x` dan `12.30.1`. Tidak perlu memasang pnpm global. Jika ada perintah yang gagal, perbaiki sebelum melanjutkan. Build memeriksa TypeScript lalu menghasilkan `apps/game/dist` dan `apps/controller/dist`.

## Main di PC

Di PowerShell baru dari folder proyek, tanpa variabel server khusus:

```powershell
node apps/server/src/index.ts
```

Biarkan terminal terbuka. Buka [http://127.0.0.1:8443/](http://127.0.0.1:8443/) dan pilih **Main dengan keyboard**. Tahan **W**; mobil bergerak setelah hitung mundur. Tekan **Ctrl+C** di terminal untuk menghentikan server.

Untuk mencoba pengendali tanpa HP, buka [halaman pengendali](http://127.0.0.1:8443/controller) di jendela kedua. Tampilkan kedua jendela berdampingan agar game tidak dijeda. Pilih **Mulai** di game, ikuti [cara manual](#hubungkan-hp), lalu pilih **Setir Sentuh**. Alamat `127.0.0.1` pada HP menunjuk ke HP itu sendiri, bukan PC.

## Main lewat Wi-Fi

### Siapkan jaringan

1. Hentikan server lokal dengan **Ctrl+C**. Sambungkan PC dan HP ke Wi-Fi privat yang sama. Hindari jaringan tamu yang memblokir komunikasi antarperangkat.
2. Jalankan `ipconfig` di PC. Catat **IPv4 Address** adaptor Wi-Fi yang aktif, bukan alamat gateway. Contoh: `192.168.1.23`.
3. Jika firewall memblokir koneksi, izinkan TCP masuk pada port `8443` hanya dari subnet lokal di profil jaringan privat. Jangan matikan firewall atau membuka port di router.

### Siapkan HTTPS

Jika sudah menggunakan profil Docker `gyro`, jangan timpa sertifikat Docker dengan mkcert. Langsung ikuti petunjuk Android/iPhone di bawah dengan `certs/rootCA.pem`.

Untuk instalasi Node terpisah, pasang [mkcert](https://github.com/FiloSottile/mkcert#installation) di PC. `mkcert -install` menambahkan otoritas sertifikat (CA) lokal ke daftar tepercaya PC. Lakukan hanya pada perangkat yang Anda kelola. Bila pemasangan CA tidak diizinkan, lihat [opsi tunnel](#tunnel-sementara).

Jalankan di PowerShell baru dari folder proyek. Masukkan hanya angka IPv4 saat diminta, tanpa `https://` atau port.

```powershell
$ip = Read-Host 'IPv4 Wi-Fi PC'
mkcert -install
New-Item -ItemType Directory -Force certs | Out-Null
mkcert -cert-file certs/lan.pem -key-file certs/lan-key.pem $ip
Join-Path (mkcert -CAROOT) 'rootCA.pem'
```

Pindahkan **hanya `rootCA.pem`** dari lokasi yang dicetak ke HP melalui saluran tepercaya. **Jangan bagikan `rootCA-key.pem`, `lan-key.pem` atau seluruh folder CA.** Orang yang memiliki kunci privat CA dapat membuat sertifikat yang dipercaya perangkat Anda.

- **Android:** di pengaturan keamanan, pilih pemasangan sertifikat CA pengguna. Pilih `rootCA.pem`, lalu buka Chrome. Nama menu berbeda menurut perangkat.
- **iPhone:** buka sertifikat, pasang profil unduhan di Pengaturan, lalu aktifkan kepercayaan penuh untuk CA tersebut di **Umum > Mengenai > Pengaturan Kepercayaan Sertifikat**. Gunakan Safari.

Hapus CA uji dari HP bila tidak digunakan lagi. Jangan melewati peringatan sertifikat di browser.

### Jalankan server LAN

Masih di terminal yang sama, jalankan:

```powershell
$env:PUBLIC_ORIGIN = "https://${ip}:8443"
$env:TLS_CERT = (Resolve-Path certs/lan.pem).Path
$env:TLS_KEY = (Resolve-Path certs/lan-key.pem).Path
node apps/server/src/index.ts
```

Contoh keluaran untuk IP `192.168.1.23`:

```text
Game & multiplayer: https://192.168.1.23:8443/
Setir solo: https://192.168.1.23:8443/controller
```

Buka alamat **Game & multiplayer** yang dicetak server, termasuk `https://` dan port, meski bermain dari komputer yang menjalankan server. Kedua perangkat harus memakai skema, alamat dan port yang sama. Untuk sesi berikutnya dengan IP dan sertifikat yang masih sama, tetapkan ulang `$ip` di terminal baru lalu jalankan blok server LAN. Jika IP berubah, buat ulang sertifikat untuk IP baru.

### Hubungkan HP

Klik **Mulai** di PC. Pilih salah satu cara berikut:

- **QR:** pindai QR dengan kamera HP dan buka tautannya di browser. QR memuat token untuk langsung bergabung. Jangan bagikan gambar atau tautannya.
- **Manual:** buka alamat **Setir solo** yang dicetak server, masukkan keempat digit **Kode room** termasuk nol di depan, lalu tekan **Gabung**. Di PC, pilih **Izinkan** dalam 30 detik hanya untuk permintaan Anda.

Satu room menerima satu HP. Waktu untuk bergabung pertama kali adalah 10 menit sejak room dibuat. Jika kedaluwarsa, kembali ke menu dan buat room baru.

1. Di HP pilih **Aktifkan Sensor**. Izinkan akses gerak saat browser meminta. Pegang HP secara horizontal seperti setir, layar menghadap Anda, bukan telentang di meja.
2. Posisikan tangan untuk melaju lurus, tekan **Set Netral**, lalu putar HP ke kiri dan kanan. Jika posisi tangan berubah, tekan **Re-center**. Alternatifnya pilih **Setir Sentuh** dan geser pengatur arah. Lepaskan untuk kembali lurus.
3. Tahan **Gas** untuk memulai hitung mundur. Biarkan kedua halaman terlihat. **WebRTC** berarti input dikirim langsung; **Mode Relay** berarti input lewat server dan tetap bisa dipakai.
4. Jika koneksi putus, biarkan halaman HP terbuka. Pulihkan Wi-Fi dalam 60 detik sejak server mendeteksi putus, tunggu sambungan kembali, lalu tekan **Lanjutkan**. Jika sesi berakhir, buat room baru. Memuat ulang halaman HP bisa menghilangkan sesi.

## Multiplayer LAN

Balapan melawan 1-3 pemain lain di jaringan privat yang sama, lewat kabel LAN atau Wi-Fi. Setiap perangkat memakai keyboard sendiri, tombol sentuh di HP, atau HP gyro per pemain lewat [mode gyro](#pasangkan-hp-tiap-pemain-gyro-multiplayer). Jika Docker sudah aktif, langsung ke [Mulai balapan](#mulai-balapan). Jangan menjalankan dua server di port yang sama.

### Jalankan server multiplayer

Di PowerShell baru dari folder proyek (setelah build), tanpa variabel server lain:

```powershell
$env:LAN_IP = '192.168.1.36'   # ganti dengan IPv4 Wi-Fi privat PC Anda
node apps/server/src/index.ts
```

Server HTTP hanya mendengarkan di IP tersebut pada port `8444`. Ganti contoh `192.168.1.36` dengan alamat dari `ipconfig`. Jika firewall memblokir, izinkan TCP masuk pada port `8444` hanya dari subnet lokal di profil jaringan privat.

### Mulai balapan

1. Semua perangkat membuka `http://192.168.1.36:8444/` (alamat IP PC dan port yang sama) di browser.
2. Pilih **Multiplayer**, masukkan nama.
3. Pemain pertama (host) memilih **Buat room**; pemain lain memasukkan enam digit kode room lalu **Gabung room**.
4. Host menekan **Mulai balapan** setelah semua pemain bergabung (2-4 perangkat).

Gunakan `/` di setiap perangkat, termasuk HP. Setiap pemain melihat lintasan dari mobilnya sendiri. Gunakan WASD atau tombol panah di PC, atau tombol sentuh di HP. Kode balapan enam digit dipakai di `/`; halaman `/controller` memakai kode empat digit untuk memasangkan HP ke tampilan, baik setir solo maupun gyro multiplayer. Jika sudah menjalankan server HTTPS, gunakan alamat HTTPS game yang sama di semua perangkat tanpa menjalankan server kedua.

Server menentukan waktu dan posisi mobil. Balapan berlangsung tiga lap tanpa jeda bersama. Mobil aktif dalam satu room bisa saling bertabrakan dan mendorong, dengan posisi hasilnya ditentukan server; pembatas lintasan tetap berfungsi, dan mobil bayangan (ghost) solo tetap tidak fisik. Jangan muat ulang halaman saat balapan: pemain baru tidak bisa masuk setelah start.

## Kontrol balapan

Tabel berikut untuk mode solo dengan keyboard atau HP terpisah sebagai setir.

| Aksi | Keyboard PC | HP |
| --- | --- | --- |
| Gas / rem | W / S atau panah atas / bawah | Gas / Rem |
| Belok | A / D atau panah kiri / kanan | Putar HP atau geser setir |
| Rem tangan untuk drift | Spasi | Handbrake |
| Nitro | Shift sambil menekan gas | Nitro bersama Gas |
| Kembali ke checkpoint terakhir | R | Reset |
| Jeda / lanjut | Esc | Tombol jeda / Lanjutkan |

Lewati checkpoint berurutan dan searah. Reset memiliki jeda 3 detik. Setelah tiga lap, lihat rincian waktu lalu pilih **Balapan lagi**. Jika penyimpanan browser tersedia, mobil bayangan (*ghost*) mengulang rekor lokal pada profil dan alamat situs yang sama. Berganti dari HTTP lokal ke HTTPS LAN berarti memakai penyimpanan berbeda.

Getaran dan kemampuan menjaga layar tetap aktif bergantung pada perangkat dan izin browser. Jika getaran tidak tersedia, perhatikan kilatan di layar pengendali. Versi ini belum menyertakan audio.

## Konfigurasi environment

[Server](apps/server/src/index.ts) membaca variabel proses saat mulai. Perintah di atas tidak memuat `.env` secara otomatis. Gunakan `$env:` di terminal yang menjalankan server. Untuk berganti mode, hentikan server lalu buka PowerShell baru tanpa variabel mode sebelumnya.

| Variabel | PC lokal | LAN HTTPS | Tunnel sementara | VPS |
| --- | --- | --- | --- | --- |
| `PUBLIC_ORIGIN` | Tidak diatur, bawaan `http://127.0.0.1:8443` | `https://192.168.1.23:8443` (contoh) | Origin HTTPS publik dari penyedia | `https://$DOMAIN` atau `https://$DOMAIN:443` |
| `TLS_CERT` | Tidak diatur | Lokasi sertifikat server `lan.pem` | Tidak diatur | Tidak diatur (Caddy) atau `fullchain.pem` (TLS langsung) |
| `TLS_KEY` | Tidak diatur | Lokasi kunci privat `lan-key.pem` | Tidak diatur | Tidak diatur (Caddy) atau `privkey.pem` (TLS langsung) |
| `TUNNEL_PORT` | Tidak diatur | Tidak diatur | Port lokal 1-65535, misalnya `18443` | `18443` |
| `LAN_IP` | Tidak diatur | Tidak diatur (lihat [Multiplayer LAN](#multiplayer-lan)) | Tidak diatur | Tidak diatur |

Saat `LAN_IP` diatur (dan variabel mode lain tidak diatur), server mode multiplayer HTTP mendengarkan **hanya pada IP tersebut** di port `8444`, bukan `0.0.0.0`.

Gunakan `PUBLIC_ORIGIN` tanpa path, parameter, atau `/` penutup. Dalam mode LAN, server mendengarkan di `0.0.0.0` pada port dari origin (443 jika tidak ditulis). Jangan gunakan `0.0.0.0` sebagai alamat browser. Mode PC dan tunnel hanya mendengarkan di `127.0.0.1`. Jika `TLS_CERT` dan `TLS_KEY` diatur bersama `TUNNEL_PORT`, `PUBLIC_ORIGIN` wajib menyebut portnya, misalnya `https://$DOMAIN:443`, dan server mendengarkan di `0.0.0.0` pada port itu. Tidak ada variabel `PORT` terpisah.

### Tunnel sementara

Opsi uji jika LAN tidak memungkinkan. **Alamat ini publik** dan trafik relay melewati pihak ketiga. Jangan sebarkan URL, QR atau kode. Gunakan hanya selama pengujian.

1. Pasang [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/). Di terminal A, jalankan `cloudflared tunnel --url http://127.0.0.1:18443` dan catat alamat HTTPS yang diberikan.
2. Di terminal B yang baru, dari folder proyek setelah build, jalankan:

```powershell
$env:TUNNEL_PORT = '18443'
$env:PUBLIC_ORIGIN = Read-Host 'Alamat HTTPS dari terminal A tanpa garis miring akhir'
node apps/server/src/index.ts
```

3. Gunakan alamat publik yang sama di PC dan HP. Ikuti [langkah pairing](#hubungkan-hp). Hentikan kedua proses dengan **Ctrl+C** setelah uji. Jika domain berubah, perbarui `PUBLIC_ORIGIN` dan mulai ulang server.

## Pengembangan

Jalankan dari root dengan `npx --yes pnpm@12.30.1` diikuti nama skrip, misalnya `npx --yes pnpm@12.30.1 dev`.

| Skrip | Fungsi |
| --- | --- |
| `typecheck` | Memeriksa TypeScript tanpa menghasilkan berkas. |
| `build` | Menjalankan `typecheck` dan membangun kedua aplikasi web. |
| `start` | Menjalankan server dengan hasil build yang ada. |
| `dev` | Build sekali, lalu pantau perubahan server lewat Node. Setelah mengubah aplikasi web, jalankan `build` lagi dan muat ulang browser. |
| `host` | Monitor input terminal untuk [uji controller](docs/verify/phase2.md). Tidak diperlukan untuk bermain. |

Satu proses Node menyajikan [game](apps/game/) di `/` dan [controller](apps/controller/) di `/controller` atau `/c`. Dalam mode solo, PC menjalankan simulasi dan [server pairing](apps/server/src/rooms.ts) mengatur WebRTC serta relay di `/ws`. Dalam multiplayer, [server balapan](apps/server/src/races.ts) menerima kontrol dan mengirim posisi semua pemain melalui `/race`. Room berada di memori dan hilang saat server dimulai ulang.

Jika memindahkan game ke PC lain, gunakan proyek lengkap termasuk `packages/`, `phase1/protocol.schema.json`, manifest dan lockfile. Jangan hanya menyalin `dist`: hosting statis tidak menyediakan `/ws`. Instal dan build ulang di PC tujuan, lalu siapkan sertifikat untuk IP-nya sendiri. Jangan ikut menyalin kunci privat.

## Pemecahan masalah

| Gejala | Langkah pemeriksaan |
| --- | --- |
| `node` atau `npx` tidak dikenali | Pasang Node 24.x beserta npm, lalu buka PowerShell baru. Jika skrip PowerShell untuk npx diblokir, gunakan `npx.cmd`. |
| `EADDRINUSE` | Hentikan server lama yang memakai port tersebut. Jangan jalankan `dev` dan `start` bersamaan. |
| Halaman 404 atau tampilan lama | Pastikan build sukses di root, kemudian muat ulang. Jangan membuka `index.html` langsung dari disk. |
| Game 3D tidak muncul | Periksa WebGL 2, akselerasi grafis browser dan driver GPU. Tunggu pemuatan awal selesai. |
| HP tidak dapat membuka tautan | Periksa apakah URL memakai IPv4 PC, HTTPS, port yang benar, Wi-Fi yang sama, izin firewall privat dan tidak ada isolasi klien. |
| Peringatan sertifikat | Pastikan IP pada sertifikat masih cocok dan CA yang benar dipercaya di kedua perangkat. Untuk Docker gyro, cocokkan sidik jari `rootCA.pem` sebelum memasang. Jangan lanjutkan sampai peringatan hilang. |
| Halaman tampil tetapi `/ws` mendapat 403 | Gunakan alamat persis dari terminal. Server memeriksa `Host` dan `Origin`. Pada tunnel, periksa penerusan host publik. |
| Room penuh atau terlalu banyak percobaan | Tutup permintaan lama atau buat room baru. Untuk kode manual, batasnya 5 percobaan per IP per menit. Tunggu satu menit sebelum mencoba lagi. |
| Setir tidak merespons atau melenceng | Periksa izin gerak dan HTTPS. Tegakkan HP, lalu gunakan **Re-center**. Bila sensor berhenti mengirim data saat belok, pilih **Setir Sentuh**. |

## Checklist verifikasi

Tandai setelah mencoba pada perangkat Anda. Untuk memeriksa halaman lokal saat server aktif, jalankan dari PowerShell kedua:

```powershell
curl.exe -fsSI http://127.0.0.1:8443/
curl.exe -fsSI http://127.0.0.1:8443/controller
curl.exe -fsSI http://127.0.0.1:8443/c
```

- [ ] Instalasi dan build selesai tanpa error. Ketiga perintah lokal menampilkan `HTTP/1.1 200 OK`.
- [ ] Di PC, **Main dengan keyboard** memulai hitung mundur. Gas, rem, setir dan jeda bekerja.
- [ ] Pada Wi-Fi, kedua perangkat membuka alamat HTTPS tanpa peringatan sertifikat.
- [ ] QR menghubungkan HP langsung. Dalam room baru, kode manual baru diterima setelah **Izinkan** di PC.
- [ ] Kalibrasi, belok, Re-center, pedal dan setir sentuh mengubah kontrol mobil sesuai tindakan.
- [ ] Dalam mode solo, putuskan Wi-Fi HP selama 10 detik tanpa menutup tab. Game dijeda, lalu dapat dilanjutkan setelah tersambung lagi tanpa pedal lama tertahan.
- [ ] Tiga lap sah menghasilkan rincian waktu dan opsi balapan ulang.
- [ ] Dua perangkat membuka `/`, masuk dengan kode balapan yang sama dan melihat nama masing-masing. Saat hanya satu menekan gas, hanya mobil pemain tersebut yang bergerak di kedua layar.
- [ ] Dengan `--profile gyro`, `https://IP:8443` terbuka tanpa peringatan sertifikat di PC dan semua HP.
- [ ] Sidik jari `rootCA.pem` di setiap HP cocok dengan keluaran `openssl x509` di PC sebelum dipasang.
- [ ] Dua HP terpasang ke dua tampilan berbeda dalam room enam digit yang sama; setiap mobil merespons gyro HP pemainnya sendiri, bukan HP pemain lain.
- [ ] **Set Netral**, **Re-center** dan pedal di tiap HP bekerja; melepas **GAS** menghentikan akselerasi, **REM** memperlambat mobil pemain tersebut.
- [ ] Putuskan Wi-Fi satu HP saat balapan multiplayer tanpa menutup tab; pemulihan **Lanjutkan** atau pasang ulang lewat `/controller` berjalan sesuai deskripsi.

Uji lokal Playwright: dua tampilan dan dua controller Chromium terpisah, satu lewat tautan QR dan satu lewat kode manual. Controller menerima `DeviceOrientationEvent` sintetis setiap 60 ms dengan `gamma=-80` dan `beta` bergantian 0, +30 atau -30 derajat. Keluaran `/race` berikut memakai format `[nama, setir, km/jam]`:

```json
{"unique":true,"A":[true,"Sensor","WebRTC"],"B":[true,"Sensor","WebRTC"],"first":[["Ari",0.5290129962631893,11],["Bima",0,0]],"opposite":[["Ari",0.5493781186007513,26],["Bima",-0.5463829030973737,10]],"center":[["Ari",0.00697890674616321,26],["Bima",-0.5493849860442096,24]],"fallback":[["Ari",-0.8323804495902921,0],["Bima",-0.5493942075869013,3]],"done":true}
```

Pada `fallback`, controller Ari ditutup dan keyboard mengambil alih. Uji pertama sempat berhenti di kalibrasi; uji ulang menunggu **Set Netral** aktif sebelum mengetuknya. Browser uji terisolasi mengabaikan kesalahan sertifikat, bukan menguji kepercayaan CA perangkat. Izin OS, kamera QR dan gyro fisik belum diuji. Tandai daftar ini hanya setelah mencoba sendiri.

Untuk prosedur dan bukti uji sebelumnya, lihat [integrasi desktop](docs/verify/phase3.md), [simulasi balapan](docs/verify/phase4.md) serta [pengujian sensor dan jaringan](docs/verify/phase5.md). Simulasi browser tidak membuktikan kinerja sensor fisik atau latensi Wi-Fi Anda.
