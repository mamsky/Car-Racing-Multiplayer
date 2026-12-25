# TeRacer

Balapan 3D melawan waktu di Sirkuit Arunika. Selesaikan tiga lap di browser PC. Gunakan keyboard atau jadikan HP sebagai setir tanpa memasang aplikasi game di HP.

**Pertama kali?** Jalankan [instalasi](#instalasi) sekali, lalu pilih [main di PC](#main-di-pc) atau [VPS](#vps-domain-publik-https) untuk multiplayer lewat domain publik. Mode bawaan hanya bisa diakses dari PC itu sendiri. Sensor gerak HP memerlukan HTTPS; tombol sentuh tidak.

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

Sertifikat Let's Encrypt dibuat dan diperbarui otomatis oleh Caddy, jadi HP tidak perlu memasang CA sendiri. Port 80 dan 443 harus terbuka dan tidak dipakai layanan lain.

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

Contoh satu VPS yang sudah memakai nginx di port 80 (loopback) plus Cloudflare Tunnel untuk situs lain:

1. Server block nginx yang meneruskan ke game, termasuk header upgrade WebSocket:

```nginx
server {
    listen 127.0.0.1:80;
    listen [::1]:80;
    server_name car-racing.contoh.id;

    location / {
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-Proto $http_x_forwarded_proto;
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        "upgrade";
        proxy_buffering off;
        proxy_read_timeout 3600s;
        proxy_pass http://127.0.0.1:18443;
    }
}
```

2. Ingress cloudflared untuk hostname itu, sebelum aturan `http_status:404`:

```yaml
  - hostname: car-racing.contoh.id
    service: http://127.0.0.1:80
    originRequest:
      httpHostHeader: car-racing.contoh.id
```

3. Arahkan DNS hostname ke tunnel (dashboard Cloudflare atau `cloudflared tunnel route dns <tunnel> car-racing.contoh.id`), lalu muat ulang nginx dan cloudflared.

Dengan alur ini tidak ada port publik yang dibuka (`443` tidak dipakai); `PUBLIC_ORIGIN` tetap `https://$DOMAIN` karena browser mengakses lewat Cloudflare.

### Semua mode

Buka `https://car-racing.contoh.id/` di PC dan HP. Semua peserta memakai domain yang sama; room berada di proses server yang sama. Untuk sensor gerak, buka alamat bagian `https://` di semua perangkat.

Catatan:

- Pada mode Caddy dan tunnel, server mendengarkan di `127.0.0.1:18443` dan proxy meneruskan trafik publik ke sana; pada mode TLS langsung, server mendengarkan di port 443 kontainer. Port 443 (dan 80 untuk Caddy) perlu terbuka ke internet; port lain tidak.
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

Untuk mencoba pengendali tanpa HP, buka [halaman pengendali](http://127.0.0.1:8443/controller) di jendela kedua. Tampilkan kedua jendela berdampingan agar game tidak dijeda. Pilih **Mulai** di game, masukkan kode empat digit yang tampil, lalu pilih **Setir Sentuh**. Alamat `127.0.0.1` pada HP menunjuk ke HP itu sendiri, bukan PC.

## Main dengan HP lewat VPS

Setelah server VPS aktif di domain publiknya, buka `https://<domain>/` di PC dan HP. Semua perangkat memakai domain yang sama; kamera HP dapat memindai QR untuk langsung bergabung, atau masukkan kode empat digit yang tampil di PC. Untuk sensor gerak, iOS dan Android memerlukan HTTPS yang dipercaya; sertifikat Let's Encrypt dari mode Caddy sudah dipercaya tanpa memasang CA tambahan.

### Pasangkan HP solo

1. Klik **Mulai** di PC. Pilih salah satu cara berikut:
   - **QR:** pindai QR dengan kamera HP dan buka tautannya di browser. QR memuat token untuk langsung bergabung. Jangan bagikan gambar atau tautannya.
   - **Manual:** buka alamat **Setir solo** lalu masukkan keempat digit **Kode room** termasuk nol di depan, lalu tekan **Gabung**. Di PC, pilih **Izinkan** dalam 30 detik hanya untuk permintaan Anda.
2. Satu room menerima satu HP. Waktu untuk bergabung pertama kali adalah 10 menit sejak room dibuat. Jika kedaluwarsa, kembali ke menu dan buat room baru.
3. Di HP pilih **Aktifkan Sensor**. Izinkan akses gerak saat browser meminta. Pegang HP secara horizontal seperti setir, layar menghadap Anda, bukan telentang di meja.
4. Posisikan tangan untuk melaju lurus, tekan **Set Netral**, lalu putar HP ke kiri dan kanan. Jika posisi tangan berubah, tekan **Re-center**. Alternatifnya pilih **Setir Sentuh** dan geser pengatur arah. Lepaskan untuk kembali lurus.
5. Tahan **Gas** untuk memulai hitung mundur. Biarkan kedua halaman terlihat. **WebRTC** berarti input dikirim langsung; **Mode Relay** berarti input lewat server dan tetap bisa dipakai.
6. Jika koneksi putus, biarkan halaman HP terbuka. Pulihkan Wi-Fi dalam 60 detik sejak server mendeteksi putus, tunggu sambungan kembali, lalu tekan **Lanjutkan**. Jika sesi berakhir, buat room baru. Memuat ulang halaman HP bisa menghilangkan sesi.

## Multiplayer lewat VPS

Balapan melawan 1-3 pemain lain lewat domain VPS. Setiap perangkat membuka alamat yang sama di browser dan memakai keyboard sendiri, tombol sentuh di HP, atau HP gyro per pemain.

1. Semua perangkat membuka `https://<domain>/`.
2. Pilih **Multiplayer**, masukkan nama.
3. Pemain pertama (host) memilih **Buat room**; pemain lain memasukkan enam digit kode room lalu **Gabung room**.
4. Host menekan **Mulai balapan** setelah semua pemain bergabung (2-4 perangkat).

Gunakan `/` di setiap perangkat, termasuk HP. Setiap pemain melihat lintasan dari mobilnya sendiri. Gunakan WASD atau tombol panah di PC, atau tombol sentuh di HP. Kode balapan enam digit dipakai di `/`; halaman `/controller` memakai kode empat digit untuk memasangkan HP ke tampilan, baik setir solo maupun gyro multiplayer.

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

Lewati checkpoint berurutan dan searah. Reset memiliki jeda 3 detik. Setelah tiga lap, lihat rincian waktu lalu pilih **Balapan lagi**. Jika penyimpanan browser tersedia, mobil bayangan (*ghost*) mengulang rekor lokal pada profil dan alamat situs yang sama. Berganti antara HTTP lokal (`127.0.0.1:8443`) dan domain VPS berarti memakai penyimpanan berbeda.

Getaran dan kemampuan menjaga layar tetap aktif bergantung pada perangkat dan izin browser. Jika getaran tidak tersedia, perhatikan kilatan di layar pengendali. Versi ini belum menyertakan audio.

## Konfigurasi environment

[Server](apps/server/src/index.ts) membaca variabel proses saat mulai. Perintah di atas tidak memuat `.env` secara otomatis. Gunakan `$env:` di terminal yang menjalankan server. Untuk berganti mode, hentikan server lalu buka PowerShell baru tanpa variabel mode sebelumnya.

| Variabel | PC lokal | Tunnel sementara | VPS |
| --- | --- | --- | --- |
| `PUBLIC_ORIGIN` | Tidak diatur, bawaan `http://127.0.0.1:8443` | Origin HTTPS publik dari penyedia | `https://$DOMAIN` atau `https://$DOMAIN:443` |
| `TLS_CERT` | Tidak diatur | Tidak diatur | Tidak diatur (Caddy) atau `fullchain.pem` (TLS langsung) |
| `TLS_KEY` | Tidak diatur | Tidak diatur | Tidak diatur (Caddy) atau `privkey.pem` (TLS langsung) |
| `TUNNEL_PORT` | Tidak diatur | Port lokal 1-65535, misalnya `18443` | `18443` |

Gunakan `PUBLIC_ORIGIN` tanpa path, parameter, atau `/` penutup. Mode PC, tunnel dan Caddy hanya mendengarkan di `127.0.0.1`. Jika `TLS_CERT` dan `TLS_KEY` diatur, server mendengarkan di `0.0.0.0` pada port dari origin (443 jika tidak ditulis); jangan gunakan `0.0.0.0` sebagai alamat browser. Jika `TLS_CERT` dan `TLS_KEY` diatur bersama `TUNNEL_PORT`, `PUBLIC_ORIGIN` wajib menyebut portnya, misalnya `https://$DOMAIN:443`. Tidak ada variabel `PORT` terpisah.

### Tunnel sementara

Opsi uji cepat sebelum VPS siap. **Alamat ini publik** dan trafik relay melewati pihak ketiga. Jangan sebarkan URL, QR atau kode. Gunakan hanya selama pengujian.

1. Pasang [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/). Di terminal A, jalankan `cloudflared tunnel --url http://127.0.0.1:18443` dan catat alamat HTTPS yang diberikan.
2. Di terminal B yang baru, dari folder proyek setelah build, jalankan:

```powershell
$env:TUNNEL_PORT = '18443'
$env:PUBLIC_ORIGIN = Read-Host 'Alamat HTTPS dari terminal A tanpa garis miring akhir'
node apps/server/src/index.ts
```

3. Gunakan alamat publik yang sama di PC dan HP. Ikuti [langkah pasangkan HP](#pasangkan-hp-solo). Hentikan kedua proses dengan **Ctrl+C** setelah uji. Jika domain berubah, perbarui `PUBLIC_ORIGIN` dan mulai ulang server.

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

Jika memindahkan game ke PC lain, gunakan proyek lengkap termasuk `packages/`, `phase1/protocol.schema.json`, manifest dan lockfile. Jangan hanya menyalin `dist`: hosting statis tidak menyediakan `/ws`. Instal dan build ulang di PC tujuan. Jangan ikut menyalin kunci privat.

## Pemecahan masalah

| Gejala | Langkah pemeriksaan |
| --- | --- |
| `node` atau `npx` tidak dikenali | Pasang Node 24.x beserta npm, lalu buka PowerShell baru. Jika skrip PowerShell untuk npx diblokir, gunakan `npx.cmd`. |
| `EADDRINUSE` | Hentikan server lama yang memakai port tersebut. Jangan jalankan `dev` dan `start` bersamaan. |
| Halaman 404 atau tampilan lama | Pastikan build sukses di root, kemudian muat ulang. Jangan membuka `index.html` langsung dari disk. |
| Game 3D tidak muncul | Periksa WebGL 2, akselerasi grafis browser dan driver GPU. Tunggu pemuatan awal selesai. |
| HP tidak dapat membuka tautan | Pastikan HP membuka domain VPS yang sama dengan `PUBLIC_ORIGIN` dan DNS domain mengarah ke VPS. Untuk tunnel sementara, periksa alamat publik dari penyedia. |
| Peringatan sertifikat | Pastikan domain di browser sama dengan `PUBLIC_ORIGIN` dan sertifikat valid. Pada mode TLS langsung, periksa masa berlaku `vps/tls/fullchain.pem` lalu jalankan `up -d` lagi. Jangan lanjutkan sampai peringatan hilang. |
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
- [ ] Pada domain VPS, PC dan HP membuka alamat HTTPS tanpa peringatan sertifikat.
- [ ] QR menghubungkan HP langsung. Dalam room baru, kode manual baru diterima setelah **Izinkan** di PC.
- [ ] Kalibrasi, belok, Re-center, pedal dan setir sentuh mengubah kontrol mobil sesuai tindakan.
- [ ] Dalam mode solo, putuskan Wi-Fi HP selama 10 detik tanpa menutup tab. Game dijeda, lalu dapat dilanjutkan setelah tersambung lagi tanpa pedal lama tertahan.
- [ ] Tiga lap sah menghasilkan rincian waktu dan opsi balapan ulang.
- [ ] Dua perangkat membuka `/`, masuk dengan kode balapan yang sama dan melihat nama masing-masing. Saat hanya satu menekan gas, hanya mobil pemain tersebut yang bergerak di kedua layar.
- [ ] Dua HP terpasang ke dua tampilan berbeda dalam room enam digit yang sama; setiap mobil merespons gyro HP pemainnya sendiri, bukan HP pemain lain.
- [ ] **Set Netral**, **Re-center** dan pedal di tiap HP bekerja; melepas **GAS** menghentikan akselerasi, **REM** memperlambat mobil pemain tersebut.
- [ ] Putuskan Wi-Fi satu HP saat balapan multiplayer tanpa menutup tab; pemulihan **Lanjutkan** atau pasang ulang lewat `/controller` berjalan sesuai deskripsi.

Uji lokal Playwright: dua tampilan dan dua controller Chromium terpisah, satu lewat tautan QR dan satu lewat kode manual. Controller menerima `DeviceOrientationEvent` sintetis setiap 60 ms dengan `gamma=-80` dan `beta` bergantian 0, +30 atau -30 derajat. Keluaran `/race` berikut memakai format `[nama, setir, km/jam]`:

```json
{"unique":true,"A":[true,"Sensor","WebRTC"],"B":[true,"Sensor","WebRTC"],"first":[["Ari",0.5290129962631893,11],["Bima",0,0]],"opposite":[["Ari",0.5493781186007513,26],["Bima",-0.5463829030973737,10]],"center":[["Ari",0.00697890674616321,26],["Bima",-0.5493849860442096,24]],"fallback":[["Ari",-0.8323804495902921,0],["Bima",-0.5493942075869013,3]],"done":true}
```

Pada `fallback`, controller Ari ditutup dan keyboard mengambil alih. Uji pertama sempat berhenti di kalibrasi; uji ulang menunggu **Set Netral** aktif sebelum mengetuknya. Browser uji terisolasi mengabaikan kesalahan sertifikat, bukan menguji kepercayaan CA perangkat. Izin OS, kamera QR dan gyro fisik belum diuji. Tandai daftar ini hanya setelah mencoba sendiri.

Untuk prosedur dan bukti uji sebelumnya, lihat [integrasi desktop](docs/verify/phase3.md), [simulasi balapan](docs/verify/phase4.md) serta [pengujian sensor dan jaringan](docs/verify/phase5.md). Simulasi browser tidak membuktikan kinerja sensor fisik atau latensi Wi-Fi Anda.
