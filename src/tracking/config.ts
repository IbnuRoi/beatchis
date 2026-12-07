/**
 * Konfigurasi terpusat untuk seluruh pipeline pelacakan GPS Beatchis.
 * Ubah nilai di sini untuk men-tuning akurasi pengambilan titik, filter, dan map-matching.
 */
export const TRACKING_CONFIG = {
  // === LANGKAH 1: Pengambilan Lokasi ===
  /** Wajib true agar iOS/browser memakai hardware GPS, bukan hanya menara seluler/Wi-Fi. */
  enableHighAccuracy: true,

  /** Batas waktu tunggu (ms) pembacaan fix GPS awal agar tidak menggantung di area sulit sinyal. */
  positionTimeoutMs: 12_000,

  /** 0 ms agar tidak pernah memakai posisi cache OS yang sudah basi. */
  maximumAgeMs: 0,

  /**
   * Filter perpindahan minimal di CLLocationManager (5-10 meter).
   * Nilai 7 m meredam spam event saat berhenti sambil tetap merekam belokan kota dengan rapat.
   */
  distanceFilterMeters: 7,

  /** Tolak sampel lokasi lama (stale) yang sudah tersimpan OS sebelum trip dimulai. */
  staleSamples: false,

  /** Usia maksimal (ms) sampel GPS live agar cache lokasi basi tidak masuk ke rute. */
  maxLiveSampleAgeMs: 20_000,

  /** Radius maksimal (meter) marker SPBU dari rute trip agar titik jauh tidak muncul di peta trip. */
  maxMapFuelStationDistanceMeters: 300,

  /** Minta izin lokasi & eskalasi ke "Always" otomatis saat watcher aktif. */
  requestPermissions: true,

  backgroundTitle: 'Beatchis merekam trip GPS',
  backgroundMessage:
    'Pelacakan rute & kecepatan berjalan akurat di latar belakang meski layar mati.',

  /**
   * Jika radius horizontalAccuracy > nilai ini dan OS tidak mengekspos flag Precise,
   * kemungkinan besar "Lokasi Tepat / Precise Location" mati atau sinyal GPS sangat lemah.
   */
  preciseLocationThresholdMeters: 100,

  // === LANGKAH 2: Filter Data Mentah & Kalman Smoothing ===
  /**
   * Batas atas error radius horizontal (meter). Titik dengan accuracy > 25 m
   * dibuang karena umumnya berasal dari pantulan multipath gedung atau seluler.
   */
  maxAccuracyMeters: 25,

  /**
   * Ambang kecepatan dianggap diam / mendekati nol (m/s).
   * 0.7 m/s (~2.5 km/j) menoleransi noise kecepatan rendah saat berhenti di lampu merah.
   */
  stationarySpeedThresholdMs: 0.7,

  /**
   * Pengali radius `accuracy` saat kecepatan ~0 agar jalur tidak "berbulu" ketika diam.
   * Titik dengan perpindahan < max(minDuplicateDistanceMeters, accuracy * multiplier) dibuang.
   */
  minStationaryAccuracyMultiplier: 1.0,

  /** Jarak minimal antar titik berurutan (meter) untuk mencegah duplikat mikro saat GPS sangat presisi. */
  minDuplicateDistanceMeters: 3,

  /**
   * Batas kecepatan implisit wajar antar titik (m/s).
   * 60 m/s = 216 km/j; titik dengan implied speed lebih tinggi dianggap outlier teleport.
   */
  maxSpeedMs: 60,

  /**
   * Deteksi lompatan mendadak (sudden jump) meski kecepatan implisit < maxSpeedMs:
   * jika jarak >= 150 m terjadi dalam <= 3 detik dengan percepatan implisit > 18 m/s².
   */
  maxSuddenJumpMeters: 150,
  suddenJumpWindowSec: 3,
  maxAccelerationMs2: 18,

  /**
   * Parameter Kalman filter 2D berbasis `accuracy`:
   * - `kalmanProcessNoiseMetersPerSec`: standar deviasi gerak acak (3 m/s cocok untuk kendaraan bermotor).
   * - `kalmanMinAccuracyMeters`: batas bawah R agar titik 0-1 m tidak mengunci filter terlalu kaku.
   * - `kalmanMaxDtSec`: batas atas selisih waktu tumbuh varians saat jeda sinyal (mis. keluar terowongan).
   */
  kalmanProcessNoiseMetersPerSec: 3.0,
  kalmanMinAccuracyMeters: 3,
  kalmanMaxDtSec: 15,

  // === LANGKAH 3: Map Matching (Snap ke Jalan Gratis) ===
  /**
   * Provider map matching gratis: 'osrm' (default publik OSRM /match) atau 'valhalla'
   * (jika tersedia endpoint Valhalla /trace_route self-host/publik).
   */
  mapMatchingProvider: 'osrm' as 'osrm' | 'valhalla',
  osrmMatchBaseUrl: 'https://router.project-osrm.org/match/v1/driving',
  valhallaTraceBaseUrl: 'https://valhalla1.openstreetmap.de/trace_route',

  /** Jumlah titik terfilter per batch (maks ~100 untuk batas URL OSRM publik). */
  mapMatchBatchSize: 90,

  /** Titik tumpang-tindih antar batch agar sambungan antar segmen mulus. */
  mapMatchBatchOverlap: 5,

  /** Jeda antar batch (ms) untuk mematuhi rate limit endpoint publik gratis (~1 req/detik). */
  mapMatchRateLimitDelayMs: 1100,

  /** Minimal titik untuk menjalankan map matching HMM. */
  mapMatchMinPoints: 4,

  /** Timeout tiap permintaan HTTP map matching (ms). */
  mapMatchTimeoutMs: 6000,

  /** Radius pencarian jalan minimal & maksimal (meter) berdasarkan accuracy titik. */
  mapMatchRadiusMinMeters: 15,
  mapMatchRadiusMaxMeters: 45,

  /**
   * Jika matching mengembalikan jarak menyimpang > 2.5x dari jalur terfilter (tanda nyasar/offroad)
   * atau confidence sangat rendah, jatuhkan ke jalur terfilter sebagai fallback.
   */
  mapMatchMaxDistanceRatio: 2.5,
  mapMatchMinConfidence: 0.1,

  /** Frekuensi matching live selama trip berjalan (tiap N titik terfilter & minimal jeda ms). */
  liveMatchEveryNPoints: 25,
  liveMatchMinIntervalMs: 60_000,

  /** Kapasitas maksimum entri cache hasil map matching di IndexedDB. */
  mapMatchCacheMaxEntries: 40,

  // === LANGKAH 4: Penyimpanan Native Persisten & Ketahanan ===
  /**
   * Simpan state trip ke penyimpanan lokal persisten (@capacitor/preferences + IndexedDB)
   * pada setiap titik masuk agar progres aman bila app ditutup paksa iOS.
   */
  persistEverySample: true,

  /** Key penyimpanan native (@capacitor/preferences -> NSUserDefaults iOS). */
  nativeActiveTripStorageKey: 'beatchis_active_trip_v1',

  /** Batas titik tersimpan di native Preferences agar JSON tetap cepat (< 1-2 ms/tulis). */
  maxPersistedFilteredPoints: 4000,
  maxPersistedRawPoints: 4000,

  /** Jeda minimal sinkronisasi activeTrip ke Cloudflare D1 (ms); penyimpanan lokal tetap tiap titik. */
  cloudActiveTripSyncIntervalMs: 5000,

  // === LANGKAH 5: Debug, Ekspor & Validasi Lapangan ===
  /** Batas maksimum marker titik individu yang dirender di peta debug agar tetap 60fps di iPhone. */
  debugMaxRenderedPointMarkers: 400,

  /** Jumlah baris per halaman pada daftar nilai accuracy per titik di layar debug. */
  debugTablePageSize: 100,

  /** Batas maksimum titik mentah & terfilter yang disimpan pada riwayat TripRecord lokal. */
  maxTripStoredGeoPoints: 2500,
} as const;

export type TrackingConfig = {
  readonly [K in keyof typeof TRACKING_CONFIG]: (typeof TRACKING_CONFIG)[K] extends number
    ? number
    : (typeof TRACKING_CONFIG)[K] extends boolean
    ? boolean
    : string;
};
