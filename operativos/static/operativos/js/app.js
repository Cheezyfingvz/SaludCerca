/**
 * SaludCerca Frontend App
 * Cliente SPA ligero conectado a SaludCerca API (JWT + Django Guardian + Google Maps).
 */

(() => {
  'use strict';

  const AUTH_STORAGE_KEY = 'saludcerca_auth_v1';

  /* Coordenadas referenciales de comunas chilenas para respaldo visual en Leaflet sin API Key */
  const COMUNA_COORDS = {
    cerrillos: [-33.4975, -70.7136],
    maipu: [-33.5106, -70.7573],
    santiago: [-33.4489, -70.6693],
    providencia: [-33.4314, -70.6093],
    'puente alto': [-33.6117, -70.5758],
    'las condes': [-33.4167, -70.5833],
    nunoa: [-33.4569, -70.6036],
    'la florida': [-33.5228, -70.5985],
    'estacion central': [-33.4619, -70.7031],
    'san bernardo': [-33.5922, -70.6996],
    pudahuel: [-33.4417, -70.7503],
    recoleta: [-33.4063, -70.6403],
    independencia: [-33.4158, -70.6656],
    valparaiso: [-33.0472, -71.6127],
    'vina del mar': [-33.0153, -71.5500],
    concepcion: [-36.8201, -73.0444],
  };

  const state = {
    auth: loadAuth(),
    operativos: [],
    count: 0,
    page: 1,
    nextUrl: null,
    prevUrl: null,
    filters: {
      comuna: '',
      tipo: '',
    },
    viewMode: 'cards',      // 'cards' | 'map'
    mapEngine: 'gmaps',     // 'gmaps' | 'leaflet'
    selectedMapId: null,
    leafletMap: null,
    leafletLayer: null,
    leafletMarkers: new Map(),
    editingOperativo: null,
    deletingOperativo: null,
    searchDebounce: null,
  };

  /* -------------------- Utilidades -------------------- */

  function loadAuth() {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.access ? parsed : null;
    } catch {
      return null;
    }
  }

  function saveAuth(authData) {
    state.auth = authData;
    if (authData) {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(authData));
    } else {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function formatChileDate(isoString) {
    if (!isoString) return 'Sin fecha';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return new Intl.DateTimeFormat('es-CL', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  function toDatetimeLocalValue(isoString) {
    if (!isoString) return '';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fromDatetimeLocalValue(localValue) {
    if (!localValue) return '';
    const d = new Date(localValue);
    if (Number.isNaN(d.getTime())) return localValue;
    const offsetMin = -d.getTimezoneOffset();
    const sign = offsetMin >= 0 ? '+' : '-';
    const abs = Math.abs(offsetMin);
    const pad = (n) => String(n).padStart(2, '0');
    const offsetStr = `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
    return `${localValue}:00${offsetStr}`;
  }

  function formatDistance(meters) {
    const m = Number(meters);
    if (!Number.isFinite(m)) return '';
    if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
    return `${Math.round(m)} m`;
  }

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function hasExactCoords(op) {
    return (
      op &&
      op.latitud !== null &&
      op.latitud !== undefined &&
      op.longitud !== null &&
      op.longitud !== undefined &&
      Number.isFinite(Number(op.latitud)) &&
      Number.isFinite(Number(op.longitud))
    );
  }

  function getVisualCoords(op) {
    if (hasExactCoords(op)) {
      return { lat: Number(op.latitud), lng: Number(op.longitud), exact: true };
    }
    const key = normalizeText(op?.comuna);
    const fallback = COMUNA_COORDS[key] || [-33.4489, -70.6693];
    // Desplazamiento mínimo determinístico por ID para no superponer pines en la misma comuna
    const jitter = ((Number(op?.id || 1) % 7) - 3) * 0.0022;
    return { lat: fallback[0] + jitter, lng: fallback[1] + jitter, exact: false };
  }

  function getGoogleMapsQuery(op) {
    if (hasExactCoords(op)) {
      return `${op.latitud},${op.longitud}`;
    }
    const addr = op.direccion_formateada || `${op.direccion}, ${op.comuna}, Chile`;
    return addr;
  }

  function getGoogleMapsEmbedUrl(op) {
    const q = encodeURIComponent(getGoogleMapsQuery(op));
    return `https://maps.google.com/maps?q=${q}&t=&z=16&ie=UTF8&iwloc=&output=embed`;
  }

  function getGoogleMapsExternalUrl(op) {
    const q = encodeURIComponent(getGoogleMapsQuery(op));
    return `https://www.google.com/maps/search/?api=1&query=${q}`;
  }

  function extractDrfErrors(payload) {
    if (!payload) return 'Ocurrió un error inesperado.';
    if (typeof payload === 'string') return payload;
    if (payload.detail) return payload.detail;

    const lines = [];
    for (const [field, messages] of Object.entries(payload)) {
      const label = field === 'non_field_errors' ? '' : `${field}: `;
      if (Array.isArray(messages)) {
        lines.push(`${label}${messages.join(' ')}`);
      } else if (typeof messages === 'string') {
        lines.push(`${label}${messages}`);
      }
    }
    return lines.length ? lines.join(' · ') : 'No fue posible procesar la solicitud.';
  }

  function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const styles = {
      success: {
        wrap: 'bg-slate-900 text-white border-slate-800',
        icon: 'check-circle-2',
        iconColor: 'text-emerald-400',
      },
      error: {
        wrap: 'bg-rose-600 text-white border-rose-500',
        icon: 'alert-circle',
        iconColor: 'text-rose-100',
      },
      info: {
        wrap: 'bg-brand-800 text-white border-brand-700',
        icon: 'info',
        iconColor: 'text-brand-200',
      },
    };
    const cfg = styles[type] || styles.info;

    const el = document.createElement('div');
    el.className = `pointer-events-auto toast-enter flex items-start gap-3 px-4 py-3 rounded-2xl border shadow-xl text-xs sm:text-sm font-medium ${cfg.wrap}`;
    el.innerHTML = `
      <i data-lucide="${cfg.icon}" class="w-4 h-4 shrink-0 mt-0.5 ${cfg.iconColor}"></i>
      <span class="flex-1 leading-snug">${escapeHtml(message)}</span>
    `;
    container.appendChild(el);
    refreshIcons();

    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3800);
  }

  /* -------------------- Cliente HTTP con Auto-Refresh JWT -------------------- */

  async function tryRefreshToken() {
    if (!state.auth || !state.auth.refresh) return false;
    try {
      const resp = await fetch('/api/auth/refresh/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: state.auth.refresh }),
      });
      if (!resp.ok) return false;
      const data = await resp.json();
      if (!data.access) return false;
      saveAuth({ ...state.auth, access: data.access });
      return true;
    } catch {
      return false;
    }
  }

  async function apiFetch(url, options = {}, allowRetry = true) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (state.auth && state.auth.access && !options.skipAuth) {
      headers.set('Authorization', `Bearer ${state.auth.access}`);
    }

    const response = await fetch(url, { ...options, headers });

    if (response.status === 401 && allowRetry && !options.skipAuth && state.auth?.refresh) {
      const refreshed = await tryRefreshToken();
      if (refreshed) {
        return apiFetch(url, options, false);
      }
      saveAuth(null);
      renderSessionState();
      showToast('Tu sesión expiró. Vuelve a iniciar sesión.', 'info');
    }

    return response;
  }

  /* -------------------- Health Check -------------------- */

  async function checkApiHealth() {
    const dot = document.getElementById('api-health-dot');
    const text = document.getElementById('api-health-text');
    if (!dot || !text) return;

    try {
      const resp = await fetch('/api/health/');
      const data = await resp.json();
      if (resp.ok && data.status === 'ok') {
        dot.className = 'w-2 h-2 rounded-full bg-emerald-500';
        text.textContent = 'API en línea';
        return;
      }
    } catch {
      // Silencioso; se refleja en el indicador
    }
    dot.className = 'w-2 h-2 rounded-full bg-rose-500';
    text.textContent = 'API sin conexión';
  }

  /* -------------------- Estado de Sesión y Navegación -------------------- */

  function renderSessionState() {
    const isAuth = Boolean(state.auth && state.auth.access);

    document.getElementById('nav-guest').classList.toggle('hidden', isAuth);
    document.getElementById('nav-auth').classList.toggle('hidden', !isAuth);
    document.getElementById('view-guest').classList.toggle('hidden', isAuth);
    document.getElementById('view-dashboard').classList.toggle('hidden', !isAuth);

    if (isAuth) {
      const username = state.auth.username || 'usuario';
      document.getElementById('nav-username').textContent = username;
      document.getElementById('nav-user-avatar').textContent = username.slice(0, 2).toUpperCase();
      document.getElementById('hero-username').textContent = `@${username}`;
      loadOperativos();
    }
    refreshIcons();
  }

  function switchAuthTab(mode) {
    const isLogin = mode === 'login';
    const tabLogin = document.getElementById('tab-login');
    const tabRegister = document.getElementById('tab-register');
    const formLogin = document.getElementById('form-login');
    const formRegister = document.getElementById('form-register');
    const errBox = document.getElementById('auth-error');

    errBox.classList.add('hidden');
    errBox.textContent = '';

    tabLogin.setAttribute('aria-selected', String(isLogin));
    tabRegister.setAttribute('aria-selected', String(!isLogin));

    if (isLogin) {
      tabLogin.className = 'auth-tab py-2.5 px-4 rounded-xl text-sm font-semibold transition bg-white text-slate-900 shadow-sm';
      tabRegister.className = 'auth-tab py-2.5 px-4 rounded-xl text-sm font-semibold transition text-slate-500 hover:text-slate-800';
    } else {
      tabRegister.className = 'auth-tab py-2.5 px-4 rounded-xl text-sm font-semibold transition bg-white text-slate-900 shadow-sm';
      tabLogin.className = 'auth-tab py-2.5 px-4 rounded-xl text-sm font-semibold transition text-slate-500 hover:text-slate-800';
    }

    formLogin.classList.toggle('hidden', !isLogin);
    formRegister.classList.toggle('hidden', isLogin);
  }

  function showAuthError(msg) {
    const errBox = document.getElementById('auth-error');
    errBox.textContent = msg;
    errBox.classList.remove('hidden');
  }

  async function loginWithCredentials(username, password) {
    const resp = await apiFetch(
      '/api/auth/login/',
      {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ username, password }),
      },
      false
    );
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(extractDrfErrors(data));
    }
    saveAuth({
      access: data.access,
      refresh: data.refresh,
      username,
    });
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();
    const btn = document.getElementById('btn-submit-login');
    const form = event.currentTarget;
    const username = form.username.value.trim();
    const password = form.password.value;

    document.getElementById('auth-error').classList.add('hidden');
    btn.disabled = true;
    btn.classList.add('opacity-70');

    try {
      await loginWithCredentials(username, password);
      form.reset();
      showToast(`Bienvenido de vuelta, @${username}.`, 'success');
      renderSessionState();
    } catch (err) {
      showAuthError(err.message || 'Credenciales inválidas.');
    } finally {
      btn.disabled = false;
      btn.classList.remove('opacity-70');
    }
  }

  async function handleRegisterSubmit(event) {
    event.preventDefault();
    const btn = document.getElementById('btn-submit-register');
    const form = event.currentTarget;
    const payload = {
      username: form.username.value.trim(),
      email: form.email.value.trim(),
      password: form.password.value,
      password2: form.password2.value,
    };

    document.getElementById('auth-error').classList.add('hidden');
    btn.disabled = true;
    btn.classList.add('opacity-70');

    try {
      const resp = await apiFetch(
        '/api/auth/register/',
        {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify(payload),
        },
        false
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(extractDrfErrors(data));
      }

      await loginWithCredentials(payload.username, payload.password);
      form.reset();
      showToast(`Cuenta creada correctamente. ¡Hola @${payload.username}!`, 'success');
      renderSessionState();
    } catch (err) {
      showAuthError(err.message || 'No fue posible registrar la cuenta.');
    } finally {
      btn.disabled = false;
      btn.classList.remove('opacity-70');
    }
  }

  /* -------------------- Carga y Render de Operativos -------------------- */

  function buildOperativosUrl() {
    const params = new URLSearchParams();
    if (state.filters.comuna) params.set('comuna', state.filters.comuna);
    if (state.filters.tipo) params.set('tipo', state.filters.tipo);
    if (state.page > 1) params.set('page', String(state.page));
    const qs = params.toString();
    return qs ? `/api/operativos/?${qs}` : '/api/operativos/';
  }

  async function loadOperativos() {
    if (!state.auth) return;

    const grid = document.getElementById('operativos-grid');
    const loading = document.getElementById('grid-loading');
    const empty = document.getElementById('grid-empty');
    const pagination = document.getElementById('pagination-bar');

    grid.innerHTML = '';
    empty.classList.add('hidden');
    pagination.classList.add('hidden');
    loading.classList.remove('hidden');

    try {
      const resp = await apiFetch(buildOperativosUrl());
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(extractDrfErrors(errData));
      }

      const data = await resp.json();
      state.operativos = Array.isArray(data.results) ? data.results : [];
      state.count = Number(data.count || 0);
      state.nextUrl = data.next || null;
      state.prevUrl = data.previous || null;

      updateStats();
      if (state.operativos.length && !state.operativos.some((op) => op.id === state.selectedMapId)) {
        state.selectedMapId = state.operativos[0].id;
      }
      renderOperativosGrid();
      renderMapView();
      syncViewModeUi();
      renderPagination();
    } catch (err) {
      showToast(err.message || 'No se pudieron cargar los operativos.', 'error');
    } finally {
      loading.classList.add('hidden');
    }
  }

  function updateStats() {
    const preventivos = state.operativos.filter((op) => op.tipo === 'Operativo Preventivo').length;
    const bancos = state.operativos.filter((op) => op.tipo === 'Banco de Insumos').length;

    document.getElementById('stat-total').textContent = String(state.count);
    document.getElementById('stat-preventivos').textContent = String(preventivos);
    document.getElementById('stat-bancos').textContent = String(bancos);
  }

  function renderCentrosMiniList(op) {
    const info = op.centros_apoyo_cercanos || {};
    const centros = Array.isArray(info.centros) ? info.centros : [];
    const mensaje = info.mensaje || 'Sin información de centros cercanos.';

    const mapsLink = `<a href="${getGoogleMapsExternalUrl(op)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-700 hover:text-brand-900">
         <span>Google Maps</span>
         <i data-lucide="external-link" class="w-3 h-3"></i>
       </a>`;

    const mapActionButton = `
      <button type="button" data-action="map" data-id="${op.id}" class="mt-2.5 w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-brand-700 bg-white hover:bg-brand-50 border border-brand-200/80 shadow-sm transition">
        <i data-lucide="map-pinned" class="w-3.5 h-3.5 text-brand-600"></i>
        <span>Ver ubicación en el mapa</span>
      </button>
    `;

    if (centros.length === 0) {
      return `
        <div class="rounded-xl bg-slate-50 border border-slate-200/70 p-3 space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <i data-lucide="hospital" class="w-3.5 h-3.5 text-slate-400"></i>
              Red de respaldo (2 km)
            </span>
            ${mapsLink}
          </div>
          <p class="text-[11px] text-slate-500 leading-relaxed">${escapeHtml(mensaje)}</p>
          ${mapActionButton}
        </div>
      `;
    }

    const itemsHtml = centros
      .slice(0, 3)
      .map(
        (c) => `
        <li class="flex items-center justify-between gap-2 text-[11px]">
          <span class="truncate text-slate-700 font-medium">${escapeHtml(c.nombre)}</span>
          <span class="shrink-0 px-1.5 py-0.5 rounded-md bg-white border border-brand-200/80 text-brand-700 font-semibold">${escapeHtml(formatDistance(c.distancia_m))}</span>
        </li>
      `
      )
      .join('');

    return `
      <div class="rounded-xl bg-brand-50/55 border border-brand-200/60 p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand-800">
            <i data-lucide="hospital" class="w-3.5 h-3.5 text-brand-600"></i>
            ${centros.length} centros de apoyo cercanos
          </span>
          ${mapsLink}
        </div>
        <ul class="space-y-1.5">${itemsHtml}</ul>
        ${mapActionButton}
      </div>
    `;
  }

  function renderOperativosGrid() {
    const grid = document.getElementById('operativos-grid');
    const empty = document.getElementById('grid-empty');

    if (state.operativos.length === 0) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      refreshIcons();
      return;
    }

    empty.classList.add('hidden');
    const currentUser = state.auth?.username || '';

    grid.innerHTML = state.operativos
      .map((op) => {
        const isPreventivo = op.tipo === 'Operativo Preventivo';
        const isOwner = op.organizador === currentUser;
        const accentTop = isPreventivo
          ? 'from-brand-600 to-emerald-500'
          : 'from-amber-500 to-orange-400';
        const badgeStyle = isPreventivo
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
          : 'bg-amber-50 text-amber-800 border-amber-200/80';
        const badgeIcon = isPreventivo ? 'stethoscope' : 'package-heart';
        const ownerPill = isOwner
          ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-brand-50 text-brand-700 border border-brand-200/80">
               <i data-lucide="shield-check" class="w-3 h-3"></i>
               Tuyo
             </span>`
          : `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500" title="Permisos Guardian: solo el creador puede modificar o eliminar">
               <i data-lucide="lock" class="w-3 h-3"></i>
               Solo lectura
             </span>`;

        const direccionMostrar = op.direccion_formateada || `${op.direccion}, ${op.comuna}`;
        const unidad = isPreventivo ? 'cupos' : 'unidades';

        return `
          <article class="operativo-card bg-white rounded-2xl border border-slate-200/90 shadow-soft flex flex-col overflow-hidden">
            <div class="h-1.5 w-full bg-gradient-to-r ${accentTop}"></div>

            <div class="p-5 flex-1 flex flex-col gap-4">
              <!-- Badges -->
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badgeStyle}">
                  <i data-lucide="${badgeIcon}" class="w-3.5 h-3.5"></i>
                  ${escapeHtml(op.tipo)}
                </span>
                ${ownerPill}
              </div>

              <!-- Título y descripción -->
              <div class="space-y-1.5">
                <h3 class="font-display font-bold text-base text-slate-900 leading-snug">${escapeHtml(op.titulo)}</h3>
                <p class="text-xs text-slate-600 leading-relaxed line-clamp-3">${escapeHtml(op.descripcion_insumo_o_especialidad)}</p>
              </div>

              <!-- Metadatos -->
              <div class="space-y-2 text-xs text-slate-600">
                <div class="flex items-start gap-2">
                  <i data-lucide="map-pin" class="w-3.5 h-3.5 text-brand-600 shrink-0 mt-0.5"></i>
                  <span class="leading-snug"><strong class="text-slate-800">${escapeHtml(op.comuna)}</strong> · ${escapeHtml(direccionMostrar)}</span>
                </div>
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span class="inline-flex items-center gap-1.5">
                    <i data-lucide="calendar" class="w-3.5 h-3.5 text-slate-400"></i>
                    ${escapeHtml(formatChileDate(op.fecha_horario))}
                  </span>
                  <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                    <i data-lucide="users" class="w-3 h-3 text-slate-500"></i>
                    ${escapeHtml(op.cupos_o_stock)} ${unidad}
                  </span>
                </div>
              </div>

              <!-- Red de apoyo cercana -->
              <div class="mt-auto pt-1">
                ${renderCentrosMiniList(op)}
              </div>
            </div>

            <!-- Footer de acciones -->
            <div class="px-5 py-3 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2">
              <span class="text-[11px] text-slate-500 truncate">Por <strong class="text-slate-700">@${escapeHtml(op.organizador)}</strong></span>

              <div class="flex items-center gap-1.5">
                <button type="button" data-action="detail" data-id="${op.id}" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-brand-700 hover:bg-brand-50 transition">
                  Ver detalle
                </button>
                ${
                  isOwner
                    ? `
                  <button type="button" data-action="edit" data-id="${op.id}" class="p-1.5 rounded-lg text-slate-500 hover:text-brand-700 hover:bg-brand-50 transition" title="Editar operativo" aria-label="Editar">
                    <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                  </button>
                  <button type="button" data-action="delete" data-id="${op.id}" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition" title="Eliminar operativo" aria-label="Eliminar">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                  </button>
                `
                    : ''
                }
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    refreshIcons();
  }

  function renderPagination() {
    const bar = document.getElementById('pagination-bar');
    if (state.count === 0) {
      bar.classList.add('hidden');
      return;
    }

    bar.classList.remove('hidden');
    const totalPages = Math.max(1, Math.ceil(state.count / 10));
    document.getElementById('pagination-info').textContent =
      `Mostrando ${state.operativos.length} de ${state.count} operativos`;
    document.getElementById('pagination-current').textContent =
      `Página ${state.page} de ${totalPages}`;
    document.getElementById('btn-prev-page').disabled = !state.prevUrl;
    document.getElementById('btn-next-page').disabled = !state.nextUrl;
  }

  /* -------------------- Vista Mapa (Google Maps + Leaflet Multi-Pin) -------------------- */

  function syncViewModeUi() {
    const grid = document.getElementById('operativos-grid');
    const mapView = document.getElementById('operativos-map-view');
    const hasItems = state.operativos.length > 0;

    document.querySelectorAll('.view-mode-btn').forEach((btn) => {
      const mode = btn.getAttribute('data-view-mode');
      const active = mode === state.viewMode;
      btn.className = active
        ? 'view-mode-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition bg-white text-slate-900 shadow-sm'
        : 'view-mode-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition text-slate-600 hover:text-slate-900';
    });

    if (!hasItems) {
      grid.classList.add('hidden');
      mapView.classList.add('hidden');
      return;
    }

    const showMap = state.viewMode === 'map';
    grid.classList.toggle('hidden', showMap);
    mapView.classList.toggle('hidden', !showMap);

    if (showMap) {
      syncMapEngineUi();
      if (state.mapEngine === 'leaflet' && state.leafletMap) {
        setTimeout(() => state.leafletMap.invalidateSize(), 120);
      }
    }
  }

  function syncMapEngineUi() {
    const gmapsBox = document.getElementById('map-gmaps-container');
    const leafletBox = document.getElementById('map-leaflet-container');
    const isGmaps = state.mapEngine === 'gmaps';

    document.querySelectorAll('.map-engine-btn').forEach((btn) => {
      const engine = btn.getAttribute('data-map-engine');
      const active = engine === state.mapEngine;
      btn.className = active
        ? 'map-engine-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition bg-white text-slate-900 shadow-sm'
        : 'map-engine-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition text-slate-600 hover:text-slate-900';
    });

    gmapsBox.classList.toggle('hidden', !isGmaps);
    leafletBox.classList.toggle('hidden', isGmaps);

    if (!isGmaps) {
      renderLeafletMarkers();
      setTimeout(() => {
        if (state.leafletMap) {
          state.leafletMap.invalidateSize();
          focusLeafletMarker(state.selectedMapId);
        }
      }, 120);
    }
  }

  function setViewMode(mode, focusOperativoId = null, preferredEngine = null) {
    state.viewMode = mode;
    if (preferredEngine) {
      state.mapEngine = preferredEngine;
    }
    if (focusOperativoId !== null) {
      state.selectedMapId = focusOperativoId;
    } else if (!state.selectedMapId && state.operativos.length) {
      state.selectedMapId = state.operativos[0].id;
    }

    renderMapView();
    syncViewModeUi();

    if (mode === 'map') {
      document.getElementById('operativos-map-view').scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }

  function renderMapView() {
    const sidebar = document.getElementById('map-sidebar-list');
    const selectedBar = document.getElementById('map-selected-bar');
    const iframe = document.getElementById('map-gmaps-iframe');

    if (!state.operativos.length) {
      sidebar.innerHTML = '';
      selectedBar.innerHTML = '';
      return;
    }

    const selected =
      state.operativos.find((item) => item.id === state.selectedMapId) || state.operativos[0];
    state.selectedMapId = selected.id;

    sidebar.innerHTML = state.operativos
      .map((op) => {
        const isSelected = op.id === selected.id;
        const isPreventivo = op.tipo === 'Operativo Preventivo';
        const dotColor = isPreventivo ? 'bg-emerald-500' : 'bg-amber-500';
        const activeClasses = isSelected
          ? 'bg-white border-brand-500 ring-2 ring-brand-500/15 shadow-sm'
          : 'bg-white/70 border-slate-200/80 hover:bg-white hover:border-brand-300';

        return `
          <button type="button" data-map-select="${op.id}" class="w-full text-left p-3 rounded-2xl border transition ${activeClasses}">
            <div class="flex items-start gap-2.5">
              <span class="w-2.5 h-2.5 rounded-full ${dotColor} shrink-0 mt-1.5"></span>
              <div class="min-w-0 flex-1 space-y-1">
                <p class="font-display font-bold text-xs text-slate-900 truncate">${escapeHtml(op.titulo)}</p>
                <p class="text-[11px] text-slate-500 truncate">${escapeHtml(op.comuna)} · ${escapeHtml(op.direccion)}</p>
                <div class="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                  <span>${escapeHtml(op.tipo)}</span>
                  <span>${hasExactCoords(op) ? 'GPS exacto' : 'Dirección'}</span>
                </div>
              </div>
            </div>
          </button>
        `;
      })
      .join('');

    const direccionTexto = selected.direccion_formateada || `${selected.direccion}, ${selected.comuna}`;
    selectedBar.innerHTML = `
      <div class="min-w-0">
        <p class="font-display font-bold text-sm text-slate-900 truncate">${escapeHtml(selected.titulo)}</p>
        <p class="text-xs text-slate-500 truncate">${escapeHtml(direccionTexto)}</p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <button type="button" id="btn-map-open-detail" class="px-3 py-1.5 rounded-xl text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 transition">
          Ver detalle
        </button>
        <a href="${getGoogleMapsExternalUrl(selected)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-brand-700 to-emerald-600 hover:from-brand-800 hover:to-emerald-700 transition">
          <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
          <span>Abrir en Google Maps</span>
        </a>
      </div>
    `;

    const detailBtn = document.getElementById('btn-map-open-detail');
    if (detailBtn) {
      detailBtn.addEventListener('click', () => openDetailModal(selected));
    }

    const embedUrl = getGoogleMapsEmbedUrl(selected);
    if (iframe.getAttribute('src') !== embedUrl) {
      iframe.setAttribute('src', embedUrl);
    }

    if (state.viewMode === 'map' && state.mapEngine === 'leaflet') {
      renderLeafletMarkers();
      focusLeafletMarker(selected.id);
    }

    refreshIcons();
  }

  function ensureLeafletMap() {
    if (state.leafletMap || typeof window.L === 'undefined') return state.leafletMap;
    const container = document.getElementById('leaflet-map');
    if (!container) return null;

    state.leafletMap = window.L.map(container, { zoomControl: true }).setView([-33.4489, -70.6693], 11);
    window.L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri &mdash; World Street Map',
        maxZoom: 19,
      }
    ).addTo(state.leafletMap);
    state.leafletLayer = window.L.layerGroup().addTo(state.leafletMap);
    return state.leafletMap;
  }

  function renderLeafletMarkers() {
    const map = ensureLeafletMap();
    if (!map || !state.leafletLayer) return;

    state.leafletLayer.clearLayers();
    state.leafletMarkers.clear();

    const bounds = [];

    state.operativos.forEach((op) => {
      const coords = getVisualCoords(op);
      const isPreventivo = op.tipo === 'Operativo Preventivo';
      const icon = window.L.divIcon({
        className: 'custom-map-pin',
        html: `<div class="pin-dot ${isPreventivo ? 'pin-preventivo' : 'pin-banco'}"><div class="pin-dot-inner"></div></div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 28],
        popupAnchor: [0, -28],
      });

      const marker = window.L.marker([coords.lat, coords.lng], { icon });
      const popupHtml = `
        <div class="space-y-1.5 min-w-[200px]">
          <p class="text-[11px] font-bold uppercase tracking-wide ${isPreventivo ? 'text-emerald-700' : 'text-amber-700'}">${escapeHtml(op.tipo)}</p>
          <p class="font-bold text-sm text-slate-900 leading-snug">${escapeHtml(op.titulo)}</p>
          <p class="text-xs text-slate-600">${escapeHtml(op.direccion)}, ${escapeHtml(op.comuna)}</p>
          ${
            coords.exact
              ? ''
              : '<p class="text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md">Ubicación referencial por comuna</p>'
          }
          <div class="pt-1 flex items-center gap-2">
            <a href="${getGoogleMapsExternalUrl(op)}" target="_blank" rel="noopener" class="text-xs font-semibold text-teal-700 underline">Abrir en Google Maps</a>
          </div>
        </div>
      `;
      marker.bindPopup(popupHtml, {
        autoPanPaddingTopLeft: [30, 60],
        autoPanPaddingBottomRight: [30, 30],
      });
      marker.on('click', () => {
        state.selectedMapId = op.id;
        renderMapView();
      });
      marker.addTo(state.leafletLayer);
      state.leafletMarkers.set(op.id, { marker, coords });
      bounds.push([coords.lat, coords.lng]);
    });

    if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [45, 45], maxZoom: 14 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    }
  }

  function focusLeafletMarker(id) {
    if (!state.leafletMap || !state.leafletMarkers.has(id)) return;
    const { marker, coords } = state.leafletMarkers.get(id);
    state.leafletMap.setView([coords.lat, coords.lng], 14, { animate: true });
    marker.openPopup();
  }

  /* -------------------- Modales: Crear / Editar / Detalle / Eliminar -------------------- */

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    refreshIcons();
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    const anyOpen = ['modal-form-backdrop', 'modal-detail-backdrop', 'modal-delete-backdrop'].some(
      (modalId) => !document.getElementById(modalId).classList.contains('hidden')
    );
    if (!anyOpen) {
      document.body.classList.remove('overflow-hidden');
    }
  }

  function openCreateModal() {
    state.editingOperativo = null;
    const form = document.getElementById('form-operativo');
    form.reset();
    form.querySelector('input[name="tipo"][value="Operativo Preventivo"]').checked = true;

    // Fecha por defecto: mañana a las 10:00
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setHours(10, 0, 0, 0);
    document.getElementById('op-fecha').value = toDatetimeLocalValue(tomorrow.toISOString());

    document.getElementById('modal-form-title').textContent = 'Publicar nuevo operativo';
    document.getElementById('modal-form-subtitle').textContent =
      'Al guardar, el backend geolocaliza el punto y busca 3 centros de respaldo.';
    document.getElementById('btn-submit-operativo-text').textContent = 'Publicar operativo';
    document.getElementById('edit-geo-hint').classList.add('hidden');
    document.getElementById('form-operativo-error').classList.add('hidden');

    openModal('modal-form-backdrop');
  }

  function openEditModal(op) {
    state.editingOperativo = op;
    const form = document.getElementById('form-operativo');

    const tipoRadio = form.querySelector(`input[name="tipo"][value="${op.tipo}"]`);
    if (tipoRadio) tipoRadio.checked = true;

    document.getElementById('op-titulo').value = op.titulo || '';
    document.getElementById('op-descripcion').value = op.descripcion_insumo_o_especialidad || '';
    document.getElementById('op-comuna').value = op.comuna || '';
    document.getElementById('op-direccion').value = op.direccion || '';
    document.getElementById('op-fecha').value = toDatetimeLocalValue(op.fecha_horario);
    document.getElementById('op-cupos').value = op.cupos_o_stock ?? 0;

    document.getElementById('modal-form-title').textContent = 'Editar operativo';
    document.getElementById('modal-form-subtitle').textContent =
      'Se enviará una actualización parcial (PATCH) solo con los campos modificados.';
    document.getElementById('btn-submit-operativo-text').textContent = 'Guardar cambios';
    document.getElementById('edit-geo-hint').classList.remove('hidden');
    document.getElementById('form-operativo-error').classList.add('hidden');

    openModal('modal-form-backdrop');
  }

  async function handleOperativoSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const btn = document.getElementById('btn-submit-operativo');
    const errBox = document.getElementById('form-operativo-error');

    errBox.classList.add('hidden');
    const rawValues = {
      titulo: form.titulo.value.trim(),
      tipo: form.querySelector('input[name="tipo"]:checked')?.value || 'Operativo Preventivo',
      descripcion_insumo_o_especialidad: form.descripcion_insumo_o_especialidad.value.trim(),
      comuna: form.comuna.value.trim(),
      direccion: form.direccion.value.trim(),
      fecha_horario: fromDatetimeLocalValue(form.fecha_horario.value),
      cupos_o_stock: Number(form.cupos_o_stock.value),
    };

    let url = '/api/operativos/';
    let method = 'POST';
    let payload = rawValues;

    if (state.editingOperativo) {
      const orig = state.editingOperativo;
      const diff = {};
      if (rawValues.titulo !== orig.titulo) diff.titulo = rawValues.titulo;
      if (rawValues.tipo !== orig.tipo) diff.tipo = rawValues.tipo;
      if (rawValues.descripcion_insumo_o_especialidad !== orig.descripcion_insumo_o_especialidad) {
        diff.descripcion_insumo_o_especialidad = rawValues.descripcion_insumo_o_especialidad;
      }
      if (rawValues.comuna !== orig.comuna) diff.comuna = rawValues.comuna;
      if (rawValues.direccion !== orig.direccion) diff.direccion = rawValues.direccion;
      if (toDatetimeLocalValue(orig.fecha_horario) !== form.fecha_horario.value) {
        diff.fecha_horario = rawValues.fecha_horario;
      }
      if (rawValues.cupos_o_stock !== Number(orig.cupos_o_stock)) {
        diff.cupos_o_stock = rawValues.cupos_o_stock;
      }

      if (Object.keys(diff).length === 0) {
        closeModal('modal-form-backdrop');
        showToast('No se detectaron cambios para guardar.', 'info');
        return;
      }

      url = `/api/operativos/${orig.id}/`;
      method = 'PATCH';
      payload = diff;
    }

    btn.disabled = true;
    btn.classList.add('opacity-70');

    try {
      const resp = await apiFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(extractDrfErrors(data));
      }

      closeModal('modal-form-backdrop');
      showToast(
        state.editingOperativo
          ? 'Operativo actualizado correctamente.'
          : 'Operativo publicado y registrado en la red.',
        'success'
      );
      await loadOperativos();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo guardar el operativo.';
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.classList.remove('opacity-70');
    }
  }

  function openDetailModal(op) {
    const isPreventivo = op.tipo === 'Operativo Preventivo';
    const isOwner = op.organizador === (state.auth?.username || '');
    const info = op.centros_apoyo_cercanos || {};
    const centros = Array.isArray(info.centros) ? info.centros : [];
    const hasCoords = op.latitud !== null && op.latitud !== undefined && op.longitud !== null && op.longitud !== undefined;

    const badgeStyle = isPreventivo
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-amber-50 text-amber-800 border-amber-200';

    document.getElementById('detail-badges').innerHTML = `
      <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${badgeStyle}">
        <i data-lucide="${isPreventivo ? 'stethoscope' : 'package-heart'}" class="w-3.5 h-3.5"></i>
        ${escapeHtml(op.tipo)}
      </span>
      <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium ${isOwner ? 'bg-brand-50 text-brand-700 border border-brand-200' : 'bg-slate-100 text-slate-600'}">
        <i data-lucide="${isOwner ? 'shield-check' : 'lock'}" class="w-3.5 h-3.5"></i>
        ${isOwner ? 'Eres el organizador' : `Publicado por @${escapeHtml(op.organizador)}`}
      </span>
    `;

    const centrosHtml = centros.length
      ? `<div class="space-y-2.5">
           ${centros
             .map(
               (c) => `
               <div class="flex items-start justify-between gap-3 p-3 rounded-xl bg-white border border-brand-200/70">
                 <div class="space-y-0.5">
                   <p class="text-sm font-semibold text-slate-900">${escapeHtml(c.nombre)}</p>
                   <p class="text-xs text-slate-500">${escapeHtml(c.direccion || 'Dirección no especificada')}</p>
                 </div>
                 <span class="shrink-0 px-2.5 py-1 rounded-lg bg-brand-50 text-brand-800 text-xs font-bold">
                   ${escapeHtml(formatDistance(c.distancia_m))}
                 </span>
               </div>
             `
             )
             .join('')}
         </div>`
      : `<p class="text-xs text-slate-600">${escapeHtml(info.mensaje || 'No hay centros cercanos registrados.')}</p>`;

    document.getElementById('detail-body').innerHTML = `
      <div class="space-y-2">
        <h2 id="detail-title" class="font-display font-extrabold text-xl text-slate-900">${escapeHtml(op.titulo)}</h2>
        <p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(op.descripcion_insumo_o_especialidad)}</p>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Ubicación</p>
          <p class="text-sm font-semibold text-slate-900">${escapeHtml(op.comuna)}</p>
          <p class="text-xs text-slate-600">${escapeHtml(op.direccion_formateada || op.direccion)}</p>
        </div>

        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Fecha y disponibilidad</p>
          <p class="text-sm font-semibold text-slate-900">${escapeHtml(formatChileDate(op.fecha_horario))}</p>
          <p class="text-xs text-slate-600">${escapeHtml(op.cupos_o_stock)} ${isPreventivo ? 'cupos disponibles' : 'unidades en stock'}</p>
        </div>
      </div>

      <div class="p-4 rounded-2xl bg-brand-50/50 border border-brand-200/70 space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2">
            <i data-lucide="hospital" class="w-4 h-4 text-brand-700"></i>
            <h3 class="font-display font-bold text-sm text-brand-900">Red de Apoyo Cercana (Google Maps)</h3>
          </div>
          ${
            hasCoords
              ? `<a href="${getGoogleMapsExternalUrl(op)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white border border-brand-200 text-xs font-semibold text-brand-700 hover:bg-brand-50 transition">
                   <i data-lucide="map-pin" class="w-3.5 h-3.5"></i>
                   ${escapeHtml(op.latitud)}, ${escapeHtml(op.longitud)}
                 </a>`
              : `<a href="${getGoogleMapsExternalUrl(op)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white border border-brand-200 text-xs font-semibold text-brand-700 hover:bg-brand-50 transition">
                   <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
                   Abrir en Google Maps
                 </a>`
          }
        </div>
        ${centrosHtml}
        <div class="pt-1 space-y-2.5">
          <button type="button" id="detail-toggle-map" class="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-brand-700 bg-white hover:bg-brand-50 border border-brand-200/80 shadow-sm transition">
            <i data-lucide="map-pinned" class="w-4 h-4 text-brand-600"></i>
            <span id="detail-toggle-map-label">Ver mapa visual aquí (Google Maps)</span>
          </button>
          <div id="detail-map-embed-wrap" class="hidden rounded-2xl overflow-hidden border border-brand-200/80 h-60 bg-slate-100">
            <iframe
              id="detail-map-iframe"
              title="Mapa de ubicación del operativo"
              class="w-full h-full border-0"
              loading="lazy"
              referrerpolicy="no-referrer-when-downgrade"
              allowfullscreen
            ></iframe>
          </div>
        </div>
      </div>

      <div class="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
        <span class="text-xs text-slate-400">Creado el ${escapeHtml(formatChileDate(op.creado_en))}</span>
        <div class="flex items-center gap-2">
          ${
            isOwner
              ? `<button type="button" id="detail-btn-edit" class="px-3.5 py-2 rounded-xl text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 transition">Editar</button>
                 <button type="button" id="detail-btn-delete" class="px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 transition">Eliminar</button>`
              : ''
          }
          <button type="button" data-close-modal="modal-detail-backdrop" class="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition">Cerrar</button>
        </div>
      </div>
    `;

    const btnEdit = document.getElementById('detail-btn-edit');
    if (btnEdit) {
      btnEdit.addEventListener('click', () => {
        closeModal('modal-detail-backdrop');
        openEditModal(op);
      });
    }
    const btnDel = document.getElementById('detail-btn-delete');
    if (btnDel) {
      btnDel.addEventListener('click', () => {
        closeModal('modal-detail-backdrop');
        openDeleteModal(op);
      });
    }

    const btnToggleDetailMap = document.getElementById('detail-toggle-map');
    if (btnToggleDetailMap) {
      btnToggleDetailMap.addEventListener('click', () => {
        const wrap = document.getElementById('detail-map-embed-wrap');
        const iframe = document.getElementById('detail-map-iframe');
        const label = document.getElementById('detail-toggle-map-label');
        const isHidden = wrap.classList.contains('hidden');
        if (isHidden) {
          if (!iframe.getAttribute('src')) {
            iframe.setAttribute('src', getGoogleMapsEmbedUrl(op));
          }
          wrap.classList.remove('hidden');
          label.textContent = 'Ocultar mapa visual';
        } else {
          wrap.classList.add('hidden');
          label.textContent = 'Ver mapa visual aquí (Google Maps)';
        }
      });
    }

    openModal('modal-detail-backdrop');
  }

  function openDeleteModal(op) {
    state.deletingOperativo = op;
    document.getElementById('delete-target-title').textContent = `"${op.titulo}"`;
    openModal('modal-delete-backdrop');
  }

  async function confirmDelete() {
    if (!state.deletingOperativo) return;
    const op = state.deletingOperativo;
    const btn = document.getElementById('btn-confirm-delete');
    btn.disabled = true;
    btn.classList.add('opacity-70');

    try {
      const resp = await apiFetch(`/api/operativos/${op.id}/`, { method: 'DELETE' });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(extractDrfErrors(data));
      }
      closeModal('modal-delete-backdrop');
      state.deletingOperativo = null;
      showToast('Operativo eliminado correctamente.', 'success');
      if (state.operativos.length === 1 && state.page > 1) {
        state.page -= 1;
      }
      await loadOperativos();
    } catch (err) {
      showToast(err.message || 'No fue posible eliminar el operativo.', 'error');
    } finally {
      btn.disabled = false;
      btn.classList.remove('opacity-70');
    }
  }

  /* -------------------- Filtros y Eventos -------------------- */

  function syncFilterUi() {
    const comunaInput = document.getElementById('filter-comuna');
    const clearBtn = document.getElementById('btn-clear-comuna');
    comunaInput.value = state.filters.comuna;
    clearBtn.classList.toggle('hidden', !state.filters.comuna);

    document.querySelectorAll('.comuna-chip').forEach((chip) => {
      const val = chip.getAttribute('data-comuna-chip') || '';
      const active = val.toLowerCase() === state.filters.comuna.toLowerCase();
      chip.className = active
        ? 'comuna-chip px-2.5 py-1 rounded-full text-xs font-semibold bg-brand-50 text-brand-700 border border-brand-200 transition'
        : 'comuna-chip px-2.5 py-1 rounded-full text-xs font-medium bg-slate-50 text-slate-600 border border-slate-200 hover:border-brand-300 hover:text-brand-700 transition';
    });

    document.querySelectorAll('.tipo-pill').forEach((pill) => {
      const val = pill.getAttribute('data-tipo') || '';
      const active = val === state.filters.tipo;
      pill.className = active
        ? 'tipo-pill px-3 py-1.5 rounded-lg text-xs font-semibold transition bg-white text-slate-900 shadow-sm'
        : 'tipo-pill px-3 py-1.5 rounded-lg text-xs font-semibold transition text-slate-600 hover:text-slate-900';
    });
  }

  function bindEvents() {
    // Pestañas y botones de auth
    document.getElementById('tab-login').addEventListener('click', () => switchAuthTab('login'));
    document.getElementById('tab-register').addEventListener('click', () => switchAuthTab('register'));
    document.querySelectorAll('[data-auth-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchAuthTab(btn.getAttribute('data-auth-switch'));
        document.getElementById('view-guest').scrollIntoView({ behavior: 'smooth' });
      });
    });

    // Mostrar/ocultar password
    document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.getAttribute('data-toggle-password'));
        if (!input) return;
        input.type = input.type === 'password' ? 'text' : 'password';
      });
    });

    // Formularios
    document.getElementById('form-login').addEventListener('submit', handleLoginSubmit);
    document.getElementById('form-register').addEventListener('submit', handleRegisterSubmit);
    document.getElementById('form-operativo').addEventListener('submit', handleOperativoSubmit);

    // Logout
    document.getElementById('btn-logout').addEventListener('click', () => {
      saveAuth(null);
      state.operativos = [];
      state.page = 1;
      showToast('Sesión cerrada correctamente.', 'info');
      renderSessionState();
    });

    // Abrir modal crear
    document.getElementById('btn-open-create').addEventListener('click', openCreateModal);
    document.getElementById('btn-empty-create').addEventListener('click', openCreateModal);

    // Filtros
    const comunaInput = document.getElementById('filter-comuna');
    comunaInput.addEventListener('input', () => {
      clearTimeout(state.searchDebounce);
      state.searchDebounce = setTimeout(() => {
        state.filters.comuna = comunaInput.value.trim();
        state.page = 1;
        syncFilterUi();
        loadOperativos();
      }, 300);
    });

    document.getElementById('btn-clear-comuna').addEventListener('click', () => {
      state.filters.comuna = '';
      state.page = 1;
      syncFilterUi();
      loadOperativos();
    });

    document.querySelectorAll('.comuna-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.filters.comuna = chip.getAttribute('data-comuna-chip') || '';
        state.page = 1;
        syncFilterUi();
        loadOperativos();
      });
    });

    document.querySelectorAll('.tipo-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.filters.tipo = pill.getAttribute('data-tipo') || '';
        state.page = 1;
        syncFilterUi();
        loadOperativos();
      });
    });

    document.getElementById('btn-empty-reset').addEventListener('click', () => {
      state.filters.comuna = '';
      state.filters.tipo = '';
      state.page = 1;
      syncFilterUi();
      loadOperativos();
    });

    document.getElementById('btn-refresh').addEventListener('click', () => loadOperativos());

    // Cambio de vista Tarjetas <-> Mapa
    document.querySelectorAll('.view-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        setViewMode(btn.getAttribute('data-view-mode'));
      });
    });

    document.getElementById('btn-back-to-cards').addEventListener('click', () => {
      setViewMode('cards');
    });

    // Sub-selector Google Maps <-> Todos los pines (Leaflet)
    document.querySelectorAll('.map-engine-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mapEngine = btn.getAttribute('data-map-engine');
        syncMapEngineUi();
      });
    });

    // Selección desde la lista lateral del mapa
    document.getElementById('map-sidebar-list').addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-map-select]');
      if (!btn) return;
      state.selectedMapId = Number(btn.getAttribute('data-map-select'));
      renderMapView();
    });

    // Paginación
    document.getElementById('btn-prev-page').addEventListener('click', () => {
      if (state.page > 1) {
        state.page -= 1;
        loadOperativos();
      }
    });
    document.getElementById('btn-next-page').addEventListener('click', () => {
      if (state.nextUrl) {
        state.page += 1;
        loadOperativos();
      }
    });

    // Delegación de acciones en tarjetas
    document.getElementById('operativos-grid').addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-action]');
      if (!btn) return;
      const id = Number(btn.getAttribute('data-id'));
      const action = btn.getAttribute('data-action');
      const op = state.operativos.find((item) => item.id === id);
      if (!op) return;

      if (action === 'detail') openDetailModal(op);
      if (action === 'map') setViewMode('map', op.id, 'gmaps');
      if (action === 'edit') openEditModal(op);
      if (action === 'delete') openDeleteModal(op);
    });

    // Confirmación de eliminación
    document.getElementById('btn-confirm-delete').addEventListener('click', confirmDelete);

    // Cerrar modales por botón, clic en fondo o tecla Escape
    document.addEventListener('click', (event) => {
      const closeBtn = event.target.closest('[data-close-modal]');
      if (closeBtn) {
        closeModal(closeBtn.getAttribute('data-close-modal'));
        return;
      }
      if (['modal-form-backdrop', 'modal-detail-backdrop', 'modal-delete-backdrop'].includes(event.target.id)) {
        closeModal(event.target.id);
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        ['modal-form-backdrop', 'modal-detail-backdrop', 'modal-delete-backdrop'].forEach(closeModal);
      }
    });
  }

  /* -------------------- Arranque -------------------- */

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    checkApiHealth();
    syncFilterUi();
    renderSessionState();
    refreshIcons();
  });
})();
