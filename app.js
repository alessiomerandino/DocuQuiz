/* =========================================================================
   DOCUQUIZ AI v4.3 — CORE APPLICATION (TROUBLESHOOTED & ANTI-CRASH)
   - Streaming PDFDataRangeTransport (zero RAM duplication up to 200 MB)
   - Vision OFF skips getOperatorList() completely (zero white-page crashes)
   - Vision ON renders strictly 1 page at a time with immediate canvas release
   - Header Search Bar on same plane as DocuQuiz AI; "Pronto allo studio" in Home
   ========================================================================= */
const APP_VERSION = '4.3';
const MAX_FILE_BYTES = 200 * 1024 * 1024; // 200 MB
const STORAGE_KEYS = {
  apiKey: 'docuquiz_gemini_api_key',
  model: 'docuquiz_gemini_model',
  defHistory: 'docuquiz_def_history',
  shellUrl: 'docuquiz_shell_url',
  theme: 'docuquiz_theme',
  visionEnabled: 'docuquiz_vision_enabled',
  visionMax: 'docuquiz_vision_max'
};
const FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.5-flash-preview-09-2025',
  'gemini-3-flash-preview',
  'gemini-2.5-flash-lite'
];

function safeStorageGet(key, fallback = '') {
  try {
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch (e) {
    return fallback;
  }
}
function safeStorageSet(key, val) {
  try { localStorage.setItem(key, val); } catch (e) {}
}
function safeStorageRemove(key) {
  try { localStorage.removeItem(key); } catch (e) {}
}
function safeParseHistory() {
  try {
    const raw = safeStorageGet(STORAGE_KEYS.defHistory, '[]');
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

const state = {
  apiKey: safeStorageGet(STORAGE_KEYS.apiKey, ''),
  activeModel: safeStorageGet(STORAGE_KEYS.model, FALLBACK_MODELS[0]) || FALLBACK_MODELS[0],
  defHistory: safeParseHistory(),
  theme: safeStorageGet(STORAGE_KEYS.theme, 'dark') || 'dark',
  visionEnabled: safeStorageGet(STORAGE_KEYS.visionEnabled, 'true') !== 'false',
  maxVisionItems: Math.max(5, Math.min(40, parseInt(safeStorageGet(STORAGE_KEYS.visionMax, '12'), 10) || 12)),
  currentView: 'home',
  docCancelFlag: false,
  doc: {
    name: '',
    size: 0,
    text: '',
    words: 0,
    imagesDetected: 0,
    imagesAnalyzed: 0,
    blocks: [],
    topics: []
  },
  quizConfig: {
    count: 10,
    difficulty: 'Medio'
  },
  quizCancelFlag: false,
  quiz: {
    questions: [],
    answers: [],
    currentIndex: 0,
    finished: false,
    sourceLabel: ''
  },
  logoPng512: ''
};

/* -------------------------------------------------------------------------
   1. THEME & VISION PREFERENCES
   ------------------------------------------------------------------------- */
function setTheme(themeName, silent = false) {
  const mode = themeName === 'light' ? 'light' : 'dark';
  state.theme = mode;
  document.documentElement.setAttribute('data-theme', mode);
  safeStorageSet(STORAGE_KEYS.theme, mode);

  const bgHex = mode === 'light' ? '#f1f5f9' : '#090d1a';
  document.documentElement.style.backgroundColor = bgHex;
  if (document.body) document.body.style.backgroundColor = bgHex;
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', bgHex);

  document.querySelectorAll('.theme-btn-dark').forEach(b => b.classList.toggle('active', mode === 'dark'));
  document.querySelectorAll('.theme-btn-light').forEach(b => b.classList.toggle('active', mode === 'light'));

  if (!silent) showToast(mode === 'light' ? 'Light Mode attivata ☀️' : 'Dark Mode attivata 🌙');
}

function syncVisionToggle(enabled) {
  state.visionEnabled = !!enabled;
  safeStorageSet(STORAGE_KEYS.visionEnabled, String(state.visionEnabled));
  const d = document.getElementById('doc-vision-toggle');
  const s = document.getElementById('settings-vision-toggle');
  if (d) d.checked = state.visionEnabled;
  if (s) s.checked = state.visionEnabled;
}

function updateVisionMax(val, silent = false) {
  state.maxVisionItems = Math.max(5, Math.min(40, parseInt(val, 10) || 12));
  safeStorageSet(STORAGE_KEYS.visionMax, String(state.maxVisionItems));
  const lbl = document.getElementById('vision-limit-label');
  const badge = document.getElementById('doc-vision-limit-badge');
  const sel = document.getElementById('vision-max-select');
  if (lbl) lbl.textContent = state.maxVisionItems;
  if (badge) badge.textContent = state.maxVisionItems;
  if (sel && [...sel.options].some(o => Number(o.value) === state.maxVisionItems)) {
    sel.value = String(state.maxVisionItems);
  }
  if (!silent) showToast(`Limite immagini impostato a ${state.maxVisionItems}`);
}

/* -------------------------------------------------------------------------
   2. LEFT DROPDOWN MENU & VIEW NAVIGATION
   ------------------------------------------------------------------------- */
function toggleLeftMenu() {
  const menu = document.getElementById('left-dropdown-menu');
  const overlay = document.getElementById('menu-overlay');
  const btn = document.getElementById('menu-toggle-btn');
  if (!menu || !overlay || !btn) return;
  const willOpen = !menu.classList.contains('open');
  menu.classList.toggle('open', willOpen);
  overlay.classList.toggle('open', willOpen);
  btn.classList.toggle('open', willOpen);
  btn.setAttribute('aria-expanded', String(willOpen));
}

function closeLeftMenu() {
  const menu = document.getElementById('left-dropdown-menu');
  const overlay = document.getElementById('menu-overlay');
  const btn = document.getElementById('menu-toggle-btn');
  if (menu) menu.classList.remove('open');
  if (overlay) overlay.classList.remove('open');
  if (btn) {
    btn.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
  }
}

function toggleMenuGroupDocs() {
  const grp = document.getElementById('menu-group-docs');
  if (!grp) return;
  const isExpanded = grp.classList.contains('expanded');
  if (state.currentView === 'doc') {
    grp.classList.toggle('expanded', !isExpanded);
  } else {
    grp.classList.add('expanded');
    navigateTo('doc');
  }
}

function toggleMenuGroupSettings() {
  const grp = document.getElementById('menu-group-settings');
  if (!grp) return;
  const isExpanded = grp.classList.contains('expanded');
  if (state.currentView === 'settings') {
    grp.classList.toggle('expanded', !isExpanded);
  } else {
    grp.classList.add('expanded');
    navigateTo('settings');
  }
}

function navigateToDocSub(subView) {
  if (!state.doc.text) {
    closeLeftMenu();
    navigateTo('doc');
    showToast('Carica prima un documento per sbloccare Argomenti e Quiz IA!');
    return;
  }
  navigateTo(subView);
}

function navigateTo(view) {
  state.currentView = view;
  closeLeftMenu();

  document.querySelectorAll('.view-section').forEach(sec => {
    sec.classList.toggle('active', sec.id === 'view-' + view);
  });

  const navMap = {
    'mnav-home': view === 'home',
    'mnav-doc': view === 'doc',
    'mnav-doc-upload': view === 'doc',
    'mnav-topics': view === 'topics',
    'mnav-quiz': view === 'quiz',
    'mnav-settings': view === 'settings'
  };
  for (const [id, active] of Object.entries(navMap)) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active', active);
  }

  if (view === 'doc' || view === 'topics' || view === 'quiz') {
    const grp = document.getElementById('menu-group-docs');
    if (grp) grp.classList.add('expanded');
  }
  if (view === 'settings') {
    const inp = document.getElementById('api-key-input');
    if (inp) inp.value = state.apiKey;
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateDocMenuState() {
  const hasDoc = !!state.doc.text;
  const tBtn = document.getElementById('mnav-topics');
  const qBtn = document.getElementById('mnav-quiz');
  const tBadge = document.getElementById('menu-topics-badge');
  const qBadge = document.getElementById('menu-quiz-badge');

  if (tBtn) tBtn.classList.toggle('locked', !hasDoc);
  if (qBtn) qBtn.classList.toggle('locked', !hasDoc);
  if (tBadge) tBadge.textContent = hasDoc ? state.doc.topics.length : '🔒';
  if (qBadge) qBadge.textContent = hasDoc ? 'Pronto' : '🔒';

  const homeDocCard = document.getElementById('home-active-doc-card');
  if (homeDocCard) {
    if (hasDoc) {
      homeDocCard.style.display = 'block';
      document.getElementById('home-doc-name').textContent = state.doc.name;
      const imgTxt = state.doc.imagesAnalyzed > 0 ? ` • ${state.doc.imagesAnalyzed} immagini lette` : '';
      document.getElementById('home-doc-meta').textContent =
        `${state.doc.words.toLocaleString('it-IT')} parole • ${state.doc.topics.length} macro-argomenti${imgTxt}`;
    } else {
      homeDocCard.style.display = 'none';
    }
  }
}

/* -------------------------------------------------------------------------
   3. OFFICIAL SVG LOGO + DYNAMIC iOS PNG ICONS + PWA MANIFEST
   ------------------------------------------------------------------------- */
function getOfficialLogoSvg() {
  return `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%">
    <defs>
      <linearGradient id="dqBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#1e1b4b"/>
        <stop offset="52%" stop-color="#312e81"/>
        <stop offset="100%" stop-color="#0f172a"/>
      </linearGradient>
      <linearGradient id="dqDoc" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#f8fafc"/>
        <stop offset="100%" stop-color="#dbeafe"/>
      </linearGradient>
      <linearGradient id="dqBadge" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#6366f1"/>
        <stop offset="100%" stop-color="#0ea5e9"/>
      </linearGradient>
      <linearGradient id="dqSpark" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fde047"/>
        <stop offset="100%" stop-color="#38bdf8"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" rx="112" fill="url(#dqBg)"/>
    <circle cx="420" cy="96" r="130" fill="#6366f1" opacity="0.22"/>
    <circle cx="95" cy="420" r="120" fill="#38bdf8" opacity="0.16"/>
    <path d="M128 96 C128 80 141 68 156 68 L288 68 L368 148 L368 386 C368 402 355 414 340 414 L156 414 C141 414 128 402 128 386 Z" fill="url(#dqDoc)"/>
    <path d="M288 68 L288 124 C288 137 299 148 312 148 L368 148 Z" fill="#93c5fd"/>
    <rect x="166" y="148" width="96" height="16" rx="8" fill="#6366f1" opacity="0.7"/>
    <rect x="166" y="186" width="160" height="14" rx="7" fill="#94a3b8" opacity="0.55"/>
    <rect x="166" y="218" width="136" height="14" rx="7" fill="#94a3b8" opacity="0.45"/>
    <rect x="166" y="250" width="110" height="14" rx="7" fill="#94a3b8" opacity="0.4"/>
    <circle cx="342" cy="346" r="92" fill="#0b1020"/>
    <circle cx="342" cy="346" r="80" fill="url(#dqBadge)"/>
    <circle cx="338" cy="342" r="42" fill="none" stroke="#ffffff" stroke-width="18"/>
    <path d="M366 370 L394 398" stroke="#ffffff" stroke-width="18" stroke-linecap="round"/>
    <path d="M318 342 L333 357 L363 325" fill="none" stroke="#6ee7b7" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M114 96 L124 124 L152 134 L124 144 L114 172 L104 144 L76 134 L104 124 Z" fill="url(#dqSpark)"/>
    <circle cx="156" cy="96" r="9" fill="#bae6fd"/>
  </svg>`;
}

function renderSvgToPng(svgStr, size) {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, size, size);
          const out = canvas.toDataURL('image/png');
          canvas.width = 0;
          canvas.height = 0;
          URL.revokeObjectURL(url);
          resolve(out);
        } catch (e) {
          URL.revokeObjectURL(url);
          resolve('');
        }
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(''); };
      img.src = url;
    } catch (e) {
      resolve('');
    }
  });
}

async function initBrandingAndPwa() {
  const svg = getOfficialLogoSvg();
  const hSlot = document.getElementById('header-logo-slot');
  const sSlot = document.getElementById('splash-logo-slot');
  if (hSlot) hSlot.innerHTML = svg;
  if (sSlot) sSlot.innerHTML = svg;

  const [png180, png192, png512] = await Promise.all([
    renderSvgToPng(svg, 180),
    renderSvgToPng(svg, 192),
    renderSvgToPng(svg, 512)
  ]);

  state.logoPng512 = png512;
  if (png180) document.getElementById('apple-touch-icon-link').href = png180;
  if (png192) document.getElementById('favicon-link').href = png192;
  if (png512) document.getElementById('logo-preview-img').src = png512;

  try {
    const manifest = {
      name: 'DocuQuiz AI v4.3',
      short_name: 'DocuQuiz AI',
      start_url: './',
      display: 'standalone',
      background_color: state.theme === 'light' ? '#f1f5f9' : '#090d1a',
      theme_color: state.theme === 'light' ? '#f1f5f9' : '#090d1a',
      icons: [
        { src: png192, sizes: '192x192', type: 'image/png' },
        { src: png512, sizes: '512x512', type: 'image/png' }
      ]
    };
    const manifestBlob = new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' });
    document.getElementById('manifest-link').href = URL.createObjectURL(manifestBlob);
  } catch (e) {}
}

function downloadLogoPng() {
  if (!state.logoPng512) return showToast('Logo non ancora pronto');
  const a = document.createElement('a');
  a.href = state.logoPng512;
  a.download = 'docuquiz-ai-logo-512.png';
  a.click();
  showToast('Logo PNG 512×512 scaricato!');
}

/* -------------------------------------------------------------------------
   4. UI HELPERS, MODALS, TOAST, APP UPDATE & AUTO SHELL
   ------------------------------------------------------------------------- */
function showToast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('open');
}
function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('open');
}
function backdropClose(e, id) { if (e.target.id === id) closeModal(id); }

function openAppModal(tab = 'update') {
  const savedUrl = safeStorageGet(STORAGE_KEYS.shellUrl, '');
  if (savedUrl) document.getElementById('shell-url-input').value = savedUrl;
  updateShellCode();
  switchAppModalTab(tab);
  openModal('app-modal');
}

function switchAppModalTab(tab) {
  document.querySelectorAll('.modal-tab').forEach(b => b.classList.toggle('active', b.dataset.mtab === tab));
  document.querySelectorAll('.modal-pane').forEach(p => p.classList.toggle('active', p.id === 'mtab-' + tab));
}

async function forceAppUpdate() {
  showToast('Pulizia cache e aggiornamento in corso...');
  try {
    if ('caches' in window) {
      const names = await caches.keys();
      await Promise.all(names.map(n => caches.delete(n)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
    }
  } catch (e) {}
  const url = new URL(window.location.href);
  url.searchParams.set('update', Date.now().toString());
  window.location.replace(url.toString());
}

function updateShellCode() {
  const urlInput = document.getElementById('shell-url-input');
  const rawUrl = (urlInput.value || 'https://diego0393.github.io/quiz/').trim();
  safeStorageSet(STORAGE_KEYS.shellUrl, rawUrl);
  const safeUrl = rawUrl.replace(/"/g, '&quot;');
  const code = `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>html,body,iframe{margin:0;padding:0;width:100%;height:100vh;border:0;background:#090d1a;overflow:hidden;}</style>
</head>
<body>
  <iframe id="dq-frame" allow="clipboard-write" allowfullscreen></iframe>
  <script>
document.getElementById('dq-frame').src = "${safeUrl}?v=" + Date.now();
  <\/script>
</body>
</html>`;
  document.getElementById('shell-code-box').textContent = code;
}

async function copyShellCode() {
  const code = document.getElementById('shell-code-box').textContent;
  try {
    await navigator.clipboard.writeText(code);
    showToast('Codice Guscio Auto copiato!');
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = code;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('Codice copiato!');
  }
}

function openPasteModal() {
  document.getElementById('paste-title').value = '';
  document.getElementById('paste-content').value = '';
  openModal('paste-modal');
}

function openReaderModal(title, text) {
  document.getElementById('reader-title').textContent = title;
  const preview = text.length > 250000
    ? text.slice(0, 250000) + '\n\n[... anteprima troncata per fluidità; usa Scarica .txt o .md per il documento completo ...]'
    : text;
  document.getElementById('reader-body').textContent = preview;
  const safeSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'documento';
  document.getElementById('reader-dl-txt').onclick = () => downloadTextFile(safeSlug + '.txt', text);
  document.getElementById('reader-dl-md').onclick = () => downloadTextFile(safeSlug + '.md', `# ${title}\n\n${text}`);
  openModal('reader-modal');
}

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function countWordsFast(str) {
  let count = 0;
  let inWord = false;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    const isSpace = c === 32 || c === 10 || c === 13 || c === 9 || c === 160;
    if (!isSpace && !inWord) {
      count++;
      inWord = true;
    } else if (isSpace) {
      inWord = false;
    }
  }
  return count;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setBanner(id, type, htmlContent) {
  const el = document.getElementById(id);
  if (!el) return;
  if (!htmlContent) {
    el.className = 'banner';
    el.innerHTML = '';
    return;
  }
  el.className = `banner ${type} visible`;
  el.innerHTML = htmlContent;
}

/* -------------------------------------------------------------------------
   5. GEMINI API CLIENT (TEXT + MULTIMODAL VISION + FALLBACK)
   ------------------------------------------------------------------------- */
function updateApiBadge() {
  const hBtn = document.getElementById('home-ready-badge');
  const hTxt = document.getElementById('home-ready-text');
  if (!hBtn || !hTxt) return;
  if (state.apiKey && state.apiKey.trim().length > 10) {
    hBtn.className = 'api-pill ready';
    hTxt.textContent = 'Pronto allo studio';
  } else {
    hBtn.className = 'api-pill missing';
    hTxt.textContent = 'API Key mancante';
  }
}

function toggleApiKeyVis() {
  const inp = document.getElementById('api-key-input');
  inp.type = inp.type === 'password' ? 'text' : 'password';
}

function clearApiKey() {
  state.apiKey = '';
  safeStorageRemove(STORAGE_KEYS.apiKey);
  document.getElementById('api-key-input').value = '';
  updateApiBadge();
  setBanner('api-test-status', 'warn', '<div>Chiave API rimossa da questo dispositivo.</div>');
  showToast('Chiave API rimossa');
}

async function callGemini(prompt, { json = false, apiKeyOverride = null, temperature = 0.4, images = [] } = {}) {
  if (!state.apiKey) {
    state.apiKey = safeStorageGet(STORAGE_KEYS.apiKey, '');
  }
  const key = (apiKeyOverride !== null ? apiKeyOverride : state.apiKey).trim();
  if (!key) {
    const err = new Error('Chiave API Gemini mancante. Inseriscila in Impostazioni.');
    err.code = 'NO_KEY';
    throw err;
  }

  const parts = [{ text: prompt }];
  if (Array.isArray(images) && images.length > 0) {
    for (const img of images) {
      if (img && img.data) {
        parts.push({
          inline_data: {
            mime_type: img.mimeType || 'image/jpeg',
            data: img.data
          }
        });
      }
    }
  }

  const orderedModels = [
    state.activeModel,
    ...FALLBACK_MODELS.filter(m => m !== state.activeModel)
  ];

  let lastErr = null;
  for (const model of orderedModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
      const body = {
        contents: [{ parts }],
        generationConfig: { temperature }
      };
      if (json) body.generationConfig.responseMimeType = 'application/json';

      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const msg = data?.error?.message || `Errore HTTP ${resp.status}`;
        const status = resp.status;
        if (status === 400 && /API key not valid/i.test(msg)) {
          const e = new Error('Chiave API non valida. Controlla di averla copiata correttamente da Google AI Studio.');
          e.code = 'INVALID_KEY';
          throw e;
        }
        if (status === 403 && /API_KEY_INVALID|invalid/i.test(msg)) {
          const e = new Error('Accesso negato (403): verifica la tua chiave API su Google AI Studio.');
          e.code = 'FORBIDDEN';
          throw e;
        }
        lastErr = new Error(`${model}: ${msg}`);
        continue;
      }

      const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
      if (!text.trim()) {
        lastErr = new Error(`${model}: risposta vuota`);
        continue;
      }

      if (state.activeModel !== model) {
        state.activeModel = model;
        safeStorageSet(STORAGE_KEYS.model, model);
      }
      return { text, model };
    } catch (err) {
      if (err.code === 'INVALID_KEY' || err.code === 'FORBIDDEN') throw err;
      lastErr = err;
    }
  }
  throw lastErr || new Error('Impossibile contattare Gemini.');
}

function parseJsonLoose(text) {
  const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  try { return JSON.parse(cleaned); } catch (e) {}
  const firstObj = cleaned.indexOf('{');
  const lastObj = cleaned.lastIndexOf('}');
  if (firstObj !== -1 && lastObj > firstObj) {
    try { return JSON.parse(cleaned.slice(firstObj, lastObj + 1)); } catch (e) {}
  }
  const firstArr = cleaned.indexOf('[');
  const lastArr = cleaned.lastIndexOf(']');
  if (firstArr !== -1 && lastArr > firstArr) {
    try { return JSON.parse(cleaned.slice(firstArr, lastArr + 1)); } catch (e) {}
  }
  throw new Error('Formato JSON non valido restituito dal modello.');
}

async function testAndSaveApiKey() {
  const val = document.getElementById('api-key-input').value.trim();
  const btn = document.getElementById('test-save-api-btn');
  if (!val) {
    setBanner('api-test-status', 'warn', '<div>Inserisci prima una chiave API valida.</div>');
    return;
  }
  btn.disabled = true;
  btn.textContent = '⏳ Verifica in corso...';
  setBanner('api-test-status', 'info', '<div>Connessione a Gemini in corso...</div>');
  try {
    const res = await callGemini('Rispondi solo con la parola OK.', { apiKeyOverride: val, temperature: 0 });
    state.apiKey = val;
    safeStorageSet(STORAGE_KEYS.apiKey, val);
    updateApiBadge();
    setBanner('api-test-status', 'info', `<div>✅ Chiave valida e salvata! Stato: <strong>Pronto allo studio</strong> (${escapeHtml(res.model)})</div>`);
    showToast('Pronto allo studio! Chiave verificata.');
    setBanner('quiz-banner', '', '');
    setBanner('def-banner', '', '');
  } catch (err) {
    setBanner('api-test-status', 'err', `<div>❌ ${escapeHtml(err.message)}</div>`);
  } finally {
    btn.disabled = false;
    btn.textContent = '✅ Testa e Salva';
  }
}

/* -------------------------------------------------------------------------
   6. HEADER SEARCH BAR (DEFINITIONS + LIVE DOCUMENT TOPIC MATCHES)
   ------------------------------------------------------------------------- */
function openSearchTray() {
  const tray = document.getElementById('search-meta-tray');
  if (tray) tray.classList.add('visible');
}

function closeSearchTray() {
  const tray = document.getElementById('search-meta-tray');
  if (tray) tray.classList.remove('visible');
}

function renderDefHistory() {
  const container = document.getElementById('def-history');
  if (!container) return;
  if (!state.defHistory.length) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = '<span style="font-size:0.73rem;color:var(--text-dim);">Recenti:</span>' +
    state.defHistory.slice(0, 4).map(term =>
      `<button type="button" class="chip" onclick="quickSearchDef('${escapeHtml(term).replace(/'/g, "\\'")}')">${escapeHtml(term)}</button>`
    ).join('') +
    `<button type="button" class="chip" style="color:var(--danger-text);" onclick="clearDefHistory()">✕</button>`;
}

function saveDefHistory(term) {
  state.defHistory = [term, ...state.defHistory.filter(t => t.toLowerCase() !== term.toLowerCase())].slice(0, 10);
  safeStorageSet(STORAGE_KEYS.defHistory, JSON.stringify(state.defHistory));
  renderDefHistory();
}

function clearDefHistory() {
  state.defHistory = [];
  safeStorageRemove(STORAGE_KEYS.defHistory);
  renderDefHistory();
}

function quickSearchDef(term) {
  document.getElementById('def-input').value = term;
  handleDefinitionSearch(new Event('submit'));
}

function closeDefResult() {
  document.getElementById('def-result').classList.remove('visible');
}

function updateLiveTopicMatches() {
  const box = document.getElementById('live-topic-matches');
  if (!box) return;
  const q = document.getElementById('def-input').value.trim().toLowerCase();
  if (!q || q.length < 2 || !state.doc.topics.length) {
    box.classList.remove('visible');
    box.innerHTML = '';
    return;
  }
  const matches = state.doc.topics.filter(t =>
    t.title.toLowerCase().includes(q) || t.summary.toLowerCase().includes(q)
  ).slice(0, 4);

  if (!matches.length) {
    box.classList.remove('visible');
    box.innerHTML = '';
    return;
  }

  openSearchTray();
  box.innerHTML = `<div style="font-size:0.73rem;color:var(--text-muted);font-weight:700;">Argomenti trovati nel documento:</div>
    <div class="chip-row">${matches.map(t =>
      `<button type="button" class="chip chip-accent" onclick="readTopic('${t.id}')">🗂️ ${escapeHtml(t.title)}</button>`
    ).join('')}</div>`;
  box.classList.add('visible');
}

function findRelevantDocSnippets(query, maxChars = 3500) {
  if (!state.doc.text) return '';
  const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 2);
  if (!words.length) return state.doc.text.slice(0, maxChars);
  const scored = state.doc.blocks.map(b => {
    const lower = b.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (lower.includes(w)) score += 3;
    }
    return { b, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);

  let out = '';
  for (const item of scored.slice(0, 8)) {
    if ((out + '\n\n' + item.b).length > maxChars) break;
    out += (out ? '\n\n' : '') + item.b;
  }
  return out || state.doc.text.slice(0, Math.min(maxChars, 1800));
}

async function handleDefinitionSearch(e) {
  e.preventDefault();
  const term = document.getElementById('def-input').value.trim();
  if (!term) return showToast('Scrivi un termine o un argomento da cercare');

  const btn = document.getElementById('def-submit-btn');
  const useDoc = document.getElementById('def-use-doc').checked && !!state.doc.text;
  setBanner('def-banner', '', '');
  btn.disabled = true;
  btn.textContent = '⏳';

  try {
    const docContext = useDoc ? findRelevantDocSnippets(term, 3200) : '';
    const prompt = `Sei un tutor e dizionario enciclopedico preciso e chiaro in italiano.
Fornisci la definizione/spiegazione dell'argomento o termine: "${term}".
${docContext ? `\nContesto estratto dal documento dell'utente (includi anche eventuali dettagli letti da immagini o grafici se presenti):\n"""\n${docContext}\n"""\n` : ''}
Rispondi SOLO in JSON valido con questa struttura esatta:
{
  "termine": "Nome canonico del termine o argomento",
  "definizione": "Definizione chiara e concisa (1-2 frasi)",
  "spiegazione": "Spiegazione approfondita, contesto e punti chiave (3-5 frasi)",
  "esempio": "Un esempio pratico concreto d'uso",
  "correlati": ["termine 1", "termine 2", "termine 3", "termine 4"]
}`;

    const res = await callGemini(prompt, { json: true, temperature: 0.3 });
    const data = parseJsonLoose(res.text);

    document.getElementById('def-res-term').textContent = data.termine || term;
    document.getElementById('def-res-badge').textContent = useDoc ? `${res.model} • +Documento` : res.model;
    document.getElementById('def-res-main').textContent = data.definizione || '—';
    document.getElementById('def-res-deep').textContent = data.spiegazione || '—';
    document.getElementById('def-res-example').textContent = data.esempio || '—';
    const rel = Array.isArray(data.correlati) ? data.correlati : [];
    document.getElementById('def-res-related').innerHTML = rel.map(r =>
      `<button type="button" class="chip chip-accent" onclick="quickSearchDef('${escapeHtml(r).replace(/'/g, "\\'")}')">${escapeHtml(r)}</button>`
    ).join('');

    document.getElementById('def-result').classList.add('visible');
    closeSearchTray();
    saveDefHistory(term);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    openSearchTray();
    const localSnippet = state.doc.text ? findRelevantDocSnippets(term, 900) : '';
    let html = `<div>⚠️ <strong>${escapeHtml(err.message)}</strong></div>`;
    if (localSnippet && state.doc.text.toLowerCase().includes(term.toLowerCase())) {
      html += `<div style="font-size:0.83rem;background:var(--bg-surface-solid);color:var(--text);padding:10px;border-radius:9px;">
        <strong>Estratto trovato nel documento locale:</strong><br/>${escapeHtml(localSnippet)}
      </div>`;
    }
    html += `<div class="banner-actions">
      <button type="button" class="btn btn-sm btn-primary" onclick="closeSearchTray(); navigateTo('settings')">🔑 Vai a Impostazioni API</button>
    </div>`;
    setBanner('def-banner', 'warn', html);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Cerca';
  }
}

/* -------------------------------------------------------------------------
   7. MULTIMODAL IMAGE HELPERS & LOW-RAM STREAMING DOCUMENT LOADER
   ------------------------------------------------------------------------- */
function setDocProgress(pct, label) {
  const wrap = document.getElementById('doc-progress-wrap');
  if (!wrap) return;
  if (pct === null) {
    wrap.classList.remove('visible');
    return;
  }
  wrap.classList.add('visible');
  document.getElementById('doc-progress-fill').style.width = Math.min(100, Math.max(0, pct)) + '%';
  document.getElementById('doc-progress-pct').textContent = Math.round(pct) + '%';
  document.getElementById('doc-progress-label').textContent = label;
}

function cancelDocumentProcessing() {
  state.docCancelFlag = true;
  showToast('Annullamento caricamento in corso...');
}

function releaseCanvas(canvas, ctx) {
  try {
    if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
      canvas.width = 0;
      canvas.height = 0;
    }
  } catch (e) {}
}

function compressDataUrlToJpegBase64(dataUrl, maxDim = 900, quality = 0.64) {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        let canvas = null;
        let ctx = null;
        try {
          let w = img.naturalWidth || img.width || 1;
          let h = img.naturalHeight || img.height || 1;
          if (w > maxDim || h > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
          }
          canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          ctx = canvas.getContext('2d', { alpha: false });
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const out = canvas.toDataURL('image/jpeg', quality);
          releaseCanvas(canvas, ctx);
          resolve(out.split(',')[1] || '');
        } catch (e) {
          releaseCanvas(canvas, ctx);
          resolve('');
        }
      };
      img.onerror = () => resolve('');
      img.src = dataUrl;
    } catch (e) {
      resolve('');
    }
  });
}

async function analyzeSingleImageWithGeminiVision(label, base64) {
  if (!base64 || !state.apiKey) return '';
  const prompt = `Sei un assistente di studio specializzato nell'analisi di documenti, schemi, grafici, formule e pagine scansionate.
Analizza l'immagine allegata ("${label}"):
- Trascrivi fedelmente tutto il testo leggibile (titoli, didascalie, tabelle, formule, etichette).
- Descrivi in modo chiaro e didattico grafici, diagrammi, mappe concettuali, frecce e relazioni utili per creare quiz accurati.
Rispondi SOLO con il testo della trascrizione e spiegazione, senza preamboli.`;

  try {
    const res = await callGemini(prompt, {
      json: false,
      temperature: 0.2,
      images: [{ mimeType: 'image/jpeg', data: base64 }]
    });
    return (res.text || '').trim();
  } catch (err) {
    console.warn('Errore Gemini Vision su', label, err.message);
    return '';
  }
}

function setupDropzone() {
  const dz = document.getElementById('dropzone');
  const fi = document.getElementById('file-input');
  if (!dz || !fi) return;

  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => {
    e.preventDefault();
    e.stopPropagation();
    dz.classList.add('dragover');
  }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => {
    e.preventDefault();
    e.stopPropagation();
    dz.classList.remove('dragover');
  }));
  dz.addEventListener('drop', e => {
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileSelected(file);
  });
  fi.addEventListener('click', e => e.stopPropagation());
  fi.addEventListener('change', e => {
    e.stopPropagation();
    const file = e.target.files?.[0];
    if (file) handleFileSelected(file);
    fi.value = '';
  });
}

let __isProcessingFile = false;
function triggerFilePicker(e) {
  if (e) { e.preventDefault(); e.stopPropagation(); }
  if (__isProcessingFile) return showToast('Elaborazione file già in corso...');
  const fi = document.getElementById('file-input');
  if (fi) fi.click();
}

async function handleFileSelected(file) {
  if (__isProcessingFile) return;
  __isProcessingFile = true;
  state.docCancelFlag = false;

  try {
    state.apiKey = state.apiKey || safeStorageGet(STORAGE_KEYS.apiKey, '');
    updateApiBadge();
    setBanner('doc-banner', '', '');

    if (file.size > MAX_FILE_BYTES) {
      setBanner('doc-banner', 'err', `<div>❌ Il file pesa <strong>${formatBytes(file.size)}</strong> e supera il limite massimo di 200 MB.</div>`);
      return;
    }

    const ext = (file.name.split('.').pop() || '').toLowerCase();
    setDocProgress(5, `Apertura di ${file.name} (${formatBytes(file.size)})...`);

    let extracted = { text: '', imagesDetected: 0, imagesAnalyzed: 0, visionNotice: '' };

    if (['png', 'jpg', 'jpeg', 'webp'].includes(ext) || file.type.startsWith('image/')) {
      extracted = await extractStandaloneImage(file);
    } else if (ext === 'pdf') {
      extracted = await extractPdfTextAndImages(file);
    } else if (ext === 'docx') {
      extracted = await extractDocxTextAndImages(file);
    } else if (['txt', 'md', 'csv', 'json', 'log'].includes(ext) || file.type.startsWith('text/')) {
      setDocProgress(35, 'Lettura testo locale...');
      extracted.text = await file.text();
    } else {
      throw new Error(`Formato .${ext} non supportato. Usa PDF, DOCX, TXT, MD, CSV o immagini PNG/JPG/WEBP.`);
    }

    if (state.docCancelFlag) {
      setDocProgress(null);
      setBanner('doc-banner', 'info', '<div>⏹️ Caricamento documento annullato.</div>');
      return;
    }

    if (!extracted.text || extracted.text.trim().length < 20) {
      throw new Error('Impossibile estrarre testo leggibile dal file. Se è un PDF scansionato o un\'immagine, attiva "Leggi anche immagini" e inserisci la chiave API Gemini in Impostazioni.');
    }

    await finalizeDocumentLoad(file.name, file.size, extracted.text, extracted.imagesDetected, extracted.imagesAnalyzed, extracted.visionNotice);
  } catch (err) {
    setDocProgress(null);
    setBanner('doc-banner', 'err', `
      <div>❌ ${escapeHtml(err && err.message ? err.message : 'Errore imprevisto durante la lettura del file.')}</div>
      <div class="banner-actions">
        <button type="button" class="btn btn-sm" onclick="navigateTo('home')">🏠 Torna alla Home</button>
      </div>`);
  } finally {
    __isProcessingFile = false;
    state.docCancelFlag = false;
    updateApiBadge();
  }
}

async function extractStandaloneImage(file) {
  if (!state.apiKey) {
    throw new Error('Per leggere una foto o immagine serve la chiave API Gemini (vai in Impostazioni → Chiave API Gemini).');
  }
  setDocProgress(25, 'Compressione sicura immagine...');
  const blobUrl = URL.createObjectURL(file);
  let base64 = '';
  try {
    base64 = await compressDataUrlToJpegBase64(blobUrl, 1024, 0.72);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
  setDocProgress(55, 'Gemini Vision: lettura immagine...');
  const desc = await analyzeSingleImageWithGeminiVision(file.name, base64);
  base64 = '';
  return {
    text: desc ? `ANALISI VISIVA IMMAGINE: ${file.name}\n\n${desc}` : '',
    imagesDetected: 1,
    imagesAnalyzed: desc ? 1 : 0,
    visionNotice: ''
  };
}

async function openPdfSafe(file, textOnlyMode = false) {
  if (typeof pdfjsLib === 'undefined') {
    throw new Error('Libreria PDF.js non ancora caricata. Controlla la connessione internet e riprova.');
  }
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  const baseOpts = {
    disableAutoFetch: true,
    disableStream: true,
    rangeChunkSize: 65536,
    isEvalSupported: false,
    disableFontFace: textOnlyMode,
    useSystemFonts: true,
    stopAtErrors: false,
    maxImageSize: textOnlyMode ? 1 : 589824 // 768x768 max in vision mode; blocco immagini in solo-testo
  };

  // Metodo 1 (migliore per RAM su iOS/mobile fino a 200 MB): PDFDataRangeTransport su file.slice()
  if (typeof pdfjsLib.PDFDataRangeTransport === 'function' && file.size > 0) {
    try {
      const initLen = Math.min(65536, file.size);
      const initBuf = await file.slice(0, initLen).arrayBuffer();
      const transport = new pdfjsLib.PDFDataRangeTransport(file.size, new Uint8Array(initBuf));
      transport.requestDataRange = (begin, end) => {
        file.slice(begin, end).arrayBuffer().then((buf) => {
          transport.onDataRange(begin, new Uint8Array(buf));
        }).catch((err) => {
          console.warn('Range slice error:', err);
        });
      };
      const pdf = await pdfjsLib.getDocument({ ...baseOpts, range: transport, length: file.size }).promise;
      return { pdf, cleanupUrl: () => {} };
    } catch (rangeErr) {
      console.warn('PDFDataRangeTransport fallback:', rangeErr.message);
    }
  }

  // Metodo 2: Blob URL (evita duplicazione ArrayBuffer)
  const blobUrl = URL.createObjectURL(file);
  try {
    const pdf = await pdfjsLib.getDocument({ ...baseOpts, url: blobUrl, disableRange: true }).promise;
    return { pdf, cleanupUrl: () => URL.revokeObjectURL(blobUrl) };
  } catch (firstErr) {
    console.warn('PDF worker fallback su main thread:', firstErr.message);
    try {
      const pdf = await pdfjsLib.getDocument({ ...baseOpts, url: blobUrl, disableRange: true, disableWorker: true }).promise;
      return { pdf, cleanupUrl: () => URL.revokeObjectURL(blobUrl) };
    } catch (secondErr) {
      URL.revokeObjectURL(blobUrl);
      if (file.size > 35 * 1024 * 1024) {
        throw new Error('Impossibile aprire questo PDF molto grande sul dispositivo corrente. Prova a dividerlo o convertirlo in testo.');
      }
      const buf = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ ...baseOpts, data: new Uint8Array(buf), disableWorker: true }).promise;
      return { pdf, cleanupUrl: () => {} };
    }
  }
}

async function extractPdfTextAndImages(file) {
  const inspectImages = !!state.visionEnabled;
  setDocProgress(8, inspectImages ? 'Apertura PDF in streaming (testo + immagini)...' : 'Apertura PDF in modalità leggera (solo testo)...');
  const { pdf, cleanupUrl } = await openPdfSafe(file, !inspectImages);

  try {
    const total = pdf.numPages;
    const pages = new Array(total);
    const scannedPageNums = [];
    const imagePageNums = [];
    const limit = state.maxVisionItems;

    const imgOps = inspectImages ? new Set([
      pdfjsLib.OPS.paintImageXObject,
      pdfjsLib.OPS.paintInlineImageXObject,
      pdfjsLib.OPS.paintImageMaskXObject,
      pdfjsLib.OPS.paintJpegXObject
    ].filter(v => v !== undefined)) : null;

    for (let i = 1; i <= total; i++) {
      if (state.docCancelFlag) return { text: '', imagesDetected: 0, imagesAnalyzed: 0, visionNotice: '' };

      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      let lastY = null;
      let pageText = '';
      for (const item of content.items) {
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
          pageText += (Math.abs(y - lastY) > 18 ? '\n\n' : '\n');
        } else if (pageText && !pageText.endsWith(' ') && !pageText.endsWith('\n')) {
          pageText += ' ';
        }
        pageText += item.str;
        lastY = y;
      }
      const trimmed = pageText.trim();
      pages[i - 1] = trimmed;

      // CRITICO: se visionEnabled è OFF, NON chiamare MAI getOperatorList()!
      // Anche con vision ON, smetti di ispezionare operatorList appena raggiunta la quota utile
      if (inspectImages) {
        if (trimmed.length < 75) {
          scannedPageNums.push(i);
        } else if (scannedPageNums.length + imagePageNums.length < limit) {
          try {
            const opList = await page.getOperatorList();
            for (let k = 0; k < opList.fnArray.length; k++) {
              if (imgOps.has(opList.fnArray[k])) {
                imagePageNums.push(i);
                break;
              }
            }
          } catch (e) {}
        }
      }

      try { page.cleanup(); } catch (e) {}
      if (i % 6 === 0) {
        try { await pdf.cleanup(); } catch (e) {}
      }

      if (i % 3 === 0 || i === total) {
        const pct = 8 + (i / total) * (inspectImages ? 44 : 74);
        setDocProgress(pct, `Estrazione testo PDF: pagina ${i} di ${total}...`);
        await new Promise(r => setTimeout(r, 0));
      }
    }

    const candidatePages = inspectImages ? [...scannedPageNums, ...imagePageNums] : [];
    const imagesDetected = candidatePages.length;
    let imagesAnalyzed = 0;
    let visionNotice = '';

    if (inspectImages && imagesDetected > 0) {
      if (!state.apiKey) {
        visionNotice = `Rilevate ${imagesDetected} pagine con immagini/grafici o scansionate: inserisci la chiave API Gemini in Impostazioni per farle leggere automaticamente.`;
      } else {
        const pagesToAnalyze = candidatePages.slice(0, limit);

        // Rendering STRICTLY 1 pagina alla volta a max 768px per prevenire crash RAM su iPhone/Safari
        for (let idx = 0; idx < pagesToAnalyze.length; idx++) {
          if (state.docCancelFlag) break;
          const pNum = pagesToAnalyze[idx];
          const pct = 54 + ((idx + 0.3) / pagesToAnalyze.length) * 28;
          setDocProgress(pct, `Gemini Vision: pagina ${pNum} (${idx + 1} di ${pagesToAnalyze.length})...`);

          let b64 = '';
          let canvas = null;
          let ctx = null;
          try {
            const page = await pdf.getPage(pNum);
            const baseVp = page.getViewport({ scale: 1 });
            const maxSide = Math.max(baseVp.width, baseVp.height) || 1;
            const targetScale = Math.min(1.1, 768 / maxSide);
            const vp = page.getViewport({ scale: Math.max(0.5, targetScale) });

            canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(vp.width));
            canvas.height = Math.max(1, Math.round(vp.height));
            ctx = canvas.getContext('2d', { alpha: false });
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            await page.render({ canvasContext: ctx, viewport: vp }).promise;
            b64 = canvas.toDataURL('image/jpeg', 0.60).split(',')[1] || '';

            releaseCanvas(canvas, ctx);
            canvas = null; ctx = null;
            try { page.cleanup(); } catch (e) {}
            try { await pdf.cleanup(); } catch (e) {}
          } catch (e) {
            releaseCanvas(canvas, ctx);
            console.warn('Render saltato pagina', pNum, e);
          }

          if (b64) {
            const desc = await analyzeSingleImageWithGeminiVision(`Pagina ${pNum}`, b64);
            b64 = '';
            if (desc) {
              imagesAnalyzed++;
              const cur = pages[pNum - 1] || '';
              pages[pNum - 1] = (cur ? cur + '\n\n' : '') + `[CONTENUTO VISIVO / IMMAGINI — Pagina ${pNum}]\n${desc}`;
            }
          }
          await new Promise(r => setTimeout(r, 80));
        }

        if (imagesDetected > limit) {
          visionNotice = `Analizzate ${imagesAnalyzed} pagine visive su ${imagesDetected} rilevate (limite anti-crash: ${limit}; modificabile in Impostazioni).`;
        }
      }
    }

    return {
      text: pages.filter(Boolean).join('\n\n'),
      imagesDetected,
      imagesAnalyzed,
      visionNotice
    };
  } finally {
    try { await pdf.cleanup(); } catch (e) {}
    try { await pdf.destroy(); } catch (e) {}
    try { cleanupUrl(); } catch (e) {}
  }
}

async function extractDocxTextAndImages(file) {
  if (typeof mammoth === 'undefined') {
    throw new Error('Libreria Mammoth (DOCX) non ancora caricata. Controlla la connessione internet e riprova.');
  }
  setDocProgress(22, 'Decodifica documento DOCX...');
  const arrayBuffer = await file.arrayBuffer();
  const rawRes = await mammoth.extractRawText({ arrayBuffer });
  let text = rawRes.value || '';

  let imagesDetected = 0;
  let imagesAnalyzed = 0;
  let visionNotice = '';

  if (state.visionEnabled) {
    const visualBlocks = [];
    const limit = state.maxVisionItems;
    try {
      setDocProgress(42, 'Ricerca immagini incorporate nel DOCX...');
      let imgCounter = 0;
      await mammoth.convertToHtml({ arrayBuffer }, {
        convertImage: mammoth.images.imgElement(async (image) => {
          try {
            if (state.docCancelFlag) return { src: '' };
            const mime = image.contentType || 'image/png';
            if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(mime)) return { src: '' };
            imgCounter++;
            // NON leggere i byte in RAM oltre il limite di sicurezza o senza API key!
            if (imgCounter > limit || !state.apiKey) return { src: '' };
            const b64Raw = await image.read('base64');
            if (!b64Raw || b64Raw.length < 4000) return { src: '' };
            setDocProgress(48 + (imgCounter / limit) * 32, `Gemini Vision: immagine DOCX ${imgCounter} di max ${limit}...`);
            const compressed = await compressDataUrlToJpegBase64(`data:${mime};base64,${b64Raw}`, 840, 0.62);
            if (compressed) {
              const desc = await analyzeSingleImageWithGeminiVision(`Immagine DOCX ${imgCounter}`, compressed);
              if (desc) {
                imagesAnalyzed++;
                visualBlocks.push(`[Immagine DOCX ${imgCounter}]\n${desc}`);
              }
            }
            await new Promise(r => setTimeout(r, 60));
          } catch (e) {}
          return { src: '' };
        })
      });
      imagesDetected = imgCounter;
    } catch (e) {
      console.warn('Estrazione immagini DOCX non riuscita:', e);
    }

    if (imagesDetected > 0) {
      if (!state.apiKey) {
        visionNotice = `Rilevate ${imagesDetected} immagini incorporate nel file Word: inserisci la chiave API Gemini in Impostazioni per farle leggere automaticamente.`;
      } else {
        if (visualBlocks.length) {
          text += `\n\nCONTENUTI VISIVI, IMMAGINI E GRAFICI DEL DOCUMENTO\n\n` + visualBlocks.join('\n\n');
        }
        if (imagesDetected > limit) {
          visionNotice = `Analizzate ${imagesAnalyzed} immagini su ${imagesDetected} rilevate nel DOCX (limite anti-crash: ${limit}).`;
        }
      }
    }
  }

  return { text, imagesDetected, imagesAnalyzed, visionNotice };
}

async function processPastedText() {
  const title = document.getElementById('paste-title').value.trim() || 'Appunti Incollati.txt';
  const content = document.getElementById('paste-content').value.trim();
  if (content.length < 40) return showToast('Incolla almeno qualche frase di testo');
  closeModal('paste-modal');
  await finalizeDocumentLoad(title, new Blob([content]).size, content, 0, 0, '');
}

async function loadDemoAndOpenDoc() {
  navigateTo('doc');
  await loadDemoDocument();
}

async function loadDemoDocument() {
  const demo = `LA RIVOLUZIONE INDUSTRIALE E LE TRASFORMAZIONI ECONOMICHE
La Prima Rivoluzione Industriale ebbe inizio in Gran Bretagna nella seconda metà del XVIII secolo, trasformando profondamente un'economia prevalentemente agricola e artigianale in un sistema industriale fondato sulle macchine e sulle fabbriche. Fattori determinanti furono la disponibilità di carbone e ferro, l'accumulazione di capitali commerciali, la stabilità politica e la rivoluzione agricola che liberò manodopera verso le città.

L'invenzione della macchina a vapore perfezionata da James Watt nel 1769 permise di svincolare gli stabilimenti dai corsi d'acqua e di applicare l'energia termica sia al settore tessile sia ai trasporti, favorendo la nascita delle ferrovie e della navigazione a vapore. Inoltre, il sistema di fabbrica introdusse la divisione del lavoro e orari rigorosi, modificando radicalmente la vita quotidiana degli operai.

LA TERMODINAMICA E I PRINCIPI DELL'ENERGIA
La termodinamica è la branca della fisica che studia gli scambi di energia sotto forma di calore e lavoro tra un sistema e l'ambiente circostante. Il Primo Principio della Termodinamica sancisce la conservazione dell'energia: l'energia non si crea né si distrugge, ma si trasforma da una forma all'altra, esprimendosi nella relazione ΔU = Q - L.

Il Secondo Principio della Termodinamica introduce il concetto di entropia, stabilendo che nei processi spontanei di un sistema isolato il disordine complessivo tende ad aumentare e non è possibile convertire integralmente il calore assorbito da un'unica sorgente in lavoro meccanico. Pertanto, ogni macchina termica reale possiede un rendimento inferiore al 100%, limitato dal ciclo ideale di Carnot.

L'INTELLIGENZA ARTIFICIALE E LE RETI NEURALI MODERNE
L'intelligenza artificiale comprende le tecnologie informatiche capaci di eseguire compiti associati all'intelligenza umana, come il riconoscimento di immagini, la comprensione del linguaggio naturale e il supporto alle decisioni. Nel machine learning gli algoritmi apprendono schemi statistici direttamente dai dati senza essere programmati esplicitamente con regole rigide per ogni caso.

Le reti neurali profonde (deep learning) e l'architettura Transformer hanno rivoluzionato l'elaborazione del linguaggio naturale grazie al meccanismo di attenzione (self-attention), che consente ai modelli di pesare le relazioni tra tutte le parole di un testo contemporaneamente. Di conseguenza, i Large Language Models moderni possono riassumere documenti complessi, generare codice e rispondere a domande articolate con elevata coerenza contestuale.`;
  await finalizeDocumentLoad('Guida_Demo_Multidisciplinare.txt', new Blob([demo]).size, demo, 0, 0, '');
  showToast('Documento demo caricato! Argomenti e Quiz IA sbloccati.');
}

function resetDocument() {
  state.doc = { name: '', size: 0, text: '', words: 0, imagesDetected: 0, imagesAnalyzed: 0, blocks: [], topics: [] };
  document.getElementById('doc-stats-section').style.display = 'none';
  document.getElementById('reanalyze-btn').disabled = true;
  document.getElementById('topics-grid').innerHTML = '';
  document.getElementById('topics-empty').style.display = 'block';
  setBanner('doc-banner', '', '');
  populateQuizScopeDropdown();
  updateDocMenuState();
  updateLiveTopicMatches();
  showToast('Documento rimosso');
}

/* -------------------------------------------------------------------------
   8. SEMANTIC TOPIC SPLITTER — REAL NAMES & COMPLETE CONCEPTS ONLY
   ------------------------------------------------------------------------- */
const STOPWORDS_IT = new Set([
  'il','lo','la','i','gli','le','un','uno','una','di','a','da','in','con','su','per','tra','fra',
  'del','dello','della','dei','degli','delle','al','allo','alla','ai','agli','alle','dal','dallo','dalla',
  'nel','nello','nella','nei','negli','nelle','sul','sullo','sulla','sui','sugli','sulle','col','coi',
  'che','cui','non','più','come','anche','sono','essere','stato','stata','stati','state','era','erano',
  'questo','questa','questi','queste','quello','quella','quelli','quelle','tutto','tutta','tutti','tutte',
  'ogni','molto','molta','molti','molte','altro','altra','altri','altre','stesso','stessa','solo','sola',
  'suo','sua','suoi','sue','loro','nostro','nostra','vostro','vostra','mio','mia','tuo','tua','chi','cosa',
  'dove','quando','perché','quindi','inoltre','tuttavia','infatti','però','oppure','cioè','ovvero','mentre',
  'dopo','prima','verso','senza','sotto','sopra','dentro','fuori','attraverso','durante','secondo','parte',
  'modo','caso','fatto','tempo','anni','anno','può','possono','deve','devono','viene','vengono','hanno',
  'aveva','avevano','fosse','siano','sarebbe','tramite','circa','quasi','sempre','spesso','mai',
  'the','and','for','with','that','this','from','are','was','were','have','has','had','not','but','can'
]);

const CONTINUATION_REGEX = /^(inoltre|tuttavia|quindi|pertanto|dunque|infatti|perci[oò]|cio[eè]|ovvero|ma\b|per[oò]\b|anche\b|oppure|in particolare|ad esempio|per esempio|in conclusione|conseguentemente|di conseguenza|d'altra parte|allo stesso modo|analogamente|invece|nondimeno|ciononostante|cos[iì]\b|e\b|o\b|n[eé]\b|ossia|quali\b|tali\b|tale\b|esso\b|essa\b|essi\b|esse\b|questo\b|questa\b|questi\b|queste\b|[a-zàèéìòù])/i;

function cleanAndReconstructText(raw) {
  let t = String(raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  t = t.replace(/([a-zàèéìòùA-ZÀÈÉÌÒÙ])-\n([a-zàèéìòù])/g, '$1$2');
  t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return t.trim();
}

function splitIntoAtomicBlocks(cleanText) {
  const rawParas = cleanText.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
  const blocks = [];

  for (const p of rawParas) {
    const lines = p.split('\n').map(l => l.trim()).filter(Boolean);
    let acc = '';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const isHeadingLike = isLikelyHeading(line);
      const isListLike = /^([-•*▪]|\d+[.)]|[a-z][.)])\s+/.test(line);

      if (isHeadingLike) {
        if (acc) { blocks.push(acc.trim()); acc = ''; }
        blocks.push(line);
      } else if (isListLike && acc) {
        acc += '\n' + line;
      } else {
        acc = acc ? (acc + ' ' + line) : line;
      }
    }
    if (acc) blocks.push(acc.trim());
  }

  const normalized = [];
  for (const b of blocks) {
    if (b.length > 1800) {
      const sentences = b.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [b];
      let buf = '';
      for (const s of sentences) {
        if ((buf + s).length > 1100 && buf.trim()) {
          normalized.push(buf.trim());
          buf = s;
        } else {
          buf += s;
        }
      }
      if (buf.trim()) normalized.push(buf.trim());
    } else {
      normalized.push(b);
    }
  }
  return normalized.filter(b => b.length > 0);
}

function isLikelyHeading(line) {
  if (!line || line.length < 4 || line.length > 115) return false;
  if (/[.?!;]$/.test(line) && !/^(capitolo|sezione|modulo|parte|unità|\d+\.)/i.test(line)) return false;
  if (/^#{1,4}\s+/.test(line)) return true;
  if (/^(capitolo|parte|modulo|unità|sezione|tema|argomento)\s+[0-9ivxlcdm]+/i.test(line)) return true;
  if (/^\d+(\.\d+)*\s+[A-ZÀÈÉÌÒÙ]/.test(line)) return true;
  const letters = line.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  if (letters.length >= 6 && letters === letters.toUpperCase() && line.split(/\s+/).length <= 14) return true;
  return false;
}

function cleanHeadingText(h) {
  return h.replace(/^#{1,6}\s*/, '').replace(/\s+/g, ' ').trim();
}

function blockEndsSentence(block) {
  const trimmed = block.trim();
  return /[.!?:»"')\]]$/.test(trimmed);
}

function blockStartsAsContinuation(block) {
  const trimmed = block.trim();
  if (!trimmed || isLikelyHeading(trimmed)) return false;
  if (/^[a-zàèéìòù]/.test(trimmed)) return true;
  if (CONTINUATION_REGEX.test(trimmed)) return true;
  if (/^([-•*▪]|[2-9]\.|[b-z]\))\s+/i.test(trimmed)) return true;
  return false;
}

function refineBoundariesToCompleteConcepts(blocks, rawRanges) {
  if (!rawRanges.length) return [];
  const n = blocks.length;
  const ranges = rawRanges.map(r => ({ ...r })).sort((a, b) => a.start - b.start);

  ranges[0].start = 0;
  for (let i = 0; i < ranges.length - 1; i++) {
    let end = Math.max(ranges[i].start, Math.min(n - 2, ranges[i].end));
    let shifts = 0;
    const maxShift = Math.min(6, Math.max(0, ranges[i + 1].end - end));
    while (end < n - 2 && shifts < maxShift) {
      const curBlock = blocks[end];
      const nextBlock = blocks[end + 1];
      if (isLikelyHeading(nextBlock)) break;
      const curIncomplete = !blockEndsSentence(curBlock) && !isLikelyHeading(curBlock);
      const nextContinues = blockStartsAsContinuation(nextBlock);
      if (curIncomplete || nextContinues) {
        end++;
        shifts++;
      } else {
        break;
      }
    }
    ranges[i].end = end;
    ranges[i + 1].start = end + 1;
  }
  ranges[ranges.length - 1].end = n - 1;
  return ranges.filter(r => r.start <= r.end && r.start < n);
}

function formatTitleCaseIfAllCaps(str) {
  const letters = str.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  if (letters && letters === letters.toUpperCase()) {
    return str.toLowerCase().replace(/(^|\s)([a-zàèéìòù])/g, (m, sp, ch) => sp + ch.toUpperCase());
  }
  return str;
}

function isGenericTitle(title) {
  if (!title || title.trim().length < 4) return true;
  return /^(sezione|argomento|parte|capitolo|documento|blocco|topic)\s*#?\d*$/i.test(title.trim());
}

function extractDescriptiveTitleLocally(blocksSubset) {
  const first = (blocksSubset[0] || '').trim();
  if (isLikelyHeading(first)) {
    const cleaned = cleanHeadingText(first);
    if (!/^(sezione|argomento|parte|capitolo)\s*\d+$/i.test(cleaned) && cleaned.length >= 4) {
      return formatTitleCaseIfAllCaps(cleaned);
    }
  }
  for (let i = 0; i < Math.min(2, blocksSubset.length); i++) {
    if (isLikelyHeading(blocksSubset[i])) {
      const cleaned = cleanHeadingText(blocksSubset[i]);
      if (cleaned.length >= 5) return formatTitleCaseIfAllCaps(cleaned);
    }
  }

  const text = blocksSubset.slice(0, 12).join(' ');
  const tokens = text
    .toLowerCase()
    .replace(/[^a-zàèéìòù0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 4 && !STOPWORDS_IT.has(w) && !/^\d+$/.test(w));

  const freq = new Map();
  for (const w of tokens) freq.set(w, (freq.get(w) || 0) + 1);

  const properMatches = text.match(/\b[A-ZÀÈÉÌÒÙ][a-zàèéìòù]{3,}(?:\s+[A-ZÀÈÉÌÒÙ][a-zàèéìòù]{3,})?\b/g) || [];
  for (const pm of properMatches) {
    const key = pm.toLowerCase();
    if (!STOPWORDS_IT.has(key)) freq.set(key, (freq.get(key) || 0) + 1.8);
  }

  const topTerms = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));

  if (topTerms.length >= 2) return `${topTerms[0]} e ${topTerms[1]}${topTerms[2] ? ': ' + topTerms[2] : ''}`;
  if (topTerms.length === 1) return `Approfondimento su ${topTerms[0]}`;
  return first.split(/[.!?:]/)[0].trim().slice(0, 58) || 'Concetti Principali del Testo';
}

function buildLocalTopics(blocks, targetCountSetting = 'auto') {
  const n = blocks.length;
  if (n === 0) return [];

  const headingIndices = [];
  for (let i = 0; i < n; i++) {
    if (isLikelyHeading(blocks[i])) headingIndices.push(i);
  }

  let rawRanges = [];
  const approxWords = state.doc.words || countWordsFast(blocks.join(' '));
  const desired = targetCountSetting === 'auto'
    ? Math.min(10, Math.max(2, Math.round(approxWords / 350)))
    : parseInt(targetCountSetting, 10);

  // Usa gli heading rilevati solo se sono in numero ragionevole (evita esplosione DOM su PDF lunghi)
  if (headingIndices.length >= 2 && headingIndices.length <= 15 && targetCountSetting === 'auto') {
    if (headingIndices[0] > 0) headingIndices.unshift(0);
    for (let i = 0; i < headingIndices.length; i++) {
      const start = headingIndices[i];
      const end = (i < headingIndices.length - 1) ? headingIndices[i + 1] - 1 : n - 1;
      if (start <= end) rawRanges.push({ start, end });
    }
  } else {
    const count = Math.min(desired, n);
    const step = Math.ceil(n / count);
    for (let i = 0; i < count; i++) {
      const start = i * step;
      const end = (i === count - 1) ? n - 1 : Math.min(n - 1, (i + 1) * step - 1);
      if (start <= end) rawRanges.push({ start, end });
    }
  }

  const cleanRanges = refineBoundariesToCompleteConcepts(blocks, rawRanges);
  return cleanRanges.map((r, idx) => {
    const subset = blocks.slice(r.start, r.end + 1);
    const text = subset.join('\n\n');
    const title = extractDescriptiveTitleLocally(subset);
    const summarySource = subset.find(b => !isLikelyHeading(b)) || subset[0] || '';
    const summary = summarySource.slice(0, 190) + (summarySource.length > 190 ? '…' : '');
    return {
      id: 'topic_' + (idx + 1),
      title,
      summary,
      text,
      words: countWordsFast(text),
      startBlock: r.start,
      endBlock: r.end
    };
  });
}

async function buildGeminiTopics(blocks, targetCountSetting = 'auto') {
  const totalBlocks = blocks.length;
  const stride = totalBlocks > 120 ? Math.ceil(totalBlocks / 100) : 1;
  const previews = [];
  for (let i = 0; i < totalBlocks; i += stride) {
    const snippet = blocks[i].replace(/\s+/g, ' ').slice(0, 170);
    previews.push(`[${i}] ${snippet}`);
  }

  const countInstr = targetCountSetting === 'auto'
    ? 'Individua un numero naturale di macro-argomenti (tra 2 e 10 a seconda della lunghezza e varietà del testo).'
    : `Dividi il documento in circa ${targetCountSetting} macro-argomenti coerenti.`;

  const prompt = `Sei un editor esperto. Analizza questi blocchi numerati (da 0 a ${totalBlocks - 1}) estratti da un documento (inclusi eventuali blocchi letti da immagini/grafici) e raggruppali in macro-argomenti semantici COMPLETI.

REGOLE FONDAMENTALI:
1. ${countInstr}
2. Ogni macro-argomento DEVE avere un titolo descrittivo reale e specifico in italiano (VIETATO usare titoli generici come "Sezione 1", "Argomento 2", "Parte 1").
3. I tagli (startBlock -> endBlock) devono avvenire SOLO quando un argomento/concetto è del tutto concluso, MAI spezzando un concetto a metà.
4. Gli intervalli devono coprire l'intero documento da 0 a ${totalBlocks - 1} senza sovrapposizioni.

BLOCCHI DEL DOCUMENTO:
${previews.join('\n')}

Rispondi SOLO in JSON valido:
{
  "topics": [
{
  "title": "Titolo descrittivo reale dell'argomento",
  "summary": "Breve sintesi (1-2 frasi) dei concetti coperti",
  "startBlock": 0,
  "endBlock": 4
}
  ]
}`;

  const res = await callGemini(prompt, { json: true, temperature: 0.25 });
  const parsed = parseJsonLoose(res.text);
  const list = Array.isArray(parsed.topics) ? parsed.topics : (Array.isArray(parsed) ? parsed : []);
  if (!list.length) throw new Error('Nessun argomento restituito da Gemini.');

  const rawRanges = list.map(t => ({
    start: Math.max(0, Math.min(totalBlocks - 1, parseInt(t.startBlock, 10) || 0)),
    end: Math.max(0, Math.min(totalBlocks - 1, parseInt(t.endBlock, 10) || 0)),
    title: (t.title || '').trim(),
    summary: (t.summary || '').trim()
  }));

  const refined = refineBoundariesToCompleteConcepts(blocks, rawRanges);
  return refined.map((r, idx) => {
    const subset = blocks.slice(r.start, r.end + 1);
    const text = subset.join('\n\n');
    const finalTitle = isGenericTitle(r.title) ? extractDescriptiveTitleLocally(subset) : r.title;
    const fallbackSum = (subset.find(b => !isLikelyHeading(b)) || subset[0] || '').slice(0, 180);
    return {
      id: 'topic_' + (idx + 1),
      title: finalTitle,
      summary: r.summary || (fallbackSum + '…'),
      text,
      words: countWordsFast(text),
      startBlock: r.start,
      endBlock: r.end
    };
  });
}

async function finalizeDocumentLoad(name, size, rawText, imagesDetected = 0, imagesAnalyzed = 0, visionNotice = '') {
  setDocProgress(84, 'Ricostruzione testo e blocchi semantici...');
  const cleanText = cleanAndReconstructText(rawText);
  const blocks = splitIntoAtomicBlocks(cleanText);
  const words = countWordsFast(cleanText);

  state.doc = { name, size, text: cleanText, words, imagesDetected, imagesAnalyzed, blocks, topics: [] };

  setDocProgress(90, state.apiKey ? 'Analisi macro-argomenti con Gemini...' : 'Analisi macro-argomenti in locale...');
  await runTopicSegmentation('auto');

  setDocProgress(100, 'Documento pronto!');
  setTimeout(() => setDocProgress(null), 650);

  document.getElementById('stat-filename').textContent = name;
  document.getElementById('stat-size').textContent = formatBytes(size);
  document.getElementById('stat-words').textContent = words.toLocaleString('it-IT');
  document.getElementById('stat-images').textContent = imagesDetected > 0 ? `${imagesAnalyzed}/${imagesDetected}` : '0';
  document.getElementById('stat-topics').textContent = state.doc.topics.length;
  document.getElementById('doc-stats-section').style.display = 'block';
  document.getElementById('reanalyze-btn').disabled = false;

  if (visionNotice) {
    setBanner('doc-banner', 'info', `<div>🖼️ ${escapeHtml(visionNotice)}</div>`);
  }

  updateDocMenuState();
  updateLiveTopicMatches();
  showToast(`Pronto! ${state.doc.topics.length} argomenti${imagesAnalyzed ? ` • ${imagesAnalyzed} immagini lette` : ''}`);
}

async function runTopicSegmentation(targetCount) {
  let topics = [];
  let usedGemini = false;
  if (state.apiKey) {
    try {
      topics = await buildGeminiTopics(state.doc.blocks, targetCount);
      usedGemini = true;
    } catch (err) {
      console.warn('Fallback locale argomenti:', err.message);
      topics = buildLocalTopics(state.doc.blocks, targetCount);
      setBanner('doc-banner', 'warn', `<div>ℹ️ Argomenti estratti in modalità locale (${escapeHtml(err.message)}).</div>`);
    }
  } else {
    topics = buildLocalTopics(state.doc.blocks, targetCount);
  }

  state.doc.topics = topics;
  document.getElementById('stat-topics').textContent = topics.length;
  renderTopicsGrid(usedGemini);
  populateQuizScopeDropdown();
  updateDocMenuState();
}

async function reanalyzeTopics() {
  if (!state.doc.blocks.length) return;
  const btn = document.getElementById('reanalyze-btn');
  const target = document.getElementById('reanalyze-count').value;
  btn.disabled = true;
  btn.textContent = '⏳ Analisi...';
  try {
    await runTopicSegmentation(target);
    showToast(`Rilevati ${state.doc.topics.length} macro-argomenti!`);
  } finally {
    btn.disabled = false;
    btn.textContent = '🔄 Rianalizza';
  }
}

function renderTopicsGrid(usedGemini) {
  const grid = document.getElementById('topics-grid');
  const empty = document.getElementById('topics-empty');
  if (!state.doc.topics.length) {
    grid.innerHTML = '';
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';
  const totalWords = Math.max(1, state.doc.words);

  grid.innerHTML = state.doc.topics.map((t, idx) => {
    const pct = Math.max(1, Math.round((t.words / totalWords) * 100));
    return `
    <article class="topic-card">
      <div>
        <div class="topic-index">Macro-Argomento ${idx + 1} ${usedGemini ? '• Gemini' : '• Locale'}</div>
        <h3 class="topic-title">${escapeHtml(t.title)}</h3>
        <p class="topic-summary">${escapeHtml(t.summary)}</p>
      </div>
      <div>
        <div class="topic-meta" style="margin-bottom:10px;">
          <span>📝 ${t.words.toLocaleString('it-IT')} parole</span>
          <span>📊 ${pct}% del doc</span>
        </div>
        <div class="topic-actions">
          <button class="btn btn-sm btn-primary" type="button" onclick="launchTopicQuiz('${t.id}')">🧠 Quiz</button>
          <button class="btn btn-sm" type="button" onclick="readTopic('${t.id}')">👁️ Leggi</button>
          <button class="btn btn-sm" type="button" onclick="downloadTopic('${t.id}', 'txt')">.txt</button>
          <button class="btn btn-sm" type="button" onclick="downloadTopic('${t.id}', 'md')">.md</button>
        </div>
      </div>
    </article>`;
  }).join('');
}

function readTopic(id) {
  const t = state.doc.topics.find(x => x.id === id);
  if (t) openReaderModal(t.title, t.text);
}

function downloadTopic(id, ext) {
  const t = state.doc.topics.find(x => x.id === id);
  if (!t) return;
  const slug = t.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id;
  const content = ext === 'md' ? `# ${t.title}\n\n> ${t.summary}\n\n${t.text}` : `${t.title}\n${'='.repeat(t.title.length)}\n\n${t.text}`;
  downloadTextFile(`${slug}.${ext}`, content);
  showToast(`Scaricato ${slug}.${ext}`);
}

function launchTopicQuiz(id) {
  document.getElementById('quiz-scope').value = id;
  navigateTo('quiz');
  showToast('Argomento selezionato per il quiz!');
}

function populateQuizScopeDropdown() {
  const sel = document.getElementById('quiz-scope');
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = '<option value="all">Tutto il documento</option>' +
    state.doc.topics.map(t => `<option value="${t.id}">${escapeHtml(t.title)} (${t.words} parole)</option>`).join('');
  if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
}

/* -------------------------------------------------------------------------
   9. QUIZ GENERATOR (10, 20, 50, CUSTOM 1-100, BATCHING BY 10 + OFFLINE)
   ------------------------------------------------------------------------- */
function selectQuizCount(val) {
  state.quizConfig.count = val;
  document.querySelectorAll('#quiz-count-pills .pill-btn').forEach(b =>
    b.classList.toggle('active', String(b.dataset.count) === String(val))
  );
  document.getElementById('custom-count-wrap').style.display = val === 'custom' ? 'block' : 'none';
}

function selectQuizDiff(diff) {
  state.quizConfig.difficulty = diff;
  document.querySelectorAll('#quiz-diff-pills .pill-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.diff === diff)
  );
}

function getDesiredQuizCount() {
  if (state.quizConfig.count === 'custom') {
    const n = parseInt(document.getElementById('quiz-custom-count').value, 10) || 10;
    return Math.max(1, Math.min(100, n));
  }
  return state.quizConfig.count;
}

function setQuizProgress(pct, label) {
  const wrap = document.getElementById('quiz-progress-wrap');
  if (!wrap) return;
  if (pct === null) {
    wrap.classList.remove('visible');
    return;
  }
  wrap.classList.add('visible');
  document.getElementById('quiz-progress-fill').style.width = Math.min(100, Math.max(0, pct)) + '%';
  document.getElementById('quiz-progress-pct').textContent = Math.round(pct) + '%';
  document.getElementById('quiz-progress-label').textContent = label;
}

function cancelQuizGeneration() {
  state.quizCancelFlag = true;
  showToast('Annullamento in corso...');
}

function sampleContextWindow(text, batchIdx, totalBatches, maxChars = 12000) {
  if (text.length <= maxChars) return text;
  const usable = text.length - maxChars;
  const start = totalBatches <= 1 ? 0 : Math.floor((usable * batchIdx) / (totalBatches - 1));
  return text.slice(start, start + maxChars);
}

function normalizeQStem(q) {
  return (q || '').toLowerCase().replace(/[^a-zàèéìòù0-9]/g, '').slice(0, 75);
}

async function startQuizGeneration(forceOffline = false) {
  setBanner('quiz-banner', '', '');
  if (!state.doc.text) {
    setBanner('quiz-banner', 'warn', `
      <div>📄 Carica prima un documento in <strong>Documenti</strong> per generare il quiz.</div>
      <div class="banner-actions">
        <button type="button" class="btn btn-sm btn-primary" onclick="navigateTo('doc')">Vai a Documenti</button>
      </div>`);
    return;
  }

  const totalDesired = getDesiredQuizCount();
  const scopeVal = document.getElementById('quiz-scope').value;
  const focus = document.getElementById('quiz-focus').value.trim();
  const difficulty = state.quizConfig.difficulty;

  let sourceTopics = state.doc.topics;
  let sourceLabel = state.doc.name;
  if (scopeVal !== 'all') {
    const found = state.doc.topics.find(t => t.id === scopeVal);
    if (found) {
      sourceTopics = [found];
      sourceLabel = found.title;
    }
  }

  if (!forceOffline && !state.apiKey) {
    setBanner('quiz-banner', 'warn', `
      <div>🔑 <strong>API Key Gemini mancante.</strong> Inseriscila in Impostazioni oppure genera subito un quiz locale offline.</div>
      <div class="banner-actions">
        <button type="button" class="btn btn-sm btn-primary" onclick="navigateTo('settings')">🔑 Inserisci API Key</button>
        <button type="button" class="btn btn-sm btn-success" onclick="startQuizGeneration(true)">⚡ Genera Quiz Locale (Offline)</button>
      </div>`);
    return;
  }

  if (forceOffline) {
    const offlineQuestions = generateOfflineQuiz(sourceTopics, totalDesired);
    if (!offlineQuestions.length) {
      setBanner('quiz-banner', 'err', '<div>Il testo è troppo breve per generare domande in locale.</div>');
      return;
    }
    launchQuizSession(offlineQuestions, `${sourceLabel} (Modalità Offline)`);
    return;
  }

  state.quizCancelFlag = false;
  const startBtn = document.getElementById('start-quiz-btn');
  const offBtn = document.getElementById('start-offline-quiz-btn');
  const cancelBtn = document.getElementById('cancel-quiz-gen-btn');
  startBtn.disabled = true;
  offBtn.disabled = true;
  cancelBtn.style.display = 'inline-flex';

  const batchSize = 10;
  const totalBatches = Math.ceil(totalDesired / batchSize);
  const collected = [];
  const seenStems = new Set();

  try {
    for (let b = 0; b < totalBatches; b++) {
      if (state.quizCancelFlag) break;
      const remaining = totalDesired - collected.length;
      const countForBatch = Math.min(batchSize, remaining);
      if (countForBatch <= 0) break;

      setQuizProgress((b / totalBatches) * 95, `Generazione lotto ${b + 1} di ${totalBatches} (${collected.length}/${totalDesired} domande)...`);

      const topicForBatch = sourceTopics[b % sourceTopics.length];
      const textWindow = sourceTopics.length === 1
        ? sampleContextWindow(topicForBatch.text, b, totalBatches, 12000)
        : sampleContextWindow(topicForBatch.text, Math.floor(b / sourceTopics.length), Math.ceil(totalBatches / sourceTopics.length), 10000);

      const avoidList = collected.slice(-20).map(q => '- ' + q.question).join('\n');

      const prompt = `Sei un docente esperto. Genera esattamente ${countForBatch} domande a risposta multipla in italiano basate ESCLUSIVAMENTE sul contenuto fornito (includendo sia il testo che eventuali contenuti letti da immagini, grafici o schemi).

PARAMETRI:
- Argomento: "${topicForBatch.title}"
- Difficoltà: ${difficulty}
${focus ? `- Focus richiesto: ${focus}` : ''}
- Ogni domanda deve avere 4 opzioni (A, B, C, D) di cui UNA sola corretta e 3 distrattori plausibili.
- Aggiungi una spiegazione sintetica e chiara per ogni risposta corretta.
${avoidList ? `\nEVITA assolutamente di ripetere domande o concetti già chiesti:\n${avoidList}\n` : ''}

CONTENUTO DI RIFERIMENTO:
"""
${textWindow}
"""

Rispondi SOLO in JSON valido:
{
  "questions": [
{
  "question": "Testo della domanda?",
  "options": ["Opzione A", "Opzione B", "Opzione C", "Opzione D"],
  "correctIndex": 0,
  "explanation": "Spiegazione chiara basata sul documento.",
  "topic": "${topicForBatch.title.replace(/"/g, "'")}"
}
  ]
}`;

      const res = await callGemini(prompt, { json: true, temperature: 0.45 });
      const parsed = parseJsonLoose(res.text);
      const batchQs = Array.isArray(parsed.questions) ? parsed.questions : (Array.isArray(parsed) ? parsed : []);

      for (const q of batchQs) {
        if (!q || !q.question || !Array.isArray(q.options) || q.options.length < 4) continue;
        const stem = normalizeQStem(q.question);
        if (seenStems.has(stem)) continue;
        seenStems.add(stem);
        const ci = Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < 4 ? q.correctIndex : 0;
        collected.push({
          question: String(q.question).trim(),
          options: q.options.slice(0, 4).map(o => String(o).trim()),
          correctIndex: ci,
          explanation: String(q.explanation || 'Risposta confermata dal documento.').trim(),
          topic: String(q.topic || topicForBatch.title).trim()
        });
        if (collected.length >= totalDesired) break;
      }
    }

    setQuizProgress(100, `Pronte ${collected.length} domande!`);
    setTimeout(() => setQuizProgress(null), 500);

    if (!collected.length) {
      throw new Error('Nessuna domanda valida generata. Riprova o usa la Modalità Offline.');
    }
    launchQuizSession(collected, `${sourceLabel} • ${difficulty}`);
  } catch (err) {
    setQuizProgress(null);
    setBanner('quiz-banner', 'err', `
      <div>❌ <strong>Errore durante l'avvio del quiz:</strong> ${escapeHtml(err.message)}</div>
      <div class="banner-actions">
        <button type="button" class="btn btn-sm btn-primary" onclick="navigateTo('settings')">🔑 Verifica API Key</button>
        <button type="button" class="btn btn-sm btn-success" onclick="startQuizGeneration(true)">⚡ Genera Quiz Locale (Offline)</button>
      </div>`);
  } finally {
    startBtn.disabled = false;
    offBtn.disabled = false;
    cancelBtn.style.display = 'none';
  }
}

function generateOfflineQuiz(sourceTopics, count) {
  const poolSentences = [];
  const allCandidateTerms = new Set();

  for (const topic of sourceTopics) {
    const sents = topic.text.replace(/\n+/g, ' ').match(/[^.!?]{45,260}[.!?]/g) || [];
    for (const s of sents) {
      const clean = s.trim();
      const words = clean.match(/\b[A-Za-zÀ-ÿ]{5,}\b/g) || [];
      const keywords = words.filter(w => !STOPWORDS_IT.has(w.toLowerCase()));
      keywords.forEach(k => allCandidateTerms.add(k));
      if (keywords.length >= 2) poolSentences.push({ sentence: clean, keywords, topic: topic.title });
    }
  }

  if (!poolSentences.length) return [];
  const termsArr = [...allCandidateTerms];
  const shuffled = [...poolSentences].sort(() => Math.random() - 0.5);
  const questions = [];
  const used = new Set();

  for (let i = 0; i < shuffled.length && questions.length < count; i++) {
    const item = shuffled[i];
    const sortedKw = [...new Set(item.keywords)].sort((a, b) => b.length - a.length);
    const answer = sortedKw[0];
    if (!answer || used.has(answer.toLowerCase())) continue;
    used.add(answer.toLowerCase());

    const masked = item.sentence.replace(new RegExp(`\\b${answer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`), '________');
    if (masked === item.sentence) continue;

    const distractors = [];
    const shuffledTerms = [...termsArr].sort(() => Math.random() - 0.5);
    for (const t of shuffledTerms) {
      if (distractors.length >= 3) break;
      if (t.toLowerCase() !== answer.toLowerCase() && Math.abs(t.length - answer.length) <= 6) {
        if (!distractors.some(d => d.toLowerCase() === t.toLowerCase())) distractors.push(t);
      }
    }
    while (distractors.length < 3) {
      distractors.push(['Concetto', 'Processo', 'Elemento', 'Sistema'][distractors.length]);
    }

    const options = [answer, ...distractors].sort(() => Math.random() - 0.5);
    questions.push({
      question: `Completa correttamente l'affermazione tratta dal documento:\n"${masked}"`,
      options,
      correctIndex: options.indexOf(answer),
      explanation: `Nel documento originale: "${item.sentence}"`,
      topic: item.topic
    });
  }
  return questions;
}

/* -------------------------------------------------------------------------
   10. INTERACTIVE QUIZ RUNNER & SUMMARY
   ------------------------------------------------------------------------- */
function launchQuizSession(questions, label) {
  state.quiz = {
    questions,
    answers: new Array(questions.length).fill(null),
    currentIndex: 0,
    finished: false,
    sourceLabel: label
  };
  document.getElementById('quiz-setup-card').style.display = 'none';
  document.getElementById('quiz-summary-card').style.display = 'none';
  document.getElementById('quiz-runner-card').style.display = 'block';
  document.getElementById('quiz-run-title').textContent = `Quiz (${questions.length} domande)`;
  document.getElementById('quiz-run-sub').textContent = label;
  renderQuestion();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderQuizNav() {
  const nav = document.getElementById('quiz-q-nav');
  nav.innerHTML = state.quiz.questions.map((q, i) => {
    const ans = state.quiz.answers[i];
    let cls = 'q-dot';
    if (i === state.quiz.currentIndex) cls += ' current';
    if (ans !== null) cls += (ans === q.correctIndex ? ' correct' : ' wrong');
    return `<button type="button" class="${cls}" onclick="goToQuestion(${i})">${i + 1}</button>`;
  }).join('');
}

function renderQuestion() {
  const idx = state.quiz.currentIndex;
  const total = state.quiz.questions.length;
  const q = state.quiz.questions[idx];
  const chosen = state.quiz.answers[idx];

  renderQuizNav();
  document.getElementById('q-counter').textContent = `Domanda ${idx + 1} di ${total}`;
  document.getElementById('q-topic-tag').textContent = q.topic;
  document.getElementById('q-text').textContent = q.question;

  const letters = ['A', 'B', 'C', 'D'];
  document.getElementById('q-options').innerHTML = q.options.map((opt, oi) => {
    let cls = 'option-btn';
    if (chosen !== null) {
      if (oi === q.correctIndex) cls += ' correct';
      else if (oi === chosen) cls += ' wrong';
    }
    return `<button type="button" class="${cls}" ${chosen !== null ? 'disabled' : ''} onclick="selectOption(${oi})">
      <span class="opt-letter">${letters[oi]}</span>
      <span>${escapeHtml(opt)}</span>
    </button>`;
  }).join('');

  const expEl = document.getElementById('q-explanation');
  if (chosen !== null) {
    const isRight = chosen === q.correctIndex;
    expEl.innerHTML = `<strong>${isRight ? '✅ Risposta corretta!' : '❌ Risposta errata.'}</strong> ${escapeHtml(q.explanation)}`;
    expEl.classList.add('visible');
  } else {
    expEl.classList.remove('visible');
  }

  const answeredCount = state.quiz.answers.filter(a => a !== null).length;
  const correctCount = state.quiz.answers.filter((a, i) => a === state.quiz.questions[i].correctIndex).length;
  document.getElementById('q-live-score').textContent = `Risposte: ${answeredCount}/${total} • Corrette: ${correctCount}`;
  document.getElementById('q-prev-btn').disabled = idx === 0;
  document.getElementById('q-next-btn').textContent = idx === total - 1 ? 'Vedi Risultati →' : 'Successiva →';
}

function selectOption(optIndex) {
  const idx = state.quiz.currentIndex;
  if (state.quiz.answers[idx] !== null) return;
  state.quiz.answers[idx] = optIndex;
  renderQuestion();
}

function goToQuestion(idx) {
  if (idx < 0 || idx >= state.quiz.questions.length) return;
  state.quiz.currentIndex = idx;
  renderQuestion();
}

function nextOrFinishQuestion() {
  if (state.quiz.currentIndex < state.quiz.questions.length - 1) goToQuestion(state.quiz.currentIndex + 1);
  else showQuizSummary();
}

function finishQuizEarly() { showQuizSummary(); }

function showQuizSummary() {
  state.quiz.finished = true;
  const qs = state.quiz.questions;
  const total = qs.length;
  let correct = 0;
  const byTopic = new Map();

  qs.forEach((q, i) => {
    const ok = state.quiz.answers[i] === q.correctIndex;
    if (ok) correct++;
    if (!byTopic.has(q.topic)) byTopic.set(q.topic, { total: 0, correct: 0 });
    const entry = byTopic.get(q.topic);
    entry.total++;
    if (ok) entry.correct++;
  });

  const pct = Math.round((correct / Math.max(1, total)) * 100);
  document.getElementById('summary-pct').textContent = pct + '%';
  document.getElementById('summary-fraction').textContent = `${correct} corrette su ${total} domande`;
  document.getElementById('summary-msg').textContent =
    pct >= 85 ? 'Ottima padronanza del documento!' :
    pct >= 60 ? 'Buon risultato! Ripassa gli argomenti con qualche errore.' :
    'Serve un po\' di ripasso: prova a ripetere solo le risposte sbagliate.';

  document.getElementById('summary-breakdown').innerHTML = [...byTopic.entries()].map(([topic, stats]) => {
    const tPct = Math.round((stats.correct / stats.total) * 100);
    return `
    <div class="breakdown-row">
      <div class="breakdown-top">
        <span>${escapeHtml(topic)}</span>
        <span>${stats.correct}/${stats.total} (${tPct}%)</span>
      </div>
      <div class="progress-track" style="height:8px;">
        <div class="progress-fill" style="width:${tPct}%;background:${tPct >= 70 ? 'var(--success)' : tPct >= 45 ? 'var(--warning)' : 'var(--danger)'};"></div>
      </div>
    </div>`;
  }).join('');

  const wrongCount = total - correct;
  const retryBtn = document.getElementById('retry-wrong-btn');
  retryBtn.style.display = wrongCount > 0 ? 'inline-flex' : 'none';
  retryBtn.textContent = `🔁 Ripeti solo le sbagliate (${wrongCount})`;

  document.getElementById('quiz-runner-card').style.display = 'none';
  document.getElementById('quiz-summary-card').style.display = 'block';
}

function retryWrongQuestions() {
  const wrongQs = state.quiz.questions.filter((q, i) => state.quiz.answers[i] !== q.correctIndex);
  if (!wrongQs.length) return showToast('Nessuna risposta sbagliata da ripetere!');
  launchQuizSession(wrongQs, 'Ripasso Risposte Sbagliate');
}

function reviewAnswers() {
  document.getElementById('quiz-summary-card').style.display = 'none';
  document.getElementById('quiz-runner-card').style.display = 'block';
  goToQuestion(0);
}

function exitQuiz() {
  document.getElementById('quiz-runner-card').style.display = 'none';
  document.getElementById('quiz-summary-card').style.display = 'none';
  document.getElementById('quiz-setup-card').style.display = 'block';
}

/* -------------------------------------------------------------------------
   11. GLOBAL SAFETY GUARDS & BOOTSTRAP
   ------------------------------------------------------------------------- */
// Previene l'apertura accidentale dei file nel browser (pagina bianca senza ritorno)
window.addEventListener('dragover', (e) => { e.preventDefault(); });
window.addEventListener('drop', (e) => { e.preventDefault(); });

window.addEventListener('error', (e) => {
  if (__isProcessingFile) {
    e.preventDefault();
    setDocProgress(null);
    setBanner('doc-banner', 'err', `<div>❌ Errore durante l'elaborazione del file: ${escapeHtml(e.message || 'errore imprevisto')}</div>`);
    __isProcessingFile = false;
  }
});

window.addEventListener('unhandledrejection', (e) => {
  if (__isProcessingFile) {
    e.preventDefault();
    setDocProgress(null);
    const msg = (e.reason && e.reason.message) ? e.reason.message : 'errore asincrono imprevisto';
    setBanner('doc-banner', 'err', `<div>❌ Errore caricamento documento: ${escapeHtml(msg)}</div>`);
    __isProcessingFile = false;
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeLeftMenu();
    closeSearchTray();
    document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
  }
});

window.addEventListener('DOMContentLoaded', async () => {
  setTheme(state.theme, true);
  syncVisionToggle(state.visionEnabled);
  updateVisionMax(state.maxVisionItems, true);
  const apiInput = document.getElementById('api-key-input');
  if (apiInput) apiInput.value = state.apiKey;

  updateApiBadge();
  updateDocMenuState();
  renderDefHistory();
  setupDropzone();
  await initBrandingAndPwa();

  document.querySelectorAll('#view-doc button:not([type])').forEach(b => b.setAttribute('type', 'button'));
  setTimeout(() => {
    const sp = document.getElementById('splash-screen');
    if (sp) sp.classList.add('hidden');
  }, 550);
});
