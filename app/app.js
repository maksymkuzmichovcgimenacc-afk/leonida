/* Леоніда — інтерактивна карта GTA VI і чек-лист. Без збірки й залежностей, крім Leaflet. */
(function () {
  'use strict';
  const C = window.CONFIG;
  const G = window.GTA;
  const LS_PROGRESS = 'gta6-karta:progress';
  const LS_UI = 'gta6-karta:ui';

  // ---------- Допоміжне ----------
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
    return el;
  }
  const ICONS = {
    eye: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chevronLeft: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    filter: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M3 5h18l-7 8v5l-4 2v-7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    pin: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M12 2.5a7 7 0 0 0-7 7c0 5.2 7 12 7 12s7-6.8 7-12a7 7 0 0 0-7-7z" fill="currentColor"/><circle cx="12" cy="9.5" r="2.6" fill="#161d2c"/></svg>',
  };
  function icon(name, cls) {
    const s = document.createElement('span');
    s.className = 'ic' + (cls ? ' ' + cls : '');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICONS[name];
    return s;
  }
  // Сховище. У Leonida.exe (WebView2) стан живе у файлах на ПК. Читає й пише сторінка синхронно через об’єкт програми
  // chrome.webview.hostObjects.sync.leonida: після перезавантаження сторінки (перемикання мови) стан щоразу свіжий з диска,
  // а записи йдуть одним каналом по черзі — новіший стан ніколи не перезапишеться старішим.
  // Запасний шлях, якщо об’єкт програми недоступний: знімок window.__HOST на момент запуску й повідомлення postMessage.
  // У звичайному браузері — localStorage.
  const HOST = window.__HOST && window.chrome && window.chrome.webview ? window.__HOST : null;
  const HOST_KEYS = { 'gta6-karta:progress': 'progress', 'gta6-karta:ui': 'ui' };
  function bridge() { try { return window.chrome.webview.hostObjects.sync.leonida; } catch (e) { return null; } }
  function load(key) {
    if (HOST) {
      let v = null;
      const b = bridge();
      if (b) try { v = JSON.parse(b.Read(HOST_KEYS[key])); } catch (e) { v = null; }
      if (!v) v = HOST[HOST_KEYS[key]];
      return v && typeof v === 'object' ? v : {};
    }
    try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
  }
  function store(key, v) {
    if (HOST) {
      // Помилку запису на диск програма показує сама (повідомлення saveError); повтор повідомленням не допоможе.
      const b = bridge();
      if (b) try { b.Write(HOST_KEYS[key], JSON.stringify(v)); return; } catch (e) { /* об’єкт недоступний — повідомленням */ }
      window.chrome.webview.postMessage(JSON.stringify({ type: 'save', key: HOST_KEYS[key], data: v }));
      return;
    }
    try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* приватний режим */ }
  }
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, '');

  // ---------- Стан ----------
  const progress = Object.assign({ done: {} }, load(LS_PROGRESS));
  if (!progress.done || typeof progress.done !== 'object') progress.done = {};
  // Пройдені таємниці без позначок на карті (v8); таємниця з позначками пройдена, коли знайдено всі її позначки.
  if (!progress.myst || typeof progress.myst !== 'object' || Array.isArray(progress.myst)) progress.myst = {};
  // Маршрути — частина прогресу (progress.routes): зберігаються в тому самому файлі, експортуються й імпортуються разом із ним.
  const newId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  progress.routes = (Array.isArray(progress.routes) ? progress.routes : [])
    .filter(r => r && typeof r === 'object' && Array.isArray(r.ids))
    .map(r => ({ id: String(r.id || newId()), name: String(r.name || '').trim().slice(0, 80) || '—', ids: Array.from(new Set(r.ids.map(String))) }));
  const ui = Object.assign({
    tab: 'map', cats: {}, itemOff: {}, hideDone: false, unverified: false, style: 'hd', district: '', side: true, view: null,
    open: {}, expanded: {}, onlyOpen: false, sel: null, route: null, routeAt: null, routeOnly: false, routeSel: null, routeHideDone: false,
    myst: null, mystTheme: '', mystOpen: {}, mystHideDone: false,
    lang: /^(uk|ru|be)/i.test(navigator.language || '') ? 'uk' : 'en',
  }, load(LS_UI));
  let uiTimer = 0;
  const saveUi = () => { clearTimeout(uiTimer); uiTimer = setTimeout(() => store(LS_UI, ui), 250); };
  const saveProgress = () => { progress.t = Date.now(); store(LS_PROGRESS, progress); };

  // ---------- Мова ----------
  const lang = ui.lang === 'en' ? 'en' : 'uk';
  const STR = window.I18N[lang];
  const t = (k, ...a) => String(STR[k] != null ? STR[k] : k).replace(/\{(\d)\}/g, (m, i) => a[i]);
  const lbl = cfg => (lang === 'en' ? cfg.en || cfg.label : cfg.label);
  function plural(n, key) {
    const f = t(key).split('|');
    if (lang === 'en') return n === 1 ? f[0] : f[1] || f[0];
    const m10 = n % 10, m100 = n % 100;
    return m10 === 1 && m100 !== 11 ? f[0] : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? f[1] : f[2];
  }
  const fmt = n => n.toLocaleString(lang === 'uk' ? 'uk-UA' : 'en-US');
  // Регістр типів у джерелі різний («Bus stop» і «Bus Stop»), тож переклад шукаємо й без урахування регістру.
  const typesLc = {};
  for (const k in C.types) typesLc[k.toLowerCase()] = C.types[k];
  function typeLabel(tp) {
    if (!tp || lang === 'en') return tp;
    if (C.types[tp]) return C.types[tp];
    if (typesLc[tp.toLowerCase()]) return typesLc[tp.toLowerCase()];
    for (const [re, rep] of C.typePatterns) if (re.test(tp)) return tp.replace(re, rep);
    return tp;
  }
  function applyStatic() {
    document.documentElement.lang = lang;
    document.title = t('title');
    $$('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    $$('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
    $$('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
    $$('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
    $('#about').innerHTML = t('menu.about', G.built) + (G.pending ? ' ' + t('menu.pending', fmt(G.pending.n), G.pending.pr, G.pending.date,
      'https://github.com/fbritoferreira/gta6/pull/' + G.pending.pr) : '');
    if (HOST) {
      $('#saveInfo').hidden = false; $('#saveInfo').textContent = t('menu.savedTo', HOST.saveDir || '');
      $('#openSaves').hidden = false;
      $('#openSaves').addEventListener('click', () => window.chrome.webview.postMessage(JSON.stringify({ type: 'openSaves' })));
    }
    $$('[data-lang]').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
      b.addEventListener('click', () => {
        if (b.dataset.lang === lang) return;
        ui.lang = b.dataset.lang;
        // Перед перезавантаженням увесь стан має бути записаний (у Leonida.exe запис синхронний).
        clearTimeout(uiTimer); store(LS_UI, ui); store(LS_PROGRESS, progress);
        location.reload();
      });
    });
  }
  applyStatic();

  // ---------- Дані ----------
  // Категорія = наш опис з config.js + колір, значок і англійська назва з джерела.
  const SRC_GROUP = { Collectibles: 'collect', Activities: 'fun', Crime: 'crime', Places: 'places', Other: 'other' };
  for (const k of G.kinds) {
    const cfg = C.cats[k.key] || (C.cats[k.key] = { group: SRC_GROUP[k.group] || 'other', label: k.name, ref: !k.pinnable });
    cfg.en = k.name; cfg.color = cfg.color || k.colour; cfg.icon = cfg.icon || 'question';
    if (!k.pinnable) cfg.ref = true;
  }
  const catCfg = cat => C.cats[cat];
  // Символ і колір окремої позначки: перше правило з C.typeIcons для її категорії, інакше значок категорії.
  const INK = '#0d0f14';
  const rulesFor = {};
  for (const r of C.typeIcons || []) {
    for (const k of r.k ? [].concat(r.k) : Object.keys(C.cats)) (rulesFor[k] = rulesFor[k] || []).push(r);
  }
  function looks(e) {
    const cfg = C.cats[e.k], r = (rulesFor[e.k] || []).find(r => (r.t && r.t.test(e.t || '')) || (r.n && r.n.test(e.n || '')));
    return { icon: (r && r.icon) || cfg.icon, color: (r && r.color) || cfg.color, ink: (r && r.ink) || INK };
  }
  const districts = G.districts.map(d => ({ name: d.name, x: d.x, y: d.y, rings: d.rings }));
  function inRings(x, y, rings) {
    let inside = false;
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const items = [], byId = {}, byCat = {};
  for (const e of G.items) {
    if (!C.cats[e.k] || byId[e.id]) continue;
    // Контури районів приблизні й покривають не все: тоді район шукаємо в текстовому полі area.
    const d = districts.find(ds => inRings(e.x, e.y, ds.rings)) || (e.a && districts.find(ds => e.a.includes(ds.name)));
    const it = {
      id: e.id, cat: e.k, x: e.x, y: e.y, pt: [-e.y, e.x], name: (lang === 'uk' && e.nu) || e.n || typeLabel(e.t) || e.id, type: typeLabel(e.t),
      area: e.a, desc: (lang === 'uk' && e.du) || e.d, descLang: lang === 'uk' && e.du ? 'uk' : 'en', real: e.r || '', service: e.s || '',
      unverified: !!e.u, pending: !!e.p, district: d ? d.name : '', idx: items.length,
      tEn: e.t || '', nEn: e.n || '', // англійські тип і назва з джерела — для правил добору таємниць (data/mysteries.js)
    };
    Object.assign(it, looks(e));
    it.search = norm([it.name, e.t, it.type, e.a, e.d, e.du, e.n, e.nu, e.r, it.district, C.cats[e.k].label, C.cats[e.k].en].join(' '));
    items.push(it); byId[it.id] = it;
    (byCat[it.cat] = byCat[it.cat] || []).push(it);
  }
  const catOrder = C.groups.flatMap(g => Object.keys(C.cats).filter(c => C.cats[c].group === g.id && byCat[c]));
  const isRef = it => !!catCfg(it.cat).ref;
  const progItems = items.filter(it => !isRef(it));
  const REST = '__rest'; // решта Леоніди: округи й острови поза контурами районів
  const inDistrict = it => !ui.district || (ui.district === REST ? !it.district : it.district === ui.district);
  // «Не перевірено»: позначки без підтвердження в джерелі сховані всюди (карта, чек-лист, лічильники), поки не ввімкнено
  // фільтр «Показувати неперевірені». Знайдене вами вже перевірене — воно лишається на карті й у прогресі.
  const inData = it => !it.unverified || ui.unverified || !!progress.done[it.id];

  // ---------- Таємниці: дані ----------
  // Власний довідник загадкових і секретних подій (data/mysteries.js): описи наші, позначки — точки з даних карти за id
  // (кроки ланцюжка — по порядку) і за правилами match (англійські тип t і назва n із джерела), тож нові точки того самого
  // виду додаються самі. Пасхалки, яких немає в жодній таємниці, збирає окрема картка (auto) наприкінці.
  const MY = window.MYSTERIES || { themes: [], list: [] };
  const themeById = {};
  for (const th of MY.themes) themeById[th.id] = th;
  const mtext = v => (v == null ? '' : typeof v === 'string' ? v : lang === 'en' ? v.en || v.uk || '' : v.uk || v.en || '');
  const ruleHit = (r, it) => (!r.t || r.t.test(it.tEn)) && (!r.n || r.n.test(it.nEn)) && (!r.k || [].concat(r.k).includes(it.cat)) && !!(r.t || r.n || r.k);
  const mysteries = [], mystOf = {};
  for (const src of MY.list) {
    // core — позначки, з яких складається прогрес таємниці й які ставить «Позначити пройденою». Кроки з any («досить
    // однієї з позначок»: плакати, з яких квест починає будь-який), also (пов'язані місця) і правила match з any
    // є на карті й у списку, але в прогрес таємниці не входять.
    const seen = new Set(), pts = [], core = new Set();
    const add = (it, opt) => { if (!it) return; if (!opt) core.add(it); if (!seen.has(it.id)) { seen.add(it.id); pts.push(it); } };
    const steps = (src.steps || []).map(s => { const its = (s.ids || []).map(id => byId[id]).filter(Boolean); its.forEach(it => add(it, s.any)); return Object.assign({}, s, { items: its }); });
    (src.ids || []).forEach(id => add(byId[id]));
    (src.also || []).forEach(id => add(byId[id], true));
    if (src.match) for (const it of items) { const r = src.match.find(r => ruleHit(r, it)); if (r) add(it, r.any); }
    const m = Object.assign({}, src, { steps, items: pts, core: pts.filter(it => core.has(it)), theme: themeById[src.theme] ? src.theme : MY.themes[MY.themes.length - 1].id });
    mysteries.push(m);
    for (const it of pts) if (!mystOf[it.id]) mystOf[it.id] = m;
  }
  if (MY.auto && byCat[MY.auto.cat]) {
    const loose = byCat[MY.auto.cat].filter(it => !mystOf[it.id]);
    if (loose.length) mysteries.push(Object.assign({}, MY.auto, { auto: true, steps: [], items: loose, core: loose }));
  }
  for (const m of mysteries) {
    m.search = norm([m.name && m.name.uk, m.name && m.name.en, mtext(m.text), mtext(m.when), mtext(m.need), mtext(m.reward),
      ...m.steps.map(mtext), ...m.items.map(it => it.name + ' ' + it.nEn), themeById[m.theme] ? lbl(themeById[m.theme]) : ''].join(' '));
  }
  // Символ теми на піні (прибулець, привид, вухо…) замість загального значка пасхалки чи випадкової події.
  for (const id in mystOf) {
    const it = byId[id], th = themeById[mystOf[id].theme];
    if (th && th.pin && (it.cat === 'secret' || it.cat === 'event' || it.cat === 'other')) it.icon = th.icon;
  }

  // ---------- Прогрес і скасування ----------
  const isDone = it => !isRef(it) && !!progress.done[it.id];
  function stats(list) {
    let done = 0, total = 0;
    for (const it of list) if (!isRef(it) && inDistrict(it) && inData(it)) { total++; if (progress.done[it.id]) done++; }
    return { done, total };
  }
  // Знімок для «Скасувати»: лише ті частини прогресу, які змінює дія (знайдене разом із пройденими таємницями, маршрути або все).
  const snapshot = (routes, done) => JSON.stringify({ done: done === false ? undefined : progress.done, myst: done === false ? undefined : progress.myst,
    routes: routes ? progress.routes : undefined });
  function restore(snap) {
    const s = JSON.parse(snap);
    if (s.done) progress.done = s.done;
    if (s.myst) progress.myst = s.myst;
    if (s.routes) progress.routes = s.routes;
    saveProgress(); syncActive(); refreshAll();
  }

  // ---------- Маршрути: дані ----------
  // Маршрут — це власний список точок у заданому порядку. Активний маршрут показано на карті лінією з номерами зупинок,
  // а панель маршруту веде від зупинки до зупинки. Зупинками можуть бути й довідкові місця (без прогресу).
  const MAX_STOPS = 1500;
  const routeById = id => progress.routes.find(r => r.id === id) || null;
  const stopsOf = r => r.ids.map(id => byId[id]).filter(Boolean);
  let active = null, activeSet = null, routeIdx = null;
  function syncActive() {
    active = routeById(ui.route);
    if (!active) ui.route = null;
    activeSet = active ? new Set(active.ids) : null;
    routeIdx = active ? new Map(stopsOf(active).map((it, i) => [it.id, i + 1])) : null;
  }
  syncActive();
  function routeStats(r) {
    let done = 0, total = 0, places = 0, n = 0;
    for (const it of stopsOf(r)) { n++; if (isRef(it)) places++; else { total++; if (progress.done[it.id]) done++; } }
    return { done, total, places, n };
  }
  // 1 одиниця карти = 32 ігрові одиниці (≈ метри), як у gameCoords.
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function routeKm(stops) { let d = 0; for (let i = 1; i < stops.length; i++) d += dist(stops[i - 1], stops[i]); return d * 32 / 1000; }
  // Порядок обходу: найближчий сусід від точки старту, далі 2-opt (розплутує перехрести) з обмеженням часу.
  function orderStops(list, start) {
    const left = list.slice(), out = [];
    let cur = start;
    while (left.length) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < left.length; i++) { const d = dist(cur, left[i]); if (d < bd) { bd = d; bi = i; } }
      cur = left[bi]; out.push(cur); left[bi] = left[left.length - 1]; left.pop();
    }
    const p = [start].concat(out), t0 = performance.now();
    let better = true;
    while (better && performance.now() - t0 < 400) {
      better = false;
      for (let i = 0; i < p.length - 2; i++) {
        for (let j = i + 2; j < p.length; j++) {
          const e = p[j + 1];
          const was = dist(p[i], p[i + 1]) + (e ? dist(p[j], e) : 0), now = dist(p[i], p[j]) + (e ? dist(p[i + 1], e) : 0);
          if (now < was - 1e-9) {
            for (let a = i + 1, b = j; a < b; a++, b--) { const x = p[a]; p[a] = p[b]; p[b] = x; }
            better = true;
          }
        }
        if (performance.now() - t0 >= 400) break;
      }
    }
    return p.slice(1);
  }
  // Нова точка стає туди, де найменше подовжує шлях.
  function insertAt(r, it) {
    const s = r.ids.map(id => byId[id]);
    if (!s.length) return 0;
    let best = s.length, bc = s[s.length - 1] ? dist(s[s.length - 1], it) : Infinity;
    if (s[0] && dist(it, s[0]) < bc) { best = 0; bc = dist(it, s[0]); }
    for (let i = 0; i + 1 < s.length; i++) {
      if (!s[i] || !s[i + 1]) continue;
      const c = dist(s[i], it) + dist(it, s[i + 1]) - dist(s[i], s[i + 1]);
      if (c < bc) { bc = c; best = i + 1; }
    }
    return best;
  }

  function setDone(it, v) {
    const snap = snapshot(false);
    if (v) progress.done[it.id] = 1; else delete progress.done[it.id];
    saveProgress();
    refreshAll(it);
    toast(t(v ? 'toast.done' : 'toast.undone', it.name), () => restore(snap));
  }

  let toastTimer = 0;
  function toast(msg, undo) {
    const el = $('#toast');
    $('.msg', el).textContent = msg;
    const b = $('.undo', el);
    b.hidden = !undo;
    b.onclick = () => { hideToast(); if (undo) undo(); };
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 7000);
  }
  function hideToast() { $('#toast').hidden = true; }

  function updateTotal() {
    let done = 0, total = 0;
    for (const it of progItems) if (inData(it)) { total++; if (progress.done[it.id]) done++; }
    const p = total ? Math.round(done / total * 1000) / 10 : 0;
    const el = $('#total');
    el.title = t(ui.unverified ? 'total.title' : 'total.titleVerified');
    el.replaceChildren(h('span', { class: 'ring', style: '--p:' + p }),
      h('span', null, h('b', { text: fmt(done) }), h('span', { class: 'lbl', text: ' / ' + fmt(total) + ' · ' + p + '%' })));
  }

  // ---------- Вкладки ----------
  const TABS = ['map', 'list', 'routes', 'myst'];
  function setTab(tab) {
    ui.tab = tab; saveUi();
    $$('.tab').forEach(b => { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    for (const v of TABS) $('#view-' + v).classList.toggle('active', tab === v);
    if (tab === 'map') { map.invalidateSize(); invalidate(); }
    if (tab === 'list') renderChecklist();
    if (tab === 'routes') renderRoutes();
    if (tab === 'myst') renderMyst();
  }
  $$('.tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $('.tabs').addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = TABS[(TABS.indexOf(ui.tab) + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    setTab(next); $('#tab-' + next).focus();
  });

  // ---------- Карта ----------
  const M = C.map;
  const S = M.size;
  const mapBounds = L.latLngBounds([[-S, 0], [0, S]]);
  // Лише цілі зуми: на дробових (2,5; 5,5) тайли масштабуються, розмиваються й дають світлі шви між собою.
  const map = L.map('map', {
    crs: L.CRS.Simple, minZoom: M.minZoom, maxZoom: M.maxZoom, zoomSnap: 1, zoomDelta: 1,
    wheelPxPerZoomLevel: 120, maxBounds: mapBounds.pad(0.1), maxBoundsViscosity: 0.8, zoomControl: false,
  });
  L.control.zoom({ position: 'topright', zoomInTitle: t('map.zoomIn'), zoomOutTitle: t('map.zoomOut') }).addTo(map);
  map.attributionControl.setPrefix(false);
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  let tiles = null, credit = '';
  function setStyle(style) {
    if (!M.styles[style]) style = 'hd';
    const st = M.styles[style];
    ui.style = style; saveUi();
    if (tiles) map.removeLayer(tiles);
    tiles = L.tileLayer(st.url, {
      tileSize: 256, minNativeZoom: 0, maxNativeZoom: st.native, minZoom: M.minZoom, maxZoom: M.maxZoom,
      noWrap: true, errorTileUrl: BLANK, keepBuffer: 3,
      bounds: st.cover ? L.latLngBounds([-st.cover[3], st.cover[0]], [-st.cover[1], st.cover[2]]) : mapBounds,
    }).addTo(map);
    if (credit) map.attributionControl.removeAttribution(credit);
    credit = st.credit + ' · ' + t('map.attribution');
    map.attributionControl.addAttribution(credit);
    $('#map').style.setProperty('--map-bg', st.bg);
    $$('#styleSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.style === style)));
    const probe = new Image();
    probe.onload = () => { $('#tileNotice').hidden = true; };
    probe.onerror = () => { $('#tileNotice').hidden = false; };
    probe.src = st.probe;
  }
  $('#styleSeg').append(...Object.keys(M.styles).map(s => h('button', { 'data-style': s, text: lbl(M.styles[s]), onclick: () => setStyle(s) })));
  setStyle(ui.style);
  if (ui.view) map.setView([ui.view[0], ui.view[1]], ui.view[2]); else map.setView(M.center, M.zoom);
  map.on('moveend', () => { const c = map.getCenter(); ui.view = [+c.lat.toFixed(1), +c.lng.toFixed(1), map.getZoom()]; saveUi(); });

  // Назви районів.
  for (const l of G.labels) {
    L.marker([-l.y, l.x], { interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'dlabel-wrap', iconSize: null, html: '<span class="dlabel"></span>' }) })
      .addTo(map).getElement().firstChild.textContent = l.name;
  }
  const syncZoomClass = () => map.getContainer().classList.toggle('map-z5', map.getZoom() >= 4.5);
  map.on('zoomend', syncZoomClass); syncZoomClass();

  const catOn = cat => (cat in ui.cats ? ui.cats[cat] : !catCfg(cat).off);
  const itemShown = it => catOn(it.cat) && !ui.itemOff[it.id];

  // Таємниці на карті (ui.myst): 'all', 'th:<тема>' або id таємниці. Тоді на карті лише їхні позначки (з урахуванням району
  // й «Ховати знайдене», без фільтрів категорій і неперевірених) та зупинки активного маршруту.
  let mystSet = null;
  function mystPoints(key) {
    if (!key) return [];
    const list = key === 'all' ? mysteries : key.startsWith('th:') ? mysteries.filter(m => m.theme === key.slice(3)) : mysteries.filter(m => m.id === key);
    return Array.from(new Set(list.flatMap(m => m.items)));
  }
  function syncMyst() {
    const pts = mystPoints(ui.myst);
    if (!pts.length) ui.myst = null;
    mystSet = pts.length ? new Set(pts.map(it => it.id)) : null;
  }
  syncMyst();

  // Видимі точки; кешується, доки не зміняться фільтри чи прогрес.
  let visCache = null;
  function visible() {
    if (visCache) return visCache;
    const refs = [], pins = [];
    // Зупинки активного маршруту видно завжди, хоч би які були фільтри; «Лише маршрут» ховає все інше.
    const only = active && ui.routeOnly;
    for (const it of items) {
      const sel = ui.sel === it.id;
      if (!sel) {
        const stop = activeSet && activeSet.has(it.id);
        if (mystSet) { if (!stop && !(mystSet.has(it.id) && inDistrict(it))) continue; }
        else if (only ? !stop : !stop && (!itemShown(it) || !inDistrict(it) || !inData(it))) continue;
        if (ui.hideDone && isDone(it)) continue;
      }
      (isRef(it) ? refs : pins).push(it);
    }
    return (visCache = refs.concat(pins));
  }

  function roundSquare(ctx, x, y, a) {
    const k = a * 0.35;
    ctx.moveTo(x - a + k, y - a);
    ctx.arcTo(x + a, y - a, x + a, y + a, k); ctx.arcTo(x + a, y + a, x - a, y + a, k);
    ctx.arcTo(x - a, y + a, x - a, y - a, k); ctx.arcTo(x - a, y - a, x + a, y - a, k);
    ctx.closePath();
  }
  // Пін: кругла головка радіуса R над вістрям (x, y), центр головки на R·PIN_D вище точки.
  // Неперевірені позначки мають пунктирну бурштинову обвідку (UNV) — такий самий знак стоїть біля фільтра.
  const PIN_D = 1.6, PIN_B = Math.acos(1 / PIN_D), EDGE = '#0b0f18', UNV = '#ffb547';
  function pinPath(ctx, x, y, R) {
    ctx.moveTo(x, y);
    ctx.arc(x, y - R * PIN_D, R, Math.PI / 2 + PIN_B, Math.PI / 2 - PIN_B + 2 * Math.PI);
    ctx.closePath();
  }
  // Розмір позначки росте з наближенням; від зуму 2 — піни з символом, далі — кольорові крапки.
  const pinR = z => (z < 1 ? 3.5 : z < 2 ? 5.5 : z < 3 ? 8.5 : 11);
  const PIN_ZOOM = 2;
  // Відстань від точки на карті до верху позначки: підказка й вікно точки не мають закривати пін.
  function markerLift(it) {
    const z = map.getZoom(), R = pinR(z);
    if (isRef(it)) return R * 0.8;
    return z >= PIN_ZOOM ? R * (PIN_D + 1) : R;
  }
  // Значки: чорний заповнений гліф на кольоровому піні (як на мапі GTA VI); у довідкових — квадрат.
  // SVG розтеризується один раз у полотно 64×64, далі позначки малюються з нього.
  const GLYPH_PX = 64;
  const sprites = {};
  function glyphSvg(name, ink) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"' + (ink ? ' color="' + ink + '"' : '') + '>' +
      (window.GLYPHS[name] || window.GLYPHS.question) + '</svg>';
  }
  function glyphSprite(name, ink) {
    const key = name + ink; let s = sprites[key];
    if (!s) {
      s = sprites[key] = { ready: false, canvas: document.createElement('canvas') };
      s.canvas.width = s.canvas.height = GLYPH_PX;
      const img = new Image();
      img.onload = () => { s.canvas.getContext('2d').drawImage(img, 0, 0, GLYPH_PX, GLYPH_PX); s.ready = true; pins.redraw(); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(glyphSvg(name, ink).replace('<svg ', '<svg width="' + GLYPH_PX + '" height="' + GLYPH_PX + '" '));
    }
    return s.ready ? s.canvas : null;
  }
  const PinsLayer = L.Layer.extend({
    onAdd(m) {
      this._m = m;
      const pane = m.createPane('pins');
      pane.style.zIndex = 450; pane.style.pointerEvents = 'none';
      this._c = L.DomUtil.create('canvas', '', pane);
      this._ctx = this._c.getContext('2d');
      this.hits = [];
      m.on('move zoom resize viewreset', this.redraw, this);
      m.on('zoomanim', () => { this._c.style.visibility = 'hidden'; });
      m.on('zoomend', () => { this._c.style.visibility = ''; this.redraw(); });
      this.redraw();
    },
    redraw() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); });
    },
    _draw() {
      const m = this._m, c = this._c, ctx = this._ctx;
      const size = m.getSize(), dpr = window.devicePixelRatio || 1;
      if (c.width !== size.x * dpr || c.height !== size.y * dpr) {
        c.width = size.x * dpr; c.height = size.y * dpr;
        c.style.width = size.x + 'px'; c.style.height = size.y + 'px';
      }
      L.DomUtil.setPosition(c, m.containerPointToLayerPoint([0, 0]));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);
      const z = m.getZoom(), s = Math.pow(2, z), min = m.getPixelBounds().min;
      const R = pinR(z), big = z >= PIN_ZOOM, pad = 24, lift = big ? R * (PIN_D + 1) : 0;
      const hits = this.hits = [];
      const list = [];
      for (const it of visible()) {
        const x = it.x * s - min.x, y = it.y * s - min.y;
        if (x < -pad || y < -pad || x > size.x + pad || y > size.y + pad + lift) continue;
        const ref = isRef(it), pin = big && !ref, r = ref ? R * 0.8 : R;
        list.push({ it, x, y, ref, pin, r, hx: x, hy: pin ? y - R * PIN_D : y });
      }
      // Довідкові квадрати знизу; піни — згори вниз, щоб нижчий на екрані перекривав вищий.
      list.sort((a, b) => (b.ref - a.ref) || (a.y - b.y));
      const one = p => {
        const { it, x, y, r, hx, hy } = p, done = isDone(it);
        ctx.globalAlpha = done ? 0.45 : 1;
        if (p.pin) { // тінь під вістрям — видно, де саме точка
          ctx.beginPath(); ctx.ellipse(x, y, R * 0.42, R * 0.17, 0, 0, 6.2832);
          ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fill();
        }
        ctx.beginPath();
        if (p.ref) roundSquare(ctx, x, y, r); else if (p.pin) pinPath(ctx, x, y, R); else ctx.arc(x, y, r, 0, 6.2832);
        ctx.fillStyle = it.color; ctx.fill();
        ctx.lineWidth = R < 5 ? 1 : 1.6; ctx.strokeStyle = EDGE; ctx.stroke();
        if (it.unverified) {
          ctx.setLineDash(R < 5 ? [2, 2] : [4, 3]); ctx.lineWidth = R < 5 ? 1.3 : 2.2; ctx.strokeStyle = UNV; ctx.stroke(); ctx.setLineDash([]);
        }
        if (big) { const g = glyphSprite(it.icon, it.ink); if (g) { const gs = r * (p.ref ? 1.6 : 1.46); ctx.drawImage(g, hx - gs / 2, hy - gs / 2, gs, gs); } }
        const no = big && routeIdx && routeIdx.get(it.id);
        if (no) { // номер зупинки активного маршруту — ліворуч угорі від головки
          const txt = String(no);
          ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
          const w = Math.max(15, ctx.measureText(txt).width + 7), bx = hx - r * 0.8 - w / 2, by = hy - r * 0.8 - 7.5;
          ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, w, 15, 7.5) : ctx.rect(bx, by, w, 15);
          ctx.fillStyle = done ? '#3a4a66' : '#ff4f9a'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = EDGE; ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, bx + w / 2, by + 8);
          ctx.globalAlpha = done ? 0.45 : 1;
        }
        if (done && big) {
          const cx = hx + r * 0.78, cy = hy - r * 0.78;
          ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.arc(cx, cy, 5.5, 0, 6.2832);
          ctx.fillStyle = '#4fd18b'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = EDGE; ctx.stroke();
          ctx.beginPath(); ctx.moveTo(cx - 2.6, cy); ctx.lineTo(cx - 0.6, cy + 2); ctx.lineTo(cx + 2.8, cy - 2.2);
          ctx.lineWidth = 1.8; ctx.stroke();
        }
      };
      let sel = null;
      for (const p of list) {
        one(p);
        hits.push(p);
        if (p.it.id === ui.sel) sel = p;
      }
      ctx.globalAlpha = 1;
      if (sel) {
        one(sel); // вибрана позначка — поверх сусідів
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(sel.hx, sel.hy, sel.r + 6, 0, 6.2832);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
        ctx.beginPath(); ctx.arc(sel.hx, sel.hy, sel.r + 6, 0, 6.2832);
        ctx.strokeStyle = '#ff4f9a'; ctx.lineWidth = 1.5; ctx.stroke();
      }
    },
    // Усі точки під курсором, найближчі першими. Якщо влучили в позначку з прогресом — довідкові під нею не беремо.
    // Влучання — у головку піна або біля вістря (самої точки на карті).
    hitAll(pt) {
      const found = [];
      for (const hh of this.hits) {
        const d = Math.min(Math.hypot(hh.hx - pt.x, hh.hy - pt.y), Math.hypot(hh.x - pt.x, hh.y - pt.y));
        if (d <= hh.r + 4) found.push({ it: hh.it, d, ref: hh.ref });
      }
      const list = found.some(f => !f.ref) ? found.filter(f => !f.ref) : found;
      return list.sort((a, b) => a.d - b.d).map(f => f.it);
    },
  });
  const pins = new PinsLayer().addTo(map);
  let statusRaf = 0;
  function invalidate() {
    visCache = null;
    pins.redraw();
    if (!statusRaf) statusRaf = requestAnimationFrame(() => {
      statusRaf = 0;
      const n = visible().length;
      $('#mapStatus').textContent = t('map.status', fmt(n) + ' ' + plural(n, 'items'));
      // Скільки неперевірених позначок у вибраних категоріях і районі (стільки й додасть фільтр, крім уже знайдених).
      let u = 0;
      for (const it of items) if (it.unverified && itemShown(it) && inDistrict(it) && !(ui.hideDone && isDone(it))) u++;
      $('#unvCount').textContent = fmt(u);
    });
  }

  const tip = L.tooltip({ className: 'tip', direction: 'top', offset: [0, -10], opacity: 1 });
  let hoverRaf = 0, lastMove = null;
  map.on('mousemove', e => {
    lastMove = e;
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      const hits = pins.hitAll(lastMove.containerPoint);
      map.getContainer().style.cursor = hits.length ? 'pointer' : '';
      if (hits.length) {
        tip.options.offset = L.point(0, -(markerLift(hits[0]) + 4));
        tip.setLatLng(hits[0].pt).setContent(hits[0].name + (hits[0].unverified ? ' · ' + t('pop.unverified') : '') + (hits.length > 1 ? '  +' + (hits.length - 1) : ''));
        if (!map.hasLayer(tip)) map.openTooltip(tip);
      } else if (map.hasLayer(tip)) map.closeTooltip(tip);
    });
  });
  map.on('mouseout', () => { if (map.hasLayer(tip)) map.closeTooltip(tip); });
  map.on('click', e => {
    // Кнопка у вікні точки перемальовує його вміст; клік по вже від’єднаній кнопці Leaflet вважає кліком по карті.
    const tg = e.originalEvent && e.originalEvent.target;
    if (tg && !map.getContainer().contains(tg)) return;
    const hits = pins.hitAll(e.containerPoint);
    if (map.hasLayer(tip)) map.closeTooltip(tip);
    if (!hits.length) { if (ui.sel) clearSel(); return; }
    if (hits.length === 1) openPopup(hits[0]); else openStack(hits);
  });

  // ---------- Спливаюче вікно ----------
  let popupItem = null, popupStack = null, popupAt = null;
  const popup = L.popup({ maxWidth: 360, autoPanPadding: [40, 40] });
  popup.on('remove', () => { popupItem = null; popupStack = null; popupAt = null; });
  // Хвостик вікна вказує на верх піна, а не на вістря (інакше вікно закриває саму позначку).
  const popupOffset = it => L.point(0, 7 - markerLift(it));
  function showPopup(it, content) {
    const w = map.getSize().x;
    popup.options.maxWidth = Math.max(230, Math.min(360, w - 56));
    popup.options.autoPanPadding = w < 600 ? [12, 24] : [40, 40];
    popup.options.offset = popupOffset(it);
    popupAt = it;
    if (map.hasLayer(popup)) popup.setLatLng(it.pt).setContent(content);
    else popup.setLatLng(it.pt).setContent(content).openOn(map);
  }
  map.on('zoomend', () => { if (popupAt && map.hasLayer(popup)) { popup.options.offset = popupOffset(popupAt); popup.update(); } });
  // Символ групи (як вкладки «Покажчика» ігрової мапи); колір — від тексту.
  function groupIcon(g) {
    const el = h('span', { class: 'gicon', 'aria-hidden': 'true' });
    el.innerHTML = glyphSvg(g.icon || 'question');
    return el;
  }
  // Значок у списках і вікнах: позначка (її власний символ) або категорія (значок категорії).
  // У неперевіреної позначки обвідка пунктирна, як на карті.
  function glyphEl(x) {
    const it = typeof x === 'string' ? null : x, cfg = catCfg(it ? it.cat : x);
    const el = h('span', { class: 'glyph' + (cfg.ref ? ' sq' : '') + (it && it.unverified ? ' unv' : ''), style: 'background:' + (it ? it.color : cfg.color), 'aria-hidden': 'true' });
    el.innerHTML = glyphSvg(it ? it.icon : cfg.icon, it ? it.ink : INK);
    return el;
  }
  // Значок теми таємниць (прибульці, привиди…): чорний гліф на кольорі теми.
  function mystGlyph(th) {
    const el = h('span', { class: 'glyph', style: 'background:' + ((th && th.color) || '#b7f34a'), 'aria-hidden': 'true' });
    el.innerHTML = glyphSvg((th && th.icon) || 'eye', INK);
    return el;
  }
  function openPopup(it, stack, refresh) {
    // Відкрита зупинка активного маршруту — поточне місце на маршруті: «Наступна» рахується від неї.
    if (!refresh && activeSet && activeSet.has(it.id) && ui.routeAt !== it.id) { ui.routeAt = it.id; saveUi(); renderRouteBar(); }
    popupItem = null;
    showPopup(it, popupContent(it, stack));
    popupItem = it; popupStack = stack || null;
  }
  function stackContent(hits) {
    const MAX = 12;
    return h('div', { class: 'pop' },
      h('h3', { text: t('pop.stack', hits.length) }),
      h('div', { class: 'sub', text: t('pop.stackHint') }),
      h('ul', { class: 'stack' }, hits.slice(0, MAX).map(it => h('li', null,
        h('button', { class: 'stack-item' + (isDone(it) ? ' done' : ''), onclick: () => openPopup(it, hits) },
          glyphEl(it), h('span', { class: 'nm', text: it.name }), h('small', { text: it.type || lbl(catCfg(it.cat)) }))))),
      hits.length > MAX ? h('div', { class: 'sub', text: t('pop.more', hits.length - MAX) }) : null);
  }
  function openStack(hits) {
    popupItem = null;
    showPopup(hits[0], stackContent(hits));
    popupStack = hits;
  }
  const gameCoords = it => Math.round(it.x * 32 - 16384) + ', ' + Math.round(16384 - it.y * 32);
  function where(it) {
    const parts = [];
    if (it.type && it.type !== it.name) parts.push(it.type);
    const place = it.area || it.district;
    if (place) parts.push(place);
    return parts.join(' · ');
  }
  function popupContent(it, stack) {
    const cfg = catCfg(it.cat);
    const done = isDone(it);
    const actions = h('div', { class: 'actions' });
    if (!cfg.ref) {
      actions.append(
        h('button', { class: 'primary' + (done ? ' on' : ''), 'aria-pressed': String(done), text: done ? t('pop.found') : t('pop.markFound'), onclick: () => setDone(it, !isDone(it)) }),
        h('button', { text: t('pop.next') + ' →', title: t('pop.nextTitle'), onclick: () => nextNearby(it) }));
    }
    // У Leonida.exe адреса сторінки внутрішня (leonida.local), тож посилання поза програмою не відкриється.
    if (!HOST) actions.append(h('button', { text: t('pop.copy'), onclick: () => copyLink(it) }));
    if (!cfg.ref) actions.append(h('button', { text: t('pop.toList'), onclick: () => showInList(it) }));
    // Маршрут: зупинка активного — «Наступна зупинка» і «Прибрати»; інша точка — «+ У маршрут» (активний або новий).
    const onRoute = activeSet && activeSet.has(it.id);
    let routeLine = null;
    if (onRoute) {
      routeLine = h('div', { class: 'route-line' }, h('span', { class: 'stop-no', text: routeIdx.get(it.id) || '·' }),
        h('span', { text: t('pop.stop', routeIdx.get(it.id) || '?', fmt(routeIdx.size), active.name) }));
      actions.append(
        h('button', { class: done || cfg.ref ? 'primary' : null, text: t('routes.next') + ' →', title: t('routes.nextTitle'), onclick: () => stepRoute(1) }),
        h('button', { text: t('pop.unroute'), title: t('pop.unrouteTitle', active.name), onclick: () => removeStop(active, it.id) }));
    } else {
      actions.append(h('button', { class: 'add-route', text: '+ ' + t('pop.toRoute'), title: active ? t('pop.toRouteTitle', active.name) : t('pop.toRouteNew'),
        onclick: () => addStop(it) }));
    }
    const dl = h('dl');
    if (it.real) dl.append(h('dt', { text: t('pop.real') }), h('dd', { text: it.real }));
    if (it.service) dl.append(h('dt', { text: t('pop.service') }), h('dd', { text: it.service }));
    dl.append(h('dt', { text: t('pop.coords') }), h('dd', { text: gameCoords(it) }));
    // Точка належить таємниці — посилання на її опис у вкладці «Таємниці».
    const mm = mystOf[it.id];
    const mystLine = mm ? h('button', { class: 'myst-link', title: t('pop.mystTitle'), onclick: () => openMyst(mm.id) },
      mystGlyph(themeById[mm.theme]), h('span', { text: t('pop.myst', mtext(mm.name)) }), ' →') : null;
    return h('div', { class: 'pop' },
      stack ? h('button', { class: 'back', text: t('pop.back', stack.length), onclick: () => openStack(stack) }) : null,
      h('div', { class: 'kind' }, glyphEl(it), lbl(cfg) + (cfg.ref ? ' · ' + t('pop.ref') : '')),
      h('h3', null, it.name, it.unverified ? h('span', { class: 'badge', title: t(it.pending ? 'pop.pendingTitle' : 'pop.unverifiedTitle'), text: t('pop.unverified') }) : null),
      where(it) ? h('div', { class: 'sub', text: where(it) }) : null,
      it.desc ? h('p', { class: 'desc', lang: it.descLang, text: it.desc }) : null,
      mystLine, dl, routeLine, actions);
  }
  function nextNearby(it) {
    let best = null, bd = Infinity;
    for (const o of byCat[it.cat]) {
      if (o === it || isDone(o) || !inDistrict(o) || !inData(o)) continue;
      const d = (o.x - it.x) ** 2 + (o.y - it.y) ** 2;
      if (d < bd) { bd = d; best = o; }
    }
    if (best) focusItem(best); else toast(t('pop.noNext'));
  }
  function linkFor(it) { return location.href.split('#')[0] + '#id=' + encodeURIComponent(it.id); }
  function copyLink(it) {
    const url = linkFor(it);
    const fallback = () => {
      const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = url; document.body.append(ta);
      ta.select(); try { document.execCommand('copy'); } catch (e) { /* немає буфера */ } ta.remove();
    };
    history.replaceState(null, '', '#id=' + encodeURIComponent(it.id));
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).catch(fallback); else fallback();
    toast(t('pop.copied'));
  }

  function clearSel() { ui.sel = null; saveUi(); invalidate(); }
  function focusItem(it) {
    setTab('map');
    if (narrow() && sideOpen) { sideOpen = false; applySide(); }
    if (!inDistrict(it) && !(activeSet && activeSet.has(it.id))) setDistrict('', true);
    ui.sel = it.id; saveUi(); invalidate();
    // Без анімації: вікно, відкрите посеред анімації зуму, зсунуло б карту за старим масштабом.
    map.setView(it.pt, Math.max(map.getZoom(), 4), { animate: false });
    openPopup(it);
  }

  // ---------- Райони ----------
  let outline = null;
  function districtOptions(sel) {
    sel.replaceChildren(h('option', { value: '', text: t('map.allDistricts') }),
      ...districts.map(d => h('option', { value: d.name, text: d.name })), h('option', { value: REST, text: t('map.rest') }));
    sel.value = ui.district;
  }
  function setDistrict(name, keepView) {
    ui.district = name; saveUi();
    $('#district').value = name; $('#listDistrict').value = name;
    if (outline) { map.removeLayer(outline); outline = null; }
    const d = districts.find(x => x.name === name);
    if (d) {
      outline = L.polygon(d.rings.map(r => r.map(([x, y]) => [-y, x])), { color: '#ff4f9a', weight: 2, fillOpacity: 0.06, interactive: false, dashArray: '6 4' }).addTo(map);
      if (!keepView) map.fitBounds(outline.getBounds(), { padding: [30, 30] });
    }
    const bar = $('#districtBar');
    const label = d ? d.name : name === REST ? t('map.rest') : '';
    bar.hidden = !label;
    document.body.classList.toggle('has-district', !!label); // панель таємниць тоді стає під панеллю району
    if (label) bar.replaceChildren(h('span', { text: t('map.onlyDistrict', label) }),
      h('button', { 'aria-label': t('map.showAll'), title: t('map.showAll'), text: '✕', onclick: () => setDistrict('') }));
    refreshAll();
  }
  districtOptions($('#district')); districtOptions($('#listDistrict'));

  // ---------- Маршрути на карті ----------
  // Тонкий пунктир — увесь маршрут; яскрава лінія — ще не пройдені зупинки по порядку (шлях попереду).
  map.createPane('route').style.zIndex = 440;
  let routeLines = [];
  function drawRoute() {
    routeLines.forEach(l => map.removeLayer(l)); routeLines = [];
    if (!active) return;
    const stops = stopsOf(active), ahead = stops.filter(s => !isDone(s));
    const o = { pane: 'route', interactive: false, lineJoin: 'round' };
    if (stops.length > 1) routeLines.push(L.polyline(stops.map(s => s.pt), Object.assign({ color: '#fff', weight: 2, opacity: 0.4, dashArray: '3 7' }, o)));
    if (ahead.length > 1) {
      routeLines.push(L.polyline(ahead.map(s => s.pt), Object.assign({ color: '#0b0f18', weight: 7, opacity: 0.45 }, o)));
      routeLines.push(L.polyline(ahead.map(s => s.pt), Object.assign({ color: '#ff4f9a', weight: 3.5, opacity: 0.95 }, o)));
    }
    routeLines.forEach(l => l.addTo(map));
  }
  // Поточне місце на маршруті — остання відкрита зупинка (ui.routeAt).
  const routePos = () => (active ? active.ids.indexOf(ui.routeAt) : -1);
  // Наступна: перша незнайдена після поточної; коли попереду порожньо — перша незнайдена з початку (довідкові місця
  // відвідують лише раз, тож по колу їх не беремо). null — усе знайдено.
  function nextStop() {
    if (!active) return null;
    const ids = active.ids, pos = routePos();
    for (let i = pos + 1; i < ids.length; i++) { const it = byId[ids[i]]; if (it && !isDone(it)) return it; }
    for (let i = 0; i <= pos && i < ids.length; i++) { const it = byId[ids[i]]; if (it && !isRef(it) && !isDone(it)) return it; }
    return null;
  }
  function prevStop() {
    if (!active) return null;
    for (let i = routePos() - 1; i >= 0; i--) { const it = byId[active.ids[i]]; if (it) return it; }
    return null;
  }
  function stepRoute(dir) {
    const it = dir > 0 ? nextStop() : prevStop();
    if (!it) { toast(t(dir > 0 ? 'routes.finished' : 'routes.atStart')); return; }
    ui.routeAt = it.id;
    focusItem(it); renderRouteBar();
  }
  function routeCount(st) {
    const parts = [];
    if (st.total) parts.push(st.done + ' / ' + st.total);
    if (st.places) parts.push(fmt(st.places) + ' ' + plural(st.places, 'routes.places'));
    return parts.join(' · ') || t('routes.noStops');
  }
  function renderRouteBar() {
    const bar = $('#routeBar');
    bar.hidden = !active;
    document.body.classList.toggle('has-route', !!active);
    if (!active) return;
    const st = routeStats(active), next = nextStop(), pos = routePos();
    bar.replaceChildren(
      h('button', { class: 'rb-name', title: t('routes.openTitle'), onclick: () => { ui.routeSel = active.id; setTab('routes'); } },
        h('b', { text: active.name }), h('span', { class: 'rb-n', text: routeCount(st) })),
      h('button', { class: 'rb-step', 'aria-label': t('routes.prev'), title: t('routes.prev'), disabled: !prevStop(), text: '◀', onclick: () => stepRoute(-1) }),
      h('button', { class: 'rb-next', title: next ? t('routes.nextTo', next.name) : t('routes.finished'), disabled: !next, onclick: () => stepRoute(1) },
        next ? t(pos < 0 ? 'routes.start' : 'routes.next') + ' ▶' : t('routes.done')),
      h('label', { class: 'check rb-only', title: t('routes.onlyTitle') },
        h('input', { type: 'checkbox', id: 'routeOnly', checked: !!ui.routeOnly, onchange: e => { ui.routeOnly = e.target.checked; saveUi(); invalidate(); } }),
        h('span', { text: t('routes.only') })),
      h('button', { class: 'rb-close', 'aria-label': t('routes.hide'), title: t('routes.hide'), text: '✕', onclick: () => setActive(null) }));
  }
  function refreshRoutes() {
    syncActive();
    drawRoute(); renderRouteBar(); invalidate();
    if (ui.tab === 'routes') renderRoutes();
    if (popupItem) openPopup(popupItem, popupStack, true);
  }
  function saveRoutes() { saveProgress(); refreshRoutes(); }
  function setActive(id) {
    ui.route = id; ui.routeAt = null; saveUi();
    refreshRoutes();
  }
  function createRoute(name, ids) {
    const r = { id: newId(), name: String(name).trim().slice(0, 80) || t('routes.defaultName', progress.routes.length + 1), ids: ids || [] };
    progress.routes.push(r);
    return r;
  }
  function addStop(it, r) {
    const snap = snapshot(true, false);
    const target = r || active || createRoute(t('routes.defaultName', progress.routes.length + 1));
    if (!r && !active) { ui.route = target.id; ui.routeAt = null; }
    if (target.ids.includes(it.id)) { toast(t('toast.routeHas', it.name, target.name)); return; }
    if (target.ids.length >= MAX_STOPS) { toast(t('routes.full', fmt(MAX_STOPS))); return; }
    target.ids.splice(insertAt(target, it), 0, it.id);
    saveUi(); saveRoutes();
    toast(t('toast.routeAdd', it.name, target.name), () => restore(snap));
  }
  function removeStop(r, id) {
    const snap = snapshot(true, false), it = byId[id];
    r.ids = r.ids.filter(x => x !== id);
    if (ui.routeAt === id) ui.routeAt = null;
    saveRoutes();
    toast(t('toast.routeDel', it ? it.name : id, r.name), () => restore(snap));
  }
  // Новий маршрут із незнайдених точок списку; порядок — найкоротший обхід від центру карти, або як у списку (ordered:
  // кроки ланцюжка таємниці йдуть по черзі).
  function routeFrom(list, name, ordered) {
    list = list.filter(it => !isDone(it));
    if (!list.length) { toast(t('routes.emptyFrom')); return null; }
    if (list.length > MAX_STOPS) { toast(t('routes.tooMany', fmt(list.length), fmt(MAX_STOPS))); return null; }
    const c = map.getCenter();
    const snap = snapshot(true, false);
    const r = createRoute(name, (ordered ? list : orderStops(list, { x: c.lng, y: -c.lat })).map(it => it.id));
    ui.routeSel = r.id;
    setActive(r.id); saveProgress();
    toast(t('toast.routeNew', r.name, fmt(list.length)), () => { restore(snap); ui.route = null; syncActive(); refreshRoutes(); });
    setTab('routes');
    return r;
  }
  // Маршрут з того, що зараз показано на карті (категорії, район, неперевірені), без знайденого й довідкових місць.
  function routeFromMap() {
    const list = items.filter(it => itemShown(it) && inDistrict(it) && inData(it) && !isRef(it));
    const cats = Array.from(new Set(list.map(it => it.cat)));
    const preset = C.presets.find(presetActive);
    let name = cats.length === 1 ? lbl(catCfg(cats[0])) : cats.length === 2 ? cats.map(c => lbl(catCfg(c))).join(' + ')
      : preset ? lbl(preset) : t('routes.mixName', cats.length);
    const d = districts.find(x => x.name === ui.district);
    if (d) name += ' · ' + d.name; else if (ui.district === REST) name += ' · ' + t('map.rest');
    return routeFrom(list, name);
  }
  function showRoute(r) {
    // Новий активний маршрут починається з початку; вже активний зберігає поточну зупинку.
    if (active !== r) { map.closePopup(); ui.sel = null; setActive(r.id); }
    setTab('map');
    if (narrow() && sideOpen) { sideOpen = false; applySide(); }
    const stops = stopsOf(r);
    if (stops.length === 1) focusItem(stops[0]);
    else if (stops.length) { if (ui.district && stops.some(s => !inDistrict(s))) setDistrict('', true); map.fitBounds(L.latLngBounds(stops.map(s => s.pt)), { padding: [50, 50], maxZoom: 4 }); }
  }
  $('#district').addEventListener('change', e => setDistrict(e.target.value));
  $('#listDistrict').addEventListener('change', e => setDistrict(e.target.value, true));

  // ---------- Бічна панель фільтрів ----------
  const side = $('#side');
  const narrowMQ = window.matchMedia('(max-width: 760px)');
  const narrow = () => narrowMQ.matches;
  let sideOpen = narrow() ? false : ui.side !== false;
  function applySide() {
    side.classList.toggle('collapsed', !sideOpen);
    const b = $('#sideToggle');
    b.classList.toggle('open', sideOpen);
    b.setAttribute('aria-expanded', String(sideOpen));
    b.title = sideOpen ? t('map.filtersClose') : t('map.filtersOpen');
    b.replaceChildren(icon(sideOpen ? 'chevronLeft' : 'filter'), h('span', { class: 'txt', text: sideOpen ? t('map.filtersClose') : t('map.filtersOpen') }));
    setTimeout(() => map.invalidateSize(), 0);
  }
  function toggleSide(open) {
    sideOpen = open == null ? !sideOpen : open;
    if (!narrow()) { ui.side = sideOpen; saveUi(); }
    applySide();
  }
  $('#sideToggle').addEventListener('click', () => { toggleSide(); if (sideOpen && narrow()) side.focus({ preventScroll: true }); });
  side.tabIndex = -1;
  $('#scrim').addEventListener('click', () => { toggleSide(false); $('#sideToggle').focus({ preventScroll: true }); });
  narrowMQ.addEventListener('change', () => { sideOpen = narrow() ? false : ui.side !== false; applySide(); });

  // Швидкі набори: показують лише свої категорії.
  const presetCats = p => catOrder.filter(c => (p.test ? p.test(catCfg(c)) : p.groups.includes(catCfg(c).group)));
  function presetActive(p) {
    const want = new Set(presetCats(p));
    return catOrder.every(c => catOn(c) === want.has(c));
  }
  function renderPresets() {
    $('#presets').replaceChildren(...C.presets.map(p => h('button', {
      'aria-pressed': String(presetActive(p)), text: lbl(p), title: (lang === 'en' ? p.titleEn : p.title) || null,
      onclick: () => {
        const want = new Set(presetCats(p));
        catOrder.forEach(c => { ui.cats[c] = want.has(c); });
        saveUi(); invalidate(); renderFilters(); renderPresets();
      },
    })));
  }

  function countText(list) {
    const st = stats(list);
    return { text: st.done + '/' + st.total, full: st.total > 0 && st.done === st.total };
  }
  // Скільки неперевірених у категорії сховано фільтром: інакше категорія з самими неперевіреними виглядала б порожньою (0/0).
  function hiddenUnv(cat) {
    if (ui.unverified) return null;
    let n = 0;
    for (const it of byCat[cat]) if (inDistrict(it) && !inData(it)) n++;
    return n ? h('span', { class: 'cat-unv', title: t('map.hiddenUnv', fmt(n)) }, h('span', { class: 'unv-mark', 'aria-hidden': 'true' }), fmt(n)) : null;
  }
  function renderFilters() {
    const box = $('#filters');
    const scroll = box.scrollTop;
    box.replaceChildren();
    for (const g of C.groups) {
      const cats = catOrder.filter(c => catCfg(c).group === g.id);
      if (!cats.length) continue;
      const on = cats.filter(catOn).length;
      const gcb = h('input', { type: 'checkbox', checked: on === cats.length, 'aria-label': t('map.groupToggle', lbl(g)),
        onchange: e => { cats.forEach(c => { ui.cats[c] = e.target.checked; }); saveUi(); invalidate(); renderFilters(); renderPresets(); } });
      gcb.indeterminate = on > 0 && on < cats.length;
      const prog = cats.filter(c => !catCfg(c).ref);
      const ct = prog.length ? countText(prog.flatMap(c => byCat[c])) : null;
      box.append(h('div', { class: 'group-head' },
        h('label', { title: t('map.groupToggle', lbl(g)) }, gcb, groupIcon(g), lbl(g)),
        ct ? h('span', { class: 'cat-count' + (ct.full ? ' full' : ''), title: t('map.countTitle'), text: ct.text }) : null));
      for (const cat of cats) box.append(catBlock(cat));
    }
    box.scrollTop = scroll;
  }
  function refreshCatRow(cat) {
    const old = $('#filters .cat[data-cat="' + cat + '"]');
    if (old) old.replaceWith(catBlock(cat));
  }
  function catBlock(cat) {
    const cfg = catCfg(cat);
    const open = !!ui.expanded[cat];
    const listId = 'items-' + cat;
    const list = byCat[cat].filter(it => inDistrict(it) && inData(it));
    const cb = h('input', { type: 'checkbox', checked: catOn(cat),
      onchange: e => {
        ui.cats[cat] = e.target.checked; saveUi(); invalidate(); renderFilters(); renderPresets();
        const n = $('#filters .cat[data-cat="' + cat + '"] .cat-label input'); if (n) n.focus();
      } });
    const ct = countText(list);
    const block = h('div', { class: 'cat' + (cfg.ref ? ' cat-ref' : ''), 'data-cat': cat },
      h('div', { class: 'cat-row' },
        h('label', { class: 'cat-label' }, cb, glyphEl(cat), h('span', { class: 'cat-name', text: lbl(cfg) })),
        hiddenUnv(cat),
        cfg.ref ? h('span', { class: 'cat-count', title: t('map.refCount'), text: String(list.length) })
          : h('span', { class: 'cat-count' + (ct.full ? ' full' : ''), title: t('map.countTitle'), text: ct.text }),
        h('button', { class: 'expand' + (open ? ' open' : ''), 'aria-expanded': String(open), 'aria-controls': listId,
          'aria-label': t(open ? 'map.collapse' : 'map.expand', lbl(cfg)), title: t(open ? 'map.collapse' : 'map.expand', lbl(cfg)),
          onclick: () => { ui.expanded[cat] = !open; saveUi(); refreshCatRow(cat); const b = $('#filters .cat[data-cat="' + cat + '"] .expand'); if (b) b.focus(); } },
        icon('chevron'))));
    if (open) {
      const box = h('div', { class: 'items', id: listId });
      for (const it of list) {
        box.append(h('div', { class: 'item-row' + (isDone(it) ? ' done' : ''), 'data-id': it.id },
          h('button', { class: 'nm', text: it.name, title: where(it) || t('map.focus'), onclick: () => focusItem(it) }),
          it.unverified ? h('span', { class: 'unv-mark', role: 'img', 'aria-label': t('pop.unverified'), title: t(it.pending ? 'pop.pendingTitle' : 'pop.unverifiedTitle') }) : null,
          cfg.ref ? null : h('input', { type: 'checkbox', checked: isDone(it), 'aria-label': t('map.doneLabel', it.name), onchange: e => setDone(it, e.target.checked) })));
      }
      block.append(box);
    }
    return block;
  }

  $('#hideDone').checked = ui.hideDone;
  $('#hideDone').addEventListener('change', e => { ui.hideDone = e.target.checked; saveUi(); invalidate(); });
  // «Показувати неперевірені» — один стан для карти й чек-листа, як і район.
  function setUnverified(v) {
    ui.unverified = !!v; saveUi();
    $('#showUnverified').checked = $('#listUnverified').checked = ui.unverified;
    refreshAll();
  }
  $('#showUnverified').checked = $('#listUnverified').checked = !!ui.unverified;
  $('#showUnverified').addEventListener('change', e => setUnverified(e.target.checked));
  $('#listUnverified').addEventListener('change', e => setUnverified(e.target.checked));
  $('#resetFilters').addEventListener('click', () => {
    ui.cats = {}; ui.itemOff = {}; ui.sel = null; ui.hideDone = false; ui.unverified = false; ui.myst = null; syncMyst();
    $('#hideDone').checked = false; $('#showUnverified').checked = $('#listUnverified').checked = false;
    saveUi(); setDistrict('', true); renderPresets();
  });
  $('#allOff').addEventListener('click', () => {
    catOrder.forEach(c => { ui.cats[c] = false; }); ui.sel = null;
    saveUi(); renderFilters(); invalidate(); renderPresets();
  });

  // Пошук на карті: усі слова мають знайтися (без урахування регістру й діакритики).
  const shownNow = it => itemShown(it) && inData(it);
  function searchItems(q, limit) {
    const words = norm(q).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const res = [];
    for (const it of items) if (words.every(w => it.search.includes(w))) res.push(it);
    // Спершу точний збіг назви, далі видимі на карті. Сховані фільтром (зокрема неперевірені) теж знаходяться — з підписом.
    const qn = norm(q).trim();
    res.sort((a, b) => (norm(b.name).startsWith(qn) - norm(a.name).startsWith(qn)) || (shownNow(b) - shownNow(a)));
    return res.slice(0, limit);
  }
  function renderSearch() {
    const q = $('#mapSearch').value;
    const box = $('#searchResults');
    box.hidden = !q.trim();
    if (box.hidden) return;
    const res = searchItems(q, 80);
    box.replaceChildren(...(res.length ? res.map(it => h('button', {
      class: 'result' + (isDone(it) ? ' done' : ''), onclick: () => focusItem(it),
    }, glyphEl(it), h('span', { class: 'nm' }, h('b', { text: it.name }),
      h('small', { text: [where(it), it.unverified ? t('pop.unverified') : '', shownNow(it) ? '' : t('map.hiddenResult')].filter(Boolean).join(' · ') })))) : [h('div', { class: 'empty', text: t('map.noResults') })]));
  }
  $('#mapSearch').addEventListener('input', renderSearch);
  $('#mapSearch').addEventListener('keydown', e => {
    const first = $('#searchResults .result');
    if (e.key === 'Enter' && first) { e.preventDefault(); first.click(); }
    if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
    if (e.key === 'Escape') { e.target.value = ''; renderSearch(); }
  });
  $('#searchResults').addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const list = $$('#searchResults .result');
    const i = list.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i === 0) $('#mapSearch').focus();
    else (list[i + (e.key === 'ArrowDown' ? 1 : -1)] || list[i]).focus();
  });

  // ---------- Чек-лист ----------
  const PAGE = 120;
  const shownCount = {};
  function renderChecklist() {
    const box = $('#checklist');
    const scroll = box.scrollTop;
    const words = norm($('#listSearch').value).trim().split(/\s+/).filter(Boolean);
    const match = it => inDistrict(it) && inData(it) && (!ui.onlyOpen || !isDone(it)) && words.every(w => it.search.includes(w));
    box.replaceChildren();
    // Огляд: прогрес за групами.
    const sum = h('div', { class: 'summary', 'aria-label': t('list.summary') });
    for (const g of C.groups) {
      const cats = catOrder.filter(c => catCfg(c).group === g.id && !catCfg(c).ref);
      if (!cats.length) continue;
      const st = stats(cats.flatMap(c => byCat[c]));
      sum.append(h('a', { class: 'sum-card', href: '#g-' + g.id, onclick: e => { e.preventDefault(); const el = $('#g-' + g.id); if (el) el.scrollIntoView(); } },
        h('b', null, groupIcon(g), lbl(g)), bar(st), h('span', { class: 'n', text: st.done + ' / ' + st.total + (st.total ? ' · ' + Math.round(st.done / st.total * 100) + '%' : '') })));
    }
    box.append(sum);
    let any = false;
    for (const g of C.groups) {
      const cats = catOrder.filter(c => catCfg(c).group === g.id && !catCfg(c).ref);
      const secs = [];
      for (const cat of cats) {
        const list = byCat[cat].filter(match);
        if (!list.length && (words.length || ui.onlyOpen || ui.district)) continue;
        secs.push(section(cat, list, words.length > 0));
      }
      if (!secs.length) continue;
      any = true;
      const st = stats(cats.flatMap(c => byCat[c]));
      box.append(h('div', { class: 'group', id: 'g-' + g.id }, h('h2', null, groupIcon(g), lbl(g), h('small', { text: st.done + ' / ' + st.total })), secs));
    }
    if (!any) box.append(h('div', { class: 'empty', text: t('nothing') }));
    box.scrollTop = scroll;
  }
  function bar(st) { return h('span', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: 'width:' + (st.total ? st.done / st.total * 100 : 0) + '%' })); }
  function section(cat, list, searching) {
    const cfg = catCfg(cat);
    const st = stats(byCat[cat]);
    const open = searching || !!ui.open[cat];
    const bodyId = 'body-' + cat;
    const sec = h('section', { class: 'section' + (open ? ' open' : ''), id: 'sec-' + cat });
    const body = h('div', { class: 'sec-body', id: bodyId });
    const fill = () => {
      body.replaceChildren();
      const open = list.filter(it => !isDone(it)).length;
      if (open) body.append(h('div', { class: 'sec-actions' }, h('button', { title: t('list.routeFromTitle'), onclick: () => {
        const d = districts.find(x => x.name === ui.district);
        routeFrom(list, lbl(cfg) + (d ? ' · ' + d.name : ui.district === REST ? ' · ' + t('map.rest') : ''));
      } }, t('list.routeFrom', fmt(open)))));
      const n = shownCount[cat] || PAGE;
      list.slice(0, n).forEach(it => body.append(entry(it)));
      if (list.length > n) body.append(h('button', { class: 'more', text: t('list.more', Math.min(PAGE, list.length - n)), onclick: () => { shownCount[cat] = n + PAGE; fill(); } }));
      // Розділ, де все неперевірене, інакше був би порожнім без пояснення.
      const hid = list.length || ui.unverified ? 0 : byCat[cat].filter(it => inDistrict(it) && !inData(it)).length;
      if (hid) body.append(h('div', { class: 'empty' }, t('list.onlyUnv', fmt(hid)) + ' ',
        h('button', { text: t('map.unverified'), onclick: () => setUnverified(true) })));
    };
    const head = h('button', { class: 'sec-head', 'aria-expanded': String(open), 'aria-controls': bodyId,
      onclick: () => {
        const o = !sec.classList.contains('open');
        ui.open[cat] = o; saveUi();
        sec.classList.toggle('open', o); head.setAttribute('aria-expanded', String(o));
        if (o && !body.childNodes.length) fill();
      } },
      icon('chevron', 'chev'), glyphEl(cat), h('span', { class: 'sec-title', text: lbl(cfg) }), hiddenUnv(cat), bar(st),
      h('span', { class: 'sec-count', text: st.done + ' / ' + st.total }));
    if (open) fill();
    sec.append(head, body);
    return sec;
  }
  function entry(it) {
    const id = 'cb-' + it.id;
    return h('div', { class: 'entry' + (isDone(it) ? ' done' : ''), 'data-id': it.id },
      h('div', { class: 'e-check' }, h('input', { type: 'checkbox', id, checked: isDone(it), onchange: e => setDone(it, e.target.checked) })),
      h('div', { class: 'e-main' },
        h('label', { class: 'e-name', for: id, text: it.name }),
        it.unverified ? h('span', { class: 'badge', title: t(it.pending ? 'pop.pendingTitle' : 'pop.unverifiedTitle'), text: t('pop.unverified') }) : null,
        where(it) ? h('div', { class: 'e-meta', text: where(it) }) : null,
        it.desc ? h('div', { class: 'e-desc', lang: it.descLang, text: it.desc }) : null),
      h('div', { class: 'e-btns' },
        h('button', { class: 'go', title: t('list.onMap'), onclick: () => focusItem(it) }, icon('pin'), h('span', { class: 'txt', text: t('list.onMap') })),
        h('button', { class: 'go add-route', title: active ? t('pop.toRouteTitle', active.name) : t('pop.toRouteNew'), 'aria-label': t('pop.toRoute') + ': ' + it.name, text: '+', onclick: () => addStop(it) })));
  }
  function showInList(it) {
    ui.open[it.cat] = true; saveUi();
    $('#listSearch').value = '';
    if (ui.onlyOpen && isDone(it)) { ui.onlyOpen = false; $('#onlyOpen').checked = false; }
    // Неперевірена позначка, схована фільтром, — вмикаємо «Показувати неперевірені», інакше її немає в чек-листі.
    if (!inData(it)) setUnverified(true);
    const idx = byCat[it.cat].filter(o => inDistrict(o) && inData(o)).indexOf(it);
    if (idx >= (shownCount[it.cat] || PAGE)) shownCount[it.cat] = idx + 1;
    setTab('list');
    const el = $('#checklist .entry[data-id="' + CSS.escape(it.id) + '"]');
    if (el) { el.scrollIntoView({ block: 'center' }); const cb = $('input', el); if (cb) cb.focus({ preventScroll: true }); }
  }
  let listTimer = 0;
  $('#listSearch').addEventListener('input', () => { clearTimeout(listTimer); listTimer = setTimeout(renderChecklist, 150); });
  $('#onlyOpen').checked = ui.onlyOpen;
  $('#onlyOpen').addEventListener('change', e => { ui.onlyOpen = e.target.checked; saveUi(); renderChecklist(); });
  $('#expandAll').addEventListener('click', () => { catOrder.forEach(c => { ui.open[c] = true; }); saveUi(); renderChecklist(); });
  $('#collapseAll').addEventListener('click', () => { ui.open = {}; saveUi(); renderChecklist(); });

  // ---------- Маршрути: вкладка ----------
  const RPAGE = 200;
  const routeShown = {};
  let addQuery = '';
  // Після перемальовування фокус повертається на той самий елемент (data-focus), щоб клавіатурою можна було
  // кілька разів поспіль підняти зупинку чи поставити галочку.
  function keepFocus(render, root) {
    const a = document.activeElement, key = a && a.dataset ? a.dataset.focus : null;
    render();
    if (key) { const el = $((root || '#routes') + ' [data-focus="' + CSS.escape(key) + '"]'); if (el) el.focus({ preventScroll: true }); }
  }
  function renderRoutes() { keepFocus(renderRoutesNow); }
  function renderRoutesNow() {
    const routes = progress.routes;
    // На вузькому екрані список і вибраний маршрут — окремі «сторінки»; на широкому маршрут вибрано завжди.
    let cur = routeById(ui.routeSel);
    if (!cur && !narrow()) cur = active || routes[0] || null;
    $('#routes').classList.toggle('detail-open', !!cur);
    const list = $('#routeList');
    list.replaceChildren(...routes.map(r => {
      const st = routeStats(r);
      return h('button', { class: 'r-card', 'data-focus': 'card-' + r.id, 'aria-current': r === cur ? 'true' : null,
        onclick: () => { ui.routeSel = r.id; saveUi(); addQuery = ''; renderRoutes(); const n = $('#routeDetail [data-focus="name"]'); if (narrow() && n) n.focus({ preventScroll: true }); } },
        h('span', { class: 'r-card-top' }, h('b', { text: r.name }), r === active ? h('span', { class: 'chip', text: t('routes.active') }) : null),
        bar({ done: st.done, total: st.total }),
        h('span', { class: 'n', text: routeCount(st) }));
    }));
    if (!routes.length) list.append(h('div', { class: 'r-hint' }, h('p', { text: t('routes.emptyList') })));
    const box = $('#routeDetail');
    box.replaceChildren();
    if (!cur) {
      box.append(h('div', { class: 'r-hint big' }, h('h2', { text: t('routes.introTitle') }), ...t('routes.intro').split('\n').map(s => h('p', { text: s }))));
      return;
    }
    const stops = stopsOf(cur), st = routeStats(cur), isAct = cur === active;
    const name = h('input', { class: 'r-name', 'data-focus': 'name', value: cur.name, maxLength: 80, 'aria-label': t('routes.nameLabel'),
      onchange: e => { cur.name = e.target.value.trim().slice(0, 80) || cur.name; saveRoutes(); },
      onkeydown: e => { if (e.key === 'Enter') e.target.blur(); } });
    const km = routeKm(stops);
    box.append(
      h('button', { class: 'r-back', onclick: () => { ui.routeSel = null; saveUi(); renderRoutes(); } }, '← ' + t('routes.all')),
      h('div', { class: 'r-head' }, name),
      h('div', { class: 'r-meta' }, bar({ done: st.done, total: st.total }),
        h('span', { text: routeCount(st) }),
        stops.length > 1 ? h('span', { title: t('routes.kmTitle'), text: t('routes.km', km.toLocaleString(lang === 'uk' ? 'uk-UA' : 'en-US', { maximumFractionDigits: 1 })) }) : null),
      h('div', { class: 'r-actions' },
        h('button', { class: 'primary', 'data-focus': 'go', disabled: !stops.length, onclick: () => showRoute(cur) }, (isAct ? t('routes.showMap') : t('routes.go')) + ' ▶'),
        isAct ? h('button', { 'data-focus': 'stop', onclick: () => setActive(null), text: t('routes.hide') }) : null,
        h('button', { 'data-focus': 'opt', disabled: stops.length < 3, title: t('routes.optimizeTitle'), text: t('routes.optimize'), onclick: () => {
          const snap = snapshot(true, false), before = routeKm(stopsOf(cur));
          const [first, ...rest] = stopsOf(cur), lost = cur.ids.filter(id => !byId[id]);
          cur.ids = [first.id].concat(orderStops(rest, first).map(it => it.id), lost);
          saveRoutes();
          toast(t('toast.optimized', fmtKm(before), fmtKm(routeKm(stopsOf(cur)))), () => restore(snap));
        } }),
        h('button', { 'data-focus': 'rev', disabled: stops.length < 2, text: t('routes.reverse'), onclick: () => { cur.ids.reverse(); saveRoutes(); } }),
        h('button', { class: 'danger', 'data-focus': 'del', text: t('routes.delete'), onclick: () => {
          const snap = snapshot(true, false);
          progress.routes = progress.routes.filter(r => r !== cur);
          if (ui.routeSel === cur.id) ui.routeSel = null;
          saveUi(); saveRoutes();
          toast(t('toast.routeRemoved', cur.name), () => restore(snap));
        } })));
    // Додати точку: пошук по всіх даних (як на карті), клік — у найзручніше місце маршруту.
    const addBox = h('div', { class: 'r-add-results', id: 'routeAddResults' });
    const addIn = h('input', { type: 'search', 'data-focus': 'add', value: addQuery, placeholder: t('routes.addPh'), 'aria-label': t('routes.addLabel'), autocomplete: 'off',
      oninput: e => { addQuery = e.target.value; fillAdd(); },
      onkeydown: e => {
        const first = $('#routeAddResults .result');
        if (e.key === 'Enter' && first) { e.preventDefault(); first.click(); }
        if (e.key === 'Escape') { addQuery = e.target.value = ''; fillAdd(); }
      } });
    const fillAdd = () => {
      const res = addQuery.trim() ? searchItems(addQuery, 30) : [];
      addBox.hidden = !addQuery.trim();
      addBox.replaceChildren(...(res.length ? res.map(it => {
        const has = cur.ids.includes(it.id);
        return h('button', { class: 'result' + (isDone(it) ? ' done' : ''), disabled: has, 'data-focus': 'add-' + it.id,
          onclick: () => { addStop(it, cur); const n = $('#routeDetail [data-focus="add"]'); if (n) n.focus({ preventScroll: true }); } },
          glyphEl(it), h('span', { class: 'nm' }, h('b', { text: it.name }),
            h('small', { text: [lbl(catCfg(it.cat)), where(it), it.unverified ? t('pop.unverified') : '', has ? t('routes.already') : ''].filter(Boolean).join(' · ') })));
      }) : [h('div', { class: 'empty', text: t('map.noResults') })]));
    };
    fillAdd();
    box.append(h('div', { class: 'r-add' }, addIn, addBox));
    // Зупинки
    const hide = !!ui.routeHideDone;
    box.append(h('div', { class: 'r-subhead' },
      h('h3', { text: t('routes.stops') }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', 'data-focus': 'hidedone', checked: hide, onchange: e => { ui.routeHideDone = e.target.checked; saveUi(); renderRoutes(); } }),
        h('span', { text: t('list.hideDone') }))));
    if (!stops.length) { box.append(h('div', { class: 'r-hint' }, h('p', { text: t('routes.emptyRoute') }))); return; }
    const ol = h('ol', { class: 'r-stops' });
    const n = routeShown[cur.id] || RPAGE;
    let shown = 0, rest = 0;
    stops.forEach((it, i) => {
      if (hide && isDone(it)) return;
      if (shown >= n) { rest++; return; }
      shown++;
      const ref = isRef(it);
      const move = (d) => { const j = cur.ids.indexOf(it.id), k = j + d; if (k < 0 || k >= cur.ids.length) return; cur.ids[j] = cur.ids[k]; cur.ids[k] = it.id; saveRoutes(); };
      ol.append(h('li', { class: 'r-stop' + (isDone(it) ? ' done' : '') + (isAct && ui.routeAt === it.id ? ' here' : ''), 'data-id': it.id },
        h('span', { class: 'stop-no', text: i + 1 }),
        ref ? h('span', { class: 'r-cb' }) : h('input', { type: 'checkbox', class: 'r-cb', 'data-focus': 'cb-' + it.id, checked: isDone(it), 'aria-label': t('map.doneLabel', it.name), onchange: e => setDone(it, e.target.checked) }),
        glyphEl(it),
        h('button', { class: 'r-nm', 'data-focus': 'nm-' + it.id, title: t('map.focus'), onclick: () => { setActive(cur.id); ui.routeAt = it.id; focusItem(it); } },
          h('b', { text: it.name }), h('small', { text: [lbl(catCfg(it.cat)), where(it), it.unverified ? t('pop.unverified') : ''].filter(Boolean).join(' · ') })),
        h('span', { class: 'r-btns' },
          h('button', { 'data-focus': 'up-' + it.id, 'aria-label': t('routes.up', it.name), title: t('routes.upTitle'), disabled: i === 0, text: '↑', onclick: () => move(-1) }),
          h('button', { 'data-focus': 'down-' + it.id, 'aria-label': t('routes.down', it.name), title: t('routes.downTitle'), disabled: i === stops.length - 1, text: '↓', onclick: () => move(1) }),
          h('button', { 'data-focus': 'rm-' + it.id, 'aria-label': t('pop.unrouteTitle', cur.name) + ': ' + it.name, title: t('pop.unroute'), text: '✕', onclick: () => removeStop(cur, it.id) }))));
    });
    box.append(ol);
    if (rest) box.append(h('button', { class: 'more', text: t('list.more', Math.min(RPAGE, rest)), onclick: () => { routeShown[cur.id] = n + RPAGE; renderRoutes(); } }));
  }
  const fmtKm = km => km.toLocaleString(lang === 'uk' ? 'uk-UA' : 'en-US', { maximumFractionDigits: 1 });
  $('#newRoute').addEventListener('click', () => {
    const r = createRoute(t('routes.defaultName', progress.routes.length + 1));
    ui.routeSel = r.id; saveUi(); saveRoutes();
    const n = $('#routeDetail [data-focus="name"]'); if (n) { n.focus(); n.select(); }
  });
  $('#routeFromMap').addEventListener('click', routeFromMap);
  $('#routeFromMapSide').addEventListener('click', routeFromMap);

  // ---------- Таємниці: вкладка ----------
  // Картки таємниць за темами. Згорнута картка — назва, тема, коли трапляється, статус і прогрес (без спойлерів);
  // розгорнута — опис, умови, кроки з позначками, «Показати на карті», маршрут і джерела.
  const MPAGE = 60;
  const mystShown = {};
  const STATUSES = ['confirmed', 'partial', 'unsolved', 'rumour'];
  function mystStats(m) {
    let done = 0, total = 0;
    for (const it of m.core) if (!isRef(it)) { total++; if (progress.done[it.id]) done++; }
    return { done, total };
  }
  // Пройдена: знайдено всі її позначки (core); без них — власна позначка (progress.myst).
  const mystDone = m => { const st = mystStats(m); return st.total ? st.done === st.total : !!progress.myst[m.id]; };
  function setMystDone(m, v) {
    const snap = snapshot(false);
    const pts = m.core.filter(it => !isRef(it));
    for (const it of pts) { if (v) progress.done[it.id] = 1; else delete progress.done[it.id]; }
    if (v && !pts.length) progress.myst[m.id] = 1; else delete progress.myst[m.id];
    saveProgress(); refreshAll();
    toast(t(v ? 'myst.toastDone' : 'myst.toastUndone', mtext(m.name)), () => restore(snap));
  }
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
  const realMyst = () => mysteries.filter(m => !m.auto);
  function setMystTheme(id) { ui.mystTheme = id; saveUi(); renderMyst(); }
  function renderMyst() {
    const box = $('#mystList'), scroll = box.scrollTop;
    keepFocus(renderMystNow, '#view-myst');
    box.scrollTop = scroll;
  }
  function renderMystNow() {
    const theme = themeById[ui.mystTheme] ? ui.mystTheme : '';
    const words = norm($('#mystSearch').value).trim().split(/\s+/).filter(Boolean);
    const all = realMyst();
    const count = th => all.filter(m => !th || m.theme === th).length;
    $('#mystThemes').replaceChildren(
      h('button', { 'aria-pressed': String(!theme), 'data-focus': 'th-', onclick: () => setMystTheme('') }, t('myst.all'), h('span', { class: 'n', text: fmt(count('')) })),
      ...MY.themes.filter(th => count(th.id) || mysteries.some(m => m.theme === th.id)).map(th => h('button', { 'aria-pressed': String(theme === th.id), 'data-focus': 'th-' + th.id, title: lbl(th),
        onclick: () => setMystTheme(theme === th.id ? '' : th.id) }, mystGlyph(th), h('span', { class: 'lb', text: lbl(th) }), count(th.id) ? h('span', { class: 'n', text: fmt(count(th.id)) }) : null)));
    const onMap = $('#mystOnMap');
    onMap.textContent = theme ? t('myst.themeOnMap', lbl(themeById[theme])) : t('myst.allOnMap');
    onMap.onclick = () => showMyst(theme ? 'th:' + theme : 'all');
    $('#mystHideDone').checked = !!ui.mystHideDone;
    const box = $('#mystList');
    box.replaceChildren();
    const solved = all.filter(mystDone).length;
    box.append(h('div', { class: 'm-intro' },
      h('p', { text: t('myst.intro') }),
      h('div', { class: 'm-sum' }, bar({ done: solved, total: all.length }), h('span', { text: t('myst.summary', fmt(solved), fmt(all.length)) }),
        h('span', { class: 'm-upd', text: t('myst.updated', MY.updated || G.built) }))));
    const list = mysteries.filter(m => (!theme || m.theme === theme) && (!ui.mystHideDone || !mystDone(m)) && words.every(w => m.search.includes(w)));
    if (!list.length) { box.append(h('div', { class: 'empty', text: t('nothing') })); return; }
    for (const th of MY.themes) {
      const ms = list.filter(m => m.theme === th.id);
      if (!ms.length) continue;
      const sec = h('section', { class: 'm-theme', id: 'mt-' + th.id });
      // Лічильник — лише справжні таємниці; картка «решта пасхалок» (auto) — просто список позначок.
      const mr = ms.filter(m => !m.auto);
      if (!theme) sec.append(h('h2', null, mystGlyph(th), lbl(th), mr.length ? h('small', { text: fmt(mr.filter(mystDone).length) + ' / ' + fmt(mr.length) }) : null));
      if (th.about && !words.length) sec.append(h('p', { class: 'm-about', text: mtext(th.about) }));
      ms.forEach(m => sec.append(mystCard(m, words.length > 0)));
      box.append(sec);
    }
  }
  function statusChip(s) {
    if (!STATUSES.includes(s)) return null;
    return h('span', { class: 'm-status s-' + s, title: t('myst.statusTitle.' + s), text: t('myst.status.' + s) });
  }
  function mystCard(m, searching) {
    const open = searching || !!ui.mystOpen[m.id];
    const st = mystStats(m), done = mystDone(m), th = themeById[m.theme];
    const bodyId = 'mb-' + m.id;
    const card = h('article', { class: 'm-card' + (open ? ' open' : '') + (done ? ' done' : '') + (m.auto ? ' auto' : ''), id: 'm-' + m.id, 'data-id': m.id });
    card.append(h('button', { class: 'm-head', 'aria-expanded': String(open), 'aria-controls': bodyId, 'data-focus': 'mh-' + m.id,
      onclick: () => { ui.mystOpen[m.id] = !open; saveUi(); renderMyst(); } },
      icon('chevron', 'chev'), mystGlyph(th),
      h('span', { class: 'm-title' }, h('b', { text: mtext(m.name) }), m.when ? h('small', { text: mtext(m.when) }) : null),
      statusChip(m.status),
      h('span', { class: 'm-count' + (done ? ' full' : ''), title: st.total ? t('map.countTitle') : null, text: st.total ? st.done + ' / ' + st.total : done ? '✓' : '' })));
    if (open) card.append(mystBody(m, bodyId));
    return card;
  }
  function mystBody(m, id) {
    const body = h('div', { class: 'm-body', id });
    for (const p of mtext(m.text).split('\n').filter(Boolean)) body.append(h('p', { class: 'm-text', text: p }));
    const facts = h('dl', { class: 'm-facts' });
    if (STATUSES.includes(m.status)) facts.append(h('dt', { text: t('myst.status') }), h('dd', null, statusChip(m.status)));
    for (const [k, v] of [['when', m.when], ['need', m.need], ['reward', m.reward]]) if (v) facts.append(h('dt', { text: t('myst.' + k) }), h('dd', { text: mtext(v) }));
    if (facts.childNodes.length) body.append(facts);
    if (m.steps.length) body.append(h('ol', { class: 'm-steps' }, m.steps.map(s => h('li', null, h('p', { text: mtext(s) }), s.items.length ? ptList(s.items, m.id + '-s') : null))));
    const inSteps = new Set(m.steps.flatMap(s => s.items));
    const rest = m.items.filter(it => !inSteps.has(it));
    if (rest.length) body.append(h('h4', { text: m.steps.length ? t('myst.morePts', fmt(rest.length)) : t('myst.pts', fmt(rest.length)) }), ptList(rest, m.id, true));
    if (!m.items.length) body.append(h('p', { class: 'm-nopts', text: t('myst.noPts') }));
    const done = mystDone(m), left = m.items.filter(it => !isRef(it) && !isDone(it));
    body.append(h('div', { class: 'm-actions' },
      m.auto ? null : h('button', { class: 'primary' + (done ? ' on' : ''), 'aria-pressed': String(done), 'data-focus': 'md-' + m.id, onclick: () => setMystDone(m, !done) },
        done ? t('myst.done') : t('myst.markDone')),
      m.items.length ? h('button', { 'data-focus': 'mm-' + m.id, onclick: () => showMyst(m.id) }, icon('pin'), ' ' + t('myst.onMap')) : null,
      left.length > 1 ? h('button', { class: 'add-route', 'data-focus': 'mr-' + m.id, title: t(m.steps.length ? 'myst.routeStepsTitle' : 'myst.routeTitle'),
        onclick: () => routeFrom(m.steps.length ? Array.from(new Set(m.steps.flatMap(s => s.items).concat(rest))) : left, mtext(m.name), m.steps.length > 0) },
        '+ ' + t('myst.route', fmt(left.length))) : null));
    if (m.note) body.append(h('p', { class: 'm-note', text: mtext(m.note) }));
    if (m.src && m.src.length) body.append(h('div', { class: 'm-src' }, t('myst.sources') + ' ',
      ...m.src.flatMap((u, i) => [i ? ' · ' : '', h('a', { href: u, target: '_blank', rel: 'noopener', text: hostOf(u) })])));
    return body;
  }
  function ptList(list, key, paged) {
    const ul = h('ul', { class: 'm-pts' });
    const n = paged ? mystShown[key] || MPAGE : list.length;
    for (const it of list.slice(0, n)) {
      ul.append(h('li', { class: isDone(it) ? 'done' : null, 'data-id': it.id },
        isRef(it) ? h('span', { class: 'm-cb' }) : h('input', { type: 'checkbox', 'data-focus': 'mc-' + key + it.id, checked: isDone(it), 'aria-label': t('map.doneLabel', it.name), onchange: e => setDone(it, e.target.checked) }),
        glyphEl(it),
        h('button', { class: 'm-pt', 'data-focus': 'mp-' + key + it.id, title: t('map.focus'), onclick: () => focusItem(it) },
          h('b', { text: it.name }), h('small', { text: [it.type !== it.name ? it.type : '', it.area || it.district, it.unverified ? t('pop.unverified') : ''].filter(Boolean).join(' · ') }),
          it.desc ? h('span', { class: 'm-pdesc', lang: it.descLang, text: it.desc }) : null)));
    }
    if (list.length > n) ul.append(h('li', { class: 'm-more' }, h('button', { class: 'more', text: t('list.more', Math.min(MPAGE, list.length - n)),
      onclick: () => { mystShown[key] = n + MPAGE; renderMyst(); } })));
    return ul;
  }
  // З вікна точки — до її таємниці: розгорнути картку й прокрутити до неї.
  function openMyst(id) {
    const m = mysteries.find(x => x.id === id);
    if (!m) return;
    ui.mystOpen[id] = true;
    if (ui.mystTheme && ui.mystTheme !== m.theme) ui.mystTheme = '';
    if (ui.mystHideDone && mystDone(m)) ui.mystHideDone = false;
    $('#mystSearch').value = '';
    saveUi(); setTab('myst');
    const el = $('#m-' + CSS.escape(id));
    if (el) { el.scrollIntoView({ block: 'start' }); const b = $('.m-head', el); if (b) b.focus({ preventScroll: true }); }
  }
  // Показати на карті таємницю, тему або всі: лише їхні позначки, рамка карти — по них.
  function showMyst(key) {
    const pts = mystPoints(key);
    if (!pts.length) return;
    map.closePopup(); ui.sel = null;
    ui.myst = key; saveUi(); syncMyst();
    if (ui.district && pts.every(it => !inDistrict(it))) setDistrict('', true);
    setTab('map');
    if (narrow() && sideOpen) { sideOpen = false; applySide(); }
    renderMystBar(); invalidate();
    const shown = pts.filter(inDistrict);
    if (shown.length === 1) focusItem(shown[0]);
    else map.fitBounds(L.latLngBounds(shown.map(p => p.pt)), { padding: [50, 50], maxZoom: 4 });
  }
  function mystLabel(key) {
    if (key === 'all') return t('myst.allLabel');
    if (key.startsWith('th:')) return themeById[key.slice(3)] ? lbl(themeById[key.slice(3)]) : key;
    const m = mysteries.find(x => x.id === key);
    return m ? mtext(m.name) : key;
  }
  function closeMyst() { ui.myst = null; saveUi(); syncMyst(); renderMystBar(); invalidate(); }
  function renderMystBar() {
    const bar = $('#mystBar');
    bar.hidden = !mystSet;
    if (!mystSet) return;
    const key = ui.myst, m = mysteries.find(x => x.id === key);
    const th = m ? themeById[m.theme] : key.startsWith('th:') ? themeById[key.slice(3)] : null;
    bar.replaceChildren(mystGlyph(th),
      h('button', { class: 'mb-name', title: t('myst.barOpen'), onclick: () => (m ? openMyst(m.id) : (ui.mystTheme = th ? th.id : '', saveUi(), setTab('myst'))) },
        h('span', { text: mystLabel(key) }), h('small', { text: fmt(mystSet.size) + ' ' + plural(mystSet.size, 'items') })),
      h('button', { 'aria-label': t('myst.barClose'), title: t('myst.barClose'), text: '✕', onclick: closeMyst }));
  }
  let mystTimer = 0;
  $('#mystSearch').addEventListener('input', () => { clearTimeout(mystTimer); mystTimer = setTimeout(renderMyst, 150); });
  $('#mystHideDone').addEventListener('change', e => { ui.mystHideDone = e.target.checked; saveUi(); renderMyst(); });

  // ---------- Оновлення після змін ----------
  function refreshAll(it) {
    updateTotal();
    invalidate();
    renderFilters();
    drawRoute(); renderRouteBar(); renderMystBar();
    if (ui.tab === 'routes') renderRoutes();
    if (ui.tab === 'myst') renderMyst();
    if (ui.tab === 'list') {
      // Галочка в самому чек-листі: оновлюємо рядок і лічильники без повного перемальовування (фокус не стрибає).
      // Якщо позначка після зміни випала з показаних (неперевірена й більше не знайдена) — перемальовуємо все.
      const el = it && $('#checklist .entry[data-id="' + CSS.escape(it.id) + '"]');
      if (el && !ui.onlyOpen && inData(it)) {
        el.classList.toggle('done', isDone(it)); $('input', el).checked = isDone(it);
        const sec = $('#sec-' + it.cat + ' .sec-head');
        if (sec) { const st = stats(byCat[it.cat]); $('.sec-count', sec).textContent = st.done + ' / ' + st.total; $('.bar i', sec).style.width = (st.total ? st.done / st.total * 100 : 0) + '%'; }
      } else renderChecklist();
    }
    if (popupItem) openPopup(popupItem, popupStack, true);
    if (!$('#searchResults').hidden) renderSearch();
  }

  // ---------- Меню: файл прогресу, скидання ----------
  const menu = $('#menu');
  // Відповіді Leonida.exe: файл прогресу збережено або запис на диск не вдався.
  if (HOST) window.chrome.webview.addEventListener('message', e => {
    const m = e.data || {};
    if (m.type === 'exported') toast(t('toast.exported', m.path || ''));
    else if (m.type === 'saveError') toast(t('toast.saveError'));
  });
  document.addEventListener('click', e => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  $('#exportBtn').addEventListener('click', () => {
    const text = JSON.stringify({ app: 'gta6-karta', v: 3, saved: new Date().toISOString(), done: progress.done, myst: progress.myst, routes: progress.routes }, null, 1);
    const name = 'leonida-progress-' + new Date().toISOString().slice(0, 10) + '.json';
    // У Leonida.exe — звичайне вікно Windows «Зберегти як», де можна вибрати теку й назву файлу.
    if (HOST) { window.chrome.webview.postMessage(JSON.stringify({ type: 'export', name, text })); menu.open = false; return; }
    const blob = new Blob([text], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#importInput').addEventListener('change', e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    f.text().then(txt => {
      const p = JSON.parse(txt);
      if (!p || p.app !== 'gta6-karta' || typeof p.done !== 'object') throw new Error('bad');
      const snap = snapshot(true);
      progress.done = {};
      for (const id in p.done) if (byId[id]) progress.done[id] = 1;
      // Пройдені таємниці без позначок (v8); у файлі без них (до v8) їх немає — тоді порожньо, як і знайдене.
      progress.myst = {};
      if (p.myst && typeof p.myst === 'object') for (const id in p.myst) if (mysteries.some(m => m.id === id)) progress.myst[id] = 1;
      // Файл без маршрутів (збережений до v7) лишає ваші поточні маршрути.
      if (Array.isArray(p.routes)) progress.routes = p.routes.filter(r => r && Array.isArray(r.ids))
        .map(r => ({ id: String(r.id || newId()), name: String(r.name || '').trim().slice(0, 80) || '—', ids: Array.from(new Set(r.ids.map(String))) }));
      saveProgress(); syncActive(); refreshAll(); menu.open = false;
      toast(t('toast.imported', Object.keys(progress.done).length) + (Array.isArray(p.routes) ? ' · ' + t('toast.importedRoutes', progress.routes.length) : ''), () => restore(snap));
    }).catch(() => toast(t('toast.badFile')));
  });
  // Скидання — у два натискання (запобігання помилці) і з «Скасувати».
  let armTimer = 0;
  $('#resetBtn').addEventListener('click', e => {
    const b = e.currentTarget;
    if (!b.classList.contains('armed')) {
      b.classList.add('armed'); b.textContent = t('confirm.reset');
      clearTimeout(armTimer); armTimer = setTimeout(() => { b.classList.remove('armed'); b.textContent = t('menu.reset'); }, 4000);
      return;
    }
    clearTimeout(armTimer); b.classList.remove('armed'); b.textContent = t('menu.reset');
    const snap = snapshot(false);
    progress.done = {}; progress.myst = {}; saveProgress(); refreshAll(); menu.open = false;
    toast(t('toast.reset'), () => restore(snap));
  });

  // ---------- Клавіатура ----------
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox';
    if (e.key === 'Escape') {
      if (menu.open) { menu.open = false; return; }
      if (map.hasLayer(popup)) { map.closePopup(); return; }
      if (narrow() && sideOpen) { toggleSide(false); return; }
      return;
    }
    if (typing) return;
    if (e.key === '/') { e.preventDefault(); setTab('map'); toggleSide(true); $('#mapSearch').focus(); }
    else if (e.key === 'f' || e.key === 'а') { setTab('map'); toggleSide(); }
    else if (e.key === '1') setTab('map');
    else if (e.key === '2') setTab('list');
    else if (e.key === '3') setTab('routes');
    else if (e.key === '4') setTab('myst');
  });

  // ---------- Запуск ----------
  applySide();
  renderPresets();
  drawRoute(); renderRouteBar(); renderMystBar();
  setDistrict(ui.district === REST || districts.some(d => d.name === ui.district) ? ui.district : '', true);
  setTab(TABS.includes(ui.tab) ? ui.tab : 'map');
  // Посилання на точку: #id=<id>.
  function fromHash() {
    const m = /^#id=(.+)$/.exec(location.hash);
    const it = m && byId[decodeURIComponent(m[1])];
    if (it) focusItem(it);
  }
  window.addEventListener('hashchange', fromHash);
  fromHash();

  window.__gta = { items, byId, byCat, map, focusItem, setDone, setDistrict, visible, ui, progress, catOn, renderChecklist, pins, setTab, inData, setUnverified,
    routes: () => progress.routes, addStop, removeStop, setActive, routeFrom, routeFromMap, orderStops, nextStop, stepRoute, renderRoutes, routeStats, routeKm, stopsOf, active: () => active,
    mysteries, mystOf, mystDone, mystStats, setMystDone, showMyst, closeMyst, openMyst, renderMyst, mystSet: () => mystSet };
})();
