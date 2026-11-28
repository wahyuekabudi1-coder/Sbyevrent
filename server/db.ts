import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// Database directory & persistent file
const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const dataDir = isServerless ? '/tmp' : path.resolve(process.cwd(), 'data');

try {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
} catch (err) {
  console.warn('[DB] Could not create data directory, using /tmp as fallback:', err);
}

const dbPath = path.join(dataDir, 'sjtrans.db');
export const db = new Database(dbPath);

// Enable WAL mode for high concurrency & foreign keys
try {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
} catch (err) {
  console.warn('[DB Pragma warning]:', err);
}

export function initDatabase() {
  db.exec(`
    -- Tabel Konfigurasi Sistem
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Tabel Kendaraan (Armada Mobil Listrik)
    -- Setiap mobil langsung memuat informasi Plat Nomor dan Nama & Kontak Driver
    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      model TEXT NOT NULL, -- 'VinFast VF e34'
      plate_number TEXT UNIQUE NOT NULL,
      city TEXT NOT NULL, -- 'Surabaya' | 'Sidoarjo' | 'Malang'
      driver_name TEXT,
      driver_phone TEXT,
      dedicated_driver_id TEXT,
      is_active INTEGER DEFAULT 1,
      in_maintenance INTEGER DEFAULT 0,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Tabel Driver
    CREATE TABLE IF NOT EXISTS drivers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      id_card_number TEXT,
      assigned_vehicle_id TEXT,
      is_active INTEGER DEFAULT 1,
      auth_pin TEXT DEFAULT '123456',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Tabel Aturan Harga Rental (Dinamis per Tipe, Durasi, Kota)
    CREATE TABLE IF NOT EXISTS rental_pricing (
      id TEXT PRIMARY KEY,
      vehicle_model TEXT NOT NULL,
      city TEXT NOT NULL,
      duration_hours INTEGER NOT NULL,
      km_limit INTEGER NOT NULL,
      price INTEGER NOT NULL,
      overtime_rate_per_hour INTEGER DEFAULT 50000,
      extra_km_rate INTEGER DEFAULT 2500,
      is_active INTEGER DEFAULT 1,
      UNIQUE(vehicle_model, city, duration_hours)
    );

    -- Tabel Booking Rental
    -- Aturan bisnis: 1 kendaraan rental hanya menerima 1 booking per tanggal (kecuali cancelled / expired)
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      booking_number TEXT UNIQUE NOT NULL,
      service_type TEXT NOT NULL, -- 'rental'
      city TEXT NOT NULL,
      booking_date TEXT NOT NULL, -- YYYY-MM-DD
      booking_time TEXT, -- HH:MM
      
      -- Spesifik Rental
      vehicle_model TEXT,
      duration_hours INTEGER,
      km_limit INTEGER,
      assigned_vehicle_id TEXT,
      
      -- Alamat & Lokasi Penjemputan
      pickup_address TEXT NOT NULL,
      dropoff_address TEXT NOT NULL,
      pickup_lat REAL,
      pickup_lng REAL,
      dropoff_lat REAL,
      dropoff_lng REAL,
      distance_km REAL,
      
      -- Data Pelanggan
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      passenger_count INTEGER DEFAULT 1,
      notes TEXT,
      
      -- Keuangan & Pembayaran
      total_amount INTEGER NOT NULL,
      payment_method TEXT,
      payment_status TEXT DEFAULT 'pending', -- 'pending' | 'paid' | 'failed' | 'expired' | 'refunded'
      transaction_ref TEXT,
      paid_at DATETIME,
      expires_at DATETIME, -- Kunci sementara dilepas jika lewat waktu
      
      -- Operasional & Driver
      booking_status TEXT DEFAULT 'pending_payment', -- 'pending_payment' | 'confirmed' | 'driver_pending' | 'driver_ready' | 'in_progress' | 'completed' | 'cancelled'
      assigned_driver_id TEXT,
      driver_status TEXT DEFAULT 'waiting_confirmation', -- 'waiting_confirmation' | 'ready' | 'unable'
      driver_confirmed_at DATETIME,
      
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Indeks Unik Parsial: 1 kendaraan rental hanya boleh memiliki 1 booking per tanggal aktif
    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_vehicle_rental_date 
    ON bookings(assigned_vehicle_id, booking_date) 
    WHERE service_type = 'rental' 
      AND assigned_vehicle_id IS NOT NULL 
      AND booking_status NOT IN ('cancelled') 
      AND payment_status NOT IN ('failed', 'expired');

    -- Tabel Log Audit & Webhook Idempotency
    CREATE TABLE IF NOT EXISTS webhook_logs (
      id TEXT PRIMARY KEY,
      reference_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload TEXT,
      processed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      is_success INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Tabel Ulasan Pelanggan (Moderasi Admin: 'pending' | 'published')
    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      customer_name TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT 'Surabaya',
      rating INTEGER NOT NULL DEFAULT 5,
      comment TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Migrasi otomatis: Pastikan kolom driver_name dan driver_phone ada pada tabel vehicles
  try {
    db.exec(`ALTER TABLE vehicles ADD COLUMN driver_name TEXT;`);
  } catch {}
  try {
    db.exec(`ALTER TABLE vehicles ADD COLUMN driver_phone TEXT;`);
  } catch {}
  try {
    db.exec(`
      UPDATE vehicles 
      SET driver_name = (SELECT name FROM drivers WHERE drivers.id = vehicles.dedicated_driver_id)
      WHERE (driver_name IS NULL OR driver_name = '') AND dedicated_driver_id IS NOT NULL;
      UPDATE vehicles 
      SET driver_phone = (SELECT phone FROM drivers WHERE drivers.id = vehicles.dedicated_driver_id)
      WHERE (driver_phone IS NULL OR driver_phone = '') AND dedicated_driver_id IS NOT NULL;
    `);
  } catch {}

  seedInitialData();

  // Migrasi kolom baru (unique_code, admin_confirmed_at, admin_notes) jika belum ada
  try {
    db.prepare('ALTER TABLE bookings ADD COLUMN unique_code INTEGER DEFAULT 0').run();
  } catch (e) {}
  try {
    db.prepare('ALTER TABLE bookings ADD COLUMN admin_confirmed_at DATETIME').run();
  } catch (e) {}
  try {
    db.prepare('ALTER TABLE bookings ADD COLUMN admin_notes TEXT').run();
  } catch (e) {}
  try {
    db.prepare('ALTER TABLE bookings ADD COLUMN proof_image_url TEXT').run();
  } catch (e) {}
  try {
    db.prepare('ALTER TABLE bookings ADD COLUMN transaction_ref TEXT').run();
  } catch (e) {}

  // Pastikan qris_image_url mengarah ke QRIS resmi asli pengguna
  try {
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at) 
      VALUES ('qris_image_url', '/assets/qris-official.jpeg', CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET value = '/assets/qris-official.jpeg', updated_at = CURRENT_TIMESTAMP
    `).run();
  } catch (e) {}
}

function seedInitialData() {
  // 1. Cek & Isi Default Settings
  const settingsCount = (db.prepare('SELECT count(*) as count FROM system_settings').get() as { count: number }).count;
  if (settingsCount === 0) {
    const insertSetting = db.prepare('INSERT INTO system_settings (key, value) VALUES (?, ?)');
    insertSetting.run('company_name', 'PT SAWAH JAYA TRANS');
    insertSetting.run('brand_power', 'Smart Journey');
    insertSetting.run('whatsapp_cs', '081234567890');
    insertSetting.run('admin_pin', 'admin2026');
    insertSetting.run('lock_timeout_minutes', '15');
  }

  // 2. Cek & Isi Data Driver Awal (5 Driver Profesional)
  const driversCount = (db.prepare('SELECT count(*) as count FROM drivers').get() as { count: number }).count;
  if (driversCount === 0) {
    const insertDriver = db.prepare(`
      INSERT INTO drivers (id, name, phone, id_card_number, auth_pin, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertDriver.run('DRV-001', 'Budi Santoso', '081234567801', '3578010203850001', '123456', 'Driver Senior Surabaya - Tersertifikasi EV');
    insertDriver.run('DRV-002', 'Ahmad Fauzi', '081234567802', '3578010203870002', '123456', 'Driver Surabaya - Spesialis Rute Bandara');
    insertDriver.run('DRV-003', 'Rudi Hermawan', '081234567803', '3515010203890003', '123456', 'Driver Sidoarjo - Pengalaman Luar Kota');
    insertDriver.run('DRV-004', 'Dwi Cahyono', '081234567804', '3573010203900004', '123456', 'Driver Malang - Paham Area Wisata Batu & Bromo');
    insertDriver.run('DRV-005', 'Joko Prasetyo', '081234567805', '3578010203920005', '123456', 'Driver Surabaya/Sidoarjo - Berpengalaman VinFast');
  }

  // 3. Cek & Isi Armada Awal (Hanya VinFast VF e34)
  // Setiap mobil memuat kode, model, plat nomor, kota, nama driver, nomor HP driver, dan status
  const fleetCount = (db.prepare('SELECT count(*) as count FROM vehicles').get() as { count: number }).count;
  if (fleetCount === 0) {
    const insertVehicle = db.prepare(`
      INSERT INTO vehicles (id, code, model, plate_number, city, driver_name, driver_phone, dedicated_driver_id, is_active, in_maintenance, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
    `);

    // Unit VinFast VF e34
    insertVehicle.run('VEH-004', 'SJT-VFE34-01', 'VinFast VF e34', 'W 1844 EV', 'Sidoarjo', 'Dwi Cahyono', '081234567804', 'DRV-004', 'Armada Sidoarjo');
    insertVehicle.run('VEH-005', 'SJT-VFE34-02', 'VinFast VF e34', 'L 1855 EV', 'Surabaya', 'Joko Prasetyo', '081234567805', 'DRV-005', 'Armada Surabaya');
  } else {
    // Hapus seluruh armada VinFast VF 5 yang tersimpan di database (sisakan VinFast VF e34)
    db.prepare(`UPDATE bookings SET assigned_vehicle_id = NULL WHERE assigned_vehicle_id IN (SELECT id FROM vehicles WHERE model = 'VinFast VF 5')`).run();
    db.prepare(`DELETE FROM vehicles WHERE model = 'VinFast VF 5'`).run();

    // Pastikan seluruh armada melayani wilayah Surabaya dan Sidoarjo (tidak ada kota di luar cakupan)
    db.prepare(`UPDATE vehicles SET city = 'Sidoarjo' WHERE city = 'Malang'`).run();

    // Pastikan data mobil yang sudah ada memiliki driver_name dan driver_phone
    db.prepare(`
      UPDATE vehicles 
      SET driver_name = CASE 
        WHEN code = 'SJT-VFE34-01' THEN 'Dwi Cahyono'
        WHEN code = 'SJT-VFE34-02' THEN 'Joko Prasetyo'
        ELSE COALESCE(driver_name, 'Driver Operasional')
      END,
      driver_phone = CASE 
        WHEN code = 'SJT-VFE34-01' THEN '081234567804'
        WHEN code = 'SJT-VFE34-02' THEN '081234567805'
        ELSE COALESCE(driver_phone, '081234567890')
      END
      WHERE driver_name IS NULL OR driver_name = '';
    `).run();
  }

  // 4. Cek & Isi Matriks Harga Rental
  // Mengikuti instruksi resmi: 3 jam (45 km), 5 jam (75 km), 8 jam (120 km), 12 jam (180 km)
  // Hanya untuk armada VinFast VF e34
  const pricingCount = (db.prepare('SELECT count(*) as count FROM rental_pricing').get() as { count: number }).count;
  if (pricingCount === 0) {
    const insertPricing = db.prepare(`
      INSERT INTO rental_pricing (id, vehicle_model, city, duration_hours, km_limit, price, overtime_rate_per_hour, extra_km_rate)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const cities = ['Surabaya', 'Sidoarjo', 'Malang'];

    // VinFast VF e34 (Tarif resmi)
    const vfe34Rates = [
      { hours: 3, km: 45, price: 290000 },
      { hours: 5, km: 75, price: 460000 },
      { hours: 8, km: 120, price: 740000 },
      { hours: 12, km: 180, price: 1100000 }
    ];

    for (const city of cities) {
      for (const r of vfe34Rates) {
        insertPricing.run(`PRC-VFE34-${city}-${r.hours}H`, 'VinFast VF e34', city, r.hours, r.km, r.price, 60000, 3000);
      }
    }
  } else {
    db.prepare(`DELETE FROM rental_pricing WHERE vehicle_model = 'VinFast VF 5'`).run();
  }

  // 5. Cek & Isi 24 Ulasan Pelanggan Alami untuk Surabaya EV Rent (3 layar x 8 ulasan)
  const reviewsCount = (db.prepare('SELECT count(*) as count FROM reviews').get() as { count: number }).count;
  if (reviewsCount === 0) {
    const insertReview = db.prepare(`
      INSERT INTO reviews (id, customer_name, location, rating, comment, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'published', ?)
    `);

    const initialReviews = [
      {
        name: 'Hendra Wijaya',
        location: 'Surabaya Pusat',
        rating: 5,
        comment: 'Pertama kali nyoba naik mobil listrik VinFast lewat Surabaya EV Rent. Kabinnya beneran senyap, AC dingin banget meski Surabaya lagi panas terik. Driver datang 15 menit lebih awal.',
        date: '2026-10-12 09:15:00'
      },
      {
        name: 'Siti Rahmawati',
        location: 'Sidoarjo',
        rating: 5,
        comment: 'Sewa paket 8 jam buat acara keluarga di Sidoarjo dan lanjut makan malam di Surabaya Barat. Mobil bersih, wangi, dan drivernya sabar banget bawa orang tua saya.',
        date: '2026-10-14 14:20:00'
      },
      {
        name: 'Bambang Kusuma',
        location: 'Surabaya Barat',
        rating: 5,
        comment: 'Buat kebutuhan meeting klien dari luar kota sangat layak. Tidak ada getaran mesin sama sekali, jadi bisa lanjut kerja pakai laptop di kursi belakang dengan nyaman.',
        date: '2026-10-16 11:05:00'
      },
      {
        name: 'Dian Pertiwi',
        location: 'Rungkut, Surabaya',
        rating: 5,
        comment: 'Proses pesan H-1 gampang dan admin responsif banget di WhatsApp. Harga paket 5 jam sudah termasuk driver dan listrik, jadi tidak pusing mikir isi bensin.',
        date: '2026-10-18 16:40:00'
      },
      {
        name: 'Arif Nugroho',
        location: 'Waru, Sidoarjo',
        rating: 5,
        comment: 'Jemput tamu perusahaan di sekitar Juanda lanjut keliling kawasan industri Berbek. Pak Joko drivernya hafal jalan tikus jadi bebas macet. Recommended!',
        date: '2026-10-20 08:30:00'
      },
      {
        name: 'Mega Wulandari',
        location: 'Surabaya Timur',
        rating: 5,
        comment: 'Anak saya biasanya gampang mabuk darat kalau naik mobil bensin, tapi kemarin pakai VinFast VF e34 dari Surabaya EV Rent aman banget sampai selesai. Kabinnya luas dan empuk.',
        date: '2026-10-22 13:10:00'
      },
      {
        name: 'Rizky Pratama',
        location: 'Gubeng, Surabaya',
        rating: 4,
        comment: 'Pelayanan sangat memuaskan, unit terawat dan baterai selalu siap penuh. Cuma memang harus pesan minimal H-1, kemarin hampir kehabisan slot akhir pekan.',
        date: '2026-10-24 17:55:00'
      },
      {
        name: 'Lestari Handayani',
        location: 'Buduran, Sidoarjo',
        rating: 5,
        comment: 'Ambil paket 12 jam untuk kunjungan kerja beberapa titik di Sidoarjo dan Gresik pinggir Surabaya. Driver rapi, sopan, dan tidak pernah mengeluh walaupun jadwal padat.',
        date: '2026-10-26 19:00:00'
      },
      {
        name: 'Fajar Santoso',
        location: 'Darmo, Surabaya',
        rating: 5,
        comment: 'Suka sekali dengan transparansi tarifnya. Dari awal pesan di website sudah jelas batas km dan durasinya, pembayaran pakai QRIS juga langsung diproses cepat oleh admin.',
        date: '2026-10-28 10:25:00'
      },
      {
        name: 'Nadia Kartika',
        location: 'Pakuwon, Surabaya',
        rating: 5,
        comment: 'Dipakai buat antar jemput acara wisuda di kampus. Mobilnya kelihatan modern dan elegan pas foto-foto. Drivernya juga ramah banget bantu bawain barang.',
        date: '2026-10-30 15:12:00'
      },
      {
        name: 'Agus Setiawan',
        location: 'Gedangan, Sidoarjo',
        rating: 5,
        comment: 'Baru tahu ternyata rental mobil listrik di Surabaya sudah senyaman ini. Tarikan halus, tidak berisik, dan pas macet di Ahmad Yani tetap adem pol.',
        date: '2026-11-01 12:45:00'
      },
      {
        name: 'Yuni Astuti',
        location: 'Tunjungan, Surabaya',
        rating: 5,
        comment: 'Sudah dua kali sewa di Surabaya EV Rent setiap ada dinas dari Jakarta. Tidak pernah kecewa, unit selalu datang tepat waktu di lobi hotel.',
        date: '2026-11-03 09:50:00'
      },
      {
        name: 'Dedy Kurniawan',
        location: 'Surabaya Selatan',
        rating: 5,
        comment: 'Paket 3 jam pas banget buat saya yang cuma perlu ke 2 lokasi meeting penting di tengah kota. Lebih hemat dan tenang dibanding pesan kendaraan mendadak.',
        date: '2026-11-05 14:15:00'
      },
      {
        name: 'Putri Anggraini',
        location: 'Sidoarjo Kota',
        rating: 5,
        comment: 'Interior mobilnya bersih banget, jok nyaman, dan tidak ada bau asap rokok sama sekali. Cocok sekali untuk perjalanan bareng ibu dan balita.',
        date: '2026-11-07 11:30:00'
      },
      {
        name: 'Taufik Hidayat',
        location: 'Manyar, Surabaya',
        rating: 4,
        comment: 'Pengalaman pertama coba mobil listrik cukup berkesan. Driver mengemudi dengan tenang dan tidak ugal-ugalan. Semoga armadanya makin bertambah banyak.',
        date: '2026-11-09 16:05:00'
      },
      {
        name: 'Ratna Dewi',
        location: 'Citraland, Surabaya',
        rating: 5,
        comment: 'Booking online lancar, nomor booking bisa langsung dicek statusnya dan dikasih info plat nomor serta kontak driver. Rasanya aman dan profesional.',
        date: '2026-11-11 18:20:00'
      },
      {
        name: 'Eko Prasetyo',
        location: 'Taman, Sidoarjo',
        rating: 5,
        comment: 'Kemarin sewa untuk audit beberapa gudang di Sidoarjo. Enak banget, tidak keluar biaya bensin tambahan dan mobilnya lega buat bawa perlengkapan kerja.',
        date: '2026-11-13 08:45:00'
      },
      {
        name: 'Winda Permatasari',
        location: 'Kertajaya, Surabaya',
        rating: 5,
        comment: 'Senang bisa ikut dukung kendaraan ramah lingkungan di Surabaya. Mobil VinFast VF e34 ternyata kabin belakangnya lega banget buat 3 orang dewasa.',
        date: '2026-11-15 13:40:00'
      },
      {
        name: 'Gunawan Saputra',
        location: 'HR Muhammad, Surabaya',
        rating: 5,
        comment: 'Layanan kelas eksekutif dengan harga yang masih sangat masuk akal. Tamu bisnis saya dari Singapura kemarin ikut memuji kenyamanan mobil listriknya.',
        date: '2026-11-17 10:15:00'
      },
      {
        name: 'Fitria Ningsih',
        location: 'Candi, Sidoarjo',
        rating: 5,
        comment: 'Drivernya tepat waktu, sopan, dan komunikatif dari H-1 malam sudah konfirmasi titik jemput. Perjalanan silaturahmi keliling Sidoarjo jadi santai sekali.',
        date: '2026-11-19 15:30:00'
      },
      {
        name: 'Bagus Mahendra',
        location: 'Wiyung, Surabaya',
        rating: 5,
        comment: 'Penasaran ingin merasakan mobil listrik sebelum beli sendiri, akhirnya coba sewa paket 5 jam di sini. Ternyata memang seenak dan sesenyap itu!',
        date: '2026-11-21 17:10:00'
      },
      {
        name: 'Indah Puspitasari',
        location: 'Mulyosari, Surabaya',
        rating: 5,
        comment: 'Kesan pertama langsung jatuh hati. Mobil wangi, disediakan air mineral, AC sejuk, dan cara menyetir drivernya halus banget pas melewati polisi tidur.',
        date: '2026-11-23 11:50:00'
      },
      {
        name: 'Wahyu Ramadhan',
        location: 'Sedati, Sidoarjo',
        rating: 5,
        comment: 'Sangat terbantu untuk antar jemput keluarga dari Bandara Juanda lanjut keliling Surabaya. Bagasi muat koper besar dan tidak ribet sama sekali.',
        date: '2026-11-25 14:05:00'
      },
      {
        name: 'Kartika Sari',
        location: 'Surabaya Utara',
        rating: 5,
        comment: 'Terbaik di Surabaya sejauh ini untuk sewa mobil listrik. Pelayanannya ramah dari admin sampai driver, tarif transparan, pasti bakal repeat order lagi.',
        date: '2026-11-27 09:35:00'
      }
    ];

    initialReviews.forEach((r, index) => {
      const id = `REV-${String(index + 1).padStart(3, '0')}`;
      insertReview.run(id, r.name, r.location, r.rating, r.comment, r.date);
    });
  }
}

// Inisialisasi saat modul dimuat
initDatabase();
