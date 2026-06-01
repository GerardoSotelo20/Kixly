const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');
const { run, get } = require('../models/db');
const { loginLimiter, validateRegistration, handleValidation } = require('../middleware/security');
const { verifyToken } = require('../middleware/auth');

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

function setCookie(res, token) {
  res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

router.post('/register', validateRegistration, handleValidation, async (req, res) => {
  const { email, username, password, full_name } = req.body;
  try {
    const existing = await get('SELECT id FROM users WHERE email = ? OR username = ?', [email, username]);
    if (existing) return res.status(409).json({ error: 'Email o username ya en uso' });

    const hash = await bcrypt.hash(password, 12);
    const id = uuidv4();
    const verificationToken = uuidv4();

    await run(`INSERT INTO users (id,email,password_hash,username,full_name,verification_token,role) VALUES (?,?,?,?,?,?,'user')`,
      [id, email, hash, username, full_name || username, verificationToken]);

    const user = await get('SELECT * FROM users WHERE id = ?', [id]);
    const token = signToken(user);
    setCookie(res, token);

    res.status(201).json({ message: 'Cuenta creada con éxito', user: { id, email, username, role: 'user' } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al crear la cuenta' });
  }
});

router.post('/login', loginLimiter, async (req, res) => {
  const { email, password, totp_code } = req.body;
  const ip = req.ip;
  if (!email || !password) return res.status(400).json({ error: 'Email y contraseña requeridos' });

  try {
    const user = await get('SELECT * FROM users WHERE email = ? AND is_active = 1', [email]);
    if (!user || !user.password_hash) {
      await run('INSERT INTO login_attempts (ip,email,success) VALUES (?,?,0)', [ip, email]);
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      await run('INSERT INTO login_attempts (ip,email,success) VALUES (?,?,0)', [ip, email]);
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }

    if (user.totp_enabled) {
      if (!totp_code) return res.status(200).json({ require_2fa: true });
      const valid = speakeasy.totp.verify({ secret: user.totp_secret, encoding: 'base32', token: totp_code, window: 1 });
      if (!valid) return res.status(401).json({ error: 'Código 2FA inválido' });
    }

    await run('INSERT INTO login_attempts (ip,email,success) VALUES (?,?,1)', [ip, email]);
    const token = signToken(user);
    setCookie(res, token);

    res.json({ message: 'Sesión iniciada', user: { id: user.id, email: user.email, username: user.username, role: user.role, avatar: user.avatar } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

router.post('/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ message: 'Sesión cerrada' });
});

router.get('/me', verifyToken, async (req, res) => {
  try {
    const user = await get('SELECT id,email,username,full_name,avatar,role,is_verified,is_id_verified,totp_enabled,rating,rating_count,sales_count,purchases_count,bio,location,created_at FROM users WHERE id = ?', [req.user.id]);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
    res.json(user);
  } catch (e) { res.status(500).json({ error: 'Error del servidor' }); }
});

router.post('/2fa/setup', verifyToken, async (req, res) => {
  const secret = speakeasy.generateSecret({ name: `SneakerVault (${req.user.email})` });
  await run('UPDATE users SET totp_secret = ? WHERE id = ?', [secret.base32, req.user.id]);
  const qr = await QRCode.toDataURL(secret.otpauth_url);
  res.json({ secret: secret.base32, qr });
});

router.post('/2fa/verify', verifyToken, async (req, res) => {
  const { token } = req.body;
  const user = await get('SELECT totp_secret FROM users WHERE id = ?', [req.user.id]);
  const valid = speakeasy.totp.verify({ secret: user.totp_secret, encoding: 'base32', token, window: 1 });
  if (!valid) return res.status(400).json({ error: 'Código inválido' });
  await run('UPDATE users SET totp_enabled = 1 WHERE id = ?', [req.user.id]);
  res.json({ message: '2FA activado correctamente' });
});

router.post('/2fa/disable', verifyToken, async (req, res) => {
  const { password } = req.body;
  const user = await get('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  const match = await bcrypt.compare(password, user.password_hash);
  if (!match) return res.status(401).json({ error: 'Contraseña incorrecta' });
  await run('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?', [req.user.id]);
  res.json({ message: '2FA desactivado' });
});

module.exports = router;
