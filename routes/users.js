const router = require('express').Router();
const { run, get, all } = require('../models/db');
const { verifyToken } = require('../middleware/auth');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');

router.get('/:username', async (req, res) => {
  try {
    const user = await get('SELECT id,username,full_name,avatar,role,is_verified,is_id_verified,rating,rating_count,sales_count,purchases_count,bio,location,created_at FROM users WHERE username = ? AND is_active = 1', [req.params.username]);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    const products = await all('SELECT id,title,brand,model,size,condition,price,images,is_verified,is_sold FROM products WHERE seller_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 20', [user.id]);
    const reviews = await all(`SELECT r.*, u.username as reviewer_username, u.avatar as reviewer_avatar FROM reviews r JOIN users u ON r.reviewer_id = u.id WHERE r.reviewed_id = ? ORDER BY r.created_at DESC LIMIT 10`, [user.id]);

    res.json({ ...user, products: products.map(p => ({ ...p, images: JSON.parse(p.images||'[]') })), reviews });
  } catch (e) { res.status(500).json({ error: 'Error' }); }
});

router.put('/me/profile', verifyToken, [
  body('bio').optional().isLength({ max: 500 }).trim().escape(),
  body('location').optional().isLength({ max: 100 }).trim().escape(),
  body('full_name').optional().isLength({ max: 100 }).trim().escape(),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg });
  const { bio, location, full_name } = req.body;
  await run(`UPDATE users SET bio=?,location=?,full_name=?,updated_at=strftime('%s','now') WHERE id=?`, [bio||'', location||'', full_name||'', req.user.id]);
  res.json({ message: 'Perfil actualizado' });
});

router.put('/me/password', verifyToken, [
  body('current_password').notEmpty(),
  body('new_password').isLength({ min: 8 }).matches(/[A-Z]/).matches(/[0-9]/).matches(/[!@#$%^&*]/),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'La nueva contraseña no cumple los requisitos' });
  const { current_password, new_password } = req.body;
  const user = await get('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  const match = await bcrypt.compare(current_password, user.password_hash);
  if (!match) return res.status(401).json({ error: 'Contraseña actual incorrecta' });
  const hash = await bcrypt.hash(new_password, 12);
  await run(`UPDATE users SET password_hash=?,updated_at=strftime('%s','now') WHERE id=?`, [hash, req.user.id]);
  res.json({ message: 'Contraseña actualizada' });
});

router.get('/me/favorites', verifyToken, async (req, res) => {
  const products = await all(`SELECT p.*,u.username as seller_username FROM products p JOIN favorites f ON f.product_id=p.id LEFT JOIN users u ON p.seller_id=u.id WHERE f.user_id=? AND p.is_active=1 ORDER BY f.created_at DESC`, [req.user.id]);
  res.json(products.map(p => ({ ...p, images: JSON.parse(p.images||'[]') })));
});

router.get('/me/purchases', verifyToken, async (req, res) => {
  const orders = await all(`SELECT o.*,p.title,p.images,p.brand,p.model,u.username as seller_username FROM orders o JOIN products p ON o.product_id=p.id JOIN users u ON o.seller_id=u.id WHERE o.buyer_id=? ORDER BY o.created_at DESC`, [req.user.id]);
  res.json(orders.map(o => ({ ...o, images: JSON.parse(o.images||'[]') })));
});

router.get('/me/sales', verifyToken, async (req, res) => {
  const orders = await all(`SELECT o.*,p.title,p.images,p.brand,p.model,u.username as buyer_username FROM orders o JOIN products p ON o.product_id=p.id JOIN users u ON o.buyer_id=u.id WHERE o.seller_id=? ORDER BY o.created_at DESC`, [req.user.id]);
  res.json(orders.map(o => ({ ...o, images: JSON.parse(o.images||'[]') })));
});

router.get('/me/listings', verifyToken, async (req, res) => {
  const products = await all('SELECT * FROM products WHERE seller_id = ? ORDER BY created_at DESC', [req.user.id]);
  res.json(products.map(p => ({ ...p, images: JSON.parse(p.images||'[]') })));
});

module.exports = router;
