const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { run, get, all } = require('../models/db');
const { verifyToken, optionalAuth } = require('../middleware/auth');
const { validateProduct, handleValidation, uploadLimiter } = require('../middleware/security');

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIZE = parseInt(process.env.MAX_FILE_SIZE_MB || '5') * 1024 * 1024;

const IS_PROD = process.env.NODE_ENV === 'production';

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = IS_PROD
      ? '/tmp/uploads/products'
      : path.join(__dirname, '../public/uploads/products');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '');
    cb(null, `${uuidv4()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_SIZE, files: 8 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Tipo de archivo no permitido. Solo JPEG, PNG, WebP.'));
  }
});

router.get('/', optionalAuth, async (req, res) => {
  const { q, brand, condition, min_price, max_price, size, gender, sort = 'newest', page = 1, limit = 24 } = req.query;

  let where = ['p.is_active = 1', 'p.is_sold = 0'];
  const params = [];

  if (q) { where.push("(p.title LIKE ? OR p.brand LIKE ? OR p.model LIKE ? OR p.colorway LIKE ?)"); const s = `%${q}%`; params.push(s,s,s,s); }
  if (brand) { where.push('p.brand = ?'); params.push(brand); }
  if (condition) { where.push('p.condition = ?'); params.push(condition); }
  if (min_price) { where.push('p.price >= ?'); params.push(parseFloat(min_price)); }
  if (max_price) { where.push('p.price <= ?'); params.push(parseFloat(max_price)); }
  if (size) { where.push('p.size = ?'); params.push(parseFloat(size)); }
  if (gender) { where.push('p.gender = ?'); params.push(gender); }

  const orderMap = { newest: 'p.created_at DESC', price_asc: 'p.price ASC', price_desc: 'p.price DESC', popular: 'p.views DESC', verified: 'p.is_verified DESC, p.created_at DESC' };
  const orderBy = orderMap[sort] || orderMap.newest;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  const whereStr = where.join(' AND ');

  try {
    const countRow = await get(`SELECT COUNT(*) as c FROM products p WHERE ${whereStr}`, params);
    const total = countRow.c;
    const products = await all(`
      SELECT p.*, u.username as seller_username, u.avatar as seller_avatar, u.rating as seller_rating, u.is_verified as seller_verified
      FROM products p LEFT JOIN users u ON p.seller_id = u.id
      WHERE ${whereStr} ORDER BY ${orderBy} LIMIT ? OFFSET ?
    `, [...params, parseInt(limit), offset]);

    res.json({ products: products.map(p => ({ ...p, images: JSON.parse(p.images || '[]'), tags: JSON.parse(p.tags || '[]') })), total, page: parseInt(page), pages: Math.ceil(total / parseInt(limit)) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Error al cargar productos' }); }
});

router.get('/featured', async (req, res) => {
  try {
    const products = await all(`SELECT p.*, u.username as seller_username, u.rating as seller_rating FROM products p LEFT JOIN users u ON p.seller_id = u.id WHERE p.is_active = 1 AND p.is_sold = 0 ORDER BY p.is_verified DESC, p.views DESC LIMIT 8`);
    res.json(products.map(p => ({ ...p, images: JSON.parse(p.images || '[]'), tags: JSON.parse(p.tags || '[]') })));
  } catch (e) { res.status(500).json({ error: 'Error' }); }
});

router.get('/brands', async (req, res) => {
  const brands = await all("SELECT brand, COUNT(*) as count FROM products WHERE is_active=1 AND is_sold=0 GROUP BY brand ORDER BY count DESC");
  res.json(brands);
});

router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const product = await get(`
      SELECT p.*, u.username as seller_username, u.avatar as seller_avatar, u.rating as seller_rating,
             u.rating_count as seller_rating_count, u.sales_count as seller_sales_count,
             u.is_verified as seller_verified, u.is_id_verified as seller_id_verified
      FROM products p LEFT JOIN users u ON p.seller_id = u.id WHERE p.id = ?
    `, [req.params.id]);

    if (!product) return res.status(404).json({ error: 'Producto no encontrado' });
    await run('UPDATE products SET views = views + 1 WHERE id = ?', [req.params.id]);

    let isFavorite = false;
    if (req.user) {
      const fav = await get('SELECT 1 FROM favorites WHERE user_id = ? AND product_id = ?', [req.user.id, req.params.id]);
      isFavorite = !!fav;
    }

    res.json({ ...product, images: JSON.parse(product.images || '[]'), tags: JSON.parse(product.tags || '[]'), is_favorite: isFavorite });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Error' }); }
});

router.post('/', verifyToken, uploadLimiter, upload.array('images', 8), validateProduct, handleValidation, async (req, res) => {
  const { title, brand, model, colorway, size, size_system, condition, description, price, original_price, color, gender, shipping_cost, shipping_time, tags } = req.body;
  const imageUrls = (req.files || []).map(f => `/uploads/products/${f.filename}`);
  if (imageUrls.length === 0) return res.status(400).json({ error: 'Debes subir al menos una imagen' });

  const id = uuidv4();
  await run(`INSERT INTO products (id,seller_id,title,brand,model,colorway,size,size_system,condition,description,price,original_price,color,gender,shipping_cost,shipping_time,images,tags) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, req.user.id, title, brand, model, colorway||'', parseFloat(size), size_system||'EU', condition, description||'', parseFloat(price), parseFloat(original_price||price), color||'', gender||'unisex', parseFloat(shipping_cost||0), shipping_time||'3-5 días', JSON.stringify(imageUrls), JSON.stringify(tags ? tags.split(',').map(t=>t.trim()) : [])]);

  res.status(201).json({ message: 'Producto publicado', id });
});

router.put('/:id', verifyToken, validateProduct, handleValidation, async (req, res) => {
  const product = await get('SELECT seller_id FROM products WHERE id = ?', [req.params.id]);
  if (!product) return res.status(404).json({ error: 'Producto no encontrado' });
  if (product.seller_id !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'Sin permiso' });

  const { title, brand, model, colorway, size, condition, description, price, original_price, color, gender, shipping_cost, shipping_time } = req.body;
  await run(`UPDATE products SET title=?,brand=?,model=?,colorway=?,size=?,condition=?,description=?,price=?,original_price=?,color=?,gender=?,shipping_cost=?,shipping_time=?,updated_at=strftime('%s','now') WHERE id=?`,
    [title, brand, model, colorway, parseFloat(size), condition, description, parseFloat(price), parseFloat(original_price||price), color, gender, parseFloat(shipping_cost||0), shipping_time, req.params.id]);

  res.json({ message: 'Producto actualizado' });
});

router.delete('/:id', verifyToken, async (req, res) => {
  const product = await get('SELECT seller_id FROM products WHERE id = ?', [req.params.id]);
  if (!product) return res.status(404).json({ error: 'Producto no encontrado' });
  if (product.seller_id !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'Sin permiso' });
  await run('UPDATE products SET is_active = 0 WHERE id = ?', [req.params.id]);
  res.json({ message: 'Producto eliminado' });
});

router.post('/:id/favorite', verifyToken, async (req, res) => {
  const existing = await get('SELECT 1 FROM favorites WHERE user_id = ? AND product_id = ?', [req.user.id, req.params.id]);
  if (existing) {
    await run('DELETE FROM favorites WHERE user_id = ? AND product_id = ?', [req.user.id, req.params.id]);
    await run('UPDATE products SET favorites_count = MAX(0, favorites_count - 1) WHERE id = ?', [req.params.id]);
    res.json({ favorited: false });
  } else {
    await run('INSERT OR IGNORE INTO favorites (user_id, product_id) VALUES (?,?)', [req.user.id, req.params.id]);
    await run('UPDATE products SET favorites_count = favorites_count + 1 WHERE id = ?', [req.params.id]);
    res.json({ favorited: true });
  }
});

router.post('/:id/report', verifyToken, async (req, res) => {
  const { reason, details } = req.body;
  if (!reason) return res.status(400).json({ error: 'Motivo requerido' });
  await run('INSERT INTO reports (id,reporter_id,product_id,reason,details) VALUES (?,?,?,?,?)', [uuidv4(), req.user.id, req.params.id, reason, details||'']);
  res.json({ message: 'Reporte enviado. Lo revisaremos en breve.' });
});

module.exports = router;
