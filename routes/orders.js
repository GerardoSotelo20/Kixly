const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { run, get } = require('../models/db');
const { verifyToken } = require('../middleware/auth');

const PLATFORM_FEE_RATE = 0.10;

router.post('/', verifyToken, async (req, res) => {
  const { product_id } = req.body;
  if (!product_id) return res.status(400).json({ error: 'Producto requerido' });

  const product = await get('SELECT * FROM products WHERE id=? AND is_active=1 AND is_sold=0', [product_id]);
  if (!product) return res.status(404).json({ error: 'Producto no disponible' });
  if (product.seller_id === req.user.id) return res.status(400).json({ error: 'No puedes comprar tu propio producto' });

  const platformFee = Math.round(product.price * PLATFORM_FEE_RATE * 100) / 100;
  const sellerAmount = Math.round((product.price - platformFee) * 100) / 100;
  const totalAmount = Math.round((product.price + (product.shipping_cost || 0)) * 100) / 100;
  const orderId = uuidv4();

  await run(`INSERT INTO orders (id,product_id,buyer_id,seller_id,amount,platform_fee,seller_amount,currency) VALUES (?,?,?,?,?,?,?,?)`,
    [orderId, product_id, req.user.id, product.seller_id, totalAmount, platformFee, sellerAmount, product.currency||'EUR']);
  await run(`UPDATE products SET is_sold=1,updated_at=strftime('%s','now') WHERE id=?`, [product_id]);
  await run(`INSERT INTO notifications (id,user_id,type,title,message,link) VALUES (?,?,?,?,?,?)`,
    [uuidv4(), product.seller_id, 'sale', '¡Tienes una nueva venta!', `${product.title} - ${totalAmount}€`, `/orders/${orderId}`]);

  res.status(201).json({ order_id: orderId, amount: totalAmount, platform_fee: platformFee, seller_amount: sellerAmount, message: 'Pedido creado.' });
});

router.get('/:id', verifyToken, async (req, res) => {
  const order = await get(`SELECT o.*,p.title,p.images,p.brand,p.model,p.size,p.condition,buyer.username as buyer_username,seller.username as seller_username FROM orders o JOIN products p ON o.product_id=p.id JOIN users buyer ON o.buyer_id=buyer.id JOIN users seller ON o.seller_id=seller.id WHERE o.id=?`, [req.params.id]);
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  if (order.buyer_id !== req.user.id && order.seller_id !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'Sin acceso' });
  res.json({ ...order, images: JSON.parse(order.images||'[]') });
});

router.post('/:id/confirm-delivery', verifyToken, async (req, res) => {
  const order = await get('SELECT * FROM orders WHERE id=?', [req.params.id]);
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  if (order.buyer_id !== req.user.id) return res.status(403).json({ error: 'Solo el comprador puede confirmar la entrega' });
  if (order.status !== 'shipped') return res.status(400).json({ error: 'El pedido no está en estado enviado' });

  await run(`UPDATE orders SET status='completed',buyer_confirmed=1,buyer_confirmed_at=strftime('%s','now'),escrow_released=1,updated_at=strftime('%s','now') WHERE id=?`, [req.params.id]);
  await run(`UPDATE users SET sales_count=sales_count+1 WHERE id=?`, [order.seller_id]);
  await run(`UPDATE users SET purchases_count=purchases_count+1 WHERE id=?`, [order.buyer_id]);
  await run(`INSERT INTO notifications (id,user_id,type,title,message) VALUES (?,?,?,?,?)`,
    [uuidv4(), order.seller_id, 'payment', '¡Pago liberado!', `El comprador confirmó la recepción. ${order.seller_amount}€ serán transferidos a tu cuenta.`]);

  res.json({ message: 'Entrega confirmada. El pago será liberado al vendedor.' });
});

router.post('/:id/shipping', verifyToken, async (req, res) => {
  const { tracking_number, shipping_carrier } = req.body;
  if (!tracking_number) return res.status(400).json({ error: 'Número de seguimiento requerido' });
  const order = await get('SELECT * FROM orders WHERE id=?', [req.params.id]);
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  if (order.seller_id !== req.user.id) return res.status(403).json({ error: 'Solo el vendedor puede añadir envío' });

  await run(`UPDATE orders SET status='shipped',tracking_number=?,shipping_carrier=?,updated_at=strftime('%s','now') WHERE id=?`,
    [tracking_number, shipping_carrier||'', req.params.id]);
  await run(`INSERT INTO notifications (id,user_id,type,title,message) VALUES (?,?,?,?,?)`,
    [uuidv4(), order.buyer_id, 'shipping', '¡Tu pedido ha sido enviado!', `Número de seguimiento: ${tracking_number}`]);

  res.json({ message: 'Información de envío actualizada' });
});

router.post('/:id/review', verifyToken, async (req, res) => {
  const { rating, comment } = req.body;
  if (!rating || rating < 1 || rating > 5) return res.status(400).json({ error: 'Valoración entre 1 y 5' });
  const order = await get('SELECT * FROM orders WHERE id=?', [req.params.id]);
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  if (order.status !== 'completed') return res.status(400).json({ error: 'Solo se puede valorar pedidos completados' });

  const isBuyer = order.buyer_id === req.user.id;
  const reviewedId = isBuyer ? order.seller_id : order.buyer_id;
  if (!isBuyer && order.seller_id !== req.user.id) return res.status(403).json({ error: 'Sin acceso' });

  const existing = await get('SELECT id FROM reviews WHERE order_id=? AND reviewer_id=?', [req.params.id, req.user.id]);
  if (existing) return res.status(409).json({ error: 'Ya has valorado este pedido' });

  await run('INSERT INTO reviews (id,order_id,reviewer_id,reviewed_id,rating,comment) VALUES (?,?,?,?,?,?)',
    [uuidv4(), req.params.id, req.user.id, reviewedId, parseInt(rating), comment||'']);

  const stats = await get('SELECT AVG(rating) as avg, COUNT(*) as cnt FROM reviews WHERE reviewed_id=?', [reviewedId]);
  await run('UPDATE users SET rating=?,rating_count=? WHERE id=?', [Math.round(stats.avg * 10) / 10, stats.cnt, reviewedId]);

  res.json({ message: 'Valoración enviada' });
});

module.exports = router;
