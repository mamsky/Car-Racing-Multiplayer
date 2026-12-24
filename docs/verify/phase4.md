# TeRacer: verifikasi Fase 4

Jalankan dari `D:\game` dengan Node 24. Gunakan profil browser yang sama untuk menguji rekor dan ghost. Server pengujian tidak perlu dijalankan bersamaan dengan `pnpm host`.

```powershell
npx --yes pnpm@12.30.1 install --frozen-lockfile --ignore-scripts
npx --yes pnpm@12.30.1 build
npx --yes pnpm@12.30.1 start
```

## Checklist bermain

- [ ] Buka `http://127.0.0.1:8443/`, pilih **Main dengan keyboard**. Tahan W. Selama 3, 2, 1, waktu dan kecepatan tetap nol. Saat GO, mobil mulai bergerak.
- [ ] Periksa HUD: lap, waktu, lap terbaik, selisih ghost, posisi pada peta, setir, kecepatan, nitro dan sumber kontrol. Gunakan A/D untuk belok, S untuk rem, atau tombol panah. Rem harus mengalahkan gas.
- [ ] Tahan Shift bersama gas saat nitro penuh. Setelah 2 detik simulasi, nitro habis. Lepas Shift agar dapat mengaktifkannya lagi setelah terisi. Tahan Spasi saat menikung dalam kecepatan tinggi untuk drift.
- [ ] Tabrak pembatas saat melaju. Periksa mobil tertahan, laju turun dan muncul Benturan. Tekan R untuk kembali ke checkpoint terakhir. Tekan lagi sebelum 3 detik: reset kedua harus ditolak.
- [ ] Tekan Esc. Catat waktu dan kecepatan. Lanjutkan: nilai tersebut harus tetap sama selama hitung mundur. **Ulang dari awal** harus memulai lap 1 dengan waktu dan kecepatan nol.
- [ ] Lewati garis di awal lomba: lap tetap 1. Kelilingi sirkuit searah sebanyak tiga kali. Cek 3 waktu lap, lap tercepat dan total pada layar finis. Jumlah waktu yang dibulatkan dapat berbeda 1 ms dari total.
- [ ] Pilih **Balapan lagi**. Jika penyimpanan lokal tersedia dan rekor berhasil disimpan, mobil ghost terlihat dan selisih muncul setelah checkpoint pertama. Nilai negatif berarti lebih cepat dari ghost. Rekor berlaku untuk browser dan origin yang sama. Batas rekaman 30 menit.
- [ ] Untuk HP asli, ikuti [HTTPS LAN](phase2.md#uji-hp-fisik) pada terminal server saja. Buka `PUBLIC_ORIGIN` di PC, klik **Mulai**, pindai QR, pilih setir dan tekan GAS. Periksa lap di HP serta RTT dan jenis koneksi di PC. Uji jeda dan lanjut dari HP. Setelah finis, coba balapan ulang dari HP tanpa pairing ulang.
- [ ] Uji benturan saat controller aktif dan terlihat. Pada HP yang mengizinkan getaran, periksa getaran ringan atau ganda. Bila API tidak tersedia atau mengembalikan `false`, periksa kilatan visual pada controller. Catat perangkat, browser dan hasilnya.

## Bukti lokal

`npx --offline --yes pnpm@12.30.1 build`: `tsc --noEmit` dan kedua build Vite berhasil. Peringatan ukuran berkas desktop: `5,156.60 kB | gzip: 1,893.99 kB`. `curl -fsSI` untuk `/` dan `/controller`: `HTTP/1.1 200 OK`.

Chromium: [hitung mundur](phase4-countdown.png), [HUD keyboard](phase4-hud.png), [benturan](phase4-impact.png), [controller](phase4-phone.png). Waktu dan kecepatan sebelum/sesudah jeda keyboard: `00:01.067`, `34 km/h`. Sesudah ulang: `00:00.000`, `0 km/h`. Dari controller: `00:39.917`, `16 km/h` sebelum dan sesudah jeda.

Uji dua tab melalui WebRTC: penantian pertama untuk >39 km/h habis setelah 25 detik saat hitung mundur masih berjalan. Kedua tab masih tersambung dan tombol gas tertahan. Setelah tab game dibawa ke depan dan setir dibelokkan, hasil pembacaan HUD dan pencatat panggilan API di controller:

```json
{"before":"LAP 1/3\nBEST --:--.---\n00:01.550\nBelum ada selisih\nHP · 1 ms\nWebRTC\nJeda Esc\n39 km/h\nNITRO ","after":"LAP 1/3\nBEST --:--.---\n00:02.767\nBelum ada selisih\nHP · 3 ms\nWebRTC\nJeda Esc\nBENTURAN\n7 km/h\nNITRO ","phone":{"text":"3 ms\nWebRTC\nRE-CENTER\nRESET\nHANDBRAKE\nREM\nSETIR SENTUH\nLap 1/3\nLayar tetap aktif\nNITRO\nGAS","pulses":[[150],[80,40,80]]}}
```

Pencatat mengganti `navigator.vibrate` selama uji. Ini membuktikan pengiriman pola, bukan getaran fisik. Angka RTT lokal bukan pengukuran Wi-Fi. Waktu balap mengikuti langkah simulasi, bukan jam dinding; jika rendering lambat, maksimal lima langkah per frame. Audio belum disertakan karena plugin Sound tidak tersedia.

## Ulangi simulasi tiga lap

Di PowerShell dari root, jalankan blok berikut. Tidak perlu server. Pengemudi otomatis hanya mengirim setir dan pedal ke simulasi Rapier. Penyimpanan sementara di memori tidak mengubah rekor pengguna. Simulasi memeriksa kondisi finis dan pembacaan ghost, bukan tampilan layar finis atau tombol rematch di browser.

```powershell
@'
import assert from 'node:assert/strict'
import { vehicle, initPhysics } from './apps/game/src/physics.ts'
import { race } from './apps/game/src/race.ts'
import { track } from './apps/game/src/course.ts'
const db = new Map()
Object.defineProperty(globalThis, 'localStorage', {value:{getItem:k=>db.get(k), setItem:(k,v)=>db.set(k,v)}})
await initPhysics()
const car = vehicle(), path = track.getSpacedPoints(1200)
for (let j=0; j<2; j++) {
  const run = race(car,()=>{})
  let n=0
  for (let i=0; i<15000 && !run.finished; i++) {
    const a = run.pose
    const dist = b => (b.x-a.x)**2+(b.z-a.z)**2
    while (dist(path[(n+1)%1200]) < dist(path[n%1200])) n++
    const b=path[(n+12)%1200], d=Math.atan2(a.x-b.x,a.z-b.z)-a.yaw
    const steer=Math.max(-1,Math.min(1,-2.5*Math.atan2(Math.sin(d),Math.cos(d))))
    run.tick({steer, throttle:a.speed<33?255:0, brake:0, buttons:0})
  }
  const s = run.snapshot()
  console.log(s.time,s.laps,s.record,s.delta,run.best?.splits.length,run.best?.samples.length)
  assert(s.finished)
  assert.equal(s.record,j===0)
  if (j) assert.equal(s.delta,0)
}
car.free()
'@ | node --input-type=module
```

Sortie Node (detik, lap, rekor, selisih, checkpoint dan sampel ghost sebelumnya):

```text
163.28333333333333 [ 56.2, 53.55, 53.53333333333333 ] true null undefined undefined
163.28333333333333 [ 56.2, 53.55, 53.53333333333333 ] false 0 48 3266
```

Pengukuran terpisah: gas penuh 240 langkah, rem 100 langkah, reset penuh, nitro 120 langkah, belok dengan rem tangan 100 langkah. Gerbang pertama diuji mundur, melewati finis terlalu dini lalu maju secara sah. Hanya satu gerbang diterima.

```text
{
  kmh: 100.80008239746094,
  stopped: 0,
  nitro: 0,
  drift: true,
  impact: 19429.072188579878,
  passed: 1
}
```
