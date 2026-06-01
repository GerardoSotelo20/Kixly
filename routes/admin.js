const router = require('express').Router();
const { run, get, all } = require('../models/db');
const { requireRole } = require('../middleware/auth');

router.use(requireRole('admin'));

router.get('/stats', async (req, res) => {
  const [users, products, orders, revenue, pending_reports, recent_orders] = await Promise.all([
    get("SELECT COUNT(*) as c FROM users WHERE is_active=1"),
    get("SELECT COUNT(*) as c FROM products WHERE is_active=1 AND is_sold=0"),
    get("SELECT COUNT(*) as c FROM orders"),
    get("SELECT COALESCE(SUM(platform_fee),0) as total FROM orders WHERE status='completed'"),
    get("SELECT COUNT(*) as c FROM reports WHERE status='pending'"),
    get("SELECT COUNT(*) as c FROM orders WHERE created_at > strftime('%s','now')-86400"),
  ]);
  res.json({ users: users.c, products: products.c, orders: orders.c, revenue: revenue.total, pending_reports: pending_reports.c, recent_orders: recent_orders.c });
});

router.get('/users', async (req, res) => {
  const { page = 1, limit = 50 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  const users = await all('SELECT id,email,username,full_name,role,is_verified,is_active,rating,sales_count,purchases_count,created_at FROM users ORDER BY created_at DESC LIMIT ? OFFSET ?', [parseInt(limit), offset]);
  const total = (await get('SELECT COUNT(*) as c FROM users')).c;
  res.json({ users, total });
});

router.put('/users/:id/role', async (req, res) => {
  const { role } = req.body;
  if (!['user','seller','admin'].includes(role)) return res.status(400).json({ error: 'Rol inválido' });
  await run('UPDATE users SET role=? WHERE id=?', [role, req.params.id]);
  res.json({ message: 'Rol actualizado' });
});

router.put('/users/:id/verify', async (req, res) => {
  await run('UPDATE users SET is_id_verified=1 WHERE id=?', [req.params.id]);
  res.json({ message: 'Usuario verificado' });
});

router.put('/users/:id/ban', async (req, res) => {
  await run('UPDATE users SET is_active=0 WHERE id=?', [req.params.id]);
  await run('UPDATE products SET is_active=0 WHERE seller_id=?', [req.params.id]);
  res.json({ message: 'Usuario baneado' });
});

router.get('/products', async (req, res) => {
  const { page = 1, limit = 50 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  const products = await all(`SELECT p.*,u.username as seller_username FROM products p LEFT JOIN users u ON p.seller_id=u.id ORDER BY p.created_at DESC LIMIT ? OFFSET ?`, [parseInt(limit), offset]);
  const total = (await get('SELECT COUNT(*) as c FROM products')).c;
  res.json({ products: products.map(p => ({ ...p, images: JSON.parse(p.images||'[]') })), total });
});

router.put('/products/:id/verify', async (req, res) => {
  await run(`UPDATE products SET is_verified=1,updated_at=strftime('%s','now') WHERE id=?`, [req.params.id]);
  res.json({ message: 'Producto verificado' });
});

router.put('/products/:id/remove', async (req, res) => {
  await run(`UPDATE products SET is_active=0,updated_at=strftime('%s','now') WHERE id=?`, [req.params.id]);
  res.json({ message: 'Producto eliminado' });
});

router.get('/reports', async (req, res) => {
  const reports = await all(`SELECT r.*,u.username as reporter_username,p.title as product_title FROM reports r JOIN users u ON r.reporter_id=u.id LEFT JOIN products p ON r.product_id=p.id WHERE r.status='pending' ORDER BY r.created_at DESC`);
  res.json(reports);
});

router.put('/reports/:id', async (req, res) => {
  const { status } = req.body;
  if (!['reviewed','resolved','dismissed'].includes(status)) return res.status(400).json({ error: 'Estado inválido' });
  await run('UPDATE reports SET status=? WHERE id=?', [status, req.params.id]);
  res.json({ message: 'Reporte actualizado' });
});

router.get('/orders', async (req, res) => {
  const { page = 1, limit = 50 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  const orders = await all(`SELECT o.*,p.title,buyer.username as buyer_username,seller.username as seller_username FROM orders o JOIN products p ON o.product_id=p.id JOIN users buyer ON o.buyer_id=buyer.id JOIN users seller ON o.seller_id=seller.id ORDER BY o.created_at DESC LIMIT ? OFFSET ?`, [parseInt(limit), offset]);
  const total = (await get('SELECT COUNT(*) as c FROM orders')).c;
  res.json({ orders, total });
});

module.exports = router;
