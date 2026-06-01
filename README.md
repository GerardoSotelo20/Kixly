# 👟 Kixly – Marketplace de Sneakers

> Plataforma de compra y venta de zapatillas de segunda mano y nuevas, con verificación de autenticidad, pago en custodia y seguridad de nivel producción.

![Node.js](https://img.shields.io/badge/Node.js-24.x-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.x-000000?logo=express)
![SQLite](https://img.shields.io/badge/SQLite-3-003B57?logo=sqlite)
![License](https://img.shields.io/badge/License-MIT-blue)

---

## Características principales

| Módulo | Detalle |
|--------|---------|
| 🛒 **Catálogo** | Búsqueda full-text, filtros por marca, condición, talla, precio y género |
| 📦 **Detalle de producto** | Galería de fotos, specs, badge de verificación, bloque "Compra protegida" |
| ✍️ **Publicar anuncio** | Subida de hasta 8 imágenes, descripción, condición, precio y envío |
| 🔐 **Autenticación** | Registro/login con bcrypt, JWT httpOnly cookie, Google OAuth (config.) y 2FA TOTP |
| 💳 **Pago en custodia** | El dinero queda retenido hasta que el comprador confirma la recepción |
| 💬 **Mensajería** | Chat entre comprador y vendedor por producto |
| ⭐ **Valoraciones** | Sistema de reseñas y reputación de vendedores |
| 🧑‍💼 **Panel de admin** | Gestión de usuarios, productos, reportes y pedidos |
| 🔔 **Notificaciones** | Alertas in-app para ventas, envíos y pagos liberados |

---

## Stack técnico

```
Frontend  → HTML5 + CSS3 + JavaScript (SPA vanilla, sin frameworks)
Backend   → Node.js + Express 4
Base de datos → SQLite (sqlite3)
Seguridad → helmet, express-rate-limit, bcrypt, jsonwebtoken, speakeasy (2FA)
Imágenes  → multer (validación MIME + tamaño)
Email     → nodemailer
```

---

## Instalación

### Requisitos
- Node.js ≥ 18
- npm ≥ 9

### Pasos

```bash
# 1. Clonar el repositorio
git clone https://github.com/GerardoSotelo20/Kixly.git
cd Kixly

# 2. Instalar dependencias
npm install

# 3. Configurar variables de entorno
cp .env.example .env
# Edita .env con tus claves (ver sección Configuración)

# 4. Inicializar la base de datos con datos de prueba
npm run init-db

# 5. Arrancar el servidor
npm start
```

Abre el navegador en **http://localhost:5555**

---

## Configuración (`.env`)

```env
NODE_ENV=development
PORT=5555

# JWT — cambia esto en producción
JWT_SECRET=tu_clave_secreta_muy_larga

# Base de datos
DB_PATH=./data/sneakervault.db

# Email (Nodemailer / Gmail App Password)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=tu@gmail.com
SMTP_PASS=tu_app_password

# Stripe (pagos reales)
STRIPE_SECRET_KEY=sk_live_...
STRIPE_PUBLISHABLE_KEY=pk_live_...

# Tamaño máximo de imágenes
MAX_FILE_SIZE_MB=5
```

---

## Cuentas de prueba

| Rol | Email | Contraseña |
|-----|-------|-----------|
| Administrador | `admin@sneakervault.com` | `Admin123!` |
| Vendedor | `seller@sneakervault.com` | `Seller123!` |

> Creadas automáticamente por `npm run init-db`.

---

## Estructura del proyecto

```
Kixly/
├── server.js              # Punto de entrada Express
├── .env.example           # Plantilla de configuración
├── package.json
│
├── routes/
│   ├── auth.js            # Registro, login, logout, 2FA
│   ├── products.js        # CRUD productos, favoritos, reportes
│   ├── users.js           # Perfiles, compras, ventas, favoritos
│   ├── messages.js        # Mensajería entre usuarios
│   ├── orders.js          # Pedidos, escrow, envío, reseñas
│   └── admin.js           # Panel de administración
│
├── middleware/
│   ├── auth.js            # JWT + roles (user / seller / admin)
│   └── security.js        # Rate limiting, validación, sanitización
│
├── models/
│   └── db.js              # SQLite (API async promisificada)
│
├── scripts/
│   └── initDb.js          # Crea esquema y datos de prueba
│
└── public/
    ├── index.html         # SPA — todas las páginas
    ├── css/style.css      # Diseño dark sneaker culture
    ├── js/app.js          # Lógica frontend completa
    ├── img/               # Avatares e imágenes por defecto
    └── uploads/           # Imágenes subidas por usuarios
```

---

## Seguridad implementada

- **Contraseñas** — bcrypt con factor de coste 12
- **Sesiones** — JWT firmado, almacenado en cookie `httpOnly; SameSite=lax`
- **2FA** — TOTP compatible con Google Authenticator / Authy
- **Rate limiting** — 10 intentos de login por 15 min, 100 req/min en API general
- **Headers** — Helmet con CSP, X-Content-Type-Options, HSTS
- **Entradas** — Validación y sanitización con `express-validator` en todos los endpoints
- **Imágenes** — Verificación de tipo MIME + límite de tamaño por multer
- **Pago** — Sistema de escrow: fondos retenidos hasta confirmación del comprador
- **Roles** — `user`, `seller`, `admin` con middleware de permisos por ruta
- **SQL** — Consultas parametrizadas, nunca interpolación de strings

---

## API — Endpoints principales

| Método | Ruta | Descripción |
|--------|------|-------------|
| `POST` | `/api/auth/register` | Crear cuenta |
| `POST` | `/api/auth/login` | Iniciar sesión |
| `GET` | `/api/products` | Listar con filtros (`q`, `brand`, `condition`, `min_price`, `max_price`, `size`, `sort`) |
| `GET` | `/api/products/:id` | Detalle de producto |
| `POST` | `/api/products` | Publicar producto (auth) |
| `POST` | `/api/products/:id/favorite` | Toggle favorito (auth) |
| `POST` | `/api/orders` | Crear pedido (auth) |
| `POST` | `/api/orders/:id/confirm-delivery` | Confirmar recepción → libera escrow |
| `GET` | `/api/messages/conversations` | Listar conversaciones (auth) |
| `POST` | `/api/messages` | Enviar mensaje (auth) |
| `GET` | `/api/admin/stats` | Estadísticas (admin) |

---

## Licencia

MIT © 2025 Kixly
