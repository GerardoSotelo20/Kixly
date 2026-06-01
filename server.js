require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
const fs = require('fs');

const { helmetConfig, apiLimiter } = require('./middleware/security');
const { initSchema } = require('./models/db');

const app = express();
const PORT = process.env.PORT || 5555;
const IS_PROD = process.env.NODE_ENV === 'production';

// Auto-initialize DB schema + seed data on startup (critical for serverless)
initSchema().catch(err => console.error('DB init error:', err));

app.set('trust proxy', 1);

app.use(helmetConfig);
app.use(cors({ origin: process.env.ALLOWED_ORIGINS?.split(',') || true, credentials: true }));
app.use(IS_PROD ? (req, res, next) => next() : morgan('dev'));
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));
app.use(cookieParser());

// Static files from public/
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (filePath.includes('/uploads/')) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
    }
  }
}));

// En producción (Vercel) los uploads van a /tmp — servir desde ahí
if (IS_PROD) {
  app.use('/uploads', express.static('/tmp/uploads', {
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
    }
  }));
} else {
  const uploadDir = path.join(__dirname, 'public/uploads');
  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
}

app.use('/api', apiLimiter);
app.use('/api/auth', require('./routes/auth'));
app.use('/api/products', require('./routes/products'));
app.use('/api/users', require('./routes/users'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/admin', require('./routes/admin'));

app.get('/api/notifications', require('./middleware/auth').verifyToken, async (req, res) => {
  const { all } = require('./models/db');
  const notifs = await all('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 20', [req.user.id]);
  res.json(notifs);
});

app.post('/api/notifications/read', require('./middleware/auth').verifyToken, async (req, res) => {
  const { run } = require('./models/db');
  await run('UPDATE notifications SET is_read=1 WHERE user_id=?', [req.user.id]);
  res.json({ message: 'Notificaciones marcadas como leídas' });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: `Archivo demasiado grande. Máximo ${process.env.MAX_FILE_SIZE_MB || 5}MB.` });
  if (err.message?.includes('no permitido')) return res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

// Solo escuchar en local (Vercel usa module.exports)
if (!IS_PROD) {
  app.listen(PORT, () => {
    console.log(`\n🚀 Kixly corriendo en http://localhost:${PORT}`);
    console.log(`   Entorno: development\n`);
  });
}

module.exports = app;
