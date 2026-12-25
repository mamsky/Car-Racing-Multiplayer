# Multiplayer: Bandwidth Awal dan Cara Verifikasi Manual

Tanggal: 25 Desember 2026. Dua bagian terpisah: eksperimen bandwidth yang sudah dijalankan di loopback, dan cek manual yang belum pernah dieksekusi.

- Tabel Bagian A: angka mentah, disalin tanpa perubahan. `CONFIRMED` sebagai catatan run loopback; uji ulang dengan jendela sampel yang sama.
- Bagian B (LAN, ponsel, FPS, RTT, jitter): `UNCONFIRMED`. Belum dijalankan, tidak ada run jaringan nyata dalam sesi ini.
- Bukan klaim selesai, rilis, atau deploy.

## Bagian A: Eksperimen bandwidth (loopback, sudah dijalankan)

- Tiga run untuk server lama (JSON), tiga run untuk server baru (biner). Satu run menjalankan tiga room independen 2, 3, dan 4 pemain secara paralel.
- Klien pengujian mengirim gas setiap 33 ms agar perbandingan setara. Game di browser menargetkan 60 kiriman/detik dengan timer terpisah dari render, serta langsung mengirim saat tombol ditekan atau dilepas (`apps/game/src/lan-input.ts`).
- Sampel: byte payload balapan yang masuk ke klien pertama tiap room, diukur pada jendela 3.5-6.5 detik sejak balapan mulai.

Byte per detik, klien pertama; satu nilai per run.

| Pemain | JSON run 1 | JSON run 2 | JSON run 3 | Biner run 1 | Biner run 2 | Biner run 3 |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | 9669 | 9242 | 9669 | 5309 | 5280 | 5280 |
| 3 | 13107 | 13963 | 13963 | 7680 | 7680 | 7680 |
| 4 | 18322 | 18322 | 18322 | 10080 | 10024 | 10080 |

### Ringkasan

Median dihitung pada setiap baris, menyilang tiga run (bukan per kolom):

| Pemain | Median JSON | Median biner | Reduksi |
| --- | --- | --- | --- |
| 2 | 9669 | 5280 | 45.4% |
| 3 | 13963 | 7680 | 45.0% |
| 4 | 18322 | 10080 | 45.0% |

Pengamatan dari angka di atas:

- Payload masuk satu klien turun sekitar 45% di ketiga konfigurasi.
- Biaya per pemain tambahan, dari selisih median: sekitar 4.3 KB/s dengan JSON, sekitar 2.4 KB/s dengan biner.
- Laju snapshot saat mobil bergerak: 20 Hz (lama) menjadi 60 Hz (baru). Laju snapshot hitung mundur: 20 Hz menjadi 30 Hz (hampiran). Payload tetap turun 45% meski laju snapshot bergerak naik tiga kali lipat, jadi ukuran per snapshot ikut menyusut.
- Ukuran payload biner pada lap pertama: 88 B (2 pemain), 128 B (3 pemain), 168 B (4 pemain). Polanya +40 B untuk setiap pemain tambahan.

### Batas

- Semua pengukuran memakai loopback lokal tanpa simulasi kehilangan paket. Waktu bolak-balik melalui Wi-Fi tidak tercakup.
- Angka hanya payload aplikasi, satu arah, satu klien, fase balapan. Bukan biaya jaringan total: belum ada header TCP/IP dan TLS, framing WebSocket, trafik keluar (termasuk input), fase lobi dan hitung mundur, trafik klien lain, retransmisi.
- Tiga run per versi server. Sebaran antar-run terlebar 4.4% (JSON 2 pemain), toleransi wajar untuk uji ulang sekitar 10%.
- FPS, ping, RTT ponsel, jitter tidak diukur sama sekali pada run ini.

### Cek ulang loopback dengan server saat ini (sudah dijalankan)

Tanggal: 25 Desember 2026. Server `apps/server/src/index.ts` dijalankan lokal (`http://127.0.0.1:8443/`), tanpa Docker dan tanpa TLS. Klien uji: satu proses Node dengan 2-4 koneksi WebSocket ke `/race` (mode biner, `binary: true`), menghitung frame biner masuk dan byte payload pada jendela 3 detik (detik 3,5-6,5 setelah `start`), serta laju frame saat hitung mundur.

| Pemain | Byte/detik (run ini) | Byte/detik (Bagian A) | Selisih | Frame/detik (bergerak) |
| --- | --- | --- | --- | --- |
| 2 | 4957 | 5280 | -6.1% | 56.3 |
| 3 | 7211 | 7680 | -6.1% | 56.3 |
| 4 | 9520 | 10080 | -5.6% | 56.7 |

- Laju saat hitung mundur: 30 Hz pada detik pertama dan kedua (kriteria Bagian B: sekitar 30 Hz). Ini cocok.
- Laju saat bergerak 56,3-56,7 Hz, bukan 60. Penyebab terlihat di sebaran jarak antar-frame: median 15,6 ms (sesuai 1/60 detik), tetapi 8-20 dari ~110 jarak melebihi 20 ms dengan nilai maksimal 31-47 ms. Timer `setInterval` di Node pada Windows ini tidak menjaga 16,7 ms dengan ketat. Jadi angka 60 Hz belum tercapai di lingkungan ini; 56 Hz adalah tambahan stabil yang terukur, bukan regresi payload.
- Byte/detik berada di dalam toleransi 10% terhadap angka Bagian A (selisih 5,6-6,1%), jadi pengurangan payload 45% konsisten.
- Pong ping: 8-10 pong dalam 7-8 detik, sesuai kiriman 1 per detik. Kebijakan 150 pesan/detik tidak terpicu.

Yang belum: angka ini tetap loopback tanpa kehilangan paket. Bagian B (Wi-Fi nyata, ponsel, FPS/RTT/jitter) masih `UNCONFIRMED`. Angka FPS/RTT/jitter belum punya baseline.

### Cek regresi sintetis (root proyek, bukan jaringan)

Uji memori saja, tanpa soket dan tanpa server: roundtrip paket balapan biner (lap pertama, bergerak, ack 65535, notifikasi Benturan, 40 B per mobil, `packages/protocol/src/race.ts`) dan tangga anggaran frame (`apps/game/src/frame-budget.ts`: 25 FPS stabil 8 detik turun ke skala 0.6, lalu 100 FPS memulihkan ke 1.0). Lulus di Node 24 dari `D:\game`. Ini uji sintetis, bukan bukti jaringan atau ponsel.

```powershell
@'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const proto = await import(pathToFileURL('packages/protocol/src/race.ts'))
const { frameBudget } = await import(pathToFileURL('apps/game/src/frame-budget.ts'))

const car = (id, notice) => ({ id, ack: 65535, vx: 8.25, vz: -2.5, revision: 7, lap: 1,
  time: 2.0, laps: [], finished: false, count: -1, kmh: 87, nitro: 0.25, steer: 0,
  x: 12.5, z: -30.25, yaw: 0.5, passed: 5, notice })

for (const [players, bytes] of [[2, 88], [3, 128], [4, 168]]) {
  const packet = { tick: 180, players: Array.from({ length: players }, (_, i) =>
    car(i + 1, i === 0 ? 'Benturan' : '')) }
  const wire = proto.encodeRace(packet)
  assert.equal(wire.byteLength, bytes)
  const back = proto.decodeRace(wire)
  assert.ok(back && back.tick === 180)
  const head = back.players[0]
  assert.equal(head.ack, 65535)
  assert.equal(head.notice, 'Benturan')
  assert.equal(head.time, 2.0)
  assert.equal(proto.decodeRace(wire.slice(0, bytes - 10)), null)
}

const fb = frameBudget()
fb.frame(0, false)
for (let t = 40; t <= 8000; t += 40) fb.frame(t, false)
assert.equal(fb.scale, 0.6, 'fps rendah 8 dtk harus 0.6')
assert.equal(fb.fps, 25)
for (let t = 8010; t <= 20000; t += 10) fb.frame(t, false)
assert.equal(fb.scale, 1.0, 'pemulihan harus ke 1.0')
assert.equal(fb.fps, 100)
console.log('cek regresi sintetis multiplayer: OK')
'@ | node --input-type=module
```

## Bagian B: Cek manual (LAN privat yang sama, belum dijalankan)

Lingkup: server dan semua klien di LAN privat yang sama. Internet publik, tunnel, dan jaringan seluler di luar verifikasi ini. Setir gyro HP butuh HTTPS: mode HTTP `8444` hanya mendukung setir sentuh; untuk gyro jalankan HTTPS port `8443` atau Docker `--profile gyro` dan pasang `rootCA.pem` sesuai README.

### Persiapan

1. Catat versi server yang diuji (lama JSON atau baru biner), beserta commit atau tanggal build.
2. Jalankan server: LAN HTTP dengan `$env:LAN_IP` lalu `node apps/server/src/index.ts` (port `8444`), LAN HTTPS sesuai README bila akan memakai gyro, atau loopback `http://127.0.0.1:8443/` dengan 2-4 jendela browser di PC yang sama.
3. Semua klien buka alamat server, pilih Multiplayer, isi nama. Host pilih Buat room, pemain lain Gabung room dengan kode enam digit. Room baru untuk tiap run; room hilang saat server dimulai ulang.
4. Monitor lewat panel statistik bawaan di tiap tampilan: FPS, Server, HP, Jitter, Snapshot. Byte payload tidak ada di UI, baca dari DevTools > Network > tab WS pada koneksi `/race`.

### Arti tiap metrik

Sumber: `apps/game/src/lan-session.ts` dan `apps/game/src/multiplayer.tsx`.

- FPS: laju render klien itu sendiri.
- Server RTT: RTT klien tampilan ke server, dihitung dari ping JSON setiap 1 detik dan pongsnya.
- HP RTT: RTT ponsel setir terhadap sesi pairingnya, dihitung di sisi tampilan pada jalur terpisah dari statistik tampilan. Muncul hanya saat ponsel berada di fase mengemudi. Bukan angka yang sama dengan Server RTT.
- Jitter: rata-rata bergerak (bobot 1/16) dari selisih kedatangan snapshot terhadap jarak tick yang diharapkan, `tickGap * 1000 / 60` ms. Ini kestabilan aliran snapshot, bukan simpangan RTT paket.
- Snapshot Hz: kebalikan jeda antar snapshot yang diratakan dengan cara sama; tampil 0 bila tidak ada snapshot dalam 1 detik terakhir.

### Tiap run

1. Host tekan Mulai balapan. Semua pemain menekan gas seperti bermain biasa; browser asli mengirim input sekitar 60 Hz, bukan 33 ms seperti harness di eksperimen.
2. Saat hitung mundur, catat Snapshot Hz klien pertama. Ekspektasi: server baru sekitar 30 Hz, server lama 20 Hz.
3. Pada detik 3,5 sampai 6,5 sejak start, hitung paket posisi masuk lewat `/race` di klien pertama. Bagi jumlah paket dan total byte masing-masing dengan 3 untuk mendapat Hz dan byte/detik. Abaikan pesan `pong`. Panel menampilkan rata-rata bergerak, bukan hitungan tepat untuk jendela ini.
4. Sekitar 30 detik berikutnya, catat setiap 1 detik untuk tiap klien: FPS, Server RTT, HP RTT bila ada ponsel, Jitter, Snapshot Hz.
5. Simpan semua angka mentah per klien ke folder ini: waktu run, versi server, jumlah klien, jaringan tiap klien, dan angka semua metrik.

### Kriteria pemeriksaan

- Loopback saja: payload harus dekat nilai berikut, toleransi 10%:

| Pemain | Biner (byte/detik) | JSON (byte/detik) |
| --- | --- | --- |
| 2 | 5280 | 9669 |
| 3 | 7680 | 13963 |
| 4 | 10080 | 18322 |

- Snapshot Hz: server baru 60 Hz saat bergerak dan sekitar 30 Hz saat hitung mundur, server lama 20 Hz untuk keduanya.
- FPS, Server RTT, HP RTT, Jitter belum punya baseline angka. Run pertama checklist ini menjadi baseline; regresi diukur dengan run berikutnya, bukan angka mutlak.
- Status baru naik dari `UNCONFIRMED` setelah catatan run pertama tersimpan di folder ini.
