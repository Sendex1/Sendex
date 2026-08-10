// ============================================================
// server.js — Sendex Platform (كل شي بملف واحد)
// ============================================================
// طريقة الاستخدام:
// 1. حط هاد الملف بمجلد مشروعك (بدل index.js تبعك، أو جنبه وشغّل هاد بدالو)
// 2. npm install express sqlite3
// 3. node server.js
// 4. افتح http://localhost:3000/dashboard
// ============================================================

const express = require('express');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ------------------------------------------------------------
// 1) قاعدة البيانات — تتنشئ تلقائياً أول مرة
// ------------------------------------------------------------
const db = new sqlite3.Database(path.join(__dirname, 'sendex.db'));

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT,
  role TEXT DEFAULT 'admin',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS carriers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  logo_url TEXT,
  country TEXT,
  pickup_type TEXT,
  active INTEGER DEFAULT 0,
  own_contract INTEGER DEFAULT 0,
  -- API_PLACEHOLDER: هون بتحط بيانات اتصال API الحقيقية تبع كل شركة شحن
  api_key TEXT,
  api_secret TEXT,
  api_base_url TEXT,
  api_account_id TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS shipping_rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  carrier_id INTEGER NOT NULL,
  from_country TEXT NOT NULL,
  to_country TEXT NOT NULL,
  weight_min REAL NOT NULL,
  weight_max REAL NOT NULL,
  price_free REAL,
  price_plus REAL,
  price_pro REAL,
  price_ultra TEXT,
  FOREIGN KEY (carrier_id) REFERENCES carriers(id)
);

CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number TEXT UNIQUE NOT NULL,
  carrier_id INTEGER,
  status TEXT DEFAULT 'pending',
  tracking_number TEXT,
  -- API_PLACEHOLDER: tracking_number وlabel_url لازم ينجلبوا من API شركة الشحن الحقيقي
  recipient_name TEXT NOT NULL,
  recipient_address TEXT NOT NULL,
  recipient_city TEXT NOT NULL,
  recipient_zip TEXT NOT NULL,
  recipient_country TEXT NOT NULL,
  recipient_email TEXT,
  recipient_phone TEXT,
  weight REAL,
  label_url TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (carrier_id) REFERENCES carriers(id)
);

CREATE TABLE IF NOT EXISTS shipment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  description TEXT,
  location TEXT,
  event_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (shipment_id) REFERENCES shipments(id)
);

CREATE TABLE IF NOT EXISTS pickups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  carrier_id INTEGER NOT NULL,
  pickup_date DATE NOT NULL,
  time_window TEXT,
  address TEXT NOT NULL,
  status TEXT DEFAULT 'scheduled',
  -- API_PLACEHOLDER: حجز موعد استلام حقيقي عند شركة الشحن
  external_pickup_id TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (carrier_id) REFERENCES carriers(id)
);

CREATE TABLE IF NOT EXISTS apps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  icon TEXT,
  active INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price_monthly REAL NOT NULL,
  price_yearly REAL,
  max_labels INTEGER,
  max_shops INTEGER,
  max_users INTEGER,
  features TEXT
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  plan_id INTEGER NOT NULL,
  billing_cycle TEXT DEFAULT 'monthly',
  status TEXT DEFAULT 'active',
  -- API_PLACEHOLDER: تكامل بوابة دفع (Stripe) هون
  payment_provider_customer_id TEXT,
  started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (plan_id) REFERENCES plans(id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT,
  read INTEGER DEFAULT 0,
  related_shipment_id INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO carriers (id, name, country, pickup_type, active) VALUES
  (1, 'Österreichische Post', 'AT', 'Selbstaufgabe', 1),
  (2, 'GLS (PaketShop)', 'AT', 'Selbstaufgabe', 1),
  (3, 'DHL Express', 'AT', 'Abholung & Selbstaufgabe', 1),
  (4, 'GLS Österreich', 'AT', 'Abholung', 0),
  (5, 'Dachser', 'AT', 'Abholung', 0),
  (6, 'Asendia', 'AT', 'Abholung', 0),
  (7, 'DPD Österreich', 'AT', 'Abholung & Selbstaufgabe', 0),
  (8, 'FedEx', 'AT', 'Abholung', 0),
  (9, 'UPS', 'AT', 'Abholung', 0);

INSERT OR IGNORE INTO plans (id, name, price_monthly, price_yearly, max_labels, max_shops, max_users, features) VALUES
  (1, 'Free', 0, 0, 50, 1, 1, '["Bis zu 50 Labels pro Monat","1 Shop-Anbindung","1 Benutzer","E-Mail-Support"]'),
  (2, 'Plus', 19.99, 167.99, 300, 3, 3, '["Bis zu 300 Labels pro Monat","3 Shop-Anbindungen","3 Benutzer","Prioritäts-Support","API-Zugang"]'),
  (3, 'Pro', 69.99, 587.99, 2000, 10, 10, '["Bis zu 2000 Labels pro Monat","10 Shop-Anbindungen","10 Benutzer","Premium-Support","API-Zugang","Eigene Carrier-Verträge","Erweiterte Statistiken","Eigenes Branding"]');
`;

db.exec(SCHEMA, (err) => {
  if (err) console.error('❌ خطأ بقاعدة البيانات:', err.message);
  else console.log('✅ قاعدة البيانات جاهزة (sendex.db)');
});

// ------------------------------------------------------------
// 2) Shipments — Bestellungen
// ------------------------------------------------------------
app.get('/api/shipments', (req, res) => {
  db.all(
    `SELECT s.*, c.name as carrier_name FROM shipments s
     LEFT JOIN carriers c ON s.carrier_id = c.id ORDER BY s.created_at DESC`,
    [], (err, rows) => err ? res.status(500).json({ error: err.message }) : res.json(rows)
  );
});

app.get('/api/shipments/:id', (req, res) => {
  db.get('SELECT * FROM shipments WHERE id = ?', [req.params.id], (err, shipment) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!shipment) return res.status(404).json({ error: 'Sendung nicht gefunden' });
    db.all('SELECT * FROM shipment_events WHERE shipment_id = ? ORDER BY event_time DESC', [req.params.id],
      (err2, events) => err2 ? res.status(500).json({ error: err2.message }) : res.json({ ...shipment, events }));
  });
});

app.post('/api/shipments', (req, res) => {
  const { carrier_id, recipient_name, recipient_address, recipient_city,
    recipient_zip, recipient_country, recipient_email, recipient_phone, weight } = req.body;

  if (!recipient_name || !recipient_address || !recipient_zip) {
    return res.status(400).json({ error: 'بيانات المستلم ناقصة' });
  }

  const order_number = 'SND-' + Date.now();

  db.run(
    `INSERT INTO shipments (order_number, carrier_id, recipient_name, recipient_address, recipient_city,
     recipient_zip, recipient_country, recipient_email, recipient_phone, weight, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    [order_number, carrier_id, recipient_name, recipient_address, recipient_city,
     recipient_zip, recipient_country, recipient_email, recipient_phone, weight],
    function (err) {
      if (err) return res.status(500).json({ error: err.message });
      const shipmentId = this.lastID;

      // ============================================================
      // API_PLACEHOLDER: هون بتنادي API شركة الشحن الحقيقي لإنشاء
      // اللابل وأخذ رقم التتبع، مثال:
      //
      // const carrier = ... (اجلبه من جدول carriers عبر carrier_id)
      // const labelRes = await fetch(carrier.api_base_url + '/labels', {
      //   method: 'POST',
      //   headers: { Authorization: `Bearer ${carrier.api_key}` },
      //   body: JSON.stringify({ recipient: {...}, weight })
      // });
      // احفظ tracking_number و label_url بجدول shipments بعدين
      // ============================================================

      db.run(`INSERT INTO notifications (type, title, message, related_shipment_id)
              VALUES ('shipment_update', 'Neue Sendung erstellt', ?, ?)`,
        [`Sendung ${order_number} wurde erstellt.`, shipmentId]);

      res.status(201).json({ id: shipmentId, order_number, status: 'pending' });
    }
  );
});

app.patch('/api/shipments/:id/status', (req, res) => {
  const { status, description, location } = req.body;
  const valid = ['pending', 'label_created', 'picked_up', 'in_transit', 'delivered', 'problem'];
  if (!valid.includes(status)) return res.status(400).json({ error: 'حالة غير صحيحة' });

  db.run('UPDATE shipments SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [status, req.params.id], function (err) {
      if (err) return res.status(500).json({ error: err.message });

      db.run('INSERT INTO shipment_events (shipment_id, status, description, location) VALUES (?, ?, ?, ?)',
        [req.params.id, status, description || '', location || '']);

      // API_PLACEHOLDER: هون بتبعت إشعار حقيقي للعميل (إيميل/SMS/WhatsApp)
      // مثال: await sendEmail(customerEmail, `تحديث شحنتك: ${status}`)

      db.run(`INSERT INTO notifications (type, title, message, related_shipment_id)
              VALUES ('shipment_update', 'Sendungsstatus aktualisiert', ?, ?)`,
        [`Status geändert zu: ${status}`, req.params.id]);

      res.json({ success: true });
    });
});

// ------------------------------------------------------------
// 3) Pickups — Abholungen
// ------------------------------------------------------------
app.get('/api/pickups', (req, res) => {
  db.all(`SELECT p.*, c.name as carrier_name FROM pickups p
          LEFT JOIN carriers c ON p.carrier_id = c.id ORDER BY p.pickup_date ASC`,
    [], (err, rows) => err ? res.status(500).json({ error: err.message }) : res.json(rows));
});

app.post('/api/pickups', (req, res) => {
  const { carrier_id, pickup_date, time_window, address } = req.body;
  db.run(`INSERT INTO pickups (carrier_id, pickup_date, time_window, address, status)
          VALUES (?, ?, ?, ?, 'scheduled')`,
    [carrier_id, pickup_date, time_window, address], function (err) {
      if (err) return res.status(500).json({ error: err.message });
      // API_PLACEHOLDER: حجز موعد استلام فعلي عند شركة الشحن (endpoint خاص)
      res.status(201).json({ id: this.lastID, status: 'scheduled' });
    });
});

// ------------------------------------------------------------
// 4) Rates — Preisrechner
// ------------------------------------------------------------
app.get('/api/rates', (req, res) => {
  const { from, to, weight } = req.query;
  const w = parseFloat(weight) || 1;
  if (!from || !to) return res.status(400).json({ error: 'from و to مطلوبين' });

  // API_PLACEHOLDER: بدل الأسعار المحلية، فيك تنادي rate-quote API لكل شركة شحن نشطة

  db.all(
    `SELECT sr.*, c.name as carrier_name FROM shipping_rates sr
     JOIN carriers c ON sr.carrier_id = c.id
     WHERE sr.from_country = ? AND sr.to_country = ?
       AND ? BETWEEN sr.weight_min AND sr.weight_max AND c.active = 1
     ORDER BY sr.price_free ASC`,
    [from, to, w], (err, rows) => err ? res.status(500).json({ error: err.message }) : res.json(rows)
  );
});

// ------------------------------------------------------------
// 5) Carriers — Versanddienste
// ------------------------------------------------------------
app.get('/api/carriers', (req, res) => {
  db.all('SELECT * FROM carriers ORDER BY active DESC, name ASC',
    [], (err, rows) => err ? res.status(500).json({ error: err.message }) : res.json(rows));
});

app.patch('/api/carriers/:id/activate', (req, res) => {
  const { active } = req.body;
  db.run('UPDATE carriers SET active = ? WHERE id = ?', [active ? 1 : 0, req.params.id],
    (err) => err ? res.status(500).json({ error: err.message }) : res.json({ success: true }));
});

app.put('/api/carriers/:id/credentials', (req, res) => {
  const { api_key, api_secret, api_base_url, api_account_id } = req.body;
  // API_PLACEHOLDER: هون بتحفظ مفاتيح API الحقيقية تبع الشركة (شفرها لو ممكن)
  db.run(`UPDATE carriers SET api_key=?, api_secret=?, api_base_url=?, api_account_id=? WHERE id=?`,
    [api_key, api_secret, api_base_url, api_account_id, req.params.id],
    (err) => err ? res.status(500).json({ error: err.message }) : res.json({ success: true }));
});

// ------------------------------------------------------------
// 6) Notifications — الجرس 🔔
// ------------------------------------------------------------
app.get('/api/notifications', (req, res) => {
  db.all('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50',
    [], (err, rows) => err ? res.status(500).json({ error: err.message }) : res.json(rows));
});

app.get('/api/notifications/unread-count', (req, res) => {
  db.get('SELECT COUNT(*) as count FROM notifications WHERE read = 0',
    [], (err, row) => err ? res.status(500).json({ error: err.message }) : res.json({ count: row.count }));
});

app.patch('/api/notifications/:id/read', (req, res) => {
  db.run('UPDATE notifications SET read = 1 WHERE id = ?', [req.params.id],
    (err) => err ? res.status(500).json({ error: err.message }) : res.json({ success: true }));
});

app.patch('/api/notifications/read-all', (req, res) => {
  db.run('UPDATE notifications SET read = 1', [],
    (err) => err ? res.status(500).json({ error: err.message }) : res.json({ success: true }));
});
// API_PLACEHOLDER: لبعت إشعار فعلي (إيميل/SMS/WhatsApp) اربط SendGrid/Twilio/WhatsApp API هون

// ------------------------------------------------------------
// 7) Apps
// ------------------------------------------------------------
app.get('/api/apps', (req, res) => {
  db.all('SELECT * FROM apps ORDER BY active DESC, name ASC',
    [], (err, rows) => err ? res.status(500).json({ error: err.message }) : res.json(rows));
});

app.patch('/api/apps/:id/toggle', (req, res) => {
  const { active } = req.body;
  db.run('UPDATE apps SET active = ? WHERE id = ?', [active ? 1 : 0, req.params.id],
    (err) => err ? res.status(500).json({ error: err.message }) : res.json({ success: true }));
});

// ------------------------------------------------------------
// 8) Plans — Rechnungen & Plan
// ------------------------------------------------------------
app.get('/api/plans', (req, res) => {
  db.all('SELECT * FROM plans ORDER BY price_monthly ASC', [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows.map(p => ({ ...p, features: JSON.parse(p.features || '[]') })));
  });
});

app.post('/api/plans/subscribe', (req, res) => {
  const { user_id, plan_id, billing_cycle } = req.body;
  // API_PLACEHOLDER: تكامل بوابة دفع حقيقية (Stripe) هون قبل تفعيل الاشتراك
  db.run(`INSERT INTO subscriptions (user_id, plan_id, billing_cycle, status) VALUES (?, ?, ?, 'active')`,
    [user_id, plan_id, billing_cycle || 'monthly'], function (err) {
      if (err) return res.status(500).json({ error: err.message });
      res.status(201).json({ id: this.lastID, status: 'active' });
    });
});

// ------------------------------------------------------------
// 9) صفحة الداشبورد + تشغيل السيرفر
// ------------------------------------------------------------
app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.listen(PORT, () => {
  console.log(`✅ Sendex يشتغل على http://localhost:${PORT}`);
  console.log(`📊 الداشبورد: http://localhost:${PORT}/dashboard`);
});
