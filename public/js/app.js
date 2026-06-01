/* ============================================================
   SneakerVault – Frontend Application
   ============================================================ */

// ──────────────────── STATE ────────────────────
const state = {
  user: null,
  cart: JSON.parse(localStorage.getItem('sv_cart') || '[]'),
  currentPage: 'home',
  prevPage: null,
  filters: { q: '', brand: '', condition: '', min_price: '', max_price: '', size: '', gender: '', sort: 'newest', page: 1 },
  currentProduct: null,
  conversations: [],
  activeConvId: null,
  searchTimer: null,
};

// ──────────────────── API ────────────────────
const API = {
  async request(method, url, body, opts = {}) {
    const options = { method, credentials: 'include', headers: {}, ...opts };
    if (body && method !== 'GET') {
      if (body instanceof FormData) { options.body = body; }
      else { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
    }
    const res = await fetch(`/api${url}`, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Error desconocido');
    return data;
  },
  get: (url) => API.request('GET', url),
  post: (url, body) => API.request('POST', url, body),
  put: (url, body) => API.request('PUT', url, body),
  delete: (url) => API.request('DELETE', url),
};

// ──────────────────── INIT ────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await tryRestoreSession();
  updateCartUI();
  loadFeaturedProducts();
  handleRoute();
  setupNavbarScroll();
});

function handleRoute() {
  const hash = location.hash.replace('#', '') || 'home';
  if (['catalog','sell','dashboard','profile','messages','admin','checkout'].includes(hash)) {
    showPage(hash);
  } else {
    showPage('home');
  }
}

async function tryRestoreSession() {
  try {
    const user = await API.get('/auth/me');
    setUser(user);
  } catch {}
}

// ──────────────────── AUTH STATE ────────────────────
function setUser(user) {
  state.user = user;
  document.getElementById('navAuth').classList.add('hidden');
  document.getElementById('navUser').classList.remove('hidden');
  document.getElementById('navAvatar').src = user.avatar || '/img/default-avatar.png';
  document.getElementById('navUsername').textContent = user.username;
  if (user.role === 'admin') document.getElementById('adminMenuItems').classList.remove('hidden');
  loadNotifications();
}

function clearUser() {
  state.user = null;
  document.getElementById('navAuth').classList.remove('hidden');
  document.getElementById('navUser').classList.add('hidden');
  document.getElementById('adminMenuItems').classList.add('hidden');
}

// ──────────────────── AUTH ACTIONS ────────────────────
async function login(e) {
  e.preventDefault();
  const email = document.getElementById('loginEmail').value;
  const pwd = document.getElementById('loginPwd').value;
  const totp = document.getElementById('loginTOTP').value;
  try {
    const res = await API.post('/auth/login', { email, password: pwd, totp_code: totp || undefined });
    if (res.require_2fa) {
      document.getElementById('twoFAField').classList.remove('hidden');
      showToast('Introduce tu código 2FA', 'info');
      return;
    }
    setUser(res.user);
    closeModal('loginModal');
    showToast(`¡Bienvenido, ${res.user.username}!`, 'success');
  } catch (err) { showToast(err.message, 'error'); }
}

async function register(e) {
  e.preventDefault();
  const payload = {
    email: document.getElementById('regEmail').value,
    username: document.getElementById('regUsername').value,
    password: document.getElementById('regPwd').value,
    full_name: document.getElementById('regName').value,
  };
  try {
    const res = await API.post('/auth/register', payload);
    setUser(res.user);
    closeModal('registerModal');
    showToast('¡Cuenta creada! Bienvenido a SneakerVault 🎉', 'success');
  } catch (err) { showToast(err.message, 'error'); }
}

async function logout() {
  await API.post('/auth/logout', {}).catch(() => {});
  clearUser();
  state.cart = [];
  saveCart();
  updateCartUI();
  showPage('home');
  showToast('Sesión cerrada', 'info');
  closeDropdowns();
}

// ──────────────────── 2FA ────────────────────
async function setup2FA() {
  if (!requireAuth()) return;
  try {
    const res = await API.post('/auth/2fa/setup', {});
    document.getElementById('qrCodeImg').src = res.qr;
    document.getElementById('totpSecretText').textContent = res.secret;
    openModal('twoFAModal');
  } catch (err) { showToast(err.message, 'error'); }
}

async function verify2FA(e) {
  e.preventDefault();
  const token = document.getElementById('totpVerifyCode').value;
  try {
    await API.post('/auth/2fa/verify', { token });
    closeModal('twoFAModal');
    showToast('2FA activado correctamente 🔐', 'success');
    document.getElementById('totpStatus').textContent = '2FA activado';
    document.getElementById('totpBtn').textContent = 'Desactivar 2FA';
    document.getElementById('totpBtn').onclick = disable2FA;
  } catch (err) { showToast(err.message, 'error'); }
}

async function disable2FA() {
  const pwd = prompt('Introduce tu contraseña para desactivar 2FA:');
  if (!pwd) return;
  try {
    await API.post('/auth/2fa/disable', { password: pwd });
    showToast('2FA desactivado', 'info');
    document.getElementById('totpStatus').textContent = '2FA no activado';
    document.getElementById('totpBtn').textContent = 'Activar 2FA';
    document.getElementById('totpBtn').onclick = setup2FA;
  } catch (err) { showToast(err.message, 'error'); }
}

// ──────────────────── NAVIGATION ────────────────────
function showPage(name) {
  document.querySelectorAll('[id^="page-"]').forEach(p => p.classList.add('hidden'));
  const page = document.getElementById(`page-${name}`);
  if (!page) return;
  page.classList.remove('hidden');
  state.prevPage = state.currentPage;
  state.currentPage = name;
  location.hash = name === 'home' ? '' : name;
  closeDropdowns();
  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (name === 'catalog') loadCatalog();
  if (name === 'dashboard') { requireAuth() && loadDashboard(); }
  if (name === 'sell') { requireAuth() || (showPage('home'), openModal('loginModal')); }
  if (name === 'messages') { requireAuth() && loadConversations(); }
  if (name === 'admin') { requireAdmin() && loadAdmin(); }
  if (name === 'checkout') { requireAuth() && renderCheckout(); }
}

function goBack() { showPage(state.prevPage || 'catalog'); }

function requireAuth() {
  if (!state.user) { openModal('loginModal'); return false; }
  return true;
}

function requireAdmin() {
  if (!state.user || state.user.role !== 'admin') { showPage('home'); return false; }
  return true;
}

// ──────────────────── PRODUCTS ────────────────────
async function loadFeaturedProducts() {
  try {
    const products = await API.get('/products/featured');
    renderProductGrid('featuredProducts', products, true);
  } catch { document.getElementById('featuredProducts').innerHTML = '<p class="empty-state">Error al cargar productos</p>'; }
}

async function loadCatalog() {
  const f = state.filters;
  const params = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => { if (v !== '') params.set(k, v); });
  try {
    const data = await API.get(`/products?${params}`);
    renderProductGrid('catalogProducts', data.products);
    document.getElementById('resultsCount').textContent = `${data.total} resultado${data.total !== 1 ? 's' : ''}`;
    renderPagination(data.page, data.pages);
  } catch { document.getElementById('catalogProducts').innerHTML = '<p class="empty-state">Error al cargar catálogo</p>'; }
}

function renderProductGrid(containerId, products, isFeatured = false) {
  const container = document.getElementById(containerId);
  if (!products.length) { container.innerHTML = '<p class="empty-state">No se encontraron zapatillas con esos filtros</p>'; return; }
  container.innerHTML = products.map(p => productCardHTML(p)).join('');
}

function productCardHTML(p) {
  const img = Array.isArray(p.images) ? p.images[0] : (JSON.parse(p.images || '[]')[0] || '');
  const condLabel = { new: 'Nuevo', like_new: 'Como nuevo', good: 'Buen estado', fair: 'Aceptable', poor: 'Usado' };
  const discount = p.original_price > p.price ? Math.round((1 - p.price / p.original_price) * 100) : 0;
  return `
  <div class="product-card" onclick="showProductDetail('${p.id}')">
    <div class="product-img-wrap">
      ${img ? `<img src="${escHtml(img)}" alt="${escHtml(p.title)}" loading="lazy" onerror="this.src='/img/no-image.png'" />` : '<div style="height:100%;display:flex;align-items:center;justify-content:center;color:var(--text-3);font-size:2rem">👟</div>'}
      <div class="product-badges">
        ${p.is_verified ? '<span class="badge badge-verified">✓ Verificado</span>' : ''}
        <span class="badge badge-condition-${p.condition}">${condLabel[p.condition] || p.condition}</span>
      </div>
      <button class="product-fav-btn ${p.is_favorite ? 'active' : ''}" onclick="toggleFav(event,'${p.id}')" title="Favorito">♥</button>
    </div>
    <div class="product-info">
      <div class="product-brand">${escHtml(p.brand)}</div>
      <div class="product-title">${escHtml(p.title)}</div>
      <div class="product-meta">
        <span class="product-size">EU ${p.size}</span>
        ${p.colorway ? `<span class="product-size">${escHtml(p.colorway)}</span>` : ''}
      </div>
      <div class="product-footer">
        <div>
          <span class="product-price">${p.price}€</span>
          ${p.original_price > p.price ? `<span class="product-orig-price">${p.original_price}€</span>` : ''}
        </div>
        <div class="product-seller">
          ${p.seller_rating ? `<span class="seller-rating">★${Number(p.seller_rating).toFixed(1)}</span>` : ''}
          <span>${escHtml(p.seller_username || '')}</span>
        </div>
      </div>
    </div>
  </div>`;
}

async function showProductDetail(id) {
  showPage('product');
  document.getElementById('productDetail').innerHTML = '<div class="loading">Cargando...</div>';
  try {
    const p = await API.get(`/products/${id}`);
    state.currentProduct = p;
    renderProductDetail(p);
  } catch { document.getElementById('productDetail').innerHTML = '<p class="empty-state">Producto no encontrado</p>'; }
}

function renderProductDetail(p) {
  const images = Array.isArray(p.images) ? p.images : JSON.parse(p.images || '[]');
  const condLabel = { new: 'Nuevo/DS', like_new: 'Como nuevo', good: 'Buen estado', fair: 'Aceptable', poor: 'Usado' };
  const discount = p.original_price > p.price ? Math.round((1 - p.price / p.original_price) * 100) : 0;
  const totalPrice = p.price + (p.shipping_cost || 0);
  const isOwn = state.user && state.user.id === p.seller_id;

  document.getElementById('productDetail').innerHTML = `
  <div class="product-detail">
    <div class="product-gallery">
      <div class="gallery-main" id="galleryMain">
        ${images[0] ? `<img src="${escHtml(images[0])}" id="mainImg" alt="${escHtml(p.title)}" onerror="this.src='/img/no-image.png'" />` : '<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:4rem">👟</div>'}
      </div>
      ${images.length > 1 ? `<div class="gallery-thumbs">${images.map((img, i) => `<div class="gallery-thumb ${i === 0 ? 'active' : ''}" onclick="switchGalleryImg(this,'${escHtml(img)}')"><img src="${escHtml(img)}" alt="" onerror="this.src='/img/no-image.png'" /></div>`).join('')}</div>` : ''}
    </div>
    <div class="product-info-panel">
      <div class="product-badges-detail">
        ${p.is_verified ? '<span class="verify-badge">✓ Producto verificado por SneakerVault</span>' : ''}
        <span class="condition-badge ${p.condition}">${condLabel[p.condition] || p.condition}</span>
      </div>
      <h1>${escHtml(p.title)}</h1>
      <div class="product-price-block">
        <span class="product-price-main">${p.price}€</span>
        ${p.original_price > p.price ? `<span class="product-price-orig">${p.original_price}€</span>` : ''}
        ${discount ? `<span class="product-discount">-${discount}%</span>` : ''}
      </div>
      <div class="product-specs">
        <div class="spec-row"><span>Marca</span><strong>${escHtml(p.brand)}</strong></div>
        <div class="spec-row"><span>Modelo</span><strong>${escHtml(p.model)}</strong></div>
        ${p.colorway ? `<div class="spec-row"><span>Colorway</span><strong>${escHtml(p.colorway)}</strong></div>` : ''}
        <div class="spec-row"><span>Talla</span><strong>EU ${p.size}</strong></div>
        ${p.color ? `<div class="spec-row"><span>Color</span><strong>${escHtml(p.color)}</strong></div>` : ''}
        <div class="spec-row"><span>Género</span><strong>${p.gender === 'men' ? 'Hombre' : p.gender === 'women' ? 'Mujer' : p.gender === 'kids' ? 'Niños' : 'Unisex'}</strong></div>
        <div class="spec-row"><span>Vistas</span><strong>${p.views}</strong></div>
        <div class="spec-row"><span>Publicado</span><strong>${timeAgo(p.created_at)}</strong></div>
      </div>
      ${p.description ? `<div class="product-description"><h3>Descripción</h3><p>${escHtml(p.description)}</p></div>` : ''}
      ${Array.isArray(p.tags) && p.tags.length ? `<div class="product-tags-section">${p.tags.map(t => `<span class="tag">#${escHtml(t)}</span>`).join('')}</div>` : ''}

      <div class="product-actions-panel">
        ${!isOwn ? `
          <button class="btn btn-primary btn-lg" onclick="addToCart(${JSON.stringify(p).replace(/"/g, '&quot;')})">
            🛒 Añadir al carrito
          </button>
          <button class="btn btn-outline" onclick="openMessageModal('${p.seller_id}','${p.id}')">
            💬 Contactar al vendedor
          </button>
        ` : `
          <div style="background:var(--bg-3);border-radius:var(--radius);padding:16px;text-align:center;color:var(--text-2);font-size:.9rem">Este es tu anuncio</div>
          <button class="btn btn-outline" onclick="deleteProduct('${p.id}')">Eliminar anuncio</button>
        `}
        <button class="btn-icon" onclick="toggleFavDetail('${p.id}')" style="justify-content:center;" id="favBtnDetail">
          ${p.is_favorite ? '♥ Guardado en favoritos' : '♡ Añadir a favoritos'}
        </button>
      </div>

      <div class="seller-card" onclick="showUserProfile('${p.seller_username}')">
        <img src="${p.seller_avatar || '/img/default-avatar.png'}" alt="${escHtml(p.seller_username || '')}" onerror="this.src='/img/default-avatar.png'" />
        <div class="seller-card-info">
          <h4>${escHtml(p.seller_username || '')} ${p.seller_verified ? '✅' : ''} ${p.seller_id_verified ? '🪪' : ''}</h4>
          <span>${p.seller_rating ? `★ ${Number(p.seller_rating).toFixed(1)} (${p.seller_rating_count} valoraciones) · ${p.seller_sales_count} ventas` : 'Sin valoraciones aún'}</span>
        </div>
      </div>

      <div class="shipping-info">
        <svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
        Envío: ${p.shipping_cost > 0 ? p.shipping_cost + '€' : 'Gratis'} · ${escHtml(p.shipping_time || '3-5 días')}
      </div>

      <div class="safe-purchase">
        <h4>🛡️ Compra protegida</h4>
        <ul>
          <li>Pago retenido en custodia hasta confirmar recepción</li>
          <li>Política de devolución si el producto no coincide</li>
          <li>Cifrado SSL/TLS en todo el proceso</li>
          <li>Soporte ante disputas 24/7</li>
        </ul>
      </div>
      <br/>
      <p class="report-link" onclick="reportProduct('${p.id}')">⚑ Reportar este anuncio</p>
    </div>
  </div>`;
}

function switchGalleryImg(thumb, url) {
  document.getElementById('mainImg').src = url;
  document.querySelectorAll('.gallery-thumb').forEach(t => t.classList.remove('active'));
  thumb.classList.add('active');
}

// ──────────────────── FILTERS ────────────────────
let searchTimer;
function debounceSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.filters.q = document.getElementById('searchInput').value;
    state.filters.page = 1;
    loadCatalog();
  }, 350);
}

function applyFilters() {
  // Read ALL filter state from the DOM so the button is always a reliable "apply what you see"
  state.filters.q = document.getElementById('searchInput').value;
  const activeChip = (groupId) => document.querySelector(`#${groupId} .filter-chip.active`)?.dataset.value ?? '';
  state.filters.brand = activeChip('brandChips');
  state.filters.condition = activeChip('conditionChips');
  state.filters.gender = activeChip('genderChips');
  state.filters.min_price = document.getElementById('minPrice').value;
  state.filters.max_price = document.getElementById('maxPrice').value;
  state.filters.size = document.getElementById('sizeFilter').value;
  state.filters.sort = document.getElementById('sortSelect').value;
  state.filters.page = 1;
  loadCatalog();
}

function setBrandFilter(brand) {
  state.filters.brand = brand;
  document.querySelectorAll('#brandChips .filter-chip').forEach(c => {
    c.classList.toggle('active', c.dataset.value === brand);
  });
  loadCatalog();
}

function setConditionFilter(cond) {
  state.filters.condition = cond;
  document.querySelectorAll('#conditionChips .filter-chip').forEach(c => {
    c.classList.toggle('active', c.dataset.value === cond);
  });
  loadCatalog();
}

function setGenderFilter(gender) {
  state.filters.gender = gender;
  document.querySelectorAll('#genderChips .filter-chip').forEach(c => {
    c.classList.toggle('active', c.dataset.value === gender);
  });
  loadCatalog();
}

function clearFilters() {
  state.filters = { q: '', brand: '', condition: '', min_price: '', max_price: '', size: '', gender: '', sort: 'newest', page: 1 };
  document.getElementById('searchInput').value = '';
  document.getElementById('minPrice').value = '';
  document.getElementById('maxPrice').value = '';
  document.getElementById('sizeFilter').value = '';
  document.getElementById('sortSelect').value = 'newest';
  document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
  document.querySelectorAll('.filter-chip:first-child').forEach(c => c.classList.add('active'));
  loadCatalog();
}

function filterByBrand(brand) {
  showPage('catalog');
  setTimeout(() => setBrandFilter(brand), 100);
}

function renderPagination(current, total) {
  const el = document.getElementById('pagination');
  if (total <= 1) { el.innerHTML = ''; return; }
  let html = '';
  if (current > 1) html += `<button class="page-btn" onclick="goToPage(${current - 1})">← Anterior</button>`;
  for (let i = Math.max(1, current - 2); i <= Math.min(total, current + 2); i++) {
    html += `<button class="page-btn ${i === current ? 'active' : ''}" onclick="goToPage(${i})">${i}</button>`;
  }
  if (current < total) html += `<button class="page-btn" onclick="goToPage(${current + 1})">Siguiente →</button>`;
  el.innerHTML = html;
}

function goToPage(page) {
  state.filters.page = page;
  loadCatalog();
  document.querySelector('.catalog-main')?.scrollIntoView({ behavior: 'smooth' });
}

function toggleFiltersSidebar() {
  document.getElementById('filtersSidebar').classList.toggle('show');
}

// ──────────────────── CART ────────────────────
function addToCart(product) {
  if (!requireAuth()) return;
  const exists = state.cart.find(i => i.id === product.id);
  if (exists) { showToast('Ya tienes este artículo en el carrito', 'info'); return; }
  state.cart.push(product);
  saveCart();
  updateCartUI();
  showToast('Añadido al carrito 🛒', 'success');
  // Abrir el panel solo si está cerrado; nunca cerrarlo al añadir
  if (document.getElementById('cartPanel').classList.contains('hidden')) toggleCart();
}

function removeFromCart(productId) {
  state.cart = state.cart.filter(i => i.id !== productId);
  saveCart();
  updateCartUI();
}

function saveCart() {
  localStorage.setItem('sv_cart', JSON.stringify(state.cart));
}

function updateCartUI() {
  const badge = document.getElementById('cartBadge');
  badge.textContent = state.cart.length;
  badge.classList.toggle('hidden', state.cart.length === 0);

  const cartItems = document.getElementById('cartItems');
  const cartEmpty = document.getElementById('cartEmpty');
  const cartFooter = document.getElementById('cartFooter');

  if (!state.cart.length) {
    cartItems.innerHTML = '';
    cartEmpty.style.display = 'flex';
    cartFooter.style.display = 'none';
    return;
  }

  cartEmpty.style.display = 'none';
  cartFooter.style.display = 'flex';

  let total = 0;
  cartItems.innerHTML = state.cart.map(item => {
    const img = Array.isArray(item.images) ? item.images[0] : (JSON.parse(item.images || '[]')[0] || '');
    total += item.price + (item.shipping_cost || 0);
    return `
    <div class="cart-item">
      ${img ? `<img src="${escHtml(img)}" alt="" onerror="this.src='/img/no-image.png'" />` : '<div style="width:72px;height:72px;background:var(--bg-4);border-radius:var(--radius-sm);display:flex;align-items:center;justify-content:center">👟</div>'}
      <div class="cart-item-info">
        <h4>${escHtml(item.title)}</h4>
        <span>EU ${item.size} · ${item.brand}</span>
        <div class="cart-item-price">${item.price}€${item.shipping_cost > 0 ? ` + ${item.shipping_cost}€ envío` : ''}</div>
      </div>
      <button class="cart-item-remove" onclick="removeFromCart('${item.id}')">✕</button>
    </div>`;
  }).join('');

  document.getElementById('cartTotal').textContent = total.toFixed(2) + '€';
}

function toggleCart() {
  const panel = document.getElementById('cartPanel');
  const overlay = document.getElementById('cartOverlay');
  const isHidden = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !isHidden);
  overlay.classList.toggle('hidden', !isHidden);
}

function checkout() {
  if (!state.cart.length) return;
  // Cerrar el panel antes de navegar al checkout
  if (!document.getElementById('cartPanel').classList.contains('hidden')) toggleCart();
  showPage('checkout');
}

// ──────────────────── CHECKOUT ────────────────────
function renderCheckout() {
  if (!state.cart.length) { showPage('catalog'); return; }
  const total = state.cart.reduce((s, i) => s + i.price + (i.shipping_cost || 0), 0);
  const fee = state.cart.reduce((s, i) => s + i.price * 0.1, 0);
  const summary = document.getElementById('checkoutSummary');
  summary.innerHTML = `
  <h3>Resumen del pedido</h3>
  ${state.cart.map(item => {
    const img = Array.isArray(item.images) ? item.images[0] : (JSON.parse(item.images || '[]')[0] || '');
    return `<div class="summary-item">
      ${img ? `<img src="${escHtml(img)}" alt="" onerror="this.src='/img/no-image.png'" />` : ''}
      <div><strong>${escHtml(item.title)}</strong><br/><span style="color:var(--text-2);font-size:.85rem">EU ${item.size}</span></div>
    </div>`;
  }).join('')}
  <div class="summary-rows">
    <div class="summary-row"><span>Subtotal</span><span>${state.cart.reduce((s, i) => s + i.price, 0).toFixed(2)}€</span></div>
    <div class="summary-row"><span>Envío</span><span>${state.cart.reduce((s, i) => s + (i.shipping_cost || 0), 0).toFixed(2)}€</span></div>
    <div class="summary-row summary-total"><span>Total</span><span>${total.toFixed(2)}€</span></div>
  </div>
  <div class="escrow-notice">🛡️ <strong>Pago en custodia:</strong> Tu pago queda retenido de forma segura hasta que confirmes la recepción del producto.</div>`;
}

async function placeOrder() {
  if (!requireAuth()) return;
  if (!state.cart.length) return;

  const shipName = document.getElementById('shipName').value;
  if (!shipName) { showToast('Completa la dirección de envío', 'error'); return; }

  try {
    for (const item of state.cart) {
      await API.post('/orders', { product_id: item.id });
    }
    state.cart = [];
    saveCart();
    updateCartUI();
    showToast('¡Pedido realizado! Recibirás una confirmación por email 🎉', 'success');
    showPage('dashboard');
    setTimeout(() => switchTab('tab-purchases'), 500);
  } catch (err) { showToast(err.message, 'error'); }
}

// ──────────────────── SELL ────────────────────
function updateTitle() {
  const brand = document.querySelector('[name=brand]').value;
  const model = document.querySelector('[name=model]').value;
  const colorway = document.querySelector('[name=colorway]').value;
  const title = [brand, model, colorway ? `"${colorway}"` : ''].filter(Boolean).join(' ');
  document.getElementById('productTitle').value = title;
}

function previewImages() {
  const files = document.getElementById('imageInput').files;
  const grid = document.getElementById('imagePreviewGrid');
  grid.innerHTML = '';
  Array.from(files).slice(0, 8).forEach((file, i) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      grid.innerHTML += `<div class="image-preview-item"><img src="${e.target.result}" alt="" /><button type="button" onclick="this.parentElement.remove()">×</button></div>`;
    };
    reader.readAsDataURL(file);
  });
}

async function submitProduct(e) {
  e.preventDefault();
  if (!requireAuth()) return;
  const form = e.target;
  const files = document.getElementById('imageInput').files;
  if (!files.length) { showToast('Debes subir al menos una foto', 'error'); return; }

  const fd = new FormData(form);
  Array.from(files).slice(0, 8).forEach(f => fd.append('images', f));

  try {
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Publicando...';
    const res = await fetch('/api/products', { method: 'POST', body: fd, credentials: 'include' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al publicar');
    showToast('¡Anuncio publicado correctamente! 🎉', 'success');
    form.reset();
    document.getElementById('imagePreviewGrid').innerHTML = '';
    showPage('dashboard');
  } catch (err) {
    showToast(err.message, 'error');
    const btn = form.querySelector('[type=submit]');
    btn.disabled = false;
    btn.textContent = 'Publicar anuncio →';
  }
}

// ──────────────────── FAVORITES ────────────────────
async function toggleFav(e, productId) {
  e.stopPropagation();
  if (!requireAuth()) return;
  try {
    const res = await API.post(`/products/${productId}/favorite`, {});
    const btn = e.currentTarget;
    btn.classList.toggle('active', res.favorited);
    showToast(res.favorited ? '♥ Guardado en favoritos' : '♡ Eliminado de favoritos', 'info');
  } catch (err) { showToast(err.message, 'error'); }
}

async function toggleFavDetail(productId) {
  if (!requireAuth()) return;
  try {
    const res = await API.post(`/products/${productId}/favorite`, {});
    const btn = document.getElementById('favBtnDetail');
    if (btn) btn.innerHTML = res.favorited ? '♥ Guardado en favoritos' : '♡ Añadir a favoritos';
    showToast(res.favorited ? '♥ Guardado en favoritos' : '♡ Eliminado de favoritos', 'info');
  } catch (err) { showToast(err.message, 'error'); }
}

// ──────────────────── REPORT ────────────────────
async function reportProduct(productId) {
  if (!requireAuth()) return;
  const reasons = ['Producto falso/imitación', 'Descripción incorrecta', 'Precio abusivo', 'Contenido inapropiado', 'Otro'];
  const reason = prompt(`Motivo del reporte:\n${reasons.map((r, i) => `${i + 1}. ${r}`).join('\n')}\n\nIntroduce el número o escribe el motivo:`);
  if (!reason) return;
  const reasonText = reasons[parseInt(reason) - 1] || reason;
  try {
    await API.post(`/products/${productId}/report`, { reason: reasonText });
    showToast('Reporte enviado. Gracias por ayudarnos a mantener la plataforma segura.', 'success');
  } catch (err) { showToast(err.message, 'error'); }
}

async function deleteProduct(productId) {
  if (!confirm('¿Seguro que quieres eliminar este anuncio?')) return;
  try {
    await API.delete(`/products/${productId}`);
    showToast('Anuncio eliminado', 'info');
    showPage('dashboard');
  } catch (err) { showToast(err.message, 'error'); }
}

// ──────────────────── DASHBOARD ────────────────────
async function loadDashboard() {
  try {
    const me = await API.get('/auth/me');
    document.getElementById('settingName').value = me.full_name || '';
    document.getElementById('settingBio').value = me.bio || '';
    document.getElementById('settingLocation').value = me.location || '';
    document.getElementById('totpStatus').textContent = me.totp_enabled ? '2FA activado' : '2FA no activado';
    if (me.totp_enabled) {
      document.getElementById('totpBtn').textContent = 'Desactivar 2FA';
      document.getElementById('totpBtn').onclick = disable2FA;
    }
  } catch {}
  loadMyListings();
}

async function loadMyListings() {
  try {
    const products = await API.get('/users/me/listings');
    renderProductGrid('myListings', products);
  } catch { document.getElementById('myListings').innerHTML = '<p class="empty-state">Error al cargar</p>'; }
}

async function loadMySales() {
  try {
    const orders = await API.get('/users/me/sales');
    renderOrdersList('mySales', orders);
  } catch {}
}

async function loadMyPurchases() {
  try {
    const orders = await API.get('/users/me/purchases');
    renderOrdersList('myPurchases', orders);
  } catch {}
}

async function loadMyFavorites() {
  try {
    const products = await API.get('/users/me/favorites');
    renderProductGrid('myFavorites', products);
  } catch {}
}

function renderOrdersList(containerId, orders) {
  const el = document.getElementById(containerId);
  if (!orders.length) { el.innerHTML = '<p class="empty-state">No hay pedidos todavía</p>'; return; }
  const statusLabel = { pending: 'Pendiente', paid: 'Pagado', shipped: 'En camino', completed: 'Completado', cancelled: 'Cancelado', disputed: 'En disputa', refunded: 'Reembolsado' };
  el.innerHTML = orders.map(o => {
    const img = JSON.parse(o.images || '[]')[0] || '';
    return `<div class="order-card">
      ${img ? `<img src="${escHtml(img)}" alt="" onerror="this.src='/img/no-image.png'" />` : '<div style="width:64px;height:64px;background:var(--bg-3);border-radius:var(--radius-sm);display:flex;align-items:center;justify-content:center">👟</div>'}
      <div class="order-info">
        <h4>${escHtml(o.title || '')}</h4>
        <span>${o.buyer_username ? 'Comprador: ' + escHtml(o.buyer_username) : 'Vendedor: ' + escHtml(o.seller_username || '')}</span>
      </div>
      <div style="text-align:right">
        <div style="font-weight:700;margin-bottom:6px">${o.amount}€</div>
        <span class="order-status status-${o.status}">${statusLabel[o.status] || o.status}</span>
        ${o.status === 'shipped' && o.buyer_id === state.user?.id ? `<br/><button class="btn btn-sm btn-primary" style="margin-top:8px" onclick="confirmDelivery('${o.id}')">Confirmar recepción</button>` : ''}
      </div>
    </div>`;
  }).join('');
}

async function confirmDelivery(orderId) {
  if (!confirm('¿Has recibido el pedido en perfectas condiciones?')) return;
  try {
    await API.post(`/orders/${orderId}/confirm-delivery`, {});
    showToast('¡Entrega confirmada! El pago ha sido liberado al vendedor.', 'success');
    loadMyPurchases();
  } catch (err) { showToast(err.message, 'error'); }
}

function switchTab(tabId) {
  document.querySelectorAll('.tab-content').forEach(t => t.classList.add('hidden'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(tabId).classList.remove('hidden');
  const idx = ['tab-listings', 'tab-sales', 'tab-purchases', 'tab-favorites', 'tab-settings'].indexOf(tabId);
  document.querySelectorAll('.tab-btn')[idx]?.classList.add('active');

  if (tabId === 'tab-sales') loadMySales();
  if (tabId === 'tab-purchases') loadMyPurchases();
  if (tabId === 'tab-favorites') loadMyFavorites();
}

async function updateProfile(e) {
  e.preventDefault();
  try {
    await API.put('/users/me/profile', {
      full_name: document.getElementById('settingName').value,
      bio: document.getElementById('settingBio').value,
      location: document.getElementById('settingLocation').value,
    });
    showToast('Perfil actualizado ✓', 'success');
  } catch (err) { showToast(err.message, 'error'); }
}

async function changePassword(e) {
  e.preventDefault();
  try {
    await API.put('/users/me/password', {
      current_password: document.getElementById('currentPwd').value,
      new_password: document.getElementById('newPwd').value,
    });
    showToast('Contraseña actualizada ✓', 'success');
    e.target.reset();
  } catch (err) { showToast(err.message, 'error'); }
}

// ──────────────────── PROFILE ────────────────────
async function showUserProfile(username) {
  showPage('profile');
  document.getElementById('profileContent').innerHTML = '<div class="loading">Cargando perfil...</div>';
  try {
    const user = await API.get(`/users/${username}`);
    const stars = '★'.repeat(Math.round(user.rating)) + '☆'.repeat(5 - Math.round(user.rating));
    document.getElementById('profileContent').innerHTML = `
    <div class="profile-header">
      <img class="profile-avatar-lg" src="${user.avatar || '/img/default-avatar.png'}" alt="" onerror="this.src='/img/default-avatar.png'" />
      <div class="profile-meta">
        <h2>${escHtml(user.username)} ${user.is_verified ? '✅' : ''} ${user.is_id_verified ? '🪪' : ''}</h2>
        <span>${escHtml(user.location || '')}</span>
        ${user.bio ? `<p style="margin-top:8px;color:var(--text-2);font-size:.9rem">${escHtml(user.bio)}</p>` : ''}
        <div class="profile-badges">
          ${user.is_verified ? '<span class="badge badge-verified">✓ Verificado</span>' : ''}
          ${user.role === 'seller' ? '<span class="badge" style="background:rgba(255,60,0,.12);color:var(--primary);border:1px solid rgba(255,60,0,.3)">Vendedor</span>' : ''}
        </div>
        <div class="profile-stats">
          <div class="profile-stat"><strong>${user.rating ? Number(user.rating).toFixed(1) : '—'}</strong><span>★ Valoración</span></div>
          <div class="profile-stat"><strong>${user.sales_count}</strong><span>Ventas</span></div>
          <div class="profile-stat"><strong>${user.rating_count}</strong><span>Reseñas</span></div>
          <div class="profile-stat"><strong>${timeAgo(user.created_at)}</strong><span>Miembro</span></div>
        </div>
      </div>
    </div>
    <h3 style="margin-bottom:16px">Artículos a la venta (${user.products?.length || 0})</h3>
    <div class="products-grid">${(user.products || []).map(p => productCardHTML(p)).join('') || '<p class="empty-state">Sin artículos a la venta</p>'}</div>
    ${user.reviews?.length ? `<h3 style="margin:32px 0 16px">Valoraciones</h3><div class="orders-list">${user.reviews.map(r => `<div class="order-card"><img src="${r.reviewer_avatar || '/img/default-avatar.png'}" alt="" onerror="this.src='/img/default-avatar.png'" /><div class="order-info"><h4>${escHtml(r.reviewer_username)} · ${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</h4><span>${escHtml(r.comment || '')}</span></div><span style="font-size:.75rem;color:var(--text-3)">${timeAgo(r.created_at)}</span></div>`).join('')}</div>` : ''}`;
  } catch { document.getElementById('profileContent').innerHTML = '<p class="empty-state">Usuario no encontrado</p>'; }
}

// ──────────────────── MESSAGES ────────────────────
async function loadConversations() {
  try {
    const convs = await API.get('/messages/conversations');
    state.conversations = convs;
    const el = document.getElementById('conversationsList');
    if (!convs.length) { el.innerHTML = '<p class="empty-state">Sin mensajes</p>'; return; }
    el.innerHTML = convs.map(c => `
    <div class="conversation-item ${state.activeConvId === c.conversation_id ? 'active' : ''}" onclick="openConversation('${c.conversation_id}','${c.other_user?.username}')">
      <img src="${c.other_user?.avatar || '/img/default-avatar.png'}" alt="" onerror="this.src='/img/default-avatar.png'" />
      <div class="conv-info">
        <h4>${escHtml(c.other_user?.username || '')}</h4>
        <p>${escHtml(c.last_message || '')}</p>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px">
        <span class="conv-time">${timeAgo(c.last_message_at)}</span>
        ${c.unread_count > 0 ? `<span class="unread-dot"></span>` : ''}
      </div>
    </div>`).join('');
  } catch {}
}

async function openConversation(convId, username) {
  state.activeConvId = convId;
  loadConversations();
  const chatArea = document.getElementById('chatArea');
  chatArea.innerHTML = `
  <div class="chat-header"><h3>${escHtml(username || '')}</h3></div>
  <div class="chat-messages" id="chatMessages"></div>
  <div class="chat-input">
    <input type="text" id="chatMsgInput" placeholder="Escribe un mensaje..." onkeydown="if(event.key==='Enter')sendChatMsg('${convId}')" />
    <button class="btn btn-primary" onclick="sendChatMsg('${convId}')">Enviar</button>
  </div>`;

  try {
    const msgs = await API.get(`/messages/${convId}`);
    const chatMessages = document.getElementById('chatMessages');
    chatMessages.innerHTML = msgs.map(m => `<div class="msg-bubble ${m.sender_id === state.user?.id ? 'sent' : 'received'}">${escHtml(m.content)}<div style="font-size:.7rem;opacity:.6;margin-top:4px">${timeAgo(m.created_at)}</div></div>`).join('');
    chatMessages.scrollTop = chatMessages.scrollHeight;
  } catch {}
}

async function sendChatMsg(convId) {
  const input = document.getElementById('chatMsgInput');
  const content = input.value.trim();
  if (!content) return;
  const conv = state.conversations.find(c => c.conversation_id === convId);
  if (!conv) return;
  try {
    await API.post('/messages', { recipient_id: conv.other_user?.id, content, conversation_id: convId });
    input.value = '';
    openConversation(convId, conv.other_user?.username);
  } catch (err) { showToast(err.message, 'error'); }
}

function openMessageModal(recipientId, productId) {
  if (!requireAuth()) return;
  document.getElementById('msgRecipient').value = recipientId;
  document.getElementById('msgProduct').value = productId || '';
  openModal('messageModal');
}

async function sendMessage(e) {
  e.preventDefault();
  const recipientId = document.getElementById('msgRecipient').value;
  const productId = document.getElementById('msgProduct').value;
  const content = document.getElementById('msgContent').value;
  try {
    await API.post('/messages', { recipient_id: recipientId, product_id: productId || undefined, content });
    closeModal('messageModal');
    showToast('Mensaje enviado ✓', 'success');
    document.getElementById('msgContent').value = '';
  } catch (err) { showToast(err.message, 'error'); }
}

// ──────────────────── NOTIFICATIONS ────────────────────
async function loadNotifications() {
  try {
    const notifs = await API.get('/notifications');
    const unread = notifs.filter(n => !n.is_read).length;
    const badge = document.getElementById('notifBadge');
    badge.textContent = unread;
    badge.classList.toggle('hidden', unread === 0);

    const list = document.getElementById('notifList');
    if (!notifs.length) { list.innerHTML = '<p class="empty-state">No hay notificaciones</p>'; return; }
    list.innerHTML = notifs.map(n => `
    <div class="notif-item ${n.is_read ? '' : 'unread'}" ${n.link ? `onclick="showPage('dashboard')"` : ''} style="${n.link ? 'cursor:pointer' : ''}">
      <strong>${escHtml(n.title)}</strong>
      <span>${escHtml(n.message || '')} · ${timeAgo(n.created_at)}</span>
    </div>`).join('');
  } catch {}
}

async function markNotifsRead() {
  try {
    await API.post('/notifications/read', {});
    document.getElementById('notifBadge').classList.add('hidden');
    loadNotifications();
  } catch {}
}

function toggleNotifications() {
  const panel = document.getElementById('notifPanel');
  panel.classList.toggle('hidden');
}

// ──────────────────── ADMIN ────────────────────
async function loadAdmin() {
  try {
    const stats = await API.get('/admin/stats');
    document.getElementById('adminStats').innerHTML = [
      ['Usuarios', stats.users], ['Productos', stats.products], ['Pedidos', stats.orders],
      ['Ingresos', stats.revenue?.toFixed(2) + '€'], ['Reportes', stats.pending_reports], ['Hoy', stats.recent_orders]
    ].map(([label, val]) => `<div class="admin-stat-card"><strong>${val}</strong><span>${label}</span></div>`).join('');
  } catch {}
  loadAdminUsers();
}

async function loadAdminUsers() {
  try {
    const { users } = await API.get('/admin/users');
    document.getElementById('adminUsersTable').innerHTML = `
    <table class="admin-table">
      <thead><tr><th>Usuario</th><th>Email</th><th>Rol</th><th>Ventas</th><th>Valoración</th><th>Estado</th><th>Acciones</th></tr></thead>
      <tbody>${users.map(u => `<tr>
        <td>${escHtml(u.username)}</td>
        <td>${escHtml(u.email)}</td>
        <td><span class="order-status status-paid">${u.role}</span></td>
        <td>${u.sales_count}</td>
        <td>★ ${Number(u.rating || 0).toFixed(1)}</td>
        <td><span class="order-status ${u.is_active ? 'status-completed' : 'status-cancelled'}">${u.is_active ? 'Activo' : 'Baneado'}</span></td>
        <td class="admin-actions">
          <button class="btn btn-sm btn-outline" onclick="adminVerify('${u.id}')">Verificar</button>
          ${u.is_active ? `<button class="btn btn-sm" style="background:rgba(239,68,68,.1);color:var(--error);border:1px solid rgba(239,68,68,.3)" onclick="adminBan('${u.id}')">Banear</button>` : ''}
        </td>
      </tr>`).join('')}</tbody>
    </table>`;
  } catch {}
}

async function loadAdminProducts() {
  try {
    const { products } = await API.get('/admin/products');
    document.getElementById('adminProductsTable').innerHTML = `
    <table class="admin-table">
      <thead><tr><th>Título</th><th>Vendedor</th><th>Precio</th><th>Verificado</th><th>Estado</th><th>Acciones</th></tr></thead>
      <tbody>${products.map(p => `<tr>
        <td onclick="showProductDetail('${p.id}')" style="cursor:pointer;color:var(--primary)">${escHtml(p.title)}</td>
        <td>${escHtml(p.seller_username || '')}</td>
        <td>${p.price}€</td>
        <td>${p.is_verified ? '✅' : '—'}</td>
        <td><span class="order-status ${p.is_active ? 'status-completed' : 'status-cancelled'}">${p.is_active ? (p.is_sold ? 'Vendido' : 'Activo') : 'Eliminado'}</span></td>
        <td class="admin-actions">
          ${!p.is_verified ? `<button class="btn btn-sm btn-outline" onclick="adminVerifyProduct('${p.id}')">Verificar</button>` : ''}
          <button class="btn btn-sm" style="background:rgba(239,68,68,.1);color:var(--error);border:1px solid rgba(239,68,68,.3)" onclick="adminRemoveProduct('${p.id}')">Eliminar</button>
        </td>
      </tr>`).join('')}</tbody>
    </table>`;
  } catch {}
}

async function loadAdminReports() {
  try {
    const reports = await API.get('/admin/reports');
    document.getElementById('adminReportsTable').innerHTML = reports.length
      ? `<table class="admin-table">
          <thead><tr><th>Reportado por</th><th>Producto</th><th>Motivo</th><th>Acciones</th></tr></thead>
          <tbody>${reports.map(r => `<tr>
            <td>${escHtml(r.reporter_username)}</td>
            <td>${escHtml(r.product_title || '—')}</td>
            <td>${escHtml(r.reason)}</td>
            <td class="admin-actions">
              <button class="btn btn-sm btn-outline" onclick="resolveReport('${r.id}','resolved')">Resolver</button>
              <button class="btn btn-sm btn-outline" onclick="resolveReport('${r.id}','dismissed')">Descartar</button>
            </td>
          </tr>`).join('')}</tbody>
        </table>`
      : '<p class="empty-state">Sin reportes pendientes 🎉</p>';
  } catch {}
}

async function adminVerify(userId) {
  try { await API.put(`/admin/users/${userId}/verify`, {}); showToast('Usuario verificado ✓', 'success'); loadAdminUsers(); }
  catch (err) { showToast(err.message, 'error'); }
}

async function adminBan(userId) {
  if (!confirm('¿Banear a este usuario?')) return;
  try { await API.put(`/admin/users/${userId}/ban`, {}); showToast('Usuario baneado', 'info'); loadAdminUsers(); }
  catch (err) { showToast(err.message, 'error'); }
}

async function adminVerifyProduct(productId) {
  try { await API.put(`/admin/products/${productId}/verify`, {}); showToast('Producto verificado ✓', 'success'); loadAdminProducts(); }
  catch (err) { showToast(err.message, 'error'); }
}

async function adminRemoveProduct(productId) {
  if (!confirm('¿Eliminar este producto?')) return;
  try { await API.put(`/admin/products/${productId}/remove`, {}); showToast('Producto eliminado', 'info'); loadAdminProducts(); }
  catch (err) { showToast(err.message, 'error'); }
}

async function resolveReport(reportId, status) {
  try { await API.put(`/admin/reports/${reportId}`, { status }); showToast('Reporte actualizado', 'info'); loadAdminReports(); }
  catch (err) { showToast(err.message, 'error'); }
}

function switchAdminTab(tabId) {
  document.querySelectorAll('#page-admin .tab-content').forEach(t => t.classList.add('hidden'));
  document.querySelectorAll('#page-admin .tab-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(tabId).classList.remove('hidden');
  const idx = ['admin-users', 'admin-products', 'admin-reports', 'admin-orders'].indexOf(tabId);
  document.querySelectorAll('#page-admin .tab-btn')[idx]?.classList.add('active');
  if (tabId === 'admin-products') loadAdminProducts();
  if (tabId === 'admin-reports') loadAdminReports();
}

// ──────────────────── UI HELPERS ────────────────────
function openModal(id) { document.getElementById(id).classList.remove('hidden'); document.body.style.overflow = 'hidden'; }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); document.body.style.overflow = ''; }

document.querySelectorAll('.modal-overlay').forEach(m => {
  m.addEventListener('click', e => { if (e.target === m) closeModal(m.id); });
});

document.addEventListener('keydown', e => { if (e.key === 'Escape') { document.querySelectorAll('.modal-overlay:not(.hidden)').forEach(m => closeModal(m.id)); closeDropdowns(); } });

function toggleUserMenu() { document.getElementById('userDropdown').classList.toggle('hidden'); }
function closeDropdowns() {
  document.getElementById('userDropdown').classList.add('hidden');
  document.getElementById('notifPanel').classList.add('hidden');
}
document.addEventListener('click', e => { if (!e.target.closest('.nav-user') && !e.target.closest('.notif-panel')) closeDropdowns(); });

function toggleMobileMenu() {
  document.getElementById('navLinks').classList.toggle('mobile-open');
}

function togglePwd(inputId) {
  const input = document.getElementById(inputId);
  input.type = input.type === 'password' ? 'text' : 'password';
}

document.getElementById('regPwd')?.addEventListener('input', function() {
  const v = this.value;
  const bar = document.getElementById('pwdStrength');
  if (!bar) return;
  let score = 0;
  if (v.length >= 8) score++;
  if (/[A-Z]/.test(v)) score++;
  if (/[0-9]/.test(v)) score++;
  if (/[!@#$%^&*]/.test(v)) score++;
  const colors = ['#ef4444', '#f59e0b', '#22c55e', '#22c55e'];
  bar.style.width = `${score * 25}%`;
  bar.style.background = colors[score - 1] || 'var(--border-2)';
});

function setupNavbarScroll() {
  window.addEventListener('scroll', () => {
    document.getElementById('navbar').style.boxShadow = window.scrollY > 10 ? '0 2px 20px rgba(0,0,0,.3)' : '';
  });
}

function showToast(msg, type = 'info') {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className = `toast ${type}`;
  toast.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toast.classList.add('hidden'), 4000);
}

function timeAgo(ts) {
  if (!ts) return '';
  const d = typeof ts === 'number' && ts < 1e10 ? ts * 1000 : ts;
  const diff = (Date.now() - new Date(d)) / 1000;
  if (diff < 60) return 'Ahora';
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  if (diff < 2592000) return `${Math.floor(diff / 86400)}d`;
  return new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

function escHtml(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
