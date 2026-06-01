const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { run, get, all } = require('../models/db');
const { verifyToken } = require('../middleware/auth');
const { validateMessage, handleValidation } = require('../middleware/security');

router.get('/conversations', verifyToken, async (req, res) => {
  const uid = req.user.id;
  const convs = await all(`
    SELECT m.conversation_id,
      MAX(m.created_at) as last_message_at,
      (SELECT content FROM messages WHERE conversation_id=m.conversation_id ORDER BY created_at DESC LIMIT 1) as last_message,
      CASE WHEN m.sender_id=? THEN m.recipient_id ELSE m.sender_id END as other_user_id,
      SUM(CASE WHEN m.recipient_id=? AND m.is_read=0 THEN 1 ELSE 0 END) as unread_count,
      m.product_id
    FROM messages m
    WHERE m.sender_id=? OR m.recipient_id=?
    GROUP BY m.conversation_id
    ORDER BY last_message_at DESC
  `, [uid, uid, uid, uid]);

  const result = await Promise.all(convs.map(async c => {
    const other = await get('SELECT id,username,avatar FROM users WHERE id=?', [c.other_user_id]);
    const product = c.product_id ? await get('SELECT id,title,images FROM products WHERE id=?', [c.product_id]) : null;
    return { ...c, other_user: other, product: product ? { ...product, images: JSON.parse(product.images||'[]') } : null };
  }));

  res.json(result);
});

router.get('/:conversationId', verifyToken, async (req, res) => {
  const msgs = await all('SELECT m.*,u.username as sender_username,u.avatar as sender_avatar FROM messages m JOIN users u ON m.sender_id=u.id WHERE m.conversation_id=? AND (m.sender_id=? OR m.recipient_id=?) ORDER BY m.created_at ASC', [req.params.conversationId, req.user.id, req.user.id]);
  await run('UPDATE messages SET is_read=1 WHERE conversation_id=? AND recipient_id=?', [req.params.conversationId, req.user.id]);
  res.json(msgs);
});

router.post('/', verifyToken, validateMessage, handleValidation, async (req, res) => {
  const { recipient_id, product_id, content, conversation_id } = req.body;
  if (!recipient_id) return res.status(400).json({ error: 'Destinatario requerido' });
  if (recipient_id === req.user.id) return res.status(400).json({ error: 'No puedes enviarte mensajes a ti mismo' });

  const recipient = await get('SELECT id FROM users WHERE id=? AND is_active=1', [recipient_id]);
  if (!recipient) return res.status(404).json({ error: 'Usuario no encontrado' });

  const convId = conversation_id || ([req.user.id, recipient_id].sort().join('_') + (product_id ? `_${product_id}` : ''));
  const id = uuidv4();
  await run('INSERT INTO messages (id,conversation_id,sender_id,recipient_id,product_id,content) VALUES (?,?,?,?,?,?)', [id, convId, req.user.id, recipient_id, product_id||null, content]);

  res.status(201).json({ id, conversation_id: convId, content, sender_id: req.user.id });
});

module.exports = router;
