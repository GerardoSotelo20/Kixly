const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const { body, validationResult } = require('express-validator');

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Demasiados intentos de inicio de sesión. Inténtalo de nuevo en 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  message: { error: 'Demasiadas solicitudes. Por favor, espera un momento.' },
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  message: { error: 'Límite de subidas alcanzado. Inténtalo en una hora.' },
});

const helmetConfig = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://js.stripe.com', 'https://accounts.google.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
      connectSrc: ["'self'", 'https://api.stripe.com'],
      frameSrc: ["'self'", 'https://js.stripe.com', 'https://hooks.stripe.com'],
    },
  },
  crossOriginEmbedderPolicy: false,
});

const validateRegistration = [
  body('email').isEmail().normalizeEmail().withMessage('Email inválido'),
  body('username')
    .isLength({ min: 3, max: 30 }).trim().escape()
    .matches(/^[a-zA-Z0-9_]+$/).withMessage('Username: solo letras, números y guiones bajos'),
  body('password')
    .isLength({ min: 8 }).withMessage('Mínimo 8 caracteres')
    .matches(/[A-Z]/).withMessage('Debe contener una mayúscula')
    .matches(/[0-9]/).withMessage('Debe contener un número')
    .matches(/[!@#$%^&*]/).withMessage('Debe contener un carácter especial'),
  body('full_name').optional().isLength({ max: 100 }).trim().escape(),
];

const validateProduct = [
  body('title').isLength({ min: 5, max: 200 }).trim().escape(),
  body('brand').isLength({ min: 1, max: 100 }).trim().escape(),
  body('model').isLength({ min: 1, max: 200 }).trim().escape(),
  body('size').isFloat({ min: 1, max: 70 }),
  body('price').isFloat({ min: 0.01, max: 100000 }),
  body('condition').isIn(['new', 'like_new', 'good', 'fair', 'poor']),
  body('description').isLength({ max: 2000 }).trim().escape(),
  body('colorway').optional().isLength({ max: 100 }).trim().escape(),
  body('color').optional().isLength({ max: 100 }).trim().escape(),
];

const validateMessage = [
  body('content').isLength({ min: 1, max: 1000 }).trim().escape(),
];

function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: errors.array()[0].msg, details: errors.array() });
  }
  next();
}

module.exports = { loginLimiter, apiLimiter, uploadLimiter, helmetConfig, validateRegistration, validateProduct, validateMessage, handleValidation };
