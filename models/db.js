const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

let _db;
let _initialized = false;

function getDbPath() {
  if (process.env.NODE_ENV === 'production') return '/tmp/sneakervault.db';
  return process.env.DB_PATH || './data/sneakervault.db';
}

function getDb() {
  if (!_db) {
    const dbPath = getDbPath();
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    _db = new sqlite3.Database(dbPath);
    _db.serialize(() => {
      _db.run('PRAGMA journal_mode = WAL');
      _db.run('PRAGMA foreign_keys = ON');
    });
  }
  return _db;
}

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    getDb().run(sql, params, function(err) {
      if (err) reject(err);
      else resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    getDb().get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    getDb().all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });
}

async function initSchema() {
  if (_initialized) return;
  _initialized = true;

  const statements = `
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT, google_id TEXT UNIQUE,
      username TEXT UNIQUE NOT NULL, full_name TEXT, avatar TEXT DEFAULT '/img/default-avatar.svg',
      role TEXT DEFAULT 'user', is_verified INTEGER DEFAULT 0, is_id_verified INTEGER DEFAULT 0,
      totp_secret TEXT, totp_enabled INTEGER DEFAULT 0, stripe_customer_id TEXT, stripe_account_id TEXT,
      bio TEXT, location TEXT, rating REAL DEFAULT 0, rating_count INTEGER DEFAULT 0,
      sales_count INTEGER DEFAULT 0, purchases_count INTEGER DEFAULT 0, is_active INTEGER DEFAULT 1,
      email_verified INTEGER DEFAULT 0, verification_token TEXT, reset_token TEXT,
      reset_token_expires INTEGER,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      updated_at INTEGER DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY, seller_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL, brand TEXT NOT NULL, model TEXT NOT NULL, colorway TEXT, size REAL NOT NULL,
      size_system TEXT DEFAULT 'EU', condition TEXT NOT NULL, description TEXT, price REAL NOT NULL,
      original_price REAL, currency TEXT DEFAULT 'EUR', category TEXT DEFAULT 'sneakers',
      gender TEXT DEFAULT 'unisex', color TEXT, is_verified INTEGER DEFAULT 0, is_active INTEGER DEFAULT 1,
      is_sold INTEGER DEFAULT 0, views INTEGER DEFAULT 0, favorites_count INTEGER DEFAULT 0,
      images TEXT DEFAULT '[]', tags TEXT DEFAULT '[]', shipping_cost REAL DEFAULT 0,
      shipping_time TEXT DEFAULT '3-5 días',
      created_at INTEGER DEFAULT (strftime('%s','now')),
      updated_at INTEGER DEFAULT (strftime('%s','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_products_seller ON products(seller_id);
    CREATE INDEX IF NOT EXISTS idx_products_brand ON products(brand);
    CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active, is_sold);
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id),
      buyer_id TEXT NOT NULL REFERENCES users(id), seller_id TEXT NOT NULL REFERENCES users(id),
      amount REAL NOT NULL, platform_fee REAL NOT NULL, seller_amount REAL NOT NULL,
      currency TEXT DEFAULT 'EUR', status TEXT DEFAULT 'pending', stripe_payment_intent TEXT,
      stripe_transfer_id TEXT, escrow_released INTEGER DEFAULT 0, tracking_number TEXT,
      shipping_carrier TEXT, buyer_confirmed INTEGER DEFAULT 0, buyer_confirmed_at INTEGER, notes TEXT,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      updated_at INTEGER DEFAULT (strftime('%s','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id);
    CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_id);
    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY, order_id TEXT UNIQUE NOT NULL REFERENCES orders(id),
      reviewer_id TEXT NOT NULL REFERENCES users(id), reviewed_id TEXT NOT NULL REFERENCES users(id),
      rating INTEGER NOT NULL, comment TEXT,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL,
      sender_id TEXT NOT NULL REFERENCES users(id), recipient_id TEXT NOT NULL REFERENCES users(id),
      product_id TEXT REFERENCES products(id), content TEXT NOT NULL, is_read INTEGER DEFAULT 0,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);
    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      PRIMARY KEY (user_id, product_id)
    );
    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL REFERENCES users(id),
      product_id TEXT REFERENCES products(id), user_id TEXT REFERENCES users(id),
      reason TEXT NOT NULL, details TEXT, status TEXT DEFAULT 'pending',
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL, title TEXT NOT NULL, message TEXT, link TEXT, is_read INTEGER DEFAULT 0,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS login_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT NOT NULL, email TEXT, success INTEGER DEFAULT 0,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts(ip, created_at);
  `;

  for (const stmt of statements.split(';').map(s => s.trim()).filter(Boolean)) {
    await run(stmt).catch(() => {});
  }

  // Seed demo data only if DB is empty
  const adminExists = await get('SELECT id FROM users WHERE email = ?', ['admin@kixly.com']);
  if (!adminExists) {
    const bcrypt = require('bcryptjs');
    const { v4: uuidv4 } = require('uuid');

    const adminHash = await bcrypt.hash('Admin123!', 10);
    await run(
      `INSERT INTO users (id,email,password_hash,username,full_name,role,is_verified,email_verified) VALUES (?,?,?,?,?,?,1,1)`,
      [uuidv4(), 'admin@kixly.com', adminHash, 'admin', 'Kixly Admin', 'admin']
    );

    const sellerId = uuidv4();
    const sellerHash = await bcrypt.hash('Seller123!', 10);
    await run(
      `INSERT INTO users (id,email,password_hash,username,full_name,role,is_verified,email_verified,rating,rating_count,sales_count) VALUES (?,?,?,?,?,?,1,1,4.8,24,24)`,
      [sellerId, 'seller@kixly.com', sellerHash, 'kicksmaster', 'Carlos Rodríguez', 'seller']
    );

    const products = [
      { brand: 'Nike', model: 'Air Jordan 1 Retro High OG', colorway: 'Chicago', size: 42, condition: 'new', price: 320, op: 180, desc: 'Jordan 1 Chicago 2022. Deadstock, caja original. Factura incluida.', color: 'Rojo/Blanco/Negro', images: '["https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800","https://images.unsplash.com/photo-1606107557195-0e29a4b5b4aa?w=800"]', tags: '["jordan","chicago","retro","deadstock"]', verified: 1, views: 284 },
      { brand: 'Adidas', model: 'Yeezy Boost 350 V2', colorway: 'Zebra', size: 43, condition: 'like_new', price: 280, op: 220, desc: 'Yeezy 350 V2 Zebra impecable. Usadas 2 veces.', color: 'Blanco/Negro', images: '["https://images.unsplash.com/photo-1608231387042-66d1773070a5?w=800","https://images.unsplash.com/photo-1595950653106-6c9ebd614d3a?w=800"]', tags: '["yeezy","adidas","zebra"]', verified: 1, views: 198 },
      { brand: 'Nike', model: 'Air Max 90', colorway: 'Infrared', size: 41, condition: 'good', price: 145, op: 130, desc: 'Air Max 90 clásicas en buen estado.', color: 'Blanco/Rojo', images: '["https://images.unsplash.com/photo-1579338559194-a162d19bf842?w=800"]', tags: '["airmax","nike","classic"]', verified: 0, views: 92 },
      { brand: 'New Balance', model: '990v5', colorway: 'Grey', size: 44, condition: 'new', price: 185, op: 185, desc: 'New Balance 990v5 Made in USA. Sin usar.', color: 'Gris', images: '["https://images.unsplash.com/photo-1539185441755-769473a23570?w=800"]', tags: '["newbalance","990","madeinusa"]', verified: 0, views: 67 },
      { brand: 'Nike', model: 'Dunk Low', colorway: 'Panda', size: 40, condition: 'like_new', price: 175, op: 110, desc: 'Dunk Low Panda casi nuevo. 3 usos.', color: 'Blanco/Negro', images: '["https://images.unsplash.com/photo-1600269452121-4f2416e55c28?w=800"]', tags: '["dunk","nike","panda"]', verified: 1, views: 312 },
      { brand: 'Converse', model: 'Chuck Taylor All Star', colorway: 'Black Monochrome', size: 39, condition: 'new', price: 80, op: 80, desc: 'Converse Chuck Taylor negras. Sin estrenar.', color: 'Negro', images: '["https://images.unsplash.com/photo-1463100099107-aa0980c362e6?w=800"]', tags: '["converse","chuck","classic"]', verified: 0, views: 45 },
      { brand: 'Adidas', model: 'Ultraboost 22', colorway: 'Core Black', size: 42, condition: 'good', price: 120, op: 180, desc: 'Ultraboost 22 en buen estado.', color: 'Negro', images: '["https://images.unsplash.com/photo-1556906781-9a412961a28c?w=800"]', tags: '["ultraboost","adidas","running"]', verified: 0, views: 78 },
      { brand: 'Jordan', model: 'Air Jordan 4 Retro', colorway: 'Military Blue', size: 43, condition: 'new', price: 450, op: 210, desc: 'Jordan 4 Military Blue 2024. Deadstock con recibo.', color: 'Blanco/Azul', images: '["https://images.unsplash.com/photo-1584735175315-9d5df23be1b1?w=800"]', tags: '["jordan4","military","deadstock","rare"]', verified: 1, views: 521 },
    ];

    for (const p of products) {
      await run(
        `INSERT INTO products (id,seller_id,title,brand,model,colorway,size,condition,description,price,original_price,color,images,tags,is_verified,views,shipping_cost,shipping_time) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [uuidv4(), sellerId, `${p.brand} ${p.model} "${p.colorway}"`, p.brand, p.model, p.colorway, p.size, p.condition, p.desc, p.price, p.op, p.color, p.images, p.tags, p.verified, p.views, 6.99, '3-5 días hábiles']
      );
    }
    console.log('✅ DB inicializada con datos de demo');
  }
}

module.exports = { getDb, run, get, all, initSchema };
