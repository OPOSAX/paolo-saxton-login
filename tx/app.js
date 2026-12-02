/* TX — Facturación y cobranza BizNet. SPA en JavaScript sin dependencias. */
(function () {
  'use strict';

  /* ======================================================================
   * Utilidades
   * ==================================================================== */
  var API = String(window.TX_API || '').replace(/\/+$/, '');
  var TOKEN_KEY = 'tx_token', MC_KEY = 'tx_must_change', USER_KEY = 'tx_user', MFA_KEY = 'tx_mfa_setup', BACK_KEY = 'tx_back';
  var API_TIMEOUT = 60000, UPLOAD_TIMEOUT = 300000;

  var viewEl = document.getElementById('view');
  var renderSeq = 0;
  var uidN = 0;
  function uid(p) { uidN += 1; return (p || 'f') + uidN; }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  function esc(v) {
    if (v === null || v === undefined) return '';
    return String(v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function isNum(v) { return v !== null && v !== undefined && v !== '' && isFinite(Number(v)); }
  function miles(n) { return Math.abs(Math.round(num(n))).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function clp(v) {
    if (!isNum(v)) return '—';
    var n = Math.round(Number(v));
    return (n < 0 ? '-$' : '$') + miles(n);
  }
  function entero(v) { return isNum(v) ? (Number(v) < 0 ? '-' : '') + miles(v) : '—'; }
  /* "$1.234.567" | "1234567" | "-1.000" -> número (o null) */
  function parseCLP(s) {
    if (s === null || s === undefined) return null;
    var t = String(s).trim();
    if (!t) return null;
    var neg = /^-/.test(t) || /^\(.*\)$/.test(t);
    var d = t.replace(/[^\d]/g, '');
    if (!d) return null;
    var n = parseInt(d, 10);
    return neg ? -n : n;
  }
  function fdate(v) {
    if (!v) return '—';
    var m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + '-' + m[2] + '-' + m[1] : String(v);
  }
  function fdatetime(v) {
    if (!v) return '—';
    var m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    return m ? m[3] + '-' + m[2] + '-' + m[1] + ' ' + m[4] + ':' + m[5] : fdate(v);
  }
  var MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  var MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function fmes(v) {
    if (!v) return '—';
    if (v === 'sin-mes') return 'Sin mes';
    var m = String(v).match(/^(\d{4})-(\d{2})/);
    return m ? MESES[+m[2] - 1] + ' ' + m[1] : String(v);
  }
  /* "11111111-1" -> "11.111.111-1" */
  function frut(v) {
    var s = String(v || '').replace(/[^0-9kK]/g, '').toUpperCase();
    if (s.length < 2) return v ? String(v) : '—';
    return s.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + s.slice(-1);
  }
  /* Monto mensual: "UF 1.234,5" o "$1.234.567" */
  function fmonto(c) {
    if (!isNum(c.monthly_amount)) return '—';
    if (c.monthly_unit !== 'UF') return clp(c.monthly_amount);
    var n = Number(c.monthly_amount), p = String(Math.abs(n)).split('.');
    return 'UF ' + (n < 0 ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + p[1] : '');
  }
  /* "45,5" | "45.5" | "1.234,5" -> 45.5 (o NaN si no es número) */
  function parseDecimal(s) {
    var t = String(s === null || s === undefined ? '' : s).trim().replace(/\s/g, '');
    if (!t) return null;
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  }
  // Monto escrito a la chilena: "373,11", "7.071.225", "$ 120.000", "1.109,55 UF" (punto de miles, coma decimal).
  function parseMonto(s) {
    var t = String(s === null || s === undefined ? '' : s).trim().replace(/[\s$]/g, '').replace(/UF$/i, '');
    if (!t) return null;
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  }
  function fmesLargo(v) {
    var m = String(v || '').match(/^(\d{4})-(\d{2})/);
    return m ? MESES_LARGO[+m[2] - 1] + ' ' + m[1] : (v || '—');
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function monthISO(offset) {
    var d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + (offset || 0));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }
  function addMonths(ym, n) {
    var m = String(ym || '').match(/^(\d{4})-(\d{2})/);
    if (!m) return '';
    var d = new Date(+m[1], +m[2] - 1 + n, 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }
  /* Extrae una lista desde una respuesta que puede ser arreglo u objeto contenedor. */
  function list(d) {
    if (Array.isArray(d)) return d;
    if (!d || typeof d !== 'object') return [];
    var keys = Array.prototype.slice.call(arguments, 1).concat(['items', 'data', 'results', 'rows']);
    for (var i = 0; i < keys.length; i++) if (Array.isArray(d[keys[i]])) return d[keys[i]];
    return [];
  }
  function jsonList(v) {
    if (Array.isArray(v)) return v;
    if (v === null || v === undefined || v === '') return [];
    if (typeof v === 'string') {
      try { var p = JSON.parse(v); if (Array.isArray(p)) return p; if (p !== null && p !== '') return [p]; } catch (e) { /* texto simple */ }
      return v.split(/[\n,;]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    return [v];
  }
  function splitList(s) { return String(s || '').split(/[\n,;]+/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function qs(obj) {
    var p = [];
    Object.keys(obj).forEach(function (k) {
      var v = obj[k];
      if (v === null || v === undefined || v === '' || v === false) return;
      p.push(encodeURIComponent(k) + '=' + encodeURIComponent(v === true ? 'true' : v));
    });
    return p.length ? '?' + p.join('&') : '';
  }
  function debounce(fn, ms) { var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); }; }

  var TIPOS = { 33: 'Factura', 34: 'Factura exenta', 56: 'Nota de débito', 61: 'Nota de crédito' };
  var TIPO_CORTO = { 33: 'FA', 34: 'FE', 56: 'ND', 61: 'NC' };
  function tipoNombre(t) { return TIPOS[+t] || ('Tipo ' + (t === null || t === undefined ? '?' : t)); }
  var ESTADOS = {
    pagada: ['Pagada', 'ok'],
    parcial: ['Pago parcial', 'warn'],
    pendiente: ['Pendiente de pago', 'warn'],
    reclamada_sin_nc: ['Reclamada: falta NC', 'bad'],
    anulada: ['Anulada', 'muted'],
    cedida: ['Cedida (factoring)', 'info']
  };
  var CONCEPTOS = ['servicio mensual', 'proyecto', 'trabajo puntual', 'emergencia', 'horas extra', 'otro'];
  var REF_CODIGOS = { 1: 'Anula el documento', 2: 'Corrige texto', 3: 'Corrige monto' };
  var SII_EVENTOS = { '': 'Sin respuesta del cliente', A: 'Aceptada por el cliente', R: 'Reclamada (rechazada) por el cliente' };

  function chip(estado, doc) {
    if (doc && +doc.tipo === 61) return '<span class="chip nc">Nota de crédito</span>';
    if (estado === 'reclamada_sin_nc' && doc && +doc.solo_anular) return '<span class="chip bad" title="Duplicada o ya cobrada con otra factura: solo se anula con NC, no se vuelve a facturar">Falta NC (solo anular)</span>';
    var e = ESTADOS[estado];
    if (!e) return estado ? '<span class="chip muted">' + esc(estado) + '</span>' : '';
    return '<span class="chip ' + e[1] + '">' + esc(e[0]) + '</span>';
  }
  function siiChip(ev) {
    if (ev === 'A') return '<span class="chip ok" title="El cliente aceptó la factura en el SII">Aceptada SII</span>';
    if (ev === 'R') return '<span class="chip bad" title="El cliente reclamó la factura en el SII">Reclamada SII</span>';
    return '';
  }
  function ddmm(v) {
    var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + '-' + m[2] : '';
  }
  // Estado SII legible de un documento (sii_estado del backend): aceptada / reclamada / no está en el SII /
  // en plazo / tácita / anulada
  var SII_ESTADOS = {
    aceptada: ['Aceptada', 'ok'], reclamada: ['Reclamada', 'bad'], en_plazo: ['Sin respuesta', 'warn'],
    sin_reclamo: ['Aceptada tácitamente', 'ok'], no_en_sii: ['No está en el SII', 'bad'], anulada: ['Anulada', 'muted']
  };
  function siiEstadoTexto(d) {
    var e = d.sii_estado, f = ddmm(d.sii_estado_fecha);
    if (e === 'aceptada') return 'Aceptada' + (f ? ' ' + f : '');
    if (e === 'reclamada') return 'Reclamada' + (f ? ' ' + f : '');
    if (e === 'en_plazo') return 'Sin respuesta' + (d.sii_plazo ? ', plazo hasta ' + ddmm(d.sii_plazo) : '');
    return SII_ESTADOS[e] ? SII_ESTADOS[e][0] : '';
  }
  function siiEstadoChip(d) {
    if (!d || !d.sii_estado) return siiChip(d && d.sii_evento);
    var e = SII_ESTADOS[d.sii_estado];
    if (!e) return d.sii_recepcion ? '<span class="chip muted" title="Recibida por el SII el ' + esc(fdatetime(d.sii_recepcion)) + '">En el SII</span>' : '';
    var tit = (d.sii_estado_txt || '') + (d.sii_recepcion ? ' · Recibida por el SII el ' + fdatetime(d.sii_recepcion) : '');
    return '<span class="chip ' + e[1] + '" title="' + esc(tit) + '">' + esc(siiEstadoTexto(d)) + '</span>';
  }
  function docLabel(d) {
    return (TIPO_CORTO[+d.tipo] || tipoNombre(d.tipo)) + ' ' + (d.folio !== undefined && d.folio !== null ? d.folio : '');
  }
  function docId(d) { return d.id !== undefined ? d.id : d.document_id; }

  /* ======================================================================
   * Sesión y API
   * ==================================================================== */
  function ss(op, k, v) {
    try {
      if (op === 'get') return sessionStorage.getItem(k);
      if (op === 'set') sessionStorage.setItem(k, v);
      if (op === 'del') sessionStorage.removeItem(k);
    } catch (e) { /* almacenamiento no disponible */ }
    return null;
  }
  var memToken = null;
  function getToken() { return ss('get', TOKEN_KEY) || memToken; }
  function setSession(token, mustChange, user, mfaSetup) {
    memToken = token;
    ss('set', TOKEN_KEY, token);
    ss('set', MC_KEY, mustChange ? '1' : '0');
    ss('set', MFA_KEY, mfaSetup ? '1' : '0');
    if (user) ss('set', USER_KEY, JSON.stringify(user));
  }
  function clearSession() {
    memToken = null;
    ss('del', TOKEN_KEY); ss('del', MC_KEY); ss('del', USER_KEY); ss('del', MFA_KEY);
    cache.clients = null;
  }
  function mustChange() { return ss('get', MC_KEY) === '1'; }
  function mfaPending() { return ss('get', MFA_KEY) === '1'; }
  function currentUser() { try { return JSON.parse(ss('get', USER_KEY) || 'null'); } catch (e) { return null; } }

  function ApiError(msg, status, data) { this.message = msg; this.status = status; this.data = data; }
  ApiError.prototype = Object.create(Error.prototype);

  function errMsg(data, status) {
    if (status === 429) return 'Demasiados intentos fallidos. Espera unos minutos e intenta de nuevo.';
    if (status === 413) return 'El archivo es demasiado grande.';
    var d = data && typeof data === 'object' ? (data.detail !== undefined ? data.detail : (data.error || data.message)) : data;
    if (Array.isArray(d)) {
      return d.map(function (x) {
        if (x && typeof x === 'object') {
          var loc = Array.isArray(x.loc) ? x.loc.filter(function (p) { return p !== 'body'; }).join('.') : '';
          return (loc ? loc + ': ' : '') + (x.msg || JSON.stringify(x));
        }
        return String(x);
      }).join(' · ');
    }
    if (d && typeof d === 'object') return d.message || JSON.stringify(d);
    if (typeof d === 'string' && d.trim() && d.length < 400 && !/^\s*</.test(d)) return d;
    if (status >= 500) return 'Error en el servidor (' + status + '). Intenta de nuevo en un momento.';
    if (status === 404) return 'No se encontró lo solicitado.';
    if (status === 403) return 'No tienes permiso para esta acción.';
    return 'Error ' + status;
  }

  function api(method, path, body, opts) {
    opts = opts || {};
    var headers = { 'Accept': 'application/json' };
    var tok = getToken();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    var payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    // Sin respuesta en un tiempo razonable: se corta (si no, el "Cargando…" giraría para siempre).
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, opts.timeout || (body instanceof FormData ? UPLOAD_TIMEOUT : API_TIMEOUT)) : null;
    return fetch(API + path, { method: method, headers: headers, body: payload, cache: 'no-store', credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
      .catch(function (e) {
        if (timer) clearTimeout(timer);
        if (e && e.name === 'AbortError') throw new ApiError('El servidor está tardando demasiado en responder. Intenta de nuevo en un momento.', 0);
        throw new ApiError('No se pudo conectar con el servidor. Revisa tu conexión a internet o intenta en un momento.', 0);
      })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (res.status === 401 && !opts.noAuthRedirect) {
          var hadSession = !!getToken();
          var back = location.hash;
          clearSession();
          if (hadSession) {
            if (back && !/^#\/(login|olvide|reset\/|cambiar-clave|activar-2fa)/.test(back)) ss('set', BACK_KEY, back);
            if (!sessionToastShown) {
              sessionToastShown = true;
              toast('Tu sesión expiró o no es válida. Ingresa de nuevo.', 'bad');
              setTimeout(function () { sessionToastShown = false; }, 3000);
            }
            go('#/login');
          }
          throw new ApiError('Sesión expirada', 401);
        }
        if (opts.blob && res.ok) return res.blob();
        var ct = res.headers.get('content-type') || '';
        var p = ct.indexOf('json') >= 0 ? res.json().catch(function () { return null; }) : res.text().catch(function () { return ''; });
        return p.then(function (data) {
          if (!res.ok) {
            if (res.status === 403 && getToken()) {
              var code = data && typeof data === 'object' ? data.code : '';
              var txt = JSON.stringify(data || '');
              if (code === 'must_change' || (!code && /must.?change|cambiar (tu |la |su )?clave|cambio de clave/i.test(txt))) {
                ss('set', MC_KEY, '1');
                go('#/cambiar-clave');
              } else if (code === 'mfa_setup' || (!code && /doble validaci/i.test(txt))) {
                ss('set', MC_KEY, '0');
                ss('set', MFA_KEY, '1');
                go('#/activar-2fa');
              }
            }
            throw new ApiError(errMsg(data, res.status), res.status, data);
          }
          return data;
        });
      });
  }

  var cache = { clients: null };
  var sessionToastShown = false;
  function getClients(force) {
    if (cache.clients && !force) return Promise.resolve(cache.clients);
    return api('GET', '/api/clients').then(function (d) {
      cache.clients = list(d, 'clients', 'clientes').slice().sort(function (a, b) {
        return String(a.short || a.name || '').localeCompare(String(b.short || b.name || ''), 'es');
      });
      return cache.clients;
    });
  }
  function clientName(id) {
    if (id === null || id === undefined || id === '') return '';
    var c = (cache.clients || []).filter(function (x) { return String(x.id) === String(id); })[0];
    return c ? (c.short || c.name) : ('Cliente #' + id);
  }
  function clientOptions(selected, emptyLabel) {
    var html = emptyLabel !== undefined ? '<option value="">' + esc(emptyLabel) + '</option>' : '';
    (cache.clients || []).forEach(function (c) {
      html += '<option value="' + esc(c.id) + '"' + (String(c.id) === String(selected) ? ' selected' : '') + '>' +
        esc((c.short || c.name) + (c.active === 0 || c.active === false ? ' (inactivo)' : '')) + '</option>';
    });
    return html;
  }

  /* ======================================================================
   * Interfaz común
   * ==================================================================== */
  function toast(msg, kind) {
    var box = document.getElementById('toasts');
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { el.remove(); }, kind === 'bad' ? 7000 : 4000);
  }
  /* Aviso con botón "Deshacer" (queda 10 segundos). */
  function toastUndo(msg, onUndo) {
    var box = document.getElementById('toasts');
    var el = document.createElement('div');
    el.className = 'toast ok';
    var span = document.createElement('span');
    span.textContent = msg + ' ';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn link small';
    btn.textContent = 'Deshacer';
    btn.addEventListener('click', function () { btn.disabled = true; el.remove(); onUndo(); });
    el.appendChild(span);
    el.appendChild(btn);
    box.appendChild(el);
    setTimeout(function () { el.remove(); }, 10000);
  }
  function toastErr(e) {
    if (e && e.status === 401) return; // la sesión venció: ya se avisó y se volvió al ingreso
    toast(e && e.message ? e.message : String(e), 'bad');
  }
  /* Error en una sección con botón Reintentar (id del botón: retryId). */
  function errorRetryHtml(e, retryId) {
    return errorHtml(e) + '<p class="btn-row"><button type="button" class="btn secondary small" id="' + retryId + '">Reintentar</button></p>';
  }
  function loadingHtml(txt) { return '<div class="loading" role="status"><span class="spinner" aria-hidden="true"></span>' + esc(txt || 'Cargando…') + '</div>'; }
  function errorHtml(e) { return '<div class="error-box" role="alert">' + esc(e && e.message ? e.message : String(e)) + '</div>'; }
  function pageHead(title, intro, actionsHtml, backHtml) {
    return (backHtml || '') + '<div class="page-head"><div><h1 tabindex="-1">' + esc(title) + '</h1>' +
      (intro ? '<p class="intro">' + intro + '</p>' : '') + '</div>' +
      (actionsHtml ? '<div class="actions">' + actionsHtml + '</div>' : '') + '</div>';
  }
  function emptyRow(cols, txt) { return '<tr><td colspan="' + cols + '" class="empty">' + esc(txt) + '</td></tr>'; }

  /* Campo de formulario accesible. */
  function fld(o) {
    var id = o.id || uid('f');
    var v = o.value === null || o.value === undefined ? '' : o.value;
    var attrs = (o.required ? ' required' : '') + (o.readonly ? ' readonly' : '') + (o.attrs ? ' ' + o.attrs : '') +
      (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') + (o.help ? ' aria-describedby="' + id + '-h"' : '');
    var cls = 'fld' + (o.full ? ' full' : '') + (o.type === 'checkbox' ? ' check' : '');
    var input;
    if (o.type === 'checkbox') {
      input = '<input type="checkbox" id="' + id + '" name="' + esc(o.name) + '"' + (v && v !== '0' ? ' checked' : '') + attrs + '>';
      return '<div class="' + cls + '">' + input + '<label for="' + id + '">' + esc(o.label) + '</label>' +
        (o.help ? '<small id="' + id + '-h">' + esc(o.help) + '</small>' : '') + '</div>';
    }
    if (o.type === 'select') {
      input = '<select id="' + id + '" name="' + esc(o.name) + '"' + attrs + '>' +
        (o.optionsHtml || (o.options || []).map(function (op) {
          var val = Array.isArray(op) ? op[0] : op, lab = Array.isArray(op) ? op[1] : op;
          return '<option value="' + esc(val) + '"' + (String(val) === String(v) ? ' selected' : '') + '>' + esc(lab) + '</option>';
        }).join('')) + '</select>';
    } else if (o.type === 'textarea') {
      input = '<textarea id="' + id + '" name="' + esc(o.name) + '"' + attrs + '>' + esc(v) + '</textarea>';
    } else if (o.type === 'money') {
      input = '<input type="text" inputmode="numeric" class="num" data-money id="' + id + '" name="' + esc(o.name) + '" value="' +
        esc(isNum(v) ? clp(v) : v) + '"' + attrs + '>';
    } else {
      input = '<input type="' + (o.type || 'text') + '" id="' + id + '" name="' + esc(o.name) + '" value="' + esc(v) + '"' + attrs + '>';
    }
    return '<div class="' + cls + '"><label for="' + id + '">' + esc(o.label) + '</label>' + input +
      (o.help ? '<small id="' + id + '-h">' + esc(o.help) + '</small>' : '') + '</div>';
  }
  /* Lee un formulario: checkboxes -> 0/1, data-money -> entero. */
  function readForm(form) {
    var out = {};
    $$('input, select, textarea', form).forEach(function (el) {
      if (!el.name || el.disabled) return;
      if (el.type === 'checkbox') out[el.name] = el.checked ? 1 : 0;
      else if (el.hasAttribute('data-money')) out[el.name] = parseCLP(el.value);
      else out[el.name] = el.value.trim();
    });
    return out;
  }
  function bindMoney(root) {
    $$('input[data-money]', root).forEach(function (el) {
      el.addEventListener('blur', function () {
        var n = parseCLP(el.value);
        el.value = n === null ? '' : clp(n);
      });
    });
  }
  function busy(btn, on, txt) {
    if (!btn) return;
    if (on) { btn.dataset.txt = btn.textContent; btn.disabled = true; btn.setAttribute('aria-busy', 'true'); if (txt) btn.textContent = txt; }
    else { btn.disabled = false; btn.removeAttribute('aria-busy'); if (btn.dataset.txt) btn.textContent = btn.dataset.txt; }
  }
  function showMsg(box, msg, ok) {
    if (!box) return;
    box.innerHTML = msg ? '<div class="' + (ok ? 'form-ok' : 'form-error') + '" role="' + (ok ? 'status' : 'alert') + '">' + esc(msg) + '</div>' : '';
  }

  function openDialog(title, bodyHtml, opts) {
    opts = opts || {};
    var dlg = document.createElement('dialog');
    var hid = uid('dlg');
    dlg.className = 'dlg' + (opts.wide ? ' wide' : '');
    dlg.setAttribute('aria-labelledby', hid);
    dlg.innerHTML = '<div class="dlg-head"><h2 id="' + hid + '">' + esc(title) + '</h2>' +
      '<button type="button" class="icon-btn" data-close aria-label="Cerrar">×</button></div>' +
      '<div class="dlg-body">' + bodyHtml + '</div>';
    document.body.appendChild(dlg);
    var opener = document.activeElement;
    dlg.addEventListener('close', function () {
      var silent = dlg.hasAttribute('data-silent');
      dlg.remove();
      if (silent) return;
      if (opts.onClose) opts.onClose();
      if (opener && opener.focus && document.body.contains(opener)) opener.focus();
    });
    $$('[data-close]', dlg).forEach(function (b) { b.addEventListener('click', function () { dlg.close(); }); });
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    bindMoney(dlg);
    var first = $('input:not([type=hidden]):not([readonly]), select, textarea', $('.dlg-body', dlg));
    if (first && !opts.noAutofocus) first.focus();
    return dlg;
  }

  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  /* Muestra un objeto de resultado como lista simple. */
  function resultHtml(d) {
    if (d === null || d === undefined || d === '') return '<p class="muted">Listo.</p>';
    if (typeof d !== 'object') return '<p>' + esc(d) + '</p>';
    var LBL = {
      ok: 'Resultado correcto', errors: 'Problemas', revisados: 'Correos revisados', nuevos: 'Nuevos', archivos: 'Archivos',
      rows_total: 'Filas leídas', rows_new: 'Filas nuevas', actualizados: 'Actualizados', clientes_nuevos: 'Clientes nuevos',
      filename: 'Archivo', fecha: 'Fecha', clients: 'Clientes', documents: 'Documentos', bank_movements: 'Movimientos',
      iva_periods: 'Meses de IVA', allocations: 'Asignaciones', iva_actions: 'Trámites de IVA', movimientos_nuevos: 'Movimientos nuevos'
    };
    var label = function (k) { return LBL[k] || k.replace(/_/g, ' '); };
    var rows = [], rest = {};
    Object.keys(d).forEach(function (k) {
      var v = d[k];
      if (k === 'fecha' && typeof v === 'string') v = fdatetime(v);
      if (v === null || typeof v !== 'object') rows.push('<dt>' + esc(label(k)) + '</dt><dd>' + esc(v === true ? 'sí' : v === false ? 'no' : v) + '</dd>');
      else if (Array.isArray(v) && v.every(function (x) { return x === null || typeof x !== 'object'; })) rows.push('<dt>' + esc(label(k)) + '</dt><dd>' + esc(v.join(' · ') || 'ninguno') + '</dd>');
      else if (k === 'files' && Array.isArray(v) && v.length === 1) { /* ya se mostró arriba */ }
      else if (!Array.isArray(v) && Object.keys(v).every(function (x) { return v[x] === null || typeof v[x] !== 'object'; })) {
        rows.push('<dt>' + esc(label(k)) + '</dt><dd>' + esc(Object.keys(v).map(function (x) { return label(x).toLowerCase() + ': ' + v[x]; }).join(' · ') || '—') + '</dd>');
      }
      else rest[k] = v;
    });
    var html = rows.length ? '<dl class="kv">' + rows.join('') + '</dl>' : '';
    if (Object.keys(rest).length) html += '<details><summary>Ver detalle</summary><pre class="out">' + esc(JSON.stringify(rest, null, 2)) + '</pre></details>';
    return html;
  }

  /* ======================================================================
   * Router
   * ==================================================================== */
  function go(hash) {
    if (location.hash === hash) render(); else location.hash = hash;
  }
  function parseHash() {
    var h = location.hash || '';
    if (h.indexOf('#/') !== 0) h = '#/dashboard';
    var qi = h.indexOf('?');
    var path = qi >= 0 ? h.slice(0, qi) : h;
    var query = {};
    if (qi >= 0) h.slice(qi + 1).split('&').forEach(function (kv) {
      if (!kv) return;
      var p = kv.split('=');
      try { query[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' ')); } catch (e) { /* ignorar */ }
    });
    return { path: path, query: query };
  }

  var ROUTES = [
    { re: /^#\/login$/, view: viewLogin, pub: true, title: 'Ingresar' },
    { re: /^#\/olvide$/, view: viewForgot, pub: true, title: 'Recuperar clave' },
    { re: /^#\/reset\/(.+)$/, view: viewReset, pub: true, title: 'Nueva clave' },
    { re: /^#\/cambiar-clave$/, view: viewChangePassword, mc: true, title: 'Cambiar clave' },
    { re: /^#\/activar-2fa$/, view: viewMfaSetup, mfa: true, title: 'Doble validación' },
    { re: /^#\/(dashboard)?$/, view: viewDashboard, nav: 'dashboard', title: 'Resumen' },
    { re: /^#\/clientes$/, view: viewClients, nav: 'clientes', title: 'Clientes' },
    { re: /^#\/cliente\/(\d+)$/, view: viewClient, nav: 'clientes', title: 'Cliente' },
    { re: /^#\/recurrentes$/, view: viewRecurrentes, nav: 'recurrentes', title: 'Recurrentes' },
    { re: /^#\/por-facturar$/, view: viewPorFacturar, nav: 'por-facturar', title: 'Por facturar' },
    { re: /^#\/documentos$/, view: viewDocuments, nav: 'documentos', title: 'Documentos' },
    { re: /^#\/banco$/, view: viewBank, nav: 'banco', title: 'Banco' },
    { re: /^#\/iva$/, view: viewIva, nav: 'iva', title: 'IVA' },
    { re: /^#\/ajustes$/, view: viewSettings, nav: 'ajustes', title: 'Ajustes' }
  ];

  function render() {
    var seq = ++renderSeq;
    var r = parseHash();
    var route = null, m = null;
    for (var i = 0; i < ROUTES.length; i++) { m = r.path.match(ROUTES[i].re); if (m) { route = ROUTES[i]; break; } }
    if (!route) { go('#/dashboard'); return; }

    var logged = !!getToken();
    if (!route.pub && !logged) { go('#/login'); return; }
    if (logged && mustChange() && !route.pub && !route.mc) { go('#/cambiar-clave'); return; }
    if (logged && !mustChange() && mfaPending() && !route.pub && !route.mfa) { go('#/activar-2fa'); return; }
    if (route.mfa && !mfaPending()) { go('#/dashboard'); return; }
    if (route.view === viewLogin && logged && !mustChange() && !mfaPending()) { go('#/dashboard'); return; }

    $$('dialog.dlg').forEach(function (d) { d.setAttribute('data-silent', '1'); try { d.close(); } catch (e) { d.remove(); } });
    var top = document.getElementById('topbar');
    top.hidden = route.pub || (logged && (mustChange() || mfaPending()));
    $$('#mainnav a[data-nav]').forEach(function (a) {
      var on = a.getAttribute('data-nav') === route.nav;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    closeMenu();
    var u = currentUser();
    document.getElementById('userName').textContent = u && u.username ? u.username : '';
    document.title = route.title + ' · BizNet';
    window.scrollTo(0, keepScroll || 0);
    var keepScrollNow = keepScroll;
    keepScroll = 0;

    var ctx = { seq: seq, query: r.query, params: m.slice(1), stale: function () { return seq !== renderSeq; } };
    viewEl.innerHTML = loadingHtml();
    var p;
    try { p = route.view(ctx); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(function () {
      if (ctx.stale()) return;
      var h1 = $('h1', viewEl);
      if (keepScrollNow) { window.scrollTo(0, keepScrollNow); return; }
      if (h1 && !$('[autofocus]', viewEl)) h1.focus({ preventScroll: true });
    }).catch(function (e) {
      if (ctx.stale() || (e && e.status === 401)) return;
      viewEl.innerHTML = pageHead('No se pudo cargar') + errorHtml(e) +
        '<p class="btn-row"><button type="button" class="btn secondary" id="retryBtn">Reintentar</button></p>';
      var b = document.getElementById('retryBtn');
      if (b) b.addEventListener('click', render);
    });
  }

  /* Vuelve a dibujar la pantalla actual sin perder la posición (p.ej. tras editar un documento). */
  var keepScroll = 0;
  function rerenderKeepScroll() { keepScroll = window.scrollY || 0; render(); }

  function closeMenu() {
    var nav = document.getElementById('mainnav'), btn = document.getElementById('menuBtn');
    nav.classList.remove('open'); btn.setAttribute('aria-expanded', 'false');
  }

  /* ======================================================================
   * 1. Login, olvidé mi clave, reset
   * ==================================================================== */
  function authShell(title, inner) {
    return '<div class="auth-wrap"><div class="card auth-card"><img class="logo-big" src="assets/biznet-logo.png" alt="BizNet Tecnologías Cognitivas">' +
      '<h1 tabindex="-1">' + esc(title) + '</h1>' + inner + '</div></div>';
  }

  function viewLogin() {
    viewEl.innerHTML = authShell('Facturación y cobranza',
      '<p class="muted">Ingresa con tu usuario y clave.</p>' +
      '<form id="loginForm" novalidate>' +
      fld({ label: 'Usuario', name: 'username', required: true, attrs: 'autocomplete="username" autocapitalize="none" spellcheck="false" autofocus' }) +
      fld({ label: 'Clave', name: 'password', type: 'password', required: true, attrs: 'autocomplete="current-password"' }) +
      '<button class="btn" type="submit">Ingresar</button><div id="loginMsg"></div></form>' +
      '<p class="auth-links"><a href="#/olvide">¿Olvidaste tu clave?</a></p>');
    var form = $('#loginForm'), msg = $('#loginMsg');
    $('[name=username]', form).focus();
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var d = readForm(form);
      if (!d.username || !d.password) { showMsg(msg, 'Escribe tu usuario y tu clave.'); return; }
      var btn = $('button[type=submit]', form);
      busy(btn, true, 'Ingresando…'); showMsg(msg, '');
      api('POST', '/api/auth/login', { username: d.username, password: $('[name=password]', form).value }, { noAuthRedirect: true })
        .then(function (r) {
          if (r && r.mfa_required && r.mfa_token) { showMfaStep(r.mfa_token); return; }
          if (!r || !r.token) throw new ApiError('Respuesta inesperada del servidor.', 0);
          completeLogin(r, d.username);
        })
        .catch(function (e) {
          busy(btn, false);
          showMsg(msg, e.status === 401 || e.status === 400 ? 'Usuario o clave incorrectos.' : e.message);
          $('[name=password]', form).select();
        });
    });
  }

  function completeLogin(r, username) {
    var mc = !!(r.must_change && r.must_change !== '0');
    var mfa = !!r.mfa_setup;
    setSession(r.token, mc, r.user || { username: username }, mfa);
    cache.clients = null;
    if (r.used_recovery_code) {
      toast('Ingresaste con un código de recuperación. Te quedan ' + entero(r.recovery_codes_left) + '. Puedes generar códigos nuevos en Ajustes.', r.recovery_codes_left > 2 ? 'ok' : 'bad');
    }
    var back = ss('get', BACK_KEY);
    ss('del', BACK_KEY);
    go(mc ? '#/cambiar-clave' : mfa ? '#/activar-2fa' : (back || '#/dashboard'));
  }

  /* Segundo paso del ingreso: código de la app autenticadora o código de recuperación. */
  function showMfaStep(mfaToken) {
    viewEl.innerHTML = authShell('Código de verificación',
      '<p class="muted">Abre tu app autenticadora (Google o Microsoft Authenticator) y escribe el código de 6 dígitos de <strong>TX BizNet</strong>.</p>' +
      '<form id="mfaForm" novalidate>' +
      fld({ label: 'Código', name: 'code', required: true, attrs: 'autocomplete="one-time-code" inputmode="numeric" autocapitalize="none" spellcheck="false" maxlength="14"' }) +
      '<button class="btn" type="submit">Verificar</button><div id="mfaMsg"></div></form>' +
      '<p class="help">¿No tienes el teléfono a mano? Escribe en el mismo campo uno de tus códigos de recuperación (por ejemplo <code>abcde-fghjk</code>). Cada uno sirve una sola vez.</p>' +
      '<p class="auth-links"><button type="button" class="btn link" id="mfaBack">Volver a escribir usuario y clave</button></p>');
    var form = $('#mfaForm'), msg = $('#mfaMsg'), inp = $('[name=code]', form);
    inp.focus();
    $('#mfaBack').addEventListener('click', function () { render(); });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var code = inp.value.trim();
      if (!code) { showMsg(msg, 'Escribe el código.'); return; }
      var btn = $('button[type=submit]', form);
      busy(btn, true, 'Verificando…');
      api('POST', '/api/auth/mfa', { mfa_token: mfaToken, code: code }, { noAuthRedirect: true })
        .then(function (r) {
          if (!r || !r.token) throw new ApiError('Respuesta inesperada del servidor.', 0);
          completeLogin(r, '');
        })
        .catch(function (e) {
          busy(btn, false);
          showMsg(msg, e.message);
          inp.select();
          if (e.status === 401) { busy(btn, true); setTimeout(function () { render(); }, 2500); }
        });
    });
  }

  function viewForgot() {
    viewEl.innerHTML = authShell('Recuperar clave',
      '<p class="muted">Escribe tu correo. Si está registrado, te enviaremos un enlace para crear una clave nueva (vale por 1 hora).</p>' +
      '<form id="forgotForm" novalidate>' +
      fld({ label: 'Correo electrónico', name: 'email', type: 'email', required: true, attrs: 'autocomplete="email" autofocus' }) +
      '<button class="btn" type="submit">Enviar enlace</button><div id="forgotMsg"></div></form>' +
      '<p class="auth-links"><a href="#/login">Volver a ingresar</a></p>');
    var form = $('#forgotForm'), msg = $('#forgotMsg');
    $('[name=email]', form).focus();
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var email = $('[name=email]', form).value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { showMsg(msg, 'Escribe un correo válido.'); return; }
      var btn = $('button[type=submit]', form);
      busy(btn, true, 'Enviando…');
      api('POST', '/api/auth/forgot', { email: email }, { noAuthRedirect: true })
        .then(function () {
          busy(btn, false);
          showMsg(msg, 'Listo. Si el correo está registrado y el envío de correos está configurado en el sistema, recibirás un enlace en unos minutos. Revisa también la carpeta de spam. Si no llega, el administrador puede generar una clave temporal en el servidor.', true);
        })
        .catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
    });
  }

  function newPasswordFields(withCurrent, currentLabel) {
    return (withCurrent ? fld({ label: currentLabel || 'Clave actual', name: 'current_password', type: 'password', required: true, attrs: 'autocomplete="current-password"' }) : '') +
      fld({ label: 'Clave nueva', name: 'new_password', type: 'password', required: true, help: 'Mínimo 10 caracteres. Usa una frase fácil de recordar para ti.', attrs: 'autocomplete="new-password" minlength="10"' }) +
      fld({ label: 'Repite la clave nueva', name: 'repeat', type: 'password', required: true, attrs: 'autocomplete="new-password" minlength="10"' });
  }
  function checkNewPassword(form) {
    var n = $('[name=new_password]', form).value, r = $('[name=repeat]', form).value;
    if (n.length < 10) return 'La clave nueva debe tener al menos 10 caracteres.';
    if (n !== r) return 'Las dos claves nuevas no son iguales.';
    return '';
  }

  function viewReset(ctx) {
    var token = ctx.params[0];
    try { token = decodeURIComponent(token); } catch (e) { /* usar tal cual */ }
    viewEl.innerHTML = authShell('Crear clave nueva',
      '<p class="muted">Escribe tu nueva clave dos veces.</p>' +
      '<form id="resetForm" novalidate>' + newPasswordFields(false) +
      '<button class="btn" type="submit">Guardar clave nueva</button><div id="resetMsg"></div></form>' +
      '<p class="auth-links"><a href="#/login">Ir a ingresar</a></p>');
    var form = $('#resetForm'), msg = $('#resetMsg');
    $('[name=new_password]', form).focus();
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var err = checkNewPassword(form);
      if (err) { showMsg(msg, err); return; }
      var btn = $('button[type=submit]', form);
      busy(btn, true, 'Guardando…');
      api('POST', '/api/auth/reset', { token: token, new_password: $('[name=new_password]', form).value }, { noAuthRedirect: true })
        .then(function () {
          clearSession();
          form.innerHTML = '<div class="form-ok" role="status">Tu clave fue cambiada. Ya puedes ingresar con la clave nueva.</div>' +
            '<a class="btn" href="#/login">Ir a ingresar</a>';
        })
        .catch(function (e) {
          busy(btn, false);
          showMsg(msg, e.status === 400 || e.status === 404 ? 'El enlace no es válido o ya venció (dura 1 hora y se usa una sola vez). Pide uno nuevo en "¿Olvidaste tu clave?".' : e.message);
        });
    });
  }

  /* ======================================================================
   * 2. Cambio de clave (obligatorio si must_change)
   * ==================================================================== */
  function changePasswordForm(forced) {
    return '<form id="cpForm" novalidate class="' + (forced ? '' : 'form-grid') + '">' +
      newPasswordFields(true, forced ? 'Clave temporal (la que recibiste)' : 'Clave actual') +
      '<div class="' + (forced ? '' : 'full') + '"><button class="btn" type="submit">Cambiar clave</button></div><div id="cpMsg" class="full"></div></form>';
  }
  function bindChangePassword(root, forced) {
    var form = $('#cpForm', root), msg = $('#cpMsg', root);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var err = checkNewPassword(form);
      var cur = $('[name=current_password]', form).value;
      if (!cur) err = 'Escribe tu clave actual.';
      if (err) { showMsg(msg, err); return; }
      var btn = $('button[type=submit]', form);
      busy(btn, true, 'Guardando…');
      api('POST', '/api/auth/change-password', { current_password: cur, new_password: $('[name=new_password]', form).value }, { noAuthRedirect: true })
        .then(function (r) {
          busy(btn, false);
          if (r && r.token) { memToken = r.token; ss('set', TOKEN_KEY, r.token); }
          ss('set', MC_KEY, '0');
          if (r && r.mfa_setup) ss('set', MFA_KEY, '1');
          form.reset();
          toast('Clave cambiada correctamente.', 'ok');
          if (forced || (r && r.mfa_setup)) go(r && r.mfa_setup ? '#/activar-2fa' : '#/dashboard');
          else showMsg(msg, 'Clave cambiada correctamente.', true);
        })
        .catch(function (e) {
          busy(btn, false);
          if (e.status === 401 && !/actual|current|incorrect/i.test(e.message)) {
            // la sesión venció
            clearSession(); go('#/login'); return;
          }
          showMsg(msg, e.status === 400 || e.status === 401 ? (e.message && e.message !== 'Error ' + e.status ? e.message : 'La clave actual no es correcta.') : e.message);
        });
    });
  }
  function viewChangePassword() {
    var forced = mustChange();
    viewEl.innerHTML = authShell(forced ? 'Cambia tu clave temporal' : 'Cambiar clave',
      (forced ? '<p>Por seguridad, antes de continuar debes reemplazar la clave temporal por una clave tuya.</p>' : '') +
      changePasswordForm(true) +
      '<p class="auth-links">' + (forced ? '<button type="button" class="btn link" id="cpLogout">Salir</button>' : '<a href="#/dashboard">Volver</a>') + '</p>');
    bindChangePassword(viewEl, true);
    $('[name=current_password]', viewEl).focus();
    var lo = $('#cpLogout');
    if (lo) lo.addEventListener('click', logout);
  }

  /* ======================================================================
   * Doble validación: enrolamiento (QR + códigos de recuperación)
   * ==================================================================== */
  function svgDataUri(svg) {
    try { return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg))); } catch (e) { return ''; }
  }
  function recoveryCodesHtml(codes) {
    return '<ul class="codes">' + codes.map(function (c) { return '<li><code>' + esc(c) + '</code></li>'; }).join('') + '</ul>';
  }
  function downloadCodes(codes) {
    var u = currentUser() || {};
    var txt = 'TX BizNet - códigos de recuperación (' + (u.username || '') + ')\r\nGenerados: ' + todayISO() +
      '\r\nCada código sirve UNA sola vez, en lugar del código de la app autenticadora.\r\n\r\n' + codes.join('\r\n') + '\r\n';
    downloadBlob(new Blob([txt], { type: 'text/plain;charset=utf-8' }), 'tx-codigos-recuperacion.txt');
  }

  function viewMfaSetup(ctx) {
    return api('POST', '/api/auth/mfa/setup').then(function (r) {
      if (ctx.stale()) return;
      var src = svgDataUri(r.qr_svg || '');
      var secret = String(r.secret || '').replace(/(.{4})/g, '$1 ').trim();
      viewEl.innerHTML = authShell('Activa la doble validación',
        '<p>Por seguridad, además de tu clave se te pedirá un código de tu teléfono cada vez que ingreses.</p>' +
        '<ol class="steps"><li>Instala <strong>Google Authenticator</strong> o <strong>Microsoft Authenticator</strong> en tu teléfono.</li>' +
        '<li>En la app toca <strong>+</strong> y escanea este código:</li></ol>' +
        (src ? '<div class="qr-box"><img src="' + esc(src) + '" alt="Código QR para la app autenticadora" width="220" height="220"></div>' : '') +
        '<details class="small"><summary>¿No puedes escanear? Escribe esta clave en la app</summary><p class="secret-code">' + esc(secret) +
        '</p><p class="help">Tipo: basada en el tiempo. Nombre de la cuenta: TX BizNet.</p></details>' +
        '<form id="mfaEnForm" novalidate>' +
        fld({ label: 'Escribe el código de 6 dígitos que muestra la app', name: 'code', required: true, attrs: 'autocomplete="one-time-code" inputmode="numeric" maxlength="7"' }) +
        '<button class="btn" type="submit">Activar</button><div id="mfaEnMsg"></div></form>' +
        '<p class="auth-links"><button type="button" class="btn link" id="mfaLogout">Salir</button></p>');
      var form = $('#mfaEnForm'), msg = $('#mfaEnMsg');
      $('#mfaLogout').addEventListener('click', logout);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var code = $('[name=code]', form).value.replace(/\s/g, '');
        if (!/^\d{6}$/.test(code)) { showMsg(msg, 'Escribe los 6 dígitos que muestra la app.'); return; }
        var btn = $('button[type=submit]', form);
        busy(btn, true, 'Activando…');
        api('POST', '/api/auth/mfa/enable', { code: code }).then(function (res) {
          var codes = (res && res.recovery_codes) || [];
          ss('set', MFA_KEY, '0');
          viewEl.innerHTML = authShell('Guarda tus códigos de recuperación',
            '<div class="form-ok" role="status">Doble validación activada.</div>' +
            '<p>Si pierdes el teléfono, cada uno de estos códigos te deja entrar <strong>una sola vez</strong>. Guárdalos en un lugar seguro (impresos o en tu gestor de claves). <strong>No se volverán a mostrar.</strong></p>' +
            recoveryCodesHtml(codes) +
            '<div class="btn-row"><button type="button" class="btn secondary" id="dlCodes">Descargar códigos</button>' +
            '<button type="button" class="btn" id="mfaDone">Ya los guardé, continuar</button></div>');
          $('#dlCodes').addEventListener('click', function () { downloadCodes(codes); });
          $('#mfaDone').addEventListener('click', function () {
            var back = ss('get', BACK_KEY); ss('del', BACK_KEY);
            go(back || '#/dashboard');
          });
          $('#mfaDone').focus();
        }).catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
      });
      $('[name=code]', form).focus();
    }).catch(function (e) {
      if (e && e.status === 409) { ss('set', MFA_KEY, '0'); go('#/dashboard'); return; }
      throw e;
    });
  }

  function logout() {
    var t = getToken();
    var done = function () { clearSession(); go('#/login'); };
    if (!t) { done(); return; }
    api('POST', '/api/auth/logout', {}, { noAuthRedirect: true }).catch(function () { }).then(done);
  }

  /* ======================================================================
   * 3. Resumen (dashboard)
   * ==================================================================== */
  function statCard(o) {
    var tag = o.href ? 'a' : 'div';
    return '<' + tag + (o.href ? ' href="' + esc(o.href) + '"' : '') + ' class="stat ' + (o.kind || '') + '">' +
      '<div class="label">' + esc(o.label) + '</div><div class="value">' + o.value + '</div>' +
      (o.desc ? '<div class="desc">' + esc(o.desc) + '</div>' : '') + '</' + tag + '>';
  }
  function countOrAmount(v) {
    if (v && typeof v === 'object') {
      var c = v.cantidad !== undefined ? v.cantidad : v.count;
      var mo = v.monto !== undefined ? v.monto : v.total;
      return esc(entero(c)) + (isNum(mo) ? ' <small class="muted">(' + clp(mo) + ')</small>' : '');
    }
    return esc(entero(v));
  }
  var NIVEL_ORD = { roja: 0, amarilla: 1, info: 2 };
  var NIVEL_TXT = { roja: 'Urgente', amarilla: 'Atención', info: 'Aviso' };

  // Recuadro "Qué hacer" (Resumen y ficha de cliente). Los links solo pueden ser rutas internas (#/...).
  // Botones de cada ítem: tareas manuales (Hecho / Descartar) y del sistema ("F29 presentado", "Ya lo pagué").
  function queHacerBotones(q) {
    if (!q.tarea_id) return '';
    // el F29 del mes en curso es solo informativo: marcarlo antes de tiempo escondería el aviso del mes siguiente
    if (q.tipo === 'f29' && q.nivel === 'info') return '';
    var id = esc(q.tarea_id);
    if (q.tipo === 'recurrente') {
      // avisos de servicios recurrentes: se cierran solos al aparecer la factura; "Descartar aviso" los oculta
      if (q.tarea_ids && q.tarea_ids.length > 1) {
        return ' <button type="button" class="btn link small" data-tareas-descartar="' + esc(q.tarea_ids.join(',')) + '">' + esc(q.boton || 'Descartar avisos') + '</button>';
      }
      return ' <button type="button" class="btn link small" data-tarea-id="' + id + '" data-tarea-estado="descartada">' + esc(q.boton || 'Descartar aviso') + '</button>';
    }
    if (q.tipo === 'tarea') {
      return ' <button type="button" class="btn small secondary" data-tarea-id="' + id + '" data-tarea-estado="hecha">Hecho</button>' +
        ' <button type="button" class="btn link small" data-tarea-id="' + id + '" data-tarea-estado="descartada">Descartar</button>';
    }
    // tareas del sistema ("F29 presentado", "Ya lo pagué"): piden confirmación
    var conf = q.tipo === 'giro' ? '¿Confirmas que ya pagaste este IVA? El aviso dejará de aparecer.' :
      (q.tipo === 'f29' ? '¿Confirmas que ya presentaste el F29 de este período? El aviso dejará de aparecer.' : '');
    return ' <button type="button" class="btn small secondary" data-tarea-id="' + id + '" data-tarea-estado="hecha"' +
      (conf ? ' data-tarea-confirm="' + esc(conf) + '"' : '') + '>' + esc(q.boton || 'Hecho') + '</button>';
  }
  function queHacerBox(qh, titulo, intro, vacio, clientId) {
    return '<section class="card que-hacer" aria-labelledby="qhTitle"><div class="card-head"><h2 id="qhTitle">' + esc(titulo) + '</h2>' +
      '<span class="btn-row"><span class="muted small">En orden de urgencia</span>' +
      '<button type="button" class="btn small" data-tarea-nueva="' + esc(clientId || '') + '">Agregar tarea</button></span></div>' +
      (intro ? '<p class="qh-intro">' + esc(intro) + '</p>' : '') +
      (qh.length ? '<ol class="qh-list">' + qh.map(function (q) {
        var href = /^#\//.test(q.link || '') ? q.link : '';
        var nivel = q.nivel === 'urgente' ? 'urgente' : (q.nivel === 'info' ? 'info' : 'pendiente');
        return '<li class="qh ' + nivel + '">' +
          (q.nivel === 'urgente' ? '<span class="qh-tag">Urgente</span>' : '') +
          (q.nivel === 'info' ? '<span class="qh-tag info">Para tu información</span>' : '') +
          '<strong>' + esc(q.titulo) + '</strong><span class="qh-txt">' + esc(q.texto || '') + '</span>' +
          '<span class="qh-acc">' + (href ? '<a href="' + esc(href) + '">Ver</a>' : '') +
          (q.alerta_id ? ' <button type="button" class="btn link small" data-sii-vista="' + esc(q.alerta_id) + '">Marcar como vista</button>' : '') +
          queHacerBotones(q) + '</span></li>';
      }).join('') + '</ol>' : '<p class="muted">' + esc(vacio || 'Nada pendiente. Todo en orden.') + '</p>') +
      '<div class="qh-cerradas"><button type="button" class="btn link small" data-tareas-cerradas="' + esc(clientId || '') + '">Ver tareas hechas o descartadas (para reabrir)</button>' +
      '<div class="qh-cerradas-list"></div></div></section>';
  }

  // Lista de las últimas tareas hechas o descartadas, con "Reabrir" (deshace un "Hecho", "F29 presentado",
  // "Ya lo pagué" o "Descartar" marcado por error). Los requisitos de solicitudes F2117 se reabren en la vista IVA.
  function cargarTareasCerradas(btn) {
    var box = btn.parentNode.querySelector('.qh-cerradas-list');
    if (box.getAttribute('data-open') === '1') { box.innerHTML = ''; box.removeAttribute('data-open'); return; }
    var cid = btn.getAttribute('data-tareas-cerradas');
    box.innerHTML = loadingHtml('Cargando…');
    api('GET', '/api/tareas' + qs({ estado: 'hecha,descartada', client_id: cid || undefined })).then(function (ts) {
      ts = list(ts).filter(function (t) { return !t.solicitud_id; }).sort(function (a, b) {
        return String(b.hecha_at || '').localeCompare(String(a.hecha_at || ''));
      }).slice(0, 15);
      box.setAttribute('data-open', '1');
      box.innerHTML = ts.length ? '<ul class="qh-cerradas-ul">' + ts.map(function (t) {
        return '<li><span class="chip ' + (t.estado === 'hecha' ? 'ok' : 'muted') + '">' + (t.estado === 'hecha' ? 'Hecha' : 'Descartada') + '</span> ' +
          esc(t.titulo) + (t.hecha_at ? ' <span class="muted small">(' + esc(fdate(String(t.hecha_at).slice(0, 10))) + (t.hecha_por ? ', ' + esc(t.hecha_por) : '') + ')</span>' : '') +
          ' <button type="button" class="btn link small" data-tarea-id="' + esc(t.id) + '" data-tarea-estado="pendiente">Reabrir</button></li>';
      }).join('') + '</ul>' : '<p class="muted small">No hay tareas hechas ni descartadas.</p>';
    }).catch(function (e) { box.innerHTML = errorHtml(e); });
  }

  // Agregar una tarea (desde "Qué hacer" o como requisito de una solicitud F2117).
  function openTareaDialog(preset, onSaved) {
    preset = preset || {};
    getClients().catch(function () { return []; }).then(function () {
      var dlg = openDialog(preset.solicitud_id ? 'Agregar requisito' : 'Agregar tarea',
        '<form id="tarForm" novalidate><div class="form-grid">' +
        fld({ label: preset.solicitud_id ? 'Requisito' : 'Qué hay que hacer', name: 'titulo', required: true, full: true,
          placeholder: preset.solicitud_id ? 'Ej: Juntar las facturas y sus NC en PDF' : 'Ej: Llamar a Kyndryl por la OC de diciembre' }) +
        fld({ label: 'Detalle (opcional)', name: 'detalle', type: 'textarea', full: true }) +
        (preset.solicitud_id ? '' : fld({ label: 'Cliente (opcional)', name: 'client_id', type: 'select', optionsHtml: clientOptions(preset.client_id || '', 'Sin cliente') })) +
        fld({ label: 'Vence (opcional)', name: 'vence', type: 'date', help: 'Si pasa la fecha y no está hecha, se marca como urgente.' }) +
        fld({ label: 'Prioridad', name: 'prioridad', type: 'select', value: 'pendiente',
          options: [['urgente', 'Urgente'], ['pendiente', 'Normal'], ['info', 'Solo para recordar']] }) +
        '</div><div id="tarMsg"></div><div class="form-actions"><button type="button" class="btn secondary" data-close>Cancelar</button>' +
        '<button type="submit" class="btn">Agregar</button></div></form>');
      var form = $('#tarForm', dlg), msg = $('#tarMsg', dlg);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var d = readForm(form);
        if (!d.titulo) { showMsg(msg, 'Escribe qué hay que hacer.'); return; }
        var body = { titulo: d.titulo, detalle: d.detalle || null, vence: d.vence || null, prioridad: d.prioridad || 'pendiente' };
        if (preset.solicitud_id) body.solicitud_id = preset.solicitud_id;
        else body.client_id = d.client_id || null;
        var btn = $('button[type=submit]', form);
        busy(btn, true, 'Guardando…');
        api('POST', '/api/tareas', body).then(function () {
          dlg.close();
          toast(preset.solicitud_id ? 'Requisito agregado.' : 'Tarea agregada.', 'ok');
          if (onSaved) onSaved(); else rerenderKeepScroll();
        }).catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
      });
    });
  }

  // Banner del Resumen con los reclamos nuevos que detectó el monitoreo del SII (hasta marcarlos como vistos).
  function siiBannerHtml(sa) {
    if (!sa.length) return '';
    return '<section class="card sii-banner" aria-labelledby="siiBanTitle"><div class="card-head"><h2 id="siiBanTitle">' +
      (sa.length === 1 ? 'Reclamo nuevo en el SII' : esc(sa.length) + ' reclamos nuevos en el SII') + '</h2>' +
      '<a class="small" href="#/ajustes">Monitoreo SII</a></div><ul class="alerts">' + sa.map(function (a) {
        var href = /^#\//.test(a.link || '') ? a.link : '';
        return '<li class="alert roja"><span><span class="lvl">Reclamo</span>' + esc(a.texto) + '</span><span class="btn-row">' +
          (href ? '<a href="' + esc(href) + '">Ver factura</a> ' : '') +
          '<button type="button" class="btn small secondary" data-sii-vista="' + esc(a.id) + '">Marcar como vista</button></span></li>';
      }).join('') + '</ul></section>';
  }

  // Recuadro del Resumen: facturas emitidas en los últimos 30 días según su estado en el SII y última sincronización.
  function facturasEmitidasHtml(fe) {
    if (!fe || typeof fe !== 'object') return '';
    var pe = fe.por_estado || {}, s = fe.ultima_sync;
    var docsHref = function (sii) { return '#/documentos' + qs({ tipo: '', sii: sii, desde: fe.desde }); };
    var h = '<section class="card fe-box" aria-labelledby="feTitle"><div class="card-head"><h2 id="feTitle">Facturas emitidas (últimos ' + esc(fe.dias || 30) + ' días)</h2>' +
      '<a class="small" href="' + esc('#/documentos' + qs({ desde: fe.desde })) + '">Ver todas</a></div>';
    h += '<p class="fe-total"><strong>' + esc(entero(fe.total)) + '</strong> factura(s) por ' + esc(clp(fe.monto)) + '</p>';
    var fichas = [['aceptada', 'Aceptadas', 'ok'], ['sin_reclamo', 'Aceptadas tácitamente', 'ok'], ['en_plazo', 'Sin respuesta (en plazo)', 'warn'],
      ['reclamada', 'Reclamadas', 'bad'], ['no_en_sii', 'No están en el SII', 'bad'], ['anulada', 'Anuladas', 'muted']];
    h += '<div class="fe-counts">' + fichas.map(function (x) {
      var n = num(pe[x[0]]);
      return '<a class="fe-count ' + x[2] + (n ? '' : ' cero') + '" href="' + esc(docsHref(x[0])) + '"><span class="fe-n">' + esc(entero(n)) + '</span>' + esc(x[1]) + '</a>';
    }).join('') + '</div>';
    var fila = function (x) {
      var href = /^#\//.test(x.link || '') ? x.link : '#/documentos';
      return '<li><a href="' + esc(href) + '">' + esc(docLabel(x)) + '</a> · ' + esc(x.cliente || '') + ' · ' + esc(clp(x.total)) +
        ' · emitida ' + esc(fdate(x.fecha)) + ' ' + siiEstadoChip(x) + '</li>';
    };
    var rec = list(fe.reclamadas), enp = list(fe.en_plazo), fuera = list(fe.no_en_sii);
    if (rec.length) h += '<h3 class="fe-sub text-bad">Reclamadas</h3><ul class="fe-list">' + rec.map(fila).join('') + '</ul>';
    if (fuera.length) h += '<h3 class="fe-sub text-bad">No están en el Registro de Ventas del SII (revisa si se emitieron o si tienen otro folio)</h3><ul class="fe-list">' + fuera.map(fila).join('') + '</ul>';
    if (enp.length) h += '<h3 class="fe-sub">Esperando respuesta del cliente (8 días para reclamar)</h3><ul class="fe-list">' + enp.slice(0, 15).map(fila).join('') + '</ul>' +
      (enp.length > 15 ? '<p class="small"><a href="' + esc(docsHref('en_plazo')) + '">Ver las ' + esc(enp.length) + '</a></p>' : '');
    if (!rec.length && !enp.length && !fuera.length && num(fe.total)) h += '<p class="muted small">Ninguna reclamada ni esperando respuesta.</p>';
    // última sincronización con el Registro de Ventas del SII
    if (!fe.certificado) {
      h += '<p class="help warn">Para traer solas las facturas emitidas y su aceptación desde el SII, carga el certificado digital en <a href="#/ajustes">Ajustes</a>.</p>';
    } else if (!s) {
      h += '<p class="small muted">Aún no se sincroniza con el SII: se hace solo a las horas del monitoreo, o con "Revisar ahora" en <a href="#/ajustes">Ajustes</a>.</p>';
    } else {
      var errs = list(s.errores);
      h += '<p class="small ' + (s.ok ? 'muted' : 'text-bad') + '">Última sincronización con el SII: ' + esc(fdatetime(s.fin || s.fecha)) +
        (s.ok ? ' · ' + esc(entero(s.nuevos)) + ' nueva(s), ' + esc(entero(s.actualizados)) + ' actualizada(s)'
          : ' · <span class="chip bad">Falló</span> ' + esc(errs.join(' · ') || 'sin detalle') +
            (s.ultima_ok ? ' · última sincronización buena: ' + esc(fdatetime(s.ultima_ok)) : ' · aún no hay una sincronización buena') +
            ' (se reintenta en la próxima revisión; detalle en <a href="#/ajustes">Ajustes</a>)') + '</p>';
      if (s.atrasada) h += '<p class="help warn">No se sincroniza con el SII hace más de un día' +
        (s.monitoreo_activo === false ? ': la revisión automática está desactivada' : '') +
        '. El estado de las facturas puede no estar al día: revisa en <a href="#/ajustes">Ajustes</a> o usa "Revisar ahora".</p>';
      // documentos de la última sincronización que no están en el SII y que no salen ya arriba (NC/ND o más antiguos)
      var yaListados = {};
      fuera.forEach(function (x) { yaListados[x.tipo + '-' + x.folio] = true; });
      var noSii = list(s.no_en_sii).filter(function (x) { return !yaListados[x.tipo + '-' + x.folio]; });
      if (noSii.length) h += '<p class="help warn">En TX pero no en el Registro de Ventas del SII (revisa si se emitieron): ' +
        noSii.map(function (x) { return esc(docLabel(x)); }).join(', ') + '.</p>';
      var distinto = list(s.cliente_distinto);
      if (distinto.length) h += '<p class="help warn">Cliente distinto al del SII (revisa el cliente cargado en TX): ' +
        distinto.map(function (x) {
          return esc(docLabel(x) + ': en TX ' + (x.cliente_tx || x.rut_tx || '') + ', en el SII ' + (x.cliente_sii || '') + ' (' + (x.rut_sii || '') + ')');
        }).join(' · ') + '.</p>';
    }
    return h + '</section>';
  }

  /* ----------------------------------------------------------------------
   * Resumen: facturas por mes (con estado) y meses de recurrentes por facturar, con un mismo filtro de mes
   * -------------------------------------------------------------------- */
  var FM_ESTADOS = [['', 'Todas'], ['por_cobrar', 'Por cobrar (pendiente o parcial)'], ['pagada', 'Pagadas'],
    ['reclamada_sin_nc', 'Reclamadas: falta NC'], ['cedida', 'Cedidas (factoring)'], ['anulada', 'Anuladas']];
  function fmMesDoc(d, segun) {
    var m = segun === 'servicio' ? d.servicio_mes : d.fecha;
    var x = String(m || '').match(/^(\d{4}-\d{2})/);
    return x ? x[1] : '';
  }
  function fmEstadoOk(d, est) {
    if (!est) return true;
    if (est === 'por_cobrar') return d.estado === 'pendiente' || d.estado === 'parcial';
    return d.estado === est;
  }
  function fmFiltros(st, meses) {
    return '<div class="filters fm-filtros">' +
      fld({ label: 'Mes', name: 'fm_mes', type: 'select', value: st.mes,
        options: [['', 'Todos los meses']].concat(meses.map(function (m) { return [m, fmesLargo(m)]; })) }) +
      fld({ label: 'Mes según', name: 'fm_segun', type: 'select', value: st.segun,
        options: [['emision', 'Fecha de emisión'], ['servicio', 'Mes del servicio']] }) +
      fld({ label: 'Estado de la factura', name: 'fm_estado', type: 'select', value: st.estado, options: FM_ESTADOS }) +
      '</div>';
  }
  function fmFacturasHtml(docs, st) {
    var fs = docs.filter(function (d) {
      return (!st.mes || fmMesDoc(d, st.segun) === st.mes) && fmEstadoOk(d, st.estado);
    });
    var tot = { t: 0, s: 0 };
    var h = '<div class="table-wrap"><table class="tbl-opt fm-tabla"><thead><tr><th scope="col">Factura</th><th scope="col">Cliente</th>' +
      '<th scope="col">Emitida</th><th scope="col" class="opt">Mes servicio</th><th scope="col" class="num">Total</th>' +
      '<th scope="col" class="num">Te debe</th><th scope="col">Estado</th><th scope="col" class="opt">SII</th></tr></thead><tbody>';
    if (!fs.length) h += emptyRow(8, 'No hay facturas con ese filtro.');
    fs.forEach(function (d) {
      var debe = (d.estado === 'pendiente' || d.estado === 'parcial') ? Math.max(0, num(d.saldo)) : 0;
      tot.t += num(d.total); tot.s += debe;
      var href = '#/cliente/' + encodeURIComponent(d.client_id) + '?doc=' + encodeURIComponent(d.id);
      h += '<tr class="clickable" data-href="' + esc(href) + '"><td class="nowrap"><a href="' + esc(href) + '">' + esc(docLabel(d)) + '</a>' +
        (d.concepto ? '<span class="sub">' + esc(d.concepto) + '</span>' : '') + '</td>' +
        '<td>' + esc(d.client_short || d.client_name || '') + '</td>' +
        '<td class="nowrap">' + esc(fdate(d.fecha)) + '</td>' +
        '<td class="nowrap opt">' + esc(d.servicio_mes ? fmesLargo(d.servicio_mes) + (d.servicio_hasta && d.servicio_hasta !== d.servicio_mes ? ' a ' + fmesLargo(d.servicio_hasta) : '') : '—') + '</td>' +
        '<td class="num">' + esc(clp(d.total)) + '</td>' +
        '<td class="num">' + (debe > 0 ? '<strong>' + esc(clp(debe)) + '</strong>' : '<span class="muted">—</span>') + '</td>' +
        '<td>' + chip(d.estado, d) + '</td><td class="opt">' + siiEstadoChip(d) + '</td></tr>';
    });
    h += '</tbody>' + (fs.length > 1 ? '<tfoot><tr><td colspan="4">' + esc(entero(fs.length)) + ' facturas</td><td class="num">' + esc(clp(tot.t)) +
      '</td><td class="num">' + esc(clp(tot.s)) + '</td><td colspan="2"></td></tr></tfoot>' : '') + '</table></div>';
    return h;
  }
  function fmRecFilas(recs, st) {
    var filas = [];
    recs.forEach(function (r) {
      if (!num(r.activo) || r.cliente_activo === 0) return;
      list(r.meses).forEach(function (f) {
        if (st.mes && f.mes !== st.mes) return;
        if (st.soloFaltan && f.estado !== 'falta' && f.estado !== 'por_facturar') return;
        filas.push({ r: r, f: f });
      });
    });
    var ord = { falta: 0, duplicado: 1, por_facturar: 2, facturado: 3, pagado: 4 };
    filas.sort(function (a, b) {
      return (ord[a.f.estado] !== undefined ? ord[a.f.estado] : 5) - (ord[b.f.estado] !== undefined ? ord[b.f.estado] : 5) ||
        String(a.f.mes).localeCompare(String(b.f.mes)) ||
        String(a.r.client_short || a.r.client_name || '').localeCompare(String(b.r.client_short || b.r.client_name || ''));
    });
    return filas;
  }
  function fmRecHtml(recs, st) {
    var filas = fmRecFilas(recs, st);
    var h = '<div class="table-wrap"><table class="tbl-opt fm-tabla"><thead><tr><th scope="col">Cliente</th><th scope="col">Servicio</th>' +
      '<th scope="col">Mes del servicio</th><th scope="col" class="num">Monto</th><th scope="col">Facturar hasta</th>' +
      '<th scope="col">Estado</th><th scope="col" class="opt">Facturas</th></tr></thead><tbody>';
    if (!filas.length) h += emptyRow(7, st.soloFaltan ? 'No falta facturar nada' + (st.mes ? ' de ' + fmesLargo(st.mes) : '') + '.' : 'Sin meses de servicio con ese filtro.');
    filas.forEach(function (x) {
      var r = x.r, f = x.f, e = REC_EST[f.estado] || [f.estado, '?'];
      var href = '#/cliente/' + encodeURIComponent(r.client_id);
      var kind = { pagado: 'ok', facturado: 'info', falta: 'bad', por_facturar: 'warn', duplicado: 'warn' }[f.estado] || 'muted';
      h += '<tr class="clickable" data-href="' + esc(href) + '"><td><a href="' + esc(href) + '">' + esc(r.client_short || r.client_name || '') + '</a></td>' +
        '<td>' + esc(r.nombre || r.concepto || '') + (f.hito && r.total_hitos ? '<span class="sub">Hito ' + esc(f.hito) + ' de ' + esc(r.total_hitos) + '</span>' : '') + '</td>' +
        '<td class="nowrap">' + esc(fmesLargo(f.mes)) + '</td>' +
        '<td class="num nowrap">' + esc(recMonto(r.monto, r.unidad)) + '</td>' +
        '<td class="nowrap">' + esc(fdate(f.vence)) + '</td>' +
        '<td><span class="chip ' + kind + '" title="' + esc(f.detalle || '') + '">' + esc(e[0]) + '</span></td>' +
        '<td class="opt">' + (list(f.facturas).length ? esc(list(f.facturas).map(docLabel).join(', ')) : '<span class="muted">—</span>') + '</td></tr>';
    });
    h += '</tbody></table></div>';
    var nFalta = filas.filter(function (x) { return x.f.estado === 'falta'; }).length;
    var nPor = filas.filter(function (x) { return x.f.estado === 'por_facturar'; }).length;
    if (nFalta || nPor) h = '<p class="small">' + (nFalta ? '<span class="chip bad">' + esc(entero(nFalta)) + ' atrasado' + (nFalta > 1 ? 's' : '') + '</span> ' : '') +
      (nPor ? '<span class="chip warn">' + esc(entero(nPor)) + ' por facturar en plazo</span>' : '') + '</p>' + h;
    return h;
  }
  function facturasMesBox(docs, recData, ctx) {
    var q = ctx.query || {};
    var st = { mes: q.mes !== undefined ? q.mes : monthISO(-1), segun: q.segun === 'servicio' ? 'servicio' : 'emision',
      estado: q.estado || '', soloFaltan: q.todos_rec !== 'true' };
    var mesesSet = {};
    docs.forEach(function (d) { var a = fmMesDoc(d, 'emision'), b = fmMesDoc(d, 'servicio'); if (a) mesesSet[a] = 1; if (b) mesesSet[b] = 1; });
    list(recData && recData.meses).forEach(function (m) { mesesSet[m] = 1; });
    mesesSet[monthISO(0)] = 1;
    var meses = Object.keys(mesesSet).sort().reverse();
    var recs = list(recData && recData.recurrentes);
    var html = '<section class="card" id="fmBox" aria-labelledby="fmTitle"><div class="card-head"><h2 id="fmTitle">Facturas por mes</h2>' +
      '<a class="small" href="#/documentos">Ver todos los documentos</a></div>' +
      '<p class="small muted">Elige el mes para ver tus facturas y su estado. Abajo, lo que falta facturar de los servicios recurrentes.</p>' +
      fmFiltros(st, meses) + '<div id="fmFacturas"></div>' +
      '<div class="card-head fm-rec-head"><h3 id="fmRecTitle">Recurrentes: por facturar</h3>' +
      '<label class="small"><input type="checkbox" id="fmSoloFaltan"' + (st.soloFaltan ? ' checked' : '') + '> Solo lo que falta facturar</label></div>' +
      '<p class="small muted">Según el mes del servicio. "Atrasado" = ya pasó la fecha para facturarlo.</p>' +
      '<div id="fmRec"></div></section>';
    return { html: html, bind: function (root) {
      var box = $('#fmBox', root);
      if (!box) return;
      var pintar = function () {
        $('#fmFacturas', box).innerHTML = fmFacturasHtml(docs, st);
        $('#fmRec', box).innerHTML = recData ? fmRecHtml(recs, st) : '<p class="muted small">No se pudieron cargar los recurrentes.</p>';
        bindRowLinks(box);
        try {
          history.replaceState(null, '', '#/dashboard' + qs({ mes: st.mes === monthISO(-1) ? '' : (st.mes || 'todos'), segun: st.segun === 'servicio' ? 'servicio' : '',
            estado: st.estado, todos_rec: !st.soloFaltan }));
        } catch (e) { /* sin historial */ }
      };
      $('select[name=fm_mes]', box).addEventListener('change', function (ev) { st.mes = ev.target.value; pintar(); });
      $('select[name=fm_segun]', box).addEventListener('change', function (ev) { st.segun = ev.target.value; pintar(); });
      $('select[name=fm_estado]', box).addEventListener('change', function (ev) { st.estado = ev.target.value; pintar(); });
      $('#fmSoloFaltan', box).addEventListener('change', function (ev) { st.soloFaltan = ev.target.checked; pintar(); });
      pintar();
    } };
  }

  function viewDashboard(ctx) {
    return Promise.all([api('GET', '/api/dashboard'), getClients().catch(function () { return []; }),
      api('GET', '/api/documents?tipo=33,34,56').catch(function () { return []; }),
      api('GET', '/api/recurrentes').catch(function () { return null; })]).then(function (res) {
      if (ctx.stale()) return;
      var d = res[0] || {}, t = d.totales || {};
      if (ctx.query && ctx.query.mes === 'todos') ctx.query.mes = '';
      var fm = facturasMesBox(list(res[2]), res[3], ctx);
      var clientes = list(d.clientes, 'clientes');
      var alertas = list(d.alertas, 'alertas').slice().sort(function (a, b) {
        return (NIVEL_ORD[a.nivel] !== undefined ? NIVEL_ORD[a.nivel] : 3) - (NIVEL_ORD[b.nivel] !== undefined ? NIVEL_ORD[b.nivel] : 3);
      });
      var html = pageHead('Resumen', 'Cómo va la facturación y la cobranza de todos tus clientes.',
        '<a class="btn secondary" href="#/banco">Subir cartolas</a><button type="button" class="btn" id="addClientBtn">Agregar cliente</button>');
      html += siiBannerHtml(list(d.sii_alertas, 'sii_alertas'));
      html += queHacerBox(list(d.que_hacer, 'que_hacer'), 'Qué hacer ahora', '');
      html += fm.html;
      html += facturasEmitidasHtml(d.facturas_emitidas);
      html += '<div class="stats">' +
        statCard({ label: 'Facturado (12 meses)', value: esc(clp(t.facturado)), desc: 'Total facturado en los últimos 12 meses.', kind: 'info', href: '#/documentos' }) +
        statCard({ label: 'Pagado (12 meses)', value: esc(clp(t.pagado)), desc: 'Pagos ya asignados a tus facturas.', kind: 'ok', href: '#/banco' }) +
        statCard({ label: 'Te deben', value: esc(clp(t.deuda)), desc: 'Lo que tus clientes te deben hoy: facturas pendientes y con pago parcial. Haz clic para ver el detalle.', kind: 'warn', href: '#/documentos?estado=pendiente%2Cparcial' }) +
        statCard({ label: 'Por re-facturar', value: esc(clp(t.rechazado_por_refacturar)), desc: 'Facturas reclamadas que hay que anular con NC y facturar de nuevo.' + (num(t.solo_anular) ? ' Aparte, ' + clp(t.solo_anular) + ' en duplicadas que solo se anulan.' : ''), kind: 'bad', href: '#/documentos?estado=reclamada_sin_nc' }) +
        statCard({ label: 'NC pendientes', value: countOrAmount(t.nc_pendientes), desc: 'Notas de crédito que faltan por emitir.', kind: 'bad', href: '#/documentos?estado=reclamada_sin_nc' }) +
        statCard({ label: 'IVA en riesgo', value: esc(clp(t.iva_en_riesgo)), desc: 'IVA de facturas reclamadas que puedes recuperar.', kind: 'bad', href: '#/iva' }) +
        (t.abonos_sin_asignar !== undefined ? statCard({ label: 'Pagos sin asignar', value: esc(entero(t.abonos_sin_asignar)) + (isNum(t.monto_sin_asignar) ? ' <small class="muted">(' + esc(clp(t.monto_sin_asignar)) + ')</small>' : ''),
          desc: 'Abonos del banco (o parte de ellos) que aún no se sabe qué factura pagan.', kind: num(t.abonos_sin_asignar) ? 'warn' : 'ok', href: '#/banco?solo_abonos=true&sin_asignar=true' }) : '') +
        '</div>';

      // Alertas: todas las urgentes y 5 más; el resto con "Ver todas"
      var nUrg = alertas.filter(function (a) { return a.nivel === 'roja'; }).length;
      var maxAl = nUrg + 5;
      var alertLi = function (a) {
        var nivel = NIVEL_ORD[a.nivel] !== undefined ? a.nivel : 'info';
        var href = a.link || (a.client_id ? '#/cliente/' + encodeURIComponent(a.client_id) + (a.document_id ? '?doc=' + encodeURIComponent(a.document_id) : '') : '');
        var link = /^#\//.test(href) ? '<a href="' + esc(href) + '">' + (a.client_id ? 'Ver cliente' : 'Ver') + '</a>' : '';
        return '<li class="alert ' + nivel + '"><span><span class="lvl">' + esc(NIVEL_TXT[nivel]) + '</span>' + esc(a.texto) + '</span>' + link + '</li>';
      };
      html += '<section class="card" aria-labelledby="alTitle"><div class="card-head"><h2 id="alTitle">Alertas</h2>' +
        '<span class="muted small">' + esc(alertas.length) + ' en total</span></div>';
      if (!alertas.length) html += '<p class="muted">No hay alertas. Todo en orden.</p>';
      else {
        html += '<ul class="alerts" id="alertList">' + alertas.slice(0, maxAl).map(alertLi).join('') + '</ul>' +
          (alertas.length > maxAl ? '<p class="btn-row"><button type="button" class="btn small secondary" id="moreAlerts" aria-controls="alertList">Ver todas las alertas (' + esc(alertas.length) + ')</button></p>' : '');
      }
      html += '</section>';

      html += '<section class="card" aria-labelledby="clTitle"><div class="card-head"><h2 id="clTitle">Clientes</h2>' +
        '<span class="muted small">Haz clic en un cliente para ver su detalle.</span></div>' +
        '<div class="table-wrap"><table class="tbl-opt"><thead><tr><th scope="col">Cliente</th><th scope="col" class="num opt">Facturado 12 meses</th>' +
        '<th scope="col" class="num opt">Pagado 12 meses</th><th scope="col" class="num">Te debe</th><th scope="col" class="num">Facturas por cobrar</th>' +
        '<th scope="col" class="num">Reclamadas</th><th scope="col">Último pago</th></tr></thead><tbody>';
      if (!clientes.length) html += emptyRow(7, 'Aún no hay clientes. Agrega uno o importa el Registro de Ventas del SII en Ajustes.');
      var tot = { f: 0, p: 0, d: 0 };
      clientes.forEach(function (c) {
        tot.f += num(c.facturado_12m); tot.p += num(c.pagado_12m); tot.d += num(c.deuda);
        var up = c.ultimo_pago || {};
        html += '<tr class="clickable" data-href="#/cliente/' + esc(c.id) + '">' +
          '<td><a href="#/cliente/' + esc(c.id) + '">' + esc(c.short || c.name) + '</a>' + (c.short && c.name && c.short !== c.name ? '<span class="sub">' + esc(c.name) + '</span>' : '') + '</td>' +
          '<td class="num opt">' + esc(clp(c.facturado_12m)) + '</td><td class="num opt">' + esc(clp(c.pagado_12m)) + '</td>' +
          '<td class="num">' + (num(c.deuda) > 0 ? '<strong>' + esc(clp(c.deuda)) + '</strong>' : esc(clp(c.deuda))) + '</td>' +
          '<td class="num">' + esc(entero(c.docs_pendientes)) + '</td>' +
          '<td class="num">' + (num(c.docs_reclamados) > 0 ? '<span class="chip bad">' + esc(entero(c.docs_reclamados)) + '</span>' : esc(entero(c.docs_reclamados))) + '</td>' +
          '<td class="nowrap">' + (up.fecha ? esc(fdate(up.fecha)) + '<span class="sub">' + esc(clp(up.monto)) + '</span>' : '<span class="muted">Sin pagos</span>') + '</td></tr>';
      });
      html += '</tbody>' + (clientes.length > 1 ? '<tfoot><tr><td>Total</td><td class="num">' + esc(clp(tot.f)) + '</td><td class="num">' + esc(clp(tot.p)) +
        '</td><td class="num">' + esc(clp(tot.d)) + '</td><td colspan="3"></td></tr></tfoot>' : '') + '</table></div></section>';
      viewEl.innerHTML = html;
      bindRowLinks(viewEl);
      $('#addClientBtn').addEventListener('click', function () { openClientDialog(null); });
      fm.bind(viewEl);
      var more = $('#moreAlerts');
      if (more) more.addEventListener('click', function () {
        $('#alertList').innerHTML = alertas.map(alertLi).join('');
        more.parentNode.remove();
      });
    });
  }

  function bindRowLinks(root) {
    $$('tr[data-href]', root).forEach(function (tr) {
      tr.addEventListener('click', function (ev) {
        if (ev.target.closest('a, button, input, select, label')) return;
        location.hash = tr.getAttribute('data-href');
      });
    });
  }

  /* ======================================================================
   * Clientes: lista y formulario
   * ==================================================================== */
  function clientFormFields(c) {
    c = c || {};
    var pats = jsonList(c.payer_patterns).join('\n');
    return fld({ label: 'Razón social', name: 'name', value: c.name, required: true, full: true }) +
      fld({ label: 'Nombre corto', name: 'short', value: c.short, help: 'Cómo lo verás en las listas. Ej: SURA' }) +
      fld({ label: 'RUT', name: 'rut', value: c.rut, placeholder: '12.345.678-9', help: 'Con guion y dígito verificador.' }) +
      fld({ label: 'Monto mensual del contrato', name: 'monthly_amount', value: isNum(c.monthly_amount) ? String(c.monthly_amount).replace('.', ',') : '', attrs: 'inputmode="decimal" autocomplete="off"', help: 'En UF puedes usar coma decimal (ej. 45,5).' }) +
      fld({ label: 'Unidad del monto', name: 'monthly_unit', type: 'select', value: c.monthly_unit || 'CLP', options: [['CLP', 'Pesos (CLP)'], ['UF', 'UF']] }) +
      fld({ label: 'Contrato', name: 'contract', type: 'textarea', value: c.contract, full: true, help: 'N° de contrato, licitación, vigencia, contraparte…' }) +
      fld({ label: 'Cómo facturar', name: 'billing_notes', type: 'textarea', value: c.billing_notes, full: true, help: 'Qué pide el cliente: orden de compra (OC), HES, glosa, a quién enviar…' }) +
      fld({ label: 'Cómo aparece en el banco', name: 'payer_patterns', type: 'textarea', value: pats, full: true,
        help: 'Uno por línea: RUT sin puntos ni dígito (ej. 61002000) o un texto que aparece en la cartola cuando paga (ej. SERVICIO REGISTRO CIVIL). Sirve para reconocer sus pagos automáticamente.' }) +
      fld({ label: 'Cliente activo', name: 'active', type: 'checkbox', value: c.active === undefined || c.active === null ? 1 : c.active });
  }
  function clientPayload(form) {
    var d = readForm(form);
    return {
      name: d.name, short: d.short || null, rut: d.rut || null,
      contract: d.contract || null, billing_notes: d.billing_notes || null,
      monthly_amount: parseDecimal(d.monthly_amount),
      monthly_unit: d.monthly_unit || 'CLP',
      payer_patterns: splitList(d.payer_patterns),
      active: d.active
    };
  }
  function openClientDialog(c, onSaved) {
    var dlg = openDialog(c ? 'Editar cliente' : 'Agregar cliente',
      '<form id="clForm" novalidate><div class="form-grid">' + clientFormFields(c) + '</div><div id="clMsg"></div>' +
      '<div class="form-actions">' + (c ? '<button type="button" class="btn danger left" id="delClientBtn">Eliminar cliente</button>' : '') +
      '<button type="button" class="btn secondary" data-close>Cancelar</button>' +
      '<button type="submit" class="btn">' + (c ? 'Guardar cambios' : 'Agregar cliente') + '</button></div></form>', { wide: true });
    var form = $('#clForm', dlg), msg = $('#clMsg', dlg);
    var delBtn = $('#delClientBtn', dlg);
    if (delBtn) delBtn.addEventListener('click', function () {
      if (!confirm('¿Eliminar el cliente ' + (c.short || c.name) + '? Si tiene documentos, no se borra: solo queda inactivo (oculto).')) return;
      busy(delBtn, true);
      api('DELETE', '/api/clients/' + encodeURIComponent(c.id)).then(function (r) {
        cache.clients = null;
        dlg.setAttribute('data-silent', '1');
        dlg.close();
        var soloInactivo = r && (r.deactivated || r.deleted === false || r.active === 0);
        toast(soloInactivo ? 'El cliente tiene documentos: quedó inactivo.' : 'Cliente eliminado.', 'ok');
        go('#/clientes');
      }).catch(function (e) { busy(delBtn, false); showMsg(msg, e.message); });
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var p = clientPayload(form);
      if (!p.name) { showMsg(msg, 'La razón social es obligatoria.'); return; }
      if (p.monthly_amount !== null && (isNaN(p.monthly_amount) || p.monthly_amount < 0)) {
        showMsg(msg, 'El monto mensual debe ser un número (ej. 45,5 o 1.250.000).'); return;
      }
      var btn = $('button[type=submit]', form);
      busy(btn, true, 'Guardando…');
      api(c ? 'PUT' : 'POST', c ? '/api/clients/' + encodeURIComponent(c.id) : '/api/clients', p)
        .then(function (r) {
          cache.clients = null;
          dlg.close();
          toast(c ? 'Cliente actualizado.' : 'Cliente agregado.', 'ok');
          if (onSaved) onSaved(r);
          else if (!c && r && (r.id || (r.client && r.client.id))) go('#/cliente/' + (r.id || r.client.id));
          else render();
        })
        .catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
    });
  }

  function viewClients(ctx) {
    return getClients(true).then(function (clients) {
      if (ctx.stale()) return;
      var verInactivos = ctx.query.inactivos === '1';
      var rows = clients.filter(function (c) { return verInactivos || !(c.active === 0 || c.active === false); });
      var html = pageHead('Clientes', 'Tus clientes, su contrato y cómo reconocer sus pagos en el banco.',
        '<button type="button" class="btn" id="addClientBtn">Agregar cliente</button>');
      html += '<div class="card"><div class="card-head"><div class="fld check"><input type="checkbox" id="chkInact"' + (verInactivos ? ' checked' : '') + '>' +
        '<label for="chkInact">Mostrar clientes inactivos</label></div><span class="muted small">' + esc(rows.length) + ' clientes</span></div>' +
        '<div class="table-wrap"><table><thead><tr><th scope="col">Cliente</th><th scope="col">RUT</th><th scope="col" class="num">Monto mensual</th>' +
        '<th scope="col">Cómo facturar</th><th scope="col">Estado</th></tr></thead><tbody>';
      if (!rows.length) html += emptyRow(5, 'No hay clientes todavía.');
      rows.forEach(function (c) {
        var inact = c.active === 0 || c.active === false;
        html += '<tr class="clickable" data-href="#/cliente/' + esc(c.id) + '"><td><a href="#/cliente/' + esc(c.id) + '">' + esc(c.short || c.name) + '</a>' +
          (c.short && c.name && c.short !== c.name ? '<span class="sub">' + esc(c.name) + '</span>' : '') + '</td>' +
          '<td class="nowrap">' + esc(c.rut ? frut(c.rut) : '—') + '</td>' +
          '<td class="num">' + esc(fmonto(c)) + '</td>' +
          '<td class="desc">' + esc(c.billing_notes || '') + '</td>' +
          '<td>' + (inact ? '<span class="chip muted">Inactivo</span>' : '<span class="chip ok">Activo</span>') + '</td></tr>';
      });
      html += '</tbody></table></div></div>';
      viewEl.innerHTML = html;
      bindRowLinks(viewEl);
      $('#addClientBtn').addEventListener('click', function () { openClientDialog(null); });
      $('#chkInact').addEventListener('change', function (e) { go('#/clientes' + (e.target.checked ? '?inactivos=1' : '')); });
    });
  }

  /* ======================================================================
   * 4. Cliente (detalle)
   * ==================================================================== */
  // días desde la emisión; en rojo si la factura sigue con saldo y pasaron más de 30 días
  function diasDesde(fecha) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fecha || ''));
    if (!m) return null;
    var hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    var f = new Date(+m[1], +m[2] - 1, +m[3]);
    return Math.max(0, Math.round((hoy - f) / 86400000));
  }
  function diasCell(d, isNC) {
    var n = diasDesde(d.fecha);
    if (n === null || isNC) return '<td class="num"></td>';
    var vencida = num(d.saldo) > 0 && n > 30;
    return '<td class="num nowrap' + (vencida ? ' dias-vencida' : '') + '"' + (vencida ? ' title="Más de 30 días sin pagar"' : '') + '>' + esc(entero(n)) + '</td>';
  }
  function docsTable(docs, opts) {
    opts = opts || {};
    var cols = opts.showClient ? 15 : 14;
    var html = '<div class="table-wrap"><table class="tbl-opt"><thead><tr>' +
      (opts.showClient ? '<th scope="col">Cliente</th>' : '') +
      '<th scope="col">Documento</th><th scope="col">Fecha de emisión</th><th scope="col" class="num" title="Días desde la fecha de emisión">Días</th><th scope="col" class="opt">Mes servicio</th><th scope="col" class="opt">Concepto</th>' +
      '<th scope="col" class="num">Total</th><th scope="col">Estado</th><th scope="col" class="num opt">Pagado</th><th scope="col" class="num">Saldo</th>' +
      '<th scope="col" class="opt">OC</th><th scope="col" class="opt">HES</th><th scope="col" title="Aceptación o reclamo del cliente en el SII">Estado SII</th><th scope="col" class="opt">Notas</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead><tbody>';
    if (!docs.length) html += emptyRow(cols, opts.emptyText || 'No hay documentos.');
    var tt = 0, tp = 0, ts = 0;
    docs.forEach(function (d) {
      var isNC = +d.tipo === 61;
      if (!isNC) { tt += num(d.total); tp += num(d.pagado); ts += num(d.saldo); }
      var refs = [];
      if (d.ref_folio) refs.push('Ref. ' + (TIPO_CORTO[+d.ref_tipo] || 'doc') + ' ' + d.ref_folio + (REF_CODIGOS[+d.ref_codigo] ? ' · ' + REF_CODIGOS[+d.ref_codigo] : ''));
      var ncs = jsonList(d.nc_ref).map(function (n) {
        if (n && typeof n === 'object') return (TIPO_CORTO[+n.tipo] || 'NC') + ' ' + (n.folio || '') + (isNum(n.total) ? ' (' + clp(n.total) + ')' : '');
        return 'NC ' + n;
      });
      var hes = jsonList(d.hes);
      html += '<tr class="' + (isNC ? 'row-nc' : '') + (String(opts.highlight) === String(d.id) ? ' row-highlight' : '') + '" id="doc-' + esc(d.id) + '">' +
        (opts.showClient ? '<td>' + (d.client_id ? '<a href="#/cliente/' + esc(d.client_id) + '">' + esc(d.client_short || d.client_name || clientName(d.client_id)) + '</a>' : '—') + '</td>' : '') +
        '<td class="nowrap"><strong>' + esc(docLabel(d)) + '</strong><span class="sub">' + esc(tipoNombre(d.tipo)) + '</span>' +
        refs.map(function (r) { return '<span class="sub">' + esc(r) + '</span>'; }).join('') +
        ncs.map(function (r) { return '<span class="sub">Anulada/ajustada por ' + esc(r) + '</span>'; }).join('') + '</td>' +
        '<td class="nowrap">' + esc(fdate(d.fecha)) + '</td>' +
        diasCell(d, isNC) +
        '<td class="nowrap opt">' + esc(fmes(d.servicio_mes || d.periodo)) + '</td>' +
        '<td class="opt">' + esc(d.concepto || '') + '</td>' +
        '<td class="num">' + esc(clp(isNC ? -Math.abs(num(d.total)) : d.total)) + '</td>' +
        '<td>' + chip(d.estado, d) + (d.cedida && +d.cedida === 1 && d.estado !== 'cedida' ? ' <span class="chip info">Cedida</span>' : '') + '</td>' +
        '<td class="num opt">' + (isNC ? '' : esc(clp(d.pagado))) + '</td>' +
        '<td class="num">' + (isNC ? '' : (num(d.saldo) > 0 ? '<strong>' + esc(clp(d.saldo)) + '</strong>' : esc(clp(d.saldo)))) + '</td>' +
        '<td class="opt">' + esc(d.oc || '') + '</td>' +
        '<td class="opt"><div class="tag-list">' + hes.map(function (h) { return '<span class="tag">' + esc(h) + '</span>'; }).join('') + '</div></td>' +
        '<td>' + siiEstadoChip(d) + '</td>' +
        '<td class="desc opt">' + esc(d.notes || '') + '</td>' +
        '<td class="actions"><button type="button" class="btn small secondary" data-edit-doc="' + esc(d.id) + '" aria-label="Editar ' + esc(docLabel(d)) + '">Editar</button></td></tr>' +
        // qué hacer: línea propia bajo la factura, solo si hay algo que hacer
        (d.accion && !isNC && (d.accion_nivel === 'urgente' || d.accion_nivel === 'pendiente')
          ? '<tr class="accion-row ' + esc(d.accion_nivel) + (String(opts.highlight) === String(d.id) ? ' row-highlight' : '') + '"><td colspan="' + cols + '"><span class="accion ' + esc(d.accion_nivel) + '">' +
            (d.accion_nivel === 'urgente' ? 'Urgente · ' : 'Qué hacer · ') + esc(d.accion) + '</span></td></tr>' : '');
    });
    html += '</tbody>';
    if (docs.length) {
      html += '<tfoot>';
      if (docs.length > 1) html += '<tr><td colspan="' + (opts.showClient ? 6 : 5) + '">Total (sin notas de crédito)</td><td class="num">' + esc(clp(tt)) +
        '</td><td></td><td class="num">' + esc(clp(tp)) + '</td><td class="num">' + esc(clp(ts)) + '</td><td colspan="5"></td></tr>';
      // la suma de lo que te deben, siempre visible al final de la lista
      html += '<tr class="total-te-deben"><td colspan="' + cols + '"><strong>Te deben: ' + esc(clp(ts)) + '</strong>' +
        ' <span class="muted">(saldo por cobrar de ' + esc(entero(docs.filter(function (x) { return +x.tipo !== 61 && num(x.saldo) > 0; }).length)) + ' factura(s) de esta lista)</span></td></tr></tfoot>';
    }
    return html + '</table></div>';
  }
  function bindDocsTable(root, docs, onChange) {
    $$('[data-edit-doc]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-edit-doc');
        var d = docs.filter(function (x) { return String(x.id) === id; })[0];
        if (d) openDocDialog(d, onChange);
      });
    });
  }

  function paymentFolios(p) {
    var src = p.allocations || p.asignaciones || p.facturas || p.documentos || p.documents || [];
    return jsonList(src).map(function (a) {
      if (a && typeof a === 'object') {
        var lbl = (TIPO_CORTO[+a.tipo] || 'F') + ' ' + (a.folio !== undefined ? a.folio : (a.document_folio !== undefined ? a.document_folio : '#' + (a.document_id || '?')));
        return { label: lbl, amount: a.amount !== undefined ? a.amount : a.monto, id: a.id, anticipo: !!+a.anticipo };
      }
      return { label: 'F ' + a };
    });
  }

  function viewClient(ctx) {
    var id = ctx.params[0];
    return Promise.all([api('GET', '/api/clients/' + encodeURIComponent(id)), getClients().catch(function () { return []; })]).then(function (res) {
      if (ctx.stale()) return;
      var d = res[0] || {};
      var c = d.client || d.cliente || d;
      var docs = list(d.documents !== undefined ? d.documents : (d.documentos !== undefined ? d.documentos : d.docs), 'documents');
      var pagos = list(d.pagos !== undefined ? d.pagos : (d.payments !== undefined ? d.payments : d.movimientos), 'pagos');
      var resumen = list(d.resumen_mensual, 'resumen_mensual');

      // Si no viene la lista de pagos, se arma desde las asignaciones de los documentos.
      if (!pagos.length && d.pagos === undefined && d.payments === undefined) {
        var byMov = {};
        docs.forEach(function (doc) {
          list(doc.allocations).forEach(function (a) {
            var k = a.movement_id || ('a' + a.id);
            if (!byMov[k]) byMov[k] = { fecha: a.fecha || a.movement_fecha, monto: a.movement_abono || a.abono || 0, descripcion: a.descripcion || '', allocations: [], _sum: 0 };
            byMov[k].allocations.push({ tipo: doc.tipo, folio: doc.folio, amount: a.amount });
            byMov[k]._sum += num(a.amount);
          });
        });
        pagos = Object.keys(byMov).map(function (k) { var p = byMov[k]; if (!p.monto) p.monto = p._sum; return p; })
          .sort(function (a, b) { return String(b.fecha || '').localeCompare(String(a.fecha || '')); });
      }

      var facturas = docs.filter(function (x) { return +x.tipo !== 61; });
      var deuda = 0, refact = 0, pagadoTot = 0, ncPend = 0;
      facturas.forEach(function (x) {
        if (x.estado === 'pendiente' || x.estado === 'parcial') deuda += num(x.saldo);
        if (x.estado === 'reclamada_sin_nc') { if (!+x.solo_anular) refact += num(x.total); ncPend += 1; }
        pagadoTot += num(x.pagado);
      });
      if (isNum(c.deuda)) deuda = num(c.deuda);

      var name = c.short || c.name || ('Cliente #' + id);
      document.title = name + ' · BizNet';
      var html = pageHead(name, c.short && c.name && c.short !== c.name ? esc(c.name) : '',
        '<button type="button" class="btn secondary" id="editClientBtn">Editar datos</button><button type="button" class="btn" id="newDocBtn">Agregar documento</button>',
        '<a class="back" href="#/dashboard">← Volver al resumen</a>');

      html += '<div class="stats">' +
        statCard({ label: 'Te debe', value: esc(clp(deuda)), desc: 'Lo que este cliente te debe hoy (facturas pendientes y con pago parcial).', kind: 'warn' }) +
        statCard({ label: 'Por re-facturar', value: esc(clp(refact)), desc: ncPend ? ncPend + ' factura(s) reclamada(s): falta emitir NC.' : 'Sin facturas reclamadas.', kind: refact ? 'bad' : 'ok' }) +
        statCard({ label: 'Pagado (histórico)', value: esc(clp(pagadoTot)), desc: 'Pagos asignados a sus facturas.', kind: 'ok' }) +
        statCard({ label: 'Monto mensual', value: esc(fmonto(c)), desc: 'Según contrato.', kind: 'info' }) +
        '</div>';
      if (c.que_hacer !== undefined) html += queHacerBox(list(c.que_hacer, 'que_hacer'), 'Qué hacer con ' + name, c.que_hacer_intro || '', 'Nada pendiente con este cliente.', c.id || id);

      // Datos del cliente
      var pats = jsonList(c.payer_patterns);
      html += '<section class="card" aria-labelledby="dtTitle"><div class="card-head"><h2 id="dtTitle">Datos del cliente</h2>' +
        (c.active === 0 || c.active === false ? '<span class="chip muted">Inactivo</span>' : '') + '</div><dl class="kv">' +
        '<dt>Razón social</dt><dd>' + esc(c.name || '—') + '</dd>' +
        '<dt>RUT</dt><dd>' + esc(c.rut ? frut(c.rut) : '—') + '</dd>' +
        '<dt>Contrato</dt><dd>' + esc(c.contract || '—') + '</dd>' +
        '<dt>Cómo facturar</dt><dd>' + esc(c.billing_notes || '—') + '</dd>' +
        '<dt>Cómo aparece en el banco</dt><dd>' + (pats.length ? '<div class="tag-list">' + pats.map(function (p) { return '<span class="tag">' + esc(p) + '</span>'; }).join('') + '</div>' : '<span class="muted">Sin definir: sus pagos no se reconocerán solos.</span>') + '</dd>' +
        '</dl></section>';

      // Servicios recurrentes: control mes a mes de lo que se factura todos los meses
      html += recurrentesSeccion(c, c.id || id);
      // Por facturar: lo que falta emitir a este cliente (se carga aparte para no demorar la ficha)
      html += pfClienteSeccion();

      // Resumen mensual
      // Meses de servicio del contrato mensual: ¿cada mes quedó facturado completo y pagado?
      // (si el cliente tiene servicios recurrentes, el control lo hacen ellos y esta tabla queda plegada)
      var ms = list(c.meses_servicio, 'meses_servicio'), msr = c.meses_servicio_resumen || {};
      var msPlegado = !!c.control_por_recurrentes;
      if (ms.length) {
        var MS_EST = {
          ok: ['OK', 'ok'], por_cobrar: ['Por cobrar', 'warn'], cedida: ['Cedida', 'info'],
          falta_refacturar: ['Falta re-facturar', 'bad'], falta_facturar: ['Sin factura', 'bad'],
          incompleto: ['Falta una factura', 'bad'], monto_menor: ['Monto menor', 'warn'], duplicada: ['Reclamada duplicada', 'info'], de_mas: ['Monto mayor', 'warn'], sin_dato: ['Sin UF', 'muted']
        };
        var esUf = msr.unidad === 'UF';
        var cant = function (v, signo) {
          if (v === null || v === undefined || v === '') return '—';
          var n = num(v);
          var t = esUf ? n.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' UF' : clp(Math.round(n));
          return (signo && n > 0 ? '+' : '') + t;
        };
        html += (msPlegado ? '<details class="card"><summary>Meses de servicio según el monto mensual del contrato</summary>' :
          '<section class="card" aria-labelledby="msTitle"><h2 id="msTitle">Meses de servicio</h2>') +
          (msr.texto ? '<p class="qh-intro">' + esc(msr.texto) + '</p>' : '') +
          '<p class="help">Cada fila es un mes del contrato. Cuenta solo las facturas vigentes de servicio mensual (no las anuladas ni las reclamadas)' +
          (esUf ? ', convertidas a UF con la UF del día de emisión' : '') + '. "Diferencia" compara con el contrato; en los meses por re-facturar cuenta lo reclamado como si se volviera a facturar igual.</p>' +
          '<div class="table-wrap"><table><thead><tr><th scope="col">Mes</th><th scope="col" class="num">Contrato</th><th scope="col" class="num">Facturado vigente</th>' +
          '<th scope="col" class="num">Por re-facturar</th><th scope="col" class="num">Diferencia</th><th scope="col">Estado</th><th scope="col">Detalle</th></tr></thead><tbody>';
        ms.forEach(function (r) {
          var e = MS_EST[r.estado] || [r.estado || '—', 'muted'];
          var dif = r.diferencia === null || r.diferencia === undefined ? null : num(r.diferencia);
          var difBad = dif !== null && Math.abs(dif) > (esUf ? 0.05 : 1);
          html += '<tr><td class="nowrap">' + esc(fmes(r.mes)) + '</td><td class="num">' + esc(cant(r.contrato)) + '</td><td class="num">' + esc(cant(r.facturado)) +
            '</td><td class="num">' + (num(r.por_refacturar) ? '<strong class="text-bad">' + esc(cant(r.por_refacturar)) + '</strong>' : '—') +
            '</td><td class="num">' + (difBad ? '<strong class="text-bad">' + esc(cant(dif, true)) + '</strong>' : (dif === null ? '—' : 'OK')) +
            '</td><td><span class="chip ' + e[1] + '">' + esc(e[0]) + '</span></td><td class="desc">' + esc(r.detalle || '') + '</td></tr>';
        });
        html += '</tbody></table></div>' + (msPlegado ? '</details>' : '</section>');
      }

      html += '<section class="card" aria-labelledby="rmTitle"><h2 id="rmTitle">Resumen por mes</h2>' +
        '<p class="help">Cada fila es un mes de servicio: cuánto se facturó, cuánto se descontó con notas de crédito, cuánto se pagó, cuánto falta cobrar y cuánto está reclamado (hay que anularlo con NC y volver a facturar).</p>' +
        '<div class="table-wrap"><table><thead><tr><th scope="col">Mes</th><th scope="col" class="num">Facturado</th><th scope="col" class="num">Notas de crédito</th>' +
        '<th scope="col" class="num">Pagado</th><th scope="col" class="num">Por cobrar</th><th scope="col" class="num">Reclamado (re-facturar)</th><th scope="col">Estado</th></tr></thead><tbody>';
      if (!resumen.length) html += emptyRow(7, 'Sin información mensual.');
      resumen.slice().sort(function (a, b) { return String(b.mes || '').localeCompare(String(a.mes || '')); }).forEach(function (r) {
        var st;
        var MES_EST = {
          pagado: ['Pagado', 'ok'], parcial: ['Pago parcial', 'warn'], pendiente: ['Pendiente de pago', 'warn'],
          reclamada: ['Reclamada: falta NC', 'bad'], cedida: ['Cedida', 'info'], anulada: ['Anulada', 'muted'],
          sin_factura: ['Sin factura', 'warn'], solo_nc: ['Solo nota de crédito', 'nc']
        };
        if (r.estado && MES_EST[r.estado]) st = '<span class="chip ' + MES_EST[r.estado][1] + '">' + esc(MES_EST[r.estado][0]) + '</span>';
        else if (r.estado && ESTADOS[r.estado]) st = chip(r.estado);
        else if (num(r.facturado) === 0 && num(r.nc) === 0) st = '<span class="chip muted">Sin facturar</span>';
        else if (num(r.saldo) <= 0) st = '<span class="chip ok">Al día</span>';
        else if (num(r.pagado) > 0) st = '<span class="chip warn">Pago parcial</span>';
        else st = '<span class="chip warn">Pendiente</span>';
        html += '<tr><td class="nowrap">' + esc(fmes(r.mes)) + '</td><td class="num">' + esc(clp(r.facturado)) + '</td><td class="num">' + esc(clp(r.nc)) +
          '</td><td class="num">' + esc(clp(r.pagado)) + '</td><td class="num">' + esc(clp(r.saldo)) + '</td><td class="num">' +
          (num(r.reclamado) > 0 ? '<strong class="text-bad">' + esc(clp(r.reclamado)) + '</strong>' : esc(clp(r.reclamado || 0))) + '</td><td>' + st + '</td></tr>';
      });
      html += '</tbody></table></div></section>';

      // Documentos
      html += '<section class="card" aria-labelledby="docTitle"><div class="card-head"><h2 id="docTitle">Documentos</h2>' +
        '<a class="btn small secondary" href="#/documentos?client_id=' + esc(id) + '">Ver con filtros</a></div>' +
        docsTable(docs.slice().sort(function (a, b) { return String(b.fecha || '').localeCompare(String(a.fecha || '')) || num(b.folio) - num(a.folio); }),
          { highlight: ctx.query.doc, emptyText: 'Este cliente no tiene documentos. Agrégalos a mano o importa el Registro de Ventas del SII en Ajustes.' }) + '</section>';

      // Pagos
      html += '<section class="card" aria-labelledby="pgTitle"><div class="card-head"><h2 id="pgTitle">Pagos recibidos</h2>' +
        '<a class="btn small secondary" href="#/banco">Ir al banco</a></div>' +
        '<div class="table-wrap"><table><thead><tr><th scope="col">Fecha</th><th scope="col" class="num">Monto</th><th scope="col">Descripción en el banco</th>' +
        '<th scope="col">Facturas que paga</th></tr></thead><tbody>';
      if (!pagos.length) html += emptyRow(4, 'Aún no hay pagos asignados a este cliente.');
      pagos.forEach(function (p) {
        var f = paymentFolios(p);
        var monto = p.monto !== undefined ? p.monto : (p.abono !== undefined ? p.abono : p.amount);
        html += '<tr><td class="nowrap">' + esc(fdate(p.fecha)) + '</td><td class="num">' + esc(clp(monto)) + '</td><td class="desc">' + esc(p.descripcion || p.glosa || '') + '</td>' +
          '<td>' + (f.length ? f.map(function (x) { return '<span class="alloc">' + esc(x.label) + (isNum(x.amount) ? ' · ' + esc(clp(x.amount)) : '') + (x.anticipo ? ' · <span title="Pago recibido antes de emitir la factura">Anticipo</span>' : '') + '</span>'; }).join('') : '<span class="muted">Sin asignar</span>') + '</td></tr>';
      });
      html += '</tbody></table></div></section>';

      viewEl.innerHTML = html;
      $('#editClientBtn').addEventListener('click', function () { openClientDialog(c, function () { rerenderKeepScroll(); }); });
      $('#newDocBtn').addEventListener('click', function () { openDocDialog(null, rerenderKeepScroll, c.id || id); });
      bindDocsTable(viewEl, docs, rerenderKeepScroll);
      bindRecurrentes(viewEl, list(c.recurrentes), c.id || id, rerenderKeepScroll);
      loadPfCliente(c.id || id, ctx);
      if (ctx.query.doc) {
        var row = document.getElementById('doc-' + ctx.query.doc);
        if (row) setTimeout(function () { row.scrollIntoView({ block: 'center' }); }, 50);
      }
    });
  }

  /* ======================================================================
   * Servicios recurrentes (ficha del cliente y vista general)
   * ==================================================================== */
  var REC_EST = {
    pagado: ['Pagado', '✓'],
    facturado: ['Facturado, por cobrar', '$'],
    falta: ['Falta facturar', '!'],
    por_facturar: ['Por facturar', '·'],
    duplicado: ['Facturas de más', '×2']
  };
  var REC_UNIDADES = [['UF', 'UF'], ['CLP', 'Pesos (CLP)'], ['USD', 'Dólares (USD)']];
  function decimalCL(n, dec) {
    return num(n).toLocaleString('es-CL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function recMonto(monto, unidad) {
    if (!isNum(monto)) return '—';
    if (unidad === 'CLP') return clp(monto);
    var n = Number(monto);
    return decimalCL(n, n === Math.round(n) ? 0 : 2) + ' ' + (unidad || 'UF');
  }
  function recVigencia(r) {
    var p = r.periodicidad === 'anual' ? 'Anual desde ' : 'Desde ';
    return p + fmes(r.desde) + (r.hasta ? ' hasta ' + fmes(r.hasta) : r.fin ? ' hasta ' + fmes(r.fin) + ' (último hito)' : ' (vigente, sin término)');
  }
  function recHitos(r) {
    if (!r.total_hitos) return '';
    var h = r.hito_actual ? Math.min(num(r.hito_actual), num(r.total_hitos)) : null;
    return h ? 'Hito ' + h + ' de ' + r.total_hitos : r.total_hitos + ' hitos';
  }
  function recCuando(r) {
    var t = r.cuando_facturar === 'mismo_mes' ? 'Se factura el mismo mes' : 'Se factura el mes siguiente';
    return t + (r.dia_limite ? ' (hasta el día ' + r.dia_limite + ')' : '') +
      (num(r.facturas_por_mes) > 1 ? ' · ' + r.facturas_por_mes + ' facturas por mes' : '');
  }
  function recDocTxt(d) {
    return docLabel(d) + ' (' + clp(d.neto) + ' neto' + (num(d.saldo) > 0 && (d.estado === 'pendiente' || d.estado === 'parcial') ? ', saldo ' + clp(d.saldo) : '') +
      (d.manual ? ', asignada a mano' : '') + (d.complemento ? ', complemento por diferencia' : '') +
      (d.mes_segun === 'emision' ? ', mes deducido de la fecha de emisión' : d.mes_segun === 'hito' ? ', mes según el hito de la glosa' : d.mes_segun === 'glosa' ? ', mes según la glosa' : '') + ')';
  }
  // Chip de un mes: color + símbolo + texto oculto (el color no es lo único que informa). Detalle en el tooltip.
  function recChip(f, etiqueta) {
    var e = REC_EST[f.estado] || [f.estado, '?'];
    var tip = fmesLargo(f.mes) + ': ' + e[0] + (f.hito ? ' · hito ' + f.hito : '') +
      (f.facturas && f.facturas.length ? '\nFacturas: ' + f.facturas.map(recDocTxt).join('; ') : '') +
      (f.reclamadas && f.reclamadas.length ? '\nReclamadas (no cuentan): ' + f.reclamadas.map(function (d) { return docLabel(d); }).join(', ') : '') +
      (f.detalle ? '\n' + f.detalle : '');
    return '<li class="rec-mes ' + esc(f.estado) + '" title="' + esc(tip) + '" tabindex="0" aria-label="' + esc(tip.replace(/\n/g, '. ')) + '">' +
      '<span aria-hidden="true">' + esc(etiqueta || fmes(f.mes)) + ' <b>' + esc(e[1]) + '</b></span></li>';
  }
  function fmesCorto(v) {
    var m = String(v || '').match(/^(\d{4})-(\d{2})/);
    return m ? MESES[+m[2] - 1] + ' ' + m[1].slice(2) : String(v || '');
  }
  function recGrid(r, meses, compacto) {
    var por = {};
    list(r.meses).forEach(function (f) { por[f.mes] = f; });
    var ms = meses || list(r.meses).map(function (f) { return f.mes; });
    if (!ms.length) return '<p class="muted small">Sin meses que controlar todavía (empieza en ' + esc(fmes(r.inicio_control || r.desde)) + ').</p>';
    var etq = compacto ? fmesCorto : fmes;
    return '<ol class="rec-grid" aria-label="Meses de ' + esc(r.nombre) + '">' + ms.map(function (m) {
      if (por[m]) return recChip(por[m], etq(m));
      return '<li class="rec-mes vacio" aria-label="' + esc(fmesLargo(m)) + ': fuera de vigencia"><span aria-hidden="true">' + esc(etq(m)) + '</span></li>';
    }).join('') + '</ol>';
  }
  function recLeyenda() {
    return '<p class="rec-leyenda small" aria-hidden="true">' + Object.keys(REC_EST).map(function (k) {
      return '<span class="rec-mes ' + k + '">' + esc(REC_EST[k][1]) + '</span> ' + esc(REC_EST[k][0]);
    }).join(' &nbsp; ') + '</p>';
  }
  function recResumenTxt(r) {
    var s = r.resumen || {};
    var p = [];
    p.push(num(s.al_dia) + ' de ' + num(s.meses) + (num(s.meses) === 1 ? ' mes al día' : ' meses al día'));
    if (list(s.faltan).length) p.push('falta facturar ' + list(s.faltan).map(fmes).join(', '));
    if (list(s.duplicados).length) p.push('facturas de más en ' + list(s.duplicados).map(fmes).join(', '));
    if (num(s.por_cobrar) > 0) p.push('por cobrar ' + clp(s.por_cobrar));
    return p.join(' · ');
  }
  // Selector para asignar una factura a un recurrente del mismo cliente ("" = automático, 0 = no es recurrente).
  function recSelector(doc, recs, actual) {
    var opts = '<option value="">' + (actual === undefined ? 'Elige el servicio…' : 'Automático') + '</option>' +
      recs.filter(function (r) { return String(r.client_id) === String(doc.client_id) && (r.activo || String(r.id) === String(actual)); }).map(function (r) {
        return '<option value="' + esc(r.id) + '"' + (String(r.id) === String(actual) ? ' selected' : '') + '>' + esc(r.nombre + ' (' + recMonto(r.monto, r.unidad) + ')') + '</option>';
      }).join('') + '<option value="0"' + (String(actual) === '0' ? ' selected' : '') + '>No es de un servicio recurrente</option>';
    return '<label class="sr-only" for="recsel-' + esc(doc.id) + '">Servicio de la factura ' + esc(doc.folio) + '</label>' +
      '<select id="recsel-' + esc(doc.id) + '" data-rec-doc="' + esc(doc.id) + '">' + opts + '</select>';
  }
  function recSinAsignarHtml(sin, recs, conCliente) {
    if (!sin.length) return '';
    var html = '<section class="card rec-sin" aria-labelledby="recSinTitle"><h2 id="recSinTitle">Facturas sin asignar (' + esc(sin.length) + ')</h2>' +
      '<p class="help">El sistema no pudo decidir a qué servicio corresponden. Elige el servicio (o márcalas como «no es de un servicio recurrente»): la asignación a mano manda sobre la automática.</p>' +
      '<div class="table-wrap"><table><thead><tr>' + (conCliente ? '<th scope="col">Cliente</th>' : '') +
      '<th scope="col">Factura</th><th scope="col">Mes de servicio</th><th scope="col" class="num">Neto</th><th scope="col">Glosa</th><th scope="col">Por qué</th><th scope="col">Servicio</th></tr></thead><tbody>';
    sin.forEach(function (d) {
      html += '<tr>' + (conCliente ? '<td><a href="#/cliente/' + esc(d.client_id) + '">' + esc(d.client_short || d.client_name || clientName(d.client_id)) + '</a></td>' : '') +
        '<td class="nowrap">' + esc(docLabel(d)) + '<span class="sub">' + esc(fdate(d.fecha)) + '</span></td>' +
        '<td class="nowrap">' + esc(fmes(d.servicio_mes)) + (d.servicio_hasta && d.servicio_hasta !== d.servicio_mes ? ' a ' + esc(fmes(d.servicio_hasta)) : '') + '</td>' +
        '<td class="num">' + esc(clp(d.neto)) + '</td><td class="desc">' + esc(d.glosa || '') + '</td>' +
        '<td class="desc">' + esc(d.motivo || '') + '</td><td>' + recSelector(d, recs) + '</td></tr>';
    });
    return html + '</tbody></table></div></section>';
  }
  function bindRecSelectores(root, onDone) {
    $$('select[data-rec-doc]', root).forEach(function (sel) {
      sel.addEventListener('change', function () {
        var v = sel.value;
        sel.disabled = true;
        api('PUT', '/api/documents/' + encodeURIComponent(sel.getAttribute('data-rec-doc')) + '/recurrente', { recurrente_id: v === '' ? null : Number(v) })
          .then(function () {
            toast(v === '' ? 'La factura vuelve a la asignación automática.' : (v === '0' ? 'Marcada como «no es de un servicio recurrente».' : 'Factura asignada al servicio.'), 'ok');
            onDone();
          })
          .catch(function (e) { sel.disabled = false; toastErr(e); });
      });
    });
  }

  // Sección "Servicios recurrentes" de la ficha del cliente.
  function recurrentesSeccion(c, clientId) {
    var recs = list(c.recurrentes), sin = list(c.recurrentes_sin_asignar);
    var html = '<section class="card" aria-labelledby="recTitle"><div class="card-head"><h2 id="recTitle">Servicios recurrentes</h2>' +
      '<span class="btn-row"><a class="small" href="#/recurrentes">Ver todos los clientes</a>' +
      '<button type="button" class="btn small" id="recAddBtn">Agregar servicio</button></span></div>';
    if (!recs.length) {
      html += '<p class="muted">Este cliente no tiene servicios recurrentes registrados. Agrega los que se facturan todos los meses (soporte, arriendo, licencias…) para llevar el control de qué meses faltan por facturar o cobrar.</p></section>';
      return html;
    }
    html += '<p class="help">Cada cuadro es un mes: qué facturas lo cubren y si está pagado, facturado por cobrar, falta facturar o aún no toca. Pasa el mouse (o el foco) por un mes para ver los folios. Las facturas anuladas con NC no cuentan.</p>' + recLeyenda();
    recs.forEach(function (r) {
      var inact = !r.activo;
      var docs = {};
      list(r.meses).forEach(function (f) { list(f.facturas).concat(list(f.reclamadas)).forEach(function (d) { docs[d.id] = d; }); });
      var docsL = Object.keys(docs).map(function (k) { return docs[k]; }).sort(function (a, b) { return String(b.servicio_mes || '').localeCompare(String(a.servicio_mes || '')) || num(b.folio) - num(a.folio); });
      html += '<article class="rec-item' + (inact ? ' inactivo' : '') + '" aria-labelledby="rec-' + esc(r.id) + '">' +
        '<div class="rec-head"><h3 id="rec-' + esc(r.id) + '">' + esc(r.nombre) + '</h3>' +
        '<span class="rec-monto">' + esc(recMonto(r.monto, r.unidad)) + (r.periodicidad === 'anual' ? ' al año' : ' al mes') + '</span>' +
        (inact ? '<span class="chip muted">Inactivo</span>' : (r.vigente ? '' : '<span class="chip muted">Terminado</span>')) +
        '<span class="btn-row rec-acc"><button type="button" class="btn small secondary" data-rec-edit="' + esc(r.id) + '" aria-label="Editar ' + esc(r.nombre) + '">Editar</button>' +
        (inact ? '<button type="button" class="btn small secondary" data-rec-activo="' + esc(r.id) + '" data-valor="1" aria-label="Reactivar ' + esc(r.nombre) + '">Reactivar</button>'
          : '<button type="button" class="btn small secondary" data-rec-activo="' + esc(r.id) + '" data-valor="0" aria-label="Desactivar ' + esc(r.nombre) + '">Desactivar</button>') +
        '<button type="button" class="btn link small" data-rec-del="' + esc(r.id) + '" aria-label="Eliminar ' + esc(r.nombre) + '">Eliminar</button></span></div>' +
        '<p class="rec-meta small">' + esc(recVigencia(r)) + ' · ' + esc(recCuando(r)) +
        (r.oc ? ' · OC ' + esc(r.oc) : '') + (recHitos(r) ? ' · <strong>' + esc(recHitos(r)) + '</strong>' : '') +
        (r.patron ? ' · Patrón en la glosa: <span class="tag">' + esc(r.patron) + '</span>' : '') + '</p>' +
        (r.notas ? '<p class="rec-notas small">' + esc(r.notas) + '</p>' : '') +
        '<p class="rec-res small">' + esc(recResumenTxt(r)) + '</p>' + recGrid(r);
      if (docsL.length) {
        html += '<details class="rec-docs"><summary>Facturas asignadas (' + esc(docsL.length) + ')</summary><div class="table-wrap"><table><thead><tr>' +
          '<th scope="col">Factura</th><th scope="col">Mes de servicio</th><th scope="col" class="num">Neto</th><th scope="col" class="num">Saldo</th><th scope="col">Estado</th><th scope="col">Asignación</th></tr></thead><tbody>' +
          docsL.map(function (d) {
            return '<tr><td class="nowrap">' + esc(docLabel(d)) + '<span class="sub">' + esc(fdate(d.fecha)) + '</span></td><td class="nowrap">' + esc(fmes(d.servicio_mes)) +
              (d.servicio_hasta && d.servicio_hasta !== d.servicio_mes ? ' a ' + esc(fmes(d.servicio_hasta)) : '') + '</td><td class="num">' + esc(clp(d.neto)) +
              '</td><td class="num">' + esc(clp(d.saldo)) + '</td><td>' + chip(d.estado, d) + '</td><td>' +
              recSelector(Object.assign({ client_id: r.client_id }, d), recs, d.manual ? r.id : '') + '</td></tr>';
          }).join('') + '</tbody></table></div></details>';
      }
      html += '</article>';
    });
    html += '</section>';
    html += recSinAsignarHtml(sin, recs, false);
    return html;
  }
  function bindRecurrentes(root, recs, clientId, onDone) {
    var byId = {};
    recs.forEach(function (r) { byId[r.id] = r; });
    var add = $('#recAddBtn', root);
    if (add) add.addEventListener('click', function () { openRecDialog(null, clientId, onDone); });
    $$('[data-rec-edit]', root).forEach(function (b) {
      b.addEventListener('click', function () { openRecDialog(byId[b.getAttribute('data-rec-edit')], clientId, onDone); });
    });
    $$('[data-rec-activo]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var r = byId[b.getAttribute('data-rec-activo')], val = b.getAttribute('data-valor') === '1' ? 1 : 0;
        if (!val && !confirm('¿Desactivar «' + r.nombre + '»? Deja de controlarse y sus avisos salen de «Qué hacer». Puedes reactivarlo después.')) return;
        busy(b, true);
        api('PATCH', '/api/recurrentes/' + encodeURIComponent(r.id), { activo: val })
          .then(function () { toast(val ? 'Servicio reactivado.' : 'Servicio desactivado.', 'ok'); onDone(); })
          .catch(function (e) { busy(b, false); toastErr(e); });
      });
    });
    $$('[data-rec-del]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var r = byId[b.getAttribute('data-rec-del')];
        if (!confirm('¿Eliminar «' + r.nombre + '»? Si tiene facturas asignadas a mano, solo se desactiva.')) return;
        busy(b, true);
        api('DELETE', '/api/recurrentes/' + encodeURIComponent(r.id))
          .then(function (res) {
            toast(res && res.deleted ? 'Servicio eliminado.' : 'Tenía facturas asignadas a mano: quedó desactivado.', 'ok');
            onDone();
          })
          .catch(function (e) { busy(b, false); toastErr(e); });
      });
    });
    bindRecSelectores(root, onDone);
  }

  // Formulario agregar / editar servicio recurrente.
  function openRecDialog(r, clientId, onSaved) {
    getClients().catch(function () { return []; }).then(function () {
      var isNew = !r;
      var d = r || { unidad: 'UF', periodicidad: 'mensual', cuando_facturar: 'mes_siguiente', facturas_por_mes: 1, hito_inicial: 1, concepto: 'servicio mensual', desde: monthISO(0), client_id: clientId };
      var montoTxt = isNum(d.monto) ? String(d.monto).replace('.', ',') : '';
      var dlg = openDialog(isNew ? 'Agregar servicio recurrente' : 'Editar servicio recurrente',
        '<form id="recForm" novalidate><div class="form-grid">' +
        (clientId ? '' : fld({ label: 'Cliente', name: 'client_id', type: 'select', required: true, optionsHtml: clientOptions(d.client_id || '', 'Elige un cliente…') })) +
        fld({ label: 'Nombre del servicio', name: 'nombre', value: d.nombre, required: true, full: true, placeholder: 'Ej: Biznet Point, Soporte ambiente Linux' }) +
        fld({ label: 'Monto', name: 'monto', value: montoTxt, required: true, attrs: 'inputmode="decimal"', help: 'Neto, sin IVA. Ej: 373,11 UF o 7.071.225 pesos.' }) +
        fld({ label: 'Unidad', name: 'unidad', type: 'select', value: d.unidad, options: REC_UNIDADES }) +
        fld({ label: 'Periodicidad', name: 'periodicidad', type: 'select', value: d.periodicidad, options: [['mensual', 'Mensual'], ['anual', 'Anual (ej. licencia)']] }) +
        fld({ label: 'Facturas por mes', name: 'facturas_por_mes', type: 'number', value: d.facturas_por_mes || 1, attrs: 'min="1" max="12" step="1"', help: 'ENGIE emite 2.' }) +
        fld({ label: 'Desde (primer mes de servicio)', name: 'desde', type: 'month', value: d.desde, required: true }) +
        fld({ label: 'Hasta (opcional)', name: 'hasta', type: 'month', value: d.hasta || '', help: 'Vacío = vigente, sin término.' }) +
        fld({ label: 'Controlar desde (opcional)', name: 'control_desde', type: 'month', value: d.control_desde || '', help: 'Si el sistema no tiene facturas de los primeros meses, el control parte aquí y no los marca como faltantes.' }) +
        fld({ label: 'Cuándo se factura', name: 'cuando_facturar', type: 'select', value: d.cuando_facturar, options: [['mes_siguiente', 'El mes siguiente al servicio'], ['mismo_mes', 'El mismo mes del servicio']] }) +
        fld({ label: 'Día límite para facturar (opcional)', name: 'dia_limite', type: 'number', value: d.dia_limite || '', attrs: 'min="1" max="31" step="1"', help: 'Vacío = hasta fin de mes. Pasado el plazo, el mes sale como «Falta facturar».' }) +
        fld({ label: 'Orden de compra (OC)', name: 'oc', value: d.oc }) +
        fld({ label: 'Total de hitos (opcional)', name: 'total_hitos', type: 'number', value: d.total_hitos || '', attrs: 'min="1" step="1"', help: 'Ej: una OC por 12 hitos.' }) +
        fld({ label: 'Hito del primer mes', name: 'hito_inicial', type: 'number', value: d.hito_inicial || 1, attrs: 'min="1" step="1"' }) +
        fld({ label: 'Concepto de sus facturas', name: 'concepto', type: 'select', value: d.concepto || 'servicio mensual', options: CONCEPTOS.map(function (x) { return [x, x.charAt(0).toUpperCase() + x.slice(1)]; }) }) +
        fld({ label: 'Patrón en la glosa (opcional)', name: 'patron', value: d.patron, full: true, placeholder: 'Ej: TRACKER|TECNICO', help: 'Palabras separadas por | que identifican sus facturas cuando el cliente tiene varios servicios. Si no alcanza, se usa el monto en UF de la glosa, ej. "(35 UF)".' }) +
        fld({ label: 'Notas', name: 'notas', type: 'textarea', value: d.notas, full: true }) +
        (isNew ? '' : fld({ label: 'Activo (se controla y avisa en «Qué hacer»)', name: 'activo', type: 'checkbox', value: d.activo })) +
        '</div><div id="recMsg"></div><div class="form-actions"><button type="button" class="btn secondary" data-close>Cancelar</button>' +
        '<button type="submit" class="btn">' + (isNew ? 'Agregar' : 'Guardar') + '</button></div></form>', { wide: true });
      var form = $('#recForm', dlg), msg = $('#recMsg', dlg);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var f = readForm(form);
        if (!f.nombre) { showMsg(msg, 'Escribe el nombre del servicio.'); return; }
        var monto = parseMonto(f.monto);
        if (monto === null || isNaN(monto) || monto <= 0) { showMsg(msg, 'El monto debe ser un número mayor que cero (ej. 373,11 o 7.071.225).'); return; }
        if (!f.desde) { showMsg(msg, 'Indica desde qué mes se presta el servicio.'); return; }
        if (f.hasta && f.hasta < f.desde) { showMsg(msg, '«Hasta» no puede ser anterior a «desde».'); return; }
        var body = {
          nombre: f.nombre, monto: monto, unidad: f.unidad, periodicidad: f.periodicidad, facturas_por_mes: f.facturas_por_mes || 1,
          desde: f.desde, hasta: f.hasta || null, control_desde: f.control_desde || null, cuando_facturar: f.cuando_facturar,
          dia_limite: f.dia_limite || null, oc: f.oc || null, total_hitos: f.total_hitos || null, hito_inicial: f.hito_inicial || 1,
          concepto: f.concepto, patron: f.patron || null, notas: f.notas || null
        };
        if (isNew) body.client_id = clientId || f.client_id || null;
        else body.activo = f.activo;
        if (isNew && !body.client_id) { showMsg(msg, 'Elige el cliente.'); return; }
        var btn = $('button[type=submit]', form);
        busy(btn, true, 'Guardando…');
        api(isNew ? 'POST' : 'PATCH', isNew ? '/api/recurrentes' : '/api/recurrentes/' + encodeURIComponent(r.id), body).then(function () {
          dlg.close();
          toast(isNew ? 'Servicio recurrente agregado.' : 'Servicio recurrente guardado.', 'ok');
          if (onSaved) onSaved(); else rerenderKeepScroll();
        }).catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
      });
    });
  }

  // Vista general: todos los clientes con sus recurrentes, últimos 12 meses y lo que falta arriba.
  function viewRecurrentes(ctx) {
    var verInactivos = ctx.query.inactivos === '1';
    return Promise.all([api('GET', '/api/recurrentes'), getClients().catch(function () { return []; })]).then(function (res) {
      if (ctx.stale()) return;
      var d = res[0] || {}, s = d.resumen || {};
      var recs = list(d.recurrentes), meses = list(d.meses), falt = list(d.faltantes), sin = list(d.sin_asignar);
      var tot = d.totales_mes || {};
      var visibles = recs.filter(function (r) { return verInactivos || r.activo; });
      var html = pageHead('Servicios recurrentes', 'Lo que se factura todos los meses a cada cliente: qué meses están pagados, por cobrar o faltan por facturar.',
        '<button type="button" class="btn" id="recAddBtn">Agregar servicio</button>');
      var totTxt = Object.keys(tot).map(function (u) { return recMonto(tot[u], u); });
      html += '<div class="stats">' +
        statCard({ label: 'Esperado al mes', value: esc(totTxt.join(' + ') || '—'), desc: 'Suma de los servicios mensuales vigentes este mes (neto).' + (list(d.anuales).length ? ' Aparte, ' + list(d.anuales).length + ' anual(es): ' + list(d.anuales).map(function (a) { return a.nombre + ' ' + recMonto(a.monto, a.unidad); }).join(', ') + '.' : ''), kind: 'info' }) +
        statCard({ label: 'Meses al día', value: esc(entero(s.meses_al_dia)), desc: 'Meses facturados (pagados o por cobrar) de los ' + esc(entero(s.recurrentes)) + ' servicios activos.', kind: 'ok' }) +
        statCard({ label: 'Falta facturar', value: esc(entero(s.faltan)), desc: 'Meses cuyo plazo para facturar ya pasó y no tienen factura vigente.', kind: num(s.faltan) ? 'bad' : 'ok' }) +
        statCard({ label: 'Por cobrar', value: esc(clp(s.por_cobrar)), desc: 'Saldo de las facturas de estos servicios.', kind: num(s.por_cobrar) ? 'warn' : 'ok' }) +
        (num(s.duplicados) || num(s.sin_asignar) ? statCard({ label: 'A revisar', value: esc(entero(num(s.duplicados) + num(s.sin_asignar))), desc: num(s.duplicados) + ' mes(es) con facturas de más y ' + num(s.sin_asignar) + ' factura(s) sin asignar.', kind: 'warn' }) : '') +
        '</div>';
      if (falt.length) {
        // agrupado por servicio: "ACT · Biznet Point (440 UF): Sep 2025, Oct 2025…"
        var grupos = [], porRec = {};
        falt.forEach(function (f) {
          if (!porRec[f.recurrente_id]) { porRec[f.recurrente_id] = { f: f, meses: [] }; grupos.push(porRec[f.recurrente_id]); }
          porRec[f.recurrente_id].meses.push(f);
        });
        html += '<section class="card" aria-labelledby="recFaltTitle"><h2 id="recFaltTitle">Falta facturar (' + esc(falt.length) + (falt.length === 1 ? ' mes' : ' meses') + ')</h2>' +
          '<p class="help">Meses cuyo plazo para facturar ya pasó y no tienen factura vigente, por servicio (del más antiguo al más reciente).</p><ul class="rec-falt">' +
          grupos.map(function (g) {
            var f = g.f;
            return '<li><strong>' + esc(f.client_short || f.client_name || clientName(f.client_id)) + '</strong> · ' + esc(f.nombre) +
              ' <span class="muted">(' + esc(recMonto(f.monto, f.unidad)) + ')</span>: ' +
              esc(g.meses.map(function (x) { return fmes(x.mes) + (x.hito ? ' (hito ' + x.hito + ')' : ''); }).join(', ')) +
              ' <a href="#/cliente/' + esc(f.client_id) + '">Ver cliente</a></li>';
          }).join('') + '</ul></section>';
      }
      html += recSinAsignarHtml(sin, recs, true);
      html += '<section class="card" aria-labelledby="recAllTitle"><div class="card-head"><h2 id="recAllTitle">Últimos 12 meses</h2>' +
        '<div class="fld check"><input type="checkbox" id="chkRecInact"' + (verInactivos ? ' checked' : '') + '><label for="chkRecInact">Mostrar inactivos</label></div></div>' +
        recLeyenda() +
        '<div class="table-wrap"><table class="rec-tabla"><thead><tr><th scope="col">Cliente</th><th scope="col">Servicio</th><th scope="col" class="num">Monto</th>' +
        '<th scope="col">Meses (' + esc(fmes(meses[0])) + ' a ' + esc(fmes(meses[meses.length - 1])) + ')</th><th scope="col">Resumen</th></tr></thead><tbody>';
      if (!visibles.length) html += emptyRow(5, 'No hay servicios recurrentes. Agrégalos desde aquí o desde la ficha de cada cliente.');
      var prev = null;
      visibles.forEach(function (r) {
        var nuevoCli = r.client_id !== prev;
        prev = r.client_id;
        html += '<tr class="' + (nuevoCli ? 'rec-cli-ini' : '') + (r.activo ? '' : ' row-ignored') + '"><td>' + (nuevoCli ? '<a href="#/cliente/' + esc(r.client_id) + '">' + esc(r.client_short || r.client_name || clientName(r.client_id)) + '</a>' : '<span class="sr-only">' + esc(r.client_short || r.client_name || '') + '</span>') + '</td>' +
          '<td>' + esc(r.nombre) + '<span class="sub">' + esc(recVigencia(r)) + (r.oc ? ' · OC ' + esc(r.oc) : '') + (recHitos(r) ? ' · ' + esc(recHitos(r)) : '') + (r.activo ? '' : ' · inactivo') + '</span></td>' +
          '<td class="num nowrap">' + esc(recMonto(r.monto, r.unidad)) + (r.periodicidad === 'anual' ? '<span class="sub">al año</span>' : '') + '</td>' +
          '<td class="rec-celda">' + recGrid(r, meses, true) + '</td><td class="desc small">' + esc(recResumenTxt(r)) + '</td></tr>';
      });
      html += '</tbody></table></div></section>';
      viewEl.innerHTML = html;
      $('#recAddBtn').addEventListener('click', function () { openRecDialog(null, null, rerenderKeepScroll); });
      $('#chkRecInact').addEventListener('change', function (e) { go('#/recurrentes' + (e.target.checked ? '?inactivos=1' : '')); });
      bindRecSelectores(viewEl, rerenderKeepScroll);
    });
  }

  /* ======================================================================
   * Por facturar: facturas que hay que emitir en un mes o año (recurrentes + anotadas a mano)
   * ==================================================================== */
  var PF_EST = {
    atrasada: ['Atrasada', 'bad'],
    por_emitir: ['Por emitir', 'warn'],
    esperando: ['Esperando', 'info'],
    duplicado: ['Facturas de más', 'bad'],
    emitida: ['Emitida', 'ok'],
    descartada: ['Descartada', 'muted']
  };
  function pfChip(it) {
    var e = PF_EST[it.estado] || [it.estado || '—', 'muted'];
    return '<span class="chip ' + e[1] + '">' + esc(e[0]) + '</span>';
  }
  function pfPeriodo(it) {
    if (it.origen !== 'recurrente') return '<span class="muted">Proyecto o trabajo puntual</span>';
    var t = (it.periodicidad === 'anual' ? 'Renovación ' : 'Servicio ') + fmesLargo(it.servicio_mes);
    var sub = [];
    if (it.hito) sub.push('Hito ' + it.hito + (it.total_hitos ? ' de ' + it.total_hitos : ''));
    if (num(it.facturas_por_mes) > 1) sub.push(it.facturas_por_mes + ' facturas al mes');
    return esc(t) + (sub.length ? '<span class="sub">' + esc(sub.join(' · ')) + '</span>' : '');
  }
  function pfVence(it) {
    var f = it.vence || it.vence_efectivo;
    var html = esc(fdate(f));
    if (!it.vence && it.vence_efectivo) html += '<span class="sub">Fin de mes</span>';
    if (num(it.dias_atraso) > 0) html += '<span class="sub text-bad">' + esc(it.dias_atraso === 1 ? 'Hace 1 día' : 'Hace ' + it.dias_atraso + ' días') + '</span>';
    return html;
  }
  // aceptación en el SII de una factura emitida (aceptada / reclamada / sin reclamo en 8 días / aún en plazo)
  var PF_SII = { aceptada: ['Aceptada SII', 'ok'], sin_reclamo: ['Sin reclamo', 'ok'], en_plazo: ['Sin respuesta SII', 'muted'], reclamada: ['Reclamada SII', 'bad'], no_en_sii: ['No está en el SII', 'bad'], anulada: ['Anulada', 'muted'] };
  function pfSii(d) {
    var e = PF_SII[d.sii];
    return e ? '<span class="chip ' + e[1] + '" title="' + esc(d.sii_txt || '') + '">' + esc(e[0]) + '</span>' : '';
  }
  function pfFolios(it) {
    var out = list(it.folios).map(function (d) {
      return '<span class="alloc" title="' + esc(tipoNombre(d.tipo) + ' emitida el ' + fdate(d.fecha)) + '">' + esc(docLabel(d)) + ' · ' + esc(fdate(d.fecha)) + '</span>' + pfSii(d);
    }).join('');
    if (it.cobro === 'pagado') out += '<span class="chip ok">Pagada</span>';
    else if (it.cobro === 'por_cobrar') out += '<span class="chip warn">Por cobrar</span>';
    if (it.estado === 'emitida' && it.emitida_por === 'sistema') out += '<span class="sub">Se marcó sola al llegar la factura.</span>';
    if (it.espera && it.estado === 'esperando') out += '<span class="sub"><strong>Esperando:</strong> ' + esc(it.espera) + (it.vencida ? ' <span class="text-bad">(plazo vencido)</span>' : '') + '</span>';
    if (list(it.sugerencias).length) out += '<span class="sub">Posible factura: ' + esc(list(it.sugerencias).map(docLabel).join(', ')) + ' (márcala con «Marcar emitida»).</span>';
    if (it.estado === 'duplicado' && it.detalle) out += '<span class="sub">' + esc(it.detalle) + '</span>';
    return out || '<span class="muted">—</span>';
  }
  function pfAcciones(it, enCliente) {
    if (it.origen !== 'plan') {
      return enCliente ? '' : '<a class="btn small secondary" href="#/cliente/' + esc(it.client_id) + '">Ver cliente</a>';
    }
    var id = esc(it.id), nom = esc(it.concepto || '');
    var b = '<button type="button" class="btn small secondary" data-pf-edit="' + id + '" aria-label="Editar ' + nom + '">Editar</button>';
    if (it.estado === 'emitida' || it.estado === 'descartada') {
      b += '<button type="button" class="btn small secondary" data-pf-reabrir="' + id + '" aria-label="Reabrir ' + nom + '">Reabrir</button>';
    } else {
      b += '<button type="button" class="btn small" data-pf-emitir="' + id + '" aria-label="Marcar emitida ' + nom + '">Marcar emitida</button>' +
        '<button type="button" class="btn link small" data-pf-descartar="' + id + '" aria-label="Descartar ' + nom + '">Descartar</button>';
    }
    return '<span class="btn-row">' + b + '</span>';
  }
  function pfTabla(items, opts) {
    opts = opts || {};
    var conCli = opts.conCliente !== false;
    var cols = conCli ? 9 : 8;
    var html = '<div class="table-wrap"><table class="pf-tabla"><thead><tr><th scope="col">Estado</th>' + (conCli ? '<th scope="col">Cliente</th>' : '') +
      '<th scope="col">Concepto</th><th scope="col">Período de servicio / hito</th><th scope="col" class="num">Monto (neto)</th><th scope="col">OC</th>' +
      '<th scope="col">Vence</th><th scope="col">Folio(s) / qué espera</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead><tbody>';
    if (!items.length) html += emptyRow(cols, opts.empty || 'No hay facturas por emitir en este período.');
    items.forEach(function (it) {
      var cli = it.client_short || it.client_name || clientName(it.client_id);
      var origen = it.origen === 'recurrente' ? 'Servicio recurrente' : 'Anotada a mano';
      if (it.de_otro_mes || (opts.verMes && it.estado === 'atrasada')) origen += ' · se debía emitir en ' + fmesLargo(it.mes_facturar);
      else if (opts.verMes) origen += ' · se emite en ' + fmesLargo(it.mes_facturar);
      html += '<tr class="' + (it.de_otro_mes ? 'pf-otro-mes' : '') + (it.estado === 'descartada' ? ' row-ignored' : '') + '">' +
        '<td>' + pfChip(it) + '</td>' +
        (conCli ? '<td><a href="#/cliente/' + esc(it.client_id) + '">' + esc(cli) + '</a></td>' : '') +
        '<td class="desc">' + esc(it.concepto || '') + '<span class="sub">' + esc(origen) + '</span>' + (it.notas ? '<span class="sub">' + esc(it.notas) + '</span>' : '') + '</td>' +
        '<td>' + pfPeriodo(it) + '</td>' +
        '<td class="num nowrap">' + esc(it.monto_txt || recMonto(it.monto, it.unidad)) +
        (it.unidad !== 'CLP' && isNum(it.monto_clp) ? '<span class="sub">≈ ' + esc(clp(it.monto_clp)) + '</span>' : '') + '</td>' +
        '<td class="nowrap">' + esc(it.oc || '—') + '</td>' +
        '<td class="nowrap">' + pfVence(it) + '</td>' +
        '<td>' + pfFolios(it) + '</td>' +
        '<td class="actions">' + pfAcciones(it, opts.enCliente) + '</td></tr>';
    });
    return html + '</tbody></table></div>';
  }
  function bindPf(root, items, onDone, clientId) {
    var byId = {};
    items.forEach(function (it) { if (it.origen === 'plan') byId[it.id] = it; });
    var estado = function (attr, valor, okMsg, pregunta) {
      $$('[' + attr + ']', root).forEach(function (btn) {
        btn.addEventListener('click', function () {
          var it = byId[btn.getAttribute(attr)];
          if (pregunta && !confirm(pregunta.replace('%s', it.concepto || ''))) return;
          busy(btn, true);
          api('PATCH', '/api/facturas-plan/' + encodeURIComponent(it.id), { estado: valor })
            .then(function () { toast(okMsg, 'ok'); onDone(); })
            .catch(function (e) { busy(btn, false); toastErr(e); });
        });
      });
    };
    estado('data-pf-descartar', 'descartada', 'Factura por emitir descartada.', '¿Descartar «%s»? Ya no se va a facturar. Puedes reabrirla después.');
    estado('data-pf-reabrir', 'pendiente', 'Quedó pendiente otra vez.', '¿Reabrir «%s»? Vuelve a quedar por emitir (si estaba ligada a una factura, se suelta y no se vuelve a ligar sola).');
    $$('[data-pf-edit]', root).forEach(function (b) {
      b.addEventListener('click', function () { openPlanDialog(byId[b.getAttribute('data-pf-edit')], clientId, onDone); });
    });
    $$('[data-pf-emitir]', root).forEach(function (b) {
      b.addEventListener('click', function () { openEmitirDialog(byId[b.getAttribute('data-pf-emitir')], onDone); });
    });
  }

  // Formulario agregar / editar factura por emitir.
  function openPlanDialog(it, clientId, onSaved, mesDefecto) {
    getClients().catch(function () { return []; }).then(function () {
      var isNew = !it;
      var d = it || { unidad: 'UF', mes_facturar: mesDefecto || monthISO(0), client_id: clientId };
      var montoTxt = isNum(d.monto) ? String(d.monto).replace('.', ',') : '';
      var dlg = openDialog(isNew ? 'Agregar factura por emitir' : 'Editar factura por emitir',
        '<form id="pfForm" novalidate><p class="help">Proyectos, hitos o trabajos puntuales que hay que facturar. Los servicios de todos los meses van en Recurrentes. Queda esperando hasta que llega su factura: se marca emitida sola si el neto calza con el monto.</p><div class="form-grid">' +
        (clientId && isNew ? '' : fld({ label: 'Cliente', name: 'client_id', type: 'select', required: true, optionsHtml: clientOptions(d.client_id || '', 'Elige un cliente…') })) +
        fld({ label: 'Qué se factura', name: 'concepto', value: d.concepto, required: true, full: true, placeholder: 'Ej: Hito 2 proyecto EPV, instalación de sensores' }) +
        fld({ label: 'Monto (neto)', name: 'monto', value: montoTxt, attrs: 'inputmode="decimal"', help: 'Sin IVA. Ej: 120,5 UF o 1.500.000 pesos. Vacío si aún no se sabe (queda «por confirmar»).' }) +
        fld({ label: 'Unidad', name: 'unidad', type: 'select', value: d.unidad || 'UF', options: REC_UNIDADES }) +
        fld({ label: 'Mes en que se factura', name: 'mes_facturar', type: 'month', value: d.mes_facturar, required: true }) +
        fld({ label: 'Plazo para facturar (opcional)', name: 'vence', type: 'date', value: d.vence || '', help: 'Vacío = fin de ese mes.' }) +
        fld({ label: 'Orden de compra (OC)', name: 'oc', value: d.oc }) +
        fld({ label: 'Esperando a… (opcional)', name: 'espera', value: d.espera, placeholder: 'Ej: recepción conforme, HES, OC', help: 'Lo que falta para poder facturar. Mientras tenga texto, sale como «Esperando».' }) +
        fld({ label: 'Notas', name: 'notas', type: 'textarea', value: d.notas, full: true }) +
        '</div><div id="pfMsg"></div><div class="form-actions">' +
        (isNew ? '' : '<button type="button" class="btn danger left" id="pfDelBtn">Eliminar</button>') +
        '<button type="button" class="btn secondary" data-close>Cancelar</button>' +
        '<button type="submit" class="btn">' + (isNew ? 'Agregar' : 'Guardar') + '</button></div></form>', { wide: true });
      var form = $('#pfForm', dlg), msg = $('#pfMsg', dlg);
      var del = $('#pfDelBtn', dlg);
      if (del) del.addEventListener('click', function () {
        if (!confirm('¿Eliminar «' + (it.concepto || '') + '»? Si solo ya no se va a facturar, mejor usa «Descartar».')) return;
        busy(del, true);
        api('DELETE', '/api/facturas-plan/' + encodeURIComponent(it.id)).then(function () {
          dlg.close(); toast('Factura por emitir eliminada.', 'ok'); if (onSaved) onSaved(); else rerenderKeepScroll();
        }).catch(function (e) { busy(del, false); showMsg(msg, e.message); });
      });
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var f = readForm(form);
        if (!f.concepto) { showMsg(msg, 'Escribe qué se va a facturar.'); return; }
        var monto = String(f.monto || '').trim() ? parseMonto(f.monto) : null;
        if (String(f.monto || '').trim() && (monto === null || isNaN(monto) || monto <= 0)) { showMsg(msg, 'El monto debe ser un número mayor que cero (ej. 120,5 o 1.500.000), o déjalo vacío si aún no se sabe.'); return; }
        if (!f.mes_facturar) { showMsg(msg, 'Indica el mes en que se factura.'); return; }
        var body = { concepto: f.concepto, monto: monto, unidad: f.unidad, mes_facturar: f.mes_facturar, vence: f.vence || null, oc: f.oc || null, espera: f.espera || null, notas: f.notas || null };
        var cid = f.client_id || (isNew ? clientId : null);
        if (cid) body.client_id = cid;
        if (isNew && !body.client_id) { showMsg(msg, 'Elige el cliente.'); return; }
        var btn = $('button[type=submit]', form);
        busy(btn, true, 'Guardando…');
        api(isNew ? 'POST' : 'PATCH', isNew ? '/api/facturas-plan' : '/api/facturas-plan/' + encodeURIComponent(it.id), body).then(function () {
          dlg.close();
          toast(isNew ? 'Factura por emitir agregada.' : 'Cambios guardados.', 'ok');
          if (onSaved) onSaved(); else rerenderKeepScroll();
        }).catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
      });
    });
  }

  // "Marcar emitida": elegir la factura (sugeridas primero) o escribir el folio.
  function openEmitirDialog(it, onSaved) {
    var dlg = openDialog('Marcar emitida: ' + (it.concepto || ''), '<div id="pfEmBody">' + loadingHtml('Buscando facturas del cliente…') + '</div>', { wide: true, noAutofocus: true });
    var box = $('#pfEmBody', dlg);
    api('GET', '/api/facturas-plan/' + encodeURIComponent(it.id) + '/candidatas').then(function (r) {
      var fs = list(r && r.facturas);
      var html = '<form id="pfEmForm" novalidate><p class="help">' + esc(it.client_short || it.client_name || clientName(it.client_id)) + ' · ' + esc(it.monto_txt || '') +
        '. Elige la factura que la cubre. Solo aparecen facturas vigentes (no anuladas ni reclamadas en el SII) que no cubren otra factura por emitir.</p>';
      if (fs.length) {
        html += '<fieldset class="pf-cands-fs"><legend class="sr-only">Facturas del cliente</legend><ul class="pf-cands">' + fs.map(function (d, i) {
          var rid = 'pfc' + i;
          var tags = (d.sugerida ? '<span class="chip ok">Sugerida</span>' : (d.calza ? '<span class="chip info">Calza con el monto</span>' : '')) +
            (d.recurrente ? '<span class="chip warn" title="Ya cuenta para un mes de este servicio recurrente">Es de ' + esc(d.recurrente) + '</span>' : '');
          return '<li><label for="' + rid + '"><input type="radio" name="document_id" id="' + rid + '" value="' + esc(d.id) + '"' + (i === 0 && (d.sugerida || d.calza) ? ' checked' : '') + '>' +
            '<span><strong>' + esc(docLabel(d)) + '</strong> · ' + esc(fdate(d.fecha)) + ' · neto ' + esc(clp(d.neto)) + ' ' + tags +
            (d.glosa ? '<span class="sub">' + esc(d.glosa) + '</span>' : '') + '</span></label></li>';
        }).join('') + '</ul></fieldset>';
      } else {
        html += '<p class="muted">Este cliente no tiene facturas disponibles en el sistema. Si recién la emitiste, importa el Registro de Ventas del SII: se marcará sola.</p>';
      }
      html += '<div class="form-grid">' + fld({ label: 'O escribe el folio', name: 'folio', type: 'number', attrs: 'min="1" step="1" inputmode="numeric"', help: fs.length ? 'Si escribes un folio, se usa ese en vez del marcado arriba.' : '' }) + '</div>' +
        '<div id="pfEmMsg"></div><div class="form-actions"><button type="button" class="btn secondary" data-close>Cancelar</button><button type="submit" class="btn">Marcar emitida</button></div></form>';
      box.innerHTML = html;
      var form = $('#pfEmForm', dlg), msg = $('#pfEmMsg', dlg);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var folio = ($('[name=folio]', form).value || '').trim();
        var sel = $('input[name=document_id]:checked', form);
        var body = { estado: 'emitida' };
        if (folio) body.folio = folio; else if (sel) body.document_id = Number(sel.value);
        else { showMsg(msg, 'Elige la factura o escribe su folio.'); return; }
        var btn = $('button[type=submit]', form);
        busy(btn, true, 'Guardando…');
        api('PATCH', '/api/facturas-plan/' + encodeURIComponent(it.id), body).then(function () {
          dlg.close(); toast('Marcada como emitida.', 'ok'); if (onSaved) onSaved(); else rerenderKeepScroll();
        }).catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
      });
    }).catch(function (e) { box.innerHTML = errorHtml(e); });
  }

  function viewPorFacturar(ctx) {
    var q = ctx.query, cur = monthISO(0);
    var anio = /^\d{4}$/.test(q.anio || '') ? q.anio : cur.slice(0, 4);
    var mes = /^(0?[1-9]|1[0-2])$/.test(q.mes || '') ? String(+q.mes).padStart(2, '0') : '';
    if (!q.anio && !q.mes) mes = cur.slice(5, 7);   // sin filtro: el mes actual
    var verDesc = q.descartadas === '1';
    var hashDe = function (a, m, d) { return '#/por-facturar' + qs({ anio: a, mes: m, descartadas: d ? 1 : '' }); };
    return Promise.all([api('GET', '/api/por-facturar' + qs({ anio: anio, mes: mes, incluir_descartadas: verDesc ? 1 : '' })), getClients().catch(function () { return []; })]).then(function (res) {
      if (ctx.stale()) return;
      var d = res[0] || {}, t = d.totales || {}, items = list(d.items);
      var periodo = mes ? fmesLargo(anio + '-' + mes) : 'todo ' + anio;
      var html = pageHead('Por facturar', 'Las facturas que se deben emitir en el mes: servicios recurrentes y proyectos o trabajos anotados a mano. Quedan pendientes hasta que llega su factura.',
        '<button type="button" class="btn" id="pfAddBtn">Agregar factura por emitir</button>');
      var anios = [];
      var a0 = +cur.slice(0, 4);
      for (var y = a0 + 1; y >= a0 - 3; y--) anios.push(String(y));
      if (anios.indexOf(anio) < 0) anios.push(anio);
      html += '<div class="card"><form id="pfFiltros" class="filters" role="search" aria-label="Filtrar por año y mes">' +
        fld({ label: 'Año', name: 'anio', type: 'select', value: anio, options: anios }) +
        fld({ label: 'Mes', name: 'mes', type: 'select', value: mes, options: [['', 'Todo el año']].concat(MESES_LARGO.map(function (m, i) { return [String(i + 1).padStart(2, '0'), m.charAt(0).toUpperCase() + m.slice(1)]; })) }) +
        fld({ label: 'Mostrar descartadas', name: 'descartadas', type: 'checkbox', value: verDesc ? 1 : 0 }) +
        '<div class="btn-row">' + (mes ? '<button type="button" class="btn secondary small" id="pfPrev">← Mes anterior</button><button type="button" class="btn secondary small" id="pfNext">Mes siguiente →</button>' : '') +
        ((anio + '-' + mes) !== cur ? '<button type="button" class="btn link small" id="pfHoy">Ir al mes actual</button>' : '') + '</div>' +
        '</form></div>';
      var sinConv = t.sin_convertir || {};
      var aparte = Object.keys(sinConv).map(function (u) { return recMonto(sinConv[u], u); });
      var montoDesc = 'Neto de lo que falta emitir (atrasadas, por emitir y esperando).' +
        (num(t.monto_por_emitir_uf) && t.uf_valor ? ' UF convertida a ' + clp(t.uf_valor) + '.' : '') +
        (aparte.length ? ' Aparte, sin convertir: ' + aparte.join(' + ') + (t.uf_valor ? '' : ' (no hay valor UF cargado)') + '.' : '') +
        (num(t.sin_monto) ? ' Sin contar ' + t.sin_monto + ' con monto por confirmar.' : '');
      html += '<div class="stats">' +
        statCard({ label: 'Atrasadas', value: esc(entero(t.atrasada)), desc: 'Ya pasó el plazo y no se han emitido' + (num(t.de_otro_mes) ? ' (incluye ' + t.de_otro_mes + ' de meses anteriores).' : '.'), kind: num(t.atrasada) ? 'bad' : 'ok' }) +
        statCard({ label: 'Por emitir', value: esc(entero(t.por_emitir)), desc: 'Dentro del plazo.', kind: num(t.por_emitir) ? 'warn' : 'ok' }) +
        statCard({ label: 'Esperando', value: esc(entero(t.esperando)), desc: 'Falta algo para poder facturar (recepción conforme, HES, OC…).', kind: 'info' }) +
        statCard({ label: 'Emitidas', value: esc(entero(t.emitida)), desc: num(t.monto_emitido_clp) ? 'Neto emitido: ' + clp(t.monto_emitido_clp) + '.' : 'Ya tienen su factura.', kind: 'ok' }) +
        statCard({ label: 'Monto por emitir', value: esc(clp(t.monto_por_emitir_clp)), desc: montoDesc, kind: 'info' }) +
        (num(t.duplicado) ? statCard({ label: 'Facturas de más', value: esc(entero(t.duplicado)), desc: 'Meses de un servicio con más facturas que las esperadas: revisa.', kind: 'bad' }) : '') +
        '</div>';
      html += '<section class="card" aria-labelledby="pfTitle"><h2 id="pfTitle">Facturas de ' + esc(periodo) + ' (' + esc(items.length) + ')</h2>' +
        '<p class="help">Los servicios recurrentes salen en el mes en que se emite la factura: un servicio de noviembre que se factura el mes siguiente sale en diciembre. Arriba, las atrasadas de meses anteriores (marcadas con una línea roja).</p>' +
        pfTabla(items, { verMes: !mes, empty: 'No hay facturas por emitir en ' + periodo + '.' }) + '</section>';
      viewEl.innerHTML = html;
      var form = $('#pfFiltros');
      var aplicar = function () { var f = readForm(form); go(hashDe(f.anio, f.mes, f.descartadas)); };
      $$('select, input', form).forEach(function (el) { el.addEventListener('change', aplicar); });
      var mover = function (n) { var m = addMonths(anio + '-' + mes, n); go(hashDe(m.slice(0, 4), m.slice(5, 7), verDesc)); };
      if ($('#pfPrev')) $('#pfPrev').addEventListener('click', function () { mover(-1); });
      if ($('#pfNext')) $('#pfNext').addEventListener('click', function () { mover(1); });
      if ($('#pfHoy')) $('#pfHoy').addEventListener('click', function () { go(hashDe(cur.slice(0, 4), cur.slice(5, 7), verDesc)); });
      $('#pfAddBtn').addEventListener('click', function () { openPlanDialog(null, null, rerenderKeepScroll, mes ? anio + '-' + mes : cur); });
      bindPf(viewEl, items, rerenderKeepScroll, null);
    });
  }

  // Sección "Por facturar" de la ficha del cliente: lo que falta emitir (de cualquier mes). Se carga aparte.
  function pfClienteSeccion() {
    return '<section class="card" aria-labelledby="pfCliTitle" id="pfCliente"><div class="card-head"><h2 id="pfCliTitle">Por facturar</h2>' +
      '<span class="btn-row"><a class="small" href="#/por-facturar">Ver panel de todos los clientes</a>' +
      '<button type="button" class="btn small" id="pfCliAdd">Agregar factura por emitir</button></span></div>' +
      '<div id="pfCliBody">' + loadingHtml() + '</div></section>';
  }
  function loadPfCliente(clientId, ctx) {
    var box = $('#pfCliBody');
    var add = $('#pfCliAdd');
    var recargar = function () { loadPfCliente(clientId, ctx); };
    if (add && !add.dataset.bound) {
      add.dataset.bound = '1';
      add.addEventListener('click', function () { openPlanDialog(null, clientId, recargar); });
    }
    if (!box) return;
    api('GET', '/api/por-facturar' + qs({ client_id: clientId, pendientes: 1 })).then(function (r) {
      if (ctx.stale() || !document.body.contains(box)) return;
      var items = list(r && r.items);
      box.innerHTML = '<p class="help">Facturas que faltan emitir a este cliente: meses de sus servicios recurrentes y proyectos o trabajos anotados. Se cierran solas al llegar la factura.</p>' +
        pfTabla(items, { conCliente: false, enCliente: true, verMes: true, empty: 'Nada pendiente por facturar a este cliente.' });
      bindPf(box, items, recargar, clientId);
    }).catch(function (e) {
      if (e.status === 401 || ctx.stale()) return;
      box.innerHTML = errorRetryHtml(e, 'pfCliRetry');
      var b = $('#pfCliRetry');
      if (b) b.addEventListener('click', recargar);
    });
  }

  /* ======================================================================
   * Documento: crear / editar
   * ==================================================================== */
  function openDocDialog(doc, onSaved, presetClientId) {
    getClients().catch(function () { return []; }).then(function () {
      var isNew = !doc;
      var d = doc || { tipo: 33, fecha: todayISO(), servicio_mes: monthISO(0), concepto: 'servicio mensual', client_id: presetClientId };
      var body = '<form id="docForm" novalidate>';
      if (isNew) {
        body += '<p class="help">Usa esto solo para documentos que no vienen del SII. Lo normal es importar el Registro de Ventas (Ajustes → Importar).</p>' +
          '<div class="form-grid">' +
          fld({ label: 'Cliente', name: 'client_id', type: 'select', required: true, optionsHtml: clientOptions(d.client_id, 'Elige un cliente…') }) +
          fld({ label: 'Tipo de documento', name: 'tipo', type: 'select', value: d.tipo, options: [[33, 'Factura (33)'], [34, 'Factura exenta (34)'], [56, 'Nota de débito (56)'], [61, 'Nota de crédito (61)']] }) +
          fld({ label: 'Folio', name: 'folio', type: 'number', required: true, attrs: 'min="1" step="1" inputmode="numeric"' }) +
          fld({ label: 'Fecha de emisión', name: 'fecha', type: 'date', value: d.fecha, required: true }) +
          fld({ label: 'Neto', name: 'neto', type: 'money', help: 'Sin IVA.' }) +
          fld({ label: 'Exento', name: 'exento', type: 'money' }) +
          fld({ label: 'IVA', name: 'iva', type: 'money', help: 'Se calcula solo (19% del neto); puedes corregirlo.' }) +
          fld({ label: 'Total', name: 'total', type: 'money', required: true }) +
          '</div><div class="form-grid" id="refBox"><div class="full"><h3>Documento al que hace referencia</h3><p class="help">Para notas de crédito y débito: qué factura corrigen.</p></div>' +
          fld({ label: 'Tipo referido', name: 'ref_tipo', type: 'select', value: 33, options: [[33, 'Factura (33)'], [34, 'Factura exenta (34)'], [56, 'Nota de débito (56)']] }) +
          fld({ label: 'Folio referido', name: 'ref_folio', type: 'number', attrs: 'min="1" step="1" inputmode="numeric"' }) +
          fld({ label: 'Qué hace', name: 'ref_codigo', type: 'select', value: 1, options: [[1, 'Anula la factura completa'], [3, 'Corrige el monto (rebaja parcial)'], [2, 'Corrige solo texto']] }) +
          '</div>';
      } else {
        body += '<dl class="kv"><dt>Documento</dt><dd>' + esc(tipoNombre(d.tipo)) + ' N° ' + esc(d.folio) + '</dd>' +
          '<dt>Cliente</dt><dd>' + esc(d.client_name || clientName(d.client_id) || '—') + '</dd>' +
          '<dt>Fecha</dt><dd>' + esc(fdate(d.fecha)) + (d.periodo ? ' <span class="muted">(período tributario ' + esc(fmes(d.periodo)) + ')</span>' : '') + '</dd>' +
          '<dt>Montos</dt><dd>Neto ' + esc(clp(d.neto)) + ' · Exento ' + esc(clp(d.exento)) + ' · IVA ' + esc(clp(d.iva)) + ' · <strong>Total ' + esc(clp(d.total)) + '</strong></dd>' +
          (+d.tipo !== 61 ? '<dt>Estado</dt><dd>' + chip(d.estado, d) + ' · Pagado ' + esc(clp(d.pagado)) + ' · Saldo ' + esc(clp(d.saldo)) + '</dd>' : '') +
          (d.accion && +d.tipo !== 61 ? '<dt>Qué hacer</dt><dd class="accion ' + esc(d.accion_nivel || '') + '">' + esc(d.accion) + '</dd>' : '') +
          (d.ref_folio ? '<dt>Referencia</dt><dd>' + esc(tipoNombre(d.ref_tipo)) + ' ' + esc(d.ref_folio) + ' · ' + esc(REF_CODIGOS[+d.ref_codigo] || '') + '</dd>' : '') +
          (d.glosa ? '<dt>Glosa</dt><dd>' + esc(d.glosa) + '</dd>' : '') +
          '</dl>';
      }
      body += '<div class="form-grid">' +
        fld({ label: 'Mes del servicio', name: 'servicio_mes', type: 'month', value: d.servicio_mes || (d.periodo || ''), help: 'El mes que se está cobrando (puede ser distinto a la fecha de la factura).' }) +
        fld({ label: 'Hasta (si cobra varios meses)', name: 'servicio_hasta', type: 'month', value: d.servicio_hasta || '', help: 'Solo si la factura cobra varios meses juntos, por ejemplo febrero y marzo. Si no, déjalo vacío.' }) +
        fld({ label: 'Concepto', name: 'concepto', type: 'select', value: d.concepto || '', options: [['', '—']].concat(CONCEPTOS.map(function (x) { return [x, x.charAt(0).toUpperCase() + x.slice(1)]; })) }) +
        fld({ label: 'Orden de compra (OC)', name: 'oc', value: d.oc }) +
        fld({ label: 'HES', name: 'hes', value: jsonList(d.hes).join(', '), help: 'Si son varias, sepáralas con coma.' }) +
        fld({ label: 'Respuesta del cliente en el SII', name: 'sii_evento', type: 'select', value: d.sii_evento || '', options: [['', 'Sin respuesta'], ['A', 'Aceptada'], ['R', 'Reclamada (rechazada)']] }) +
        fld({ label: 'Factura cedida (factoring)', name: 'cedida', type: 'checkbox', value: d.cedida, help: 'Si la cediste, el cliente le paga a la empresa de factoring.' }) +
        fld({ label: 'Requiere nota de crédito (duplicada o mal emitida)', name: 'requiere_nc', type: 'checkbox', value: d.requiere_nc, help: 'Márcala si esta factura no se va a cobrar y hay que anularla con NC aunque el cliente no la haya reclamado.' }) +
        fld({ label: 'Solo anular (no se vuelve a facturar)', name: 'solo_anular', type: 'checkbox', value: d.solo_anular, help: 'Duplicada o ya cobrada con otra factura: se anula con NC y no suma a lo que falta re-facturar.' }) +
        fld({ label: 'Cesionario (a quién se cedió)', name: 'cesionario', value: d.cesionario }) +
        (isNew ? fld({ label: 'Glosa / detalle', name: 'glosa', type: 'textarea', value: d.glosa, full: true }) : '') +
        fld({ label: 'Volver a facturar con', name: 'refacturar_con', type: 'textarea', value: d.refacturar_con, full: true, help: 'Solo si esta factura se anula y se reemplaza: monto (UF), OC (Referencias tipo 801) y HES de la factura nueva.' }) +
        fld({ label: 'Notas internas', name: 'notes', type: 'textarea', value: d.notes, full: true }) +
        '</div>';

      // Pagos asignados (solo edición)
      var allocs = list(d.allocations);
      if (!isNew && +d.tipo !== 61) {
        body += '<h3>Pagos asignados</h3>';
        if (!allocs.length) body += '<p class="muted">Ningún pago asignado todavía. Se asignan desde la pantalla Banco.</p>';
        else body += '<div class="table-wrap"><table><thead><tr><th scope="col">Fecha pago</th><th scope="col" class="num">Monto</th><th scope="col">Tipo</th><th scope="col"><span class="sr-only">Quitar</span></th></tr></thead><tbody>' +
          allocs.map(function (a) {
            return '<tr><td>' + esc(fdate(a.fecha || a.movement_fecha)) + '</td><td class="num">' + esc(clp(a.amount)) + '</td><td>' + (a.auto ? 'Automático' : 'Manual') +
              '</td><td class="actions"><button type="button" class="btn small danger" data-del-alloc="' + esc(a.id) + '">Quitar</button></td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      body += '<div id="docMsg"></div><div class="form-actions">' +
        (!isNew ? '<button type="button" class="btn danger left" id="delDocBtn">Eliminar documento</button>' : '') +
        '<button type="button" class="btn secondary" data-close>Cancelar</button><button type="submit" class="btn">' + (isNew ? 'Agregar documento' : 'Guardar cambios') + '</button></div></form>';

      var changed = false;
      var dlg = openDialog(isNew ? 'Agregar documento' : 'Editar ' + tipoNombre(d.tipo).toLowerCase() + ' N° ' + d.folio, body, {
        wide: true, onClose: function () { if (changed && onSaved) onSaved(); }
      });
      var form = $('#docForm', dlg), msg = $('#docMsg', dlg);

      if (isNew) {
        var tipoSel = $('[name=tipo]', form), refBox = $('#refBox', form);
        var syncRef = function () { refBox.hidden = !(+tipoSel.value === 61 || +tipoSel.value === 56); };
        tipoSel.addEventListener('change', syncRef); syncRef();
        var neto = $('[name=neto]', form), exento = $('[name=exento]', form), iva = $('[name=iva]', form), total = $('[name=total]', form);
        var ivaManual = false;
        iva.addEventListener('input', function () { ivaManual = true; });
        var recalc = function () {
          var n = parseCLP(neto.value) || 0, x = parseCLP(exento.value) || 0;
          if (!ivaManual) iva.value = n ? clp(Math.round(n * 0.19)) : '';
          var i = parseCLP(iva.value) || 0;
          if (n || x) total.value = clp(n + x + i);
        };
        [neto, exento].forEach(function (el) { el.addEventListener('input', recalc); el.addEventListener('blur', recalc); });
        iva.addEventListener('blur', recalc);
      }

      $$('[data-del-alloc]', form).forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm('¿Quitar este pago de la factura? El movimiento del banco quedará sin asignar.')) return;
          busy(b, true);
          api('DELETE', '/api/allocations/' + encodeURIComponent(b.getAttribute('data-del-alloc')))
            .then(function () { changed = true; b.closest('tr').remove(); toast('Pago quitado de la factura.', 'ok'); })
            .catch(function (e) { busy(b, false); showMsg(msg, e.message); });
        });
      });

      var delBtn = $('#delDocBtn', form);
      if (delBtn) delBtn.addEventListener('click', function () {
        if (!confirm('¿Eliminar ' + tipoNombre(d.tipo).toLowerCase() + ' N° ' + d.folio + '? Esto solo lo borra de este sistema (no del SII).')) return;
        busy(delBtn, true);
        api('DELETE', '/api/documents/' + encodeURIComponent(d.id))
          .then(function () { changed = true; toast('Documento eliminado.', 'ok'); dlg.close(); })
          .catch(function (e) { busy(delBtn, false); showMsg(msg, e.message); });
      });

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var f = readForm(form);
        var common = {
          servicio_mes: f.servicio_mes || null, servicio_hasta: f.servicio_hasta || null, concepto: f.concepto || null, oc: f.oc || null,
          hes: splitList(f.hes), notes: f.notes || null, refacturar_con: f.refacturar_con || null, sii_evento: f.sii_evento || '', cedida: f.cedida, requiere_nc: f.requiere_nc, solo_anular: f.solo_anular, cesionario: f.cesionario || null
        };
        var payload, method, path;
        if (isNew) {
          if (!f.client_id) { showMsg(msg, 'Elige el cliente.'); return; }
          if (!f.folio) { showMsg(msg, 'Escribe el folio.'); return; }
          if (!f.fecha) { showMsg(msg, 'Escribe la fecha.'); return; }
          if (f.total === null) { showMsg(msg, 'Escribe el total.'); return; }
          var tipo = +f.tipo;
          payload = Object.assign({
            client_id: +f.client_id, tipo: tipo, folio: +f.folio, fecha: f.fecha, periodo: f.fecha.slice(0, 7),
            neto: f.neto || 0, exento: f.exento || 0, iva: f.iva || 0, total: f.total, glosa: f.glosa || null
          }, common);
          if ((tipo === 61 || tipo === 56) && f.ref_folio) { payload.ref_tipo = +f.ref_tipo; payload.ref_folio = +f.ref_folio; payload.ref_codigo = +f.ref_codigo; }
          method = 'POST'; path = '/api/documents';
        } else {
          payload = common; method = 'PUT'; path = '/api/documents/' + encodeURIComponent(d.id);
        }
        var btn = $('button[type=submit]', form);
        busy(btn, true, 'Guardando…');
        api(method, path, payload)
          .then(function () { changed = true; toast(isNew ? 'Documento agregado.' : 'Cambios guardados.', 'ok'); dlg.close(); })
          .catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
      });
    });
  }

  /* ======================================================================
   * 5. Documentos (lista filtrable)
   * ==================================================================== */
  function viewDocuments(ctx) {
    var q = ctx.query;
    return getClients().catch(function () { return []; }).then(function () {
      if (ctx.stale()) return;
      viewEl.innerHTML = pageHead('Documentos', 'Todas las facturas, notas de crédito y notas de débito. Filtra para encontrar lo que buscas.',
        '<button type="button" class="btn" id="newDocBtn">Agregar documento</button>') +
        '<div class="card"><form id="docFilters" class="filters" role="search" aria-label="Filtrar documentos">' +
        fld({ label: 'Cliente', name: 'client_id', type: 'select', optionsHtml: clientOptions(q.client_id, 'Todos') }) +
        fld({ label: 'Estado', name: 'estado', type: 'select', value: q.estado || '', options: [['', 'Todos'], ['pendiente,parcial', 'Por cobrar (pendiente + pago parcial)'], ['pendiente', 'Pendiente de pago'], ['parcial', 'Pago parcial'], ['pagada', 'Pagada'], ['reclamada_sin_nc', 'Reclamada: falta NC'], ['cedida', 'Cedida'], ['anulada', 'Anulada']] }) +
        fld({ label: 'Tipo', name: 'tipo', type: 'select', value: q.tipo || '', options: [['', 'Todos'], [33, 'Factura'], [34, 'Factura exenta'], [56, 'Nota de débito'], [61, 'Nota de crédito']] }) +
        fld({ label: 'Estado SII', name: 'sii', type: 'select', value: q.sii || '', options: [['', 'Todos'], ['reclamada', 'Reclamada'], ['en_plazo', 'Sin respuesta (en plazo)'], ['aceptada', 'Aceptada'], ['sin_reclamo', 'Aceptada tácitamente'], ['aceptada,sin_reclamo', 'Aceptada (expresa o tácita)'], ['no_en_sii', 'No está en el SII'], ['anulada', 'Anulada']] }) +
        fld({ label: 'Desde', name: 'desde', type: 'date', value: q.desde }) +
        fld({ label: 'Hasta', name: 'hasta', type: 'date', value: q.hasta }) +
        fld({ label: 'Buscar', name: 'q', type: 'search', value: q.q, placeholder: 'Folio, OC, glosa…' }) +
        '<div class="btn-row"><button type="button" class="btn secondary small" id="clearF">Limpiar filtros</button></div>' +
        '</form><div id="docResults">' + loadingHtml() + '</div></div>';
      var form = $('#docFilters');
      var load = function () {
        var f = readForm(form);
        var params = { client_id: f.client_id, tipo: f.tipo, estado: f.estado, sii: f.sii, desde: f.desde, hasta: f.hasta, q: f.q };
        var box = $('#docResults');
        box.innerHTML = loadingHtml();
        var mySeq = renderSeq;
        api('GET', '/api/documents' + qs(params)).then(function (r) {
          if (mySeq !== renderSeq) return;
          var docs = list(r, 'documents', 'documentos');
          docs.sort(function (a, b) { return String(b.fecha || '').localeCompare(String(a.fecha || '')) || num(b.folio) - num(a.folio); });
          var max = 1000;
          box.innerHTML = '<p class="muted small" role="status">' + esc(docs.length) + ' documento(s)' + (docs.length > max ? ' — se muestran los primeros ' + max + '. Usa los filtros para acotar.' : '') + '</p>' +
            docsTable(docs.slice(0, max), { showClient: true, emptyText: 'No hay documentos con estos filtros.' });
          bindDocsTable(box, docs, load);
        }).catch(function (e) {
          if (e.status === 401) return;
          box.innerHTML = errorRetryHtml(e, 'docRetry');
          $('#docRetry').addEventListener('click', load);
        });
        // Recordar filtros en la dirección (sin recargar)
        var newHash = '#/documentos' + qs(params);
        if (location.hash !== newHash && history.replaceState) history.replaceState(null, '', newHash);
      };
      form.addEventListener('change', load);
      form.addEventListener('submit', function (e) { e.preventDefault(); load(); });
      $('[name=q]', form).addEventListener('input', debounce(load, 400));
      $('#clearF').addEventListener('click', function () { form.reset(); $$('input,select', form).forEach(function (el) { if (el.type !== 'checkbox') el.value = ''; }); load(); });
      $('#newDocBtn').addEventListener('click', function () { openDocDialog(null, load, $('[name=client_id]', form).value || null); });
      load();
    });
  }

  /* ======================================================================
   * 6. Banco: cartolas, movimientos y conciliación
   * ==================================================================== */
  function movAssigned(m) {
    if (isNum(m.asignado)) return num(m.asignado);
    if (isNum(m.allocated)) return num(m.allocated);
    return list(m.allocations).reduce(function (s, a) { return s + num(a.amount); }, 0);
  }
  function movRemaining(m) { return Math.max(0, num(m.abono) - movAssigned(m)); }

  function viewBank(ctx) {
    var q = ctx.query;
    return getClients().catch(function () { return []; }).then(function () {
      if (ctx.stale()) return;
      var html = pageHead('Banco', 'Sube las cartolas del BCI. El sistema guarda los movimientos (sin duplicar) y reconoce qué facturas pagó cada cliente.',
        '<button type="button" class="btn secondary" id="pollBtn">Revisar correo ahora</button><button type="button" class="btn" id="autoBtn">Conciliar automático</button>');
      html += '<section class="card" aria-labelledby="upTitle"><h2 id="upTitle">Subir cartolas</h2>' +
        '<p class="help">Acepta PDF (también con clave), Excel (XLSX), CSV/TXT y HTML del BCI. Puedes subir varios archivos a la vez; los movimientos repetidos se ignoran solos. Las cartolas que lleguen a tu correo se cargan automáticamente si está configurado en Ajustes.</p>' +
        '<label class="dropzone" id="dropzone" for="fileInput"><span class="big">Arrastra aquí tus cartolas</span><br><span class="muted">o haz clic para elegirlas</span>' +
        '<input type="file" id="fileInput" class="sr-only" tabindex="-1" multiple accept=".pdf,.xlsx,.xls,.csv,.txt,.html,.htm,application/pdf"></label>' +
        '<ul class="file-list" id="pickedList" aria-label="Archivos elegidos"></ul>' +
        '<div class="btn-row hidden" id="uploadRow"><button type="button" class="btn" id="uploadBtn">Subir archivos</button><button type="button" class="btn secondary" id="clearPicked">Quitar</button></div>' +
        '<div class="results" id="uploadResult" aria-live="polite"></div></section>';
      html += '<div id="autoResult" aria-live="polite"></div>';
      html += '<section class="card" aria-labelledby="mvTitle"><div class="card-head"><h2 id="mvTitle">Movimientos</h2></div>' +
        '<p class="help">Para cada abono sin asignar, usa <strong>Asignar</strong> para decir qué factura(s) paga. Si un abono no es de un cliente (traspaso propio, devolución…), usa <strong>Ignorar</strong>.</p>' +
        '<form id="mvFilters" class="filters" role="search" aria-label="Filtrar movimientos">' +
        fld({ label: 'Desde', name: 'desde', type: 'date', value: q.desde }) +
        fld({ label: 'Hasta', name: 'hasta', type: 'date', value: q.hasta }) +
        fld({ label: 'Cliente', name: 'client_id', type: 'select', optionsHtml: clientOptions(q.client_id, 'Todos') }) +
        fld({ label: 'Buscar', name: 'q', type: 'search', value: q.q, placeholder: 'Texto de la glosa, N° doc…' }) +
        fld({ label: 'Solo abonos (ingresos)', name: 'solo_abonos', type: 'checkbox', value: q.solo_abonos === undefined ? 1 : (q.solo_abonos === 'true' || q.solo_abonos === '1') }) +
        fld({ label: 'Solo sin asignar', name: 'sin_asignar', type: 'checkbox', value: q.sin_asignar === 'true' || q.sin_asignar === '1' }) +
        '</form><div id="mvResults">' + loadingHtml() + '</div></section>';
      html += '<details class="card" id="filesBox"><summary>Archivos cargados</summary><div id="filesList">' + loadingHtml() + '</div></details>';
      viewEl.innerHTML = html;

      /* --- subida --- */
      var picked = [];
      var input = $('#fileInput'), dz = $('#dropzone');
      var showPicked = function () {
        $('#pickedList').innerHTML = picked.map(function (f, i) {
          return '<li><span>' + esc(f.name) + ' <span class="muted">(' + esc(Math.max(1, Math.round(f.size / 1024))) + ' KB)</span></span>' +
            '<button type="button" class="x-btn" data-rm="' + i + '" aria-label="Quitar ' + esc(f.name) + '">×</button></li>';
        }).join('');
        $('#uploadRow').classList.toggle('hidden', !picked.length);
        $$('[data-rm]', $('#pickedList')).forEach(function (b) {
          b.addEventListener('click', function () { picked.splice(+b.getAttribute('data-rm'), 1); showPicked(); });
        });
      };
      var addFiles = function (fl) {
        Array.prototype.forEach.call(fl || [], function (f) {
          if (!picked.some(function (p) { return p.name === f.name && p.size === f.size; })) picked.push(f);
        });
        showPicked();
      };
      input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
      ['dragenter', 'dragover'].forEach(function (t) { dz.addEventListener(t, function (e) { e.preventDefault(); dz.classList.add('over'); }); });
      ['dragleave', 'dragend'].forEach(function (t) { dz.addEventListener(t, function () { dz.classList.remove('over'); }); });
      dz.addEventListener('drop', function (e) { e.preventDefault(); dz.classList.remove('over'); addFiles(e.dataTransfer && e.dataTransfer.files); });
      dz.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
      dz.setAttribute('tabindex', '0'); dz.setAttribute('role', 'button');
      $('#clearPicked').addEventListener('click', function () { picked = []; showPicked(); });
      $('#uploadBtn').addEventListener('click', function () {
        if (!picked.length) return;
        var fd = new FormData();
        picked.forEach(function (f) { fd.append('files', f, f.name); });
        var btn = $('#uploadBtn');
        busy(btn, true, 'Subiendo…');
        $('#uploadResult').innerHTML = loadingHtml('Leyendo las cartolas…');
        api('POST', '/api/bank/upload', fd).then(function (r) {
          busy(btn, false);
          picked = []; showPicked();
          var files = list(r, 'files');
          var totalNew = files.reduce(function (s, f) { return s + num(f.rows_new); }, 0);
          $('#uploadResult').innerHTML = '<div class="table-wrap"><table><thead><tr><th scope="col">Archivo</th><th scope="col" class="num">Movimientos leídos</th>' +
            '<th scope="col" class="num">Nuevos</th><th scope="col">Observaciones</th></tr></thead><tbody>' +
            (files.length ? files.map(function (f) {
              var errs = jsonList(f.errors);
              return '<tr><td>' + esc(f.filename) + '</td><td class="num">' + esc(entero(f.rows_total)) + '</td><td class="num">' + esc(entero(f.rows_new)) + '</td><td>' +
                (f.duplicado ? '<span class="chip muted">Ya estaba cargado</span>' : errs.length ?'<span class="chip bad">Con problemas</span> ' + esc(errs.map(function (x) { return typeof x === 'object' ? JSON.stringify(x) : x; }).join(' · ')) :
                  (num(f.rows_new) === 0 && num(f.rows_total) > 0 ? '<span class="chip muted">Ya estaba cargado</span>' : '<span class="chip ok">OK</span>')) + '</td></tr>';
            }).join('') : emptyRow(4, 'El servidor no devolvió resultados.')) + '</tbody></table></div>' +
            (totalNew ? '<p class="form-ok">Se agregaron ' + esc(entero(totalNew)) + ' movimientos nuevos. Ahora puedes usar <strong>Conciliar automático</strong>.</p>' : '');
          toast('Cartolas procesadas: ' + entero(totalNew) + ' movimientos nuevos.', 'ok');
          if (r && r.match && typeof r.match === 'object') showAutoResult(r.match, true);
          loadMovs(); loadFiles();
        }).catch(function (e) { busy(btn, false); $('#uploadResult').innerHTML = errorHtml(e); });
      });

      /* --- correo --- */
      $('#pollBtn').addEventListener('click', function () {
        var btn = $('#pollBtn');
        busy(btn, true, 'Revisando correo…');
        api('POST', '/api/email/poll').then(function (r) {
          busy(btn, false);
          $('#autoResult').innerHTML = '<section class="card"><div class="card-head"><h2>Revisión del correo</h2><button type="button" class="btn small secondary" data-dismiss>Cerrar</button></div>' + resultHtml(r) + '</section>';
          $('[data-dismiss]', $('#autoResult')).addEventListener('click', function () { $('#autoResult').innerHTML = ''; });
          toast('Correo revisado.', 'ok');
          loadMovs(); loadFiles();
        }).catch(function (e) { busy(btn, false); toastErr(e); });
      });

      /* --- conciliación automática --- */
      $('#autoBtn').addEventListener('click', function () {
        var btn = $('#autoBtn');
        busy(btn, true, 'Conciliando…');
        api('POST', '/api/match/auto').then(function (r) {
          busy(btn, false);
          showAutoResult(r || {});
          loadMovs();
        }).catch(function (e) { busy(btn, false); toastErr(e); });
      });

      var showAutoResult = function (r, afterUpload) {
        var asig = Array.isArray(r.asignados) ? r.asignados.length : num(r.asignados);
        var sinC = Array.isArray(r.sin_cliente) ? r.sin_cliente.length : num(r.sin_cliente);
        var sinM = Array.isArray(r.sin_match) ? r.sin_match.length : num(r.sin_match);
        var amb = list(r.ambiguos, 'ambiguos');
        var h = '<section class="card" aria-labelledby="arTitle"><div class="card-head"><h2 id="arTitle">' +
          (afterUpload ? 'Conciliación automática después de subir las cartolas' : 'Resultado de la conciliación') +
          '</h2><button type="button" class="btn small secondary" data-dismiss>Cerrar</button></div>' +
          '<div class="stats">' + statCard({ label: 'Pagos asignados solos', value: esc(entero(asig)), kind: 'ok' }) +
          statCard({ label: 'Sin cliente reconocido', value: esc(entero(sinC)), desc: 'Asígnalos a mano o agrega cómo aparece el cliente en el banco.', kind: sinC ? 'warn' : 'ok' }) +
          (r.sin_match !== undefined ? statCard({ label: 'Sin factura que calce', value: esc(entero(sinM)), desc: 'Se sabe el cliente, pero ninguna factura suma ese monto. Asígnalos a mano.', kind: sinM ? 'warn' : 'ok' }) : '') +
          statCard({ label: 'Con varias opciones', value: esc(entero(amb.length)), desc: 'Elige abajo cuál es la correcta.', kind: amb.length ? 'warn' : 'ok' }) + '</div>';
        var det = list(r.detalle, 'detalle');
        if (det.length) {
          h += '<details open><summary><strong>Pagos que se asignaron solos (' + esc(det.length) + ')</strong> — revísalos</summary>' +
            '<div class="table-wrap"><table><thead><tr><th scope="col">Fecha</th><th scope="col" class="num">Monto</th><th scope="col">Cliente</th>' +
            '<th scope="col">Facturas que paga</th><th scope="col" class="opt">Glosa del banco</th></tr></thead><tbody>' +
            det.map(function (x) {
              return '<tr><td class="nowrap">' + esc(fdate(x.fecha)) + '</td><td class="num">' + esc(clp(x.monto)) + '</td><td>' +
                esc(x.cliente || clientName(x.client_id) || '—') + '</td><td>' +
                list(x.documentos).map(function (d) { return '<span class="alloc">' + esc(docLabel(d)) + '</span>'; }).join('') +
                '</td><td class="desc opt">' + esc(x.descripcion || '') + '</td></tr>';
            }).join('') + '</tbody></table></div>' +
            '<p class="help">Si alguno no corresponde, quítalo con la × junto a la factura en la lista de movimientos.</p></details>';
        }
        if (amb.length) {
          h += '<h3>Elige la opción correcta</h3>' + amb.map(function (a, i) {
            var m = a.movement || a.movimiento || {};
            var opts = normOptions(a.opciones || a.options || a.sugerencias, m.abono);
            return '<div class="card"><p><strong>' + esc(fdate(m.fecha)) + ' · ' + esc(clp(m.abono)) + '</strong> — ' + esc(m.descripcion || '') +
              (m.client_id ? ' <span class="tag">' + esc(clientName(m.client_id)) + '</span>' : '') + '</p>' +
              optionsHtml(opts, 'amb' + i) + '</div>';
          }).join('');
        }
        h += '</section>';
        var box = $('#autoResult');
        box.innerHTML = h;
        $('[data-dismiss]', box).addEventListener('click', function () { box.innerHTML = ''; });
        amb.forEach(function (a, i) {
          var m = a.movement || a.movimiento || {};
          var opts = normOptions(a.opciones || a.options || a.sugerencias, m.abono);
          bindOptions(box, opts, 'amb' + i, m, function () { loadMovs(); });
        });
        toast('Conciliación lista: ' + entero(asig) + ' pago(s) asignado(s).', 'ok');
      };

      /* --- movimientos --- */
      var mvForm = $('#mvFilters');
      var movs = [];
      var loadMovs = function () {
        var f = readForm(mvForm);
        var params = { desde: f.desde, hasta: f.hasta, client_id: f.client_id, q: f.q, solo_abonos: !!f.solo_abonos, sin_asignar: !!f.sin_asignar };
        var box = $('#mvResults');
        box.innerHTML = loadingHtml();
        var mySeq = renderSeq;
        api('GET', '/api/bank/movements' + qs(params)).then(function (r) {
          if (mySeq !== renderSeq) return;
          movs = list(r, 'movements', 'movimientos');
          movs.sort(function (a, b) { return String(b.fecha || '').localeCompare(String(a.fecha || '')) || num(b.id) - num(a.id); });
          renderMovs(box);
        }).catch(function (e) {
          if (e.status === 401) return;
          box.innerHTML = errorRetryHtml(e, 'mvRetry');
          $('#mvRetry').addEventListener('click', loadMovs);
        });
        var newHash = '#/banco' + qs(Object.assign({}, params, { solo_abonos: f.solo_abonos ? 'true' : 'false' }));
        if (location.hash !== newHash && history.replaceState) history.replaceState(null, '', newHash);
      };
      var renderMovs = function (box) {
        var max = 800;
        var sumAb = 0, sumCa = 0, sinAsig = 0;
        movs.forEach(function (m) { sumAb += num(m.abono); sumCa += num(m.cargo); if (num(m.abono) > 0 && !+m.ignored && movRemaining(m) > 0) sinAsig += 1; });
        var h = '<p class="muted small" role="status">' + esc(movs.length) + ' movimiento(s) · ' + esc(sinAsig) + ' abono(s) por asignar' +
          (movs.length > max ? ' — se muestran los primeros ' + max + '. Usa los filtros para acotar.' : '') + '</p>' +
          '<div class="table-wrap"><table class="tbl-opt"><thead><tr><th scope="col">Fecha</th><th scope="col">Descripción</th><th scope="col" class="opt">N° doc</th>' +
          '<th scope="col" class="num">Cargo</th><th scope="col" class="num">Abono</th><th scope="col">Cliente</th><th scope="col">Asignado a</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead><tbody>';
        if (!movs.length) h += emptyRow(8, 'No hay movimientos con estos filtros. Sube una cartola arriba.');
        movs.slice(0, max).forEach(function (m) {
          var ign = !!+m.ignored;
          var ab = num(m.abono);
          var rem = movRemaining(m);
          var allocs = list(m.allocations);
          var status;
          if (ign) status = '<span class="chip muted">Ignorado</span>';
          else if (ab <= 0) status = '';
          else if (rem <= 0) status = '<span class="chip ok">Asignado</span>';
          else if (movAssigned(m) > 0) status = '<span class="chip warn">Falta ' + esc(clp(rem)) + '</span>';
          else status = '<span class="chip warn">Sin asignar</span>';
          var allocHtml = allocs.map(function (a) {
            var lbl = (TIPO_CORTO[+a.tipo] || 'F') + ' ' + (a.folio !== undefined ? a.folio : '#' + a.document_id);
            return '<span class="alloc">' + esc(lbl) + ' · ' + esc(clp(a.amount)) + (+a.anticipo ? ' · Anticipo' : '') +
              (a.id !== undefined ? '<button type="button" class="x-btn" data-unalloc="' + esc(a.id) + '" aria-label="Quitar asignación ' + esc(lbl) + '" title="Quitar">×</button>' : '') + '</span>';
          }).join('');
          h += '<tr class="' + (ign ? 'row-ignored' : '') + '"><td class="nowrap">' + esc(fdate(m.fecha)) + (m.cuenta ? '<span class="sub">Cta ' + esc(m.cuenta) + '</span>' : '') + '</td>' +
            '<td class="desc">' + esc(m.descripcion || '') + (m.payer_rut ? '<span class="sub">RUT ' + esc(m.payer_rut) + '</span>' : '') +
              (m.notes ? '<span class="sub mov-nota">' + esc(m.notes) + '</span>' : '') + '</td>' +
            '<td class="opt">' + esc(m.documento || '') + '</td>' +
            '<td class="num">' + (num(m.cargo) ? esc(clp(m.cargo)) : '') + '</td>' +
            '<td class="num">' + (ab ? '<strong>' + esc(clp(ab)) + '</strong>' : '') + '</td>' +
            '<td>' + (m.client_id ? '<a href="#/cliente/' + esc(m.client_id) + '">' + esc(m.client_short || m.client_name || clientName(m.client_id)) + '</a>' : '<span class="muted">—</span>') + '</td>' +
            '<td>' + status + (!ign && rem > 0 && list(m.sugerencias).length ? ' <span class="chip info">Hay sugerencias</span>' : '') +(allocHtml ? '<div>' + allocHtml + '</div>' : '') + '</td>' +
            '<td class="actions">' + (ab > 0 && !ign && rem > 0 ? '<button type="button" class="btn small" data-assign="' + esc(m.id) + '">Asignar</button> ' : '') +
            (ab > 0 && !ign && movAssigned(m) === 0 ? '<button type="button" class="btn small secondary" data-ignore="' + esc(m.id) + '">Ignorar</button>' : '') +
            (ign ? '<button type="button" class="btn small secondary" data-unignore="' + esc(m.id) + '">Volver a considerar</button>' : '') + '</td></tr>';
        });
        h += '</tbody>' + (movs.length > 1 ? '<tfoot><tr><td colspan="3">Totales</td><td class="num">' + esc(clp(sumCa)) + '</td><td class="num">' + esc(clp(sumAb)) + '</td><td colspan="3"></td></tr></tfoot>' : '') + '</table></div>';
        box.innerHTML = h;
        var byId = function (id) { return movs.filter(function (x) { return String(x.id) === String(id); })[0]; };
        $$('[data-assign]', box).forEach(function (b) { b.addEventListener('click', function () { openAssignDialog(byId(b.getAttribute('data-assign')), loadMovs); }); });
        $$('[data-ignore]', box).forEach(function (b) {
          b.addEventListener('click', function () {
            busy(b, true);
            api('PUT', '/api/bank/movements/' + encodeURIComponent(b.getAttribute('data-ignore')), { ignored: 1 })
              .then(function () { toast('Movimiento ignorado.', 'ok'); loadMovs(); }).catch(function (e) { busy(b, false); toastErr(e); });
          });
        });
        $$('[data-unignore]', box).forEach(function (b) {
          b.addEventListener('click', function () {
            busy(b, true);
            api('PUT', '/api/bank/movements/' + encodeURIComponent(b.getAttribute('data-unignore')), { ignored: 0 })
              .then(function () { loadMovs(); }).catch(function (e) { busy(b, false); toastErr(e); });
          });
        });
        $$('[data-unalloc]', box).forEach(function (b) {
          b.addEventListener('click', function () {
            if (!confirm('¿Quitar esta asignación? La factura volverá a quedar pendiente por ese monto.')) return;
            api('DELETE', '/api/allocations/' + encodeURIComponent(b.getAttribute('data-unalloc')))
              .then(function () { toast('Asignación quitada.', 'ok'); loadMovs(); }).catch(function (e) { toastErr(e); });
          });
        });
      };
      mvForm.addEventListener('change', loadMovs);
      mvForm.addEventListener('submit', function (e) { e.preventDefault(); loadMovs(); });
      $('[name=q]', mvForm).addEventListener('input', debounce(loadMovs, 400));

      /* --- archivos --- */
      var loadFiles = function () {
        var box = $('#filesList');
        api('GET', '/api/files').then(function (r) {
          var files = list(r, 'files').slice().sort(function (a, b) { return String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || '')); });
          box.innerHTML = '<p class="help">Si subiste una cartola equivocada, usa <strong>Deshacer</strong>: borra sus movimientos que aún no estén asignados a facturas.</p>' +
            '<div class="table-wrap"><table class="tbl-opt"><thead><tr><th scope="col">Archivo</th><th scope="col" class="opt">Tipo</th><th scope="col">Origen</th><th scope="col">Cargado</th>' +
            '<th scope="col" class="num">Movimientos</th><th scope="col" class="num opt">Nuevos</th><th scope="col" class="opt">Nota</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead><tbody>' +
            (files.length ? files.map(function (f) {
              return '<tr><td>' + esc(f.filename) + '</td><td class="opt">' + esc(f.kind || '') + '</td><td>' + (f.source === 'email' ? 'Correo' : 'Subido a mano') + '</td>' +
                '<td class="nowrap">' + esc(fdatetime(f.uploaded_at)) + '</td><td class="num">' + esc(entero(f.movimientos !== undefined ? f.movimientos : f.rows_total)) + '</td><td class="num opt">' + esc(entero(f.rows_new)) + '</td><td class="desc opt">' + esc(f.note || '') + '</td>' +
                '<td class="actions">' + (f.kind === 'cartola' ? '<button type="button" class="btn small danger" data-del-file="' + esc(f.id) + '" data-name="' + esc(f.filename) + '">Deshacer</button>' : '') + '</td></tr>';
            }).join('') : emptyRow(8, 'Todavía no se ha cargado ningún archivo.')) + '</tbody></table></div>';
          $$('[data-del-file]', box).forEach(function (b) {
            b.addEventListener('click', function () {
              if (!confirm('¿Deshacer la carga de "' + b.getAttribute('data-name') + '"?\n\nSe borrarán sus movimientos que no estén asignados a facturas. Los que ya pagan facturas se conservan.')) return;
              busy(b, true);
              api('DELETE', '/api/files/' + encodeURIComponent(b.getAttribute('data-del-file'))).then(function (r) {
                toast('Carga deshecha: ' + entero(r && r.movimientos_borrados) + ' movimiento(s) borrado(s)' +
                  (r && r.movimientos_conservados ? ', ' + entero(r.movimientos_conservados) + ' conservado(s) por tener asignaciones.' : '.'), 'ok');
                loadFiles(); loadMovs();
              }).catch(function (e) { busy(b, false); toastErr(e); });
            });
          });
        }).catch(function (e) {
          if (e.status === 401) return;
          box.innerHTML = errorRetryHtml(e, 'filesRetry');
          $('#filesRetry').addEventListener('click', loadFiles);
        });
      };

      loadMovs(); loadFiles();
    });
  }

  /* Normaliza las opciones de conciliación.
   * Acepta: [[doc,…],…] | [{documentos:[…], total, tipo},…] | {opciones:[…]}.
   * Devuelve [{docs:[{doc, amount}], total, tipo}] con el monto a asignar a cada documento. */
  function docSaldo(doc) { return isNum(doc.amount) ? num(doc.amount) : (isNum(doc.saldo) ? num(doc.saldo) : num(doc.total)); }
  function normOptions(d, limit) {
    var arr = Array.isArray(d) ? d : list(d, 'opciones', 'options', 'sugerencias', 'combinaciones', 'candidatos', 'suggestions');
    return arr.map(function (o) {
      var ds = [], total = null, tipo = '';
      if (Array.isArray(o)) ds = o;
      else if (o && typeof o === 'object') {
        var inner = o.documentos || o.documents || o.docs || o.facturas;
        if (Array.isArray(inner)) { ds = inner; total = isNum(o.total) ? num(o.total) : null; tipo = o.tipo || ''; }
        else if (o.id !== undefined || o.document_id !== undefined) ds = [o];
      }
      var docs = ds.filter(function (x) { return x && typeof x === 'object'; }).map(function (x) { return { doc: x, amount: docSaldo(x) }; });
      var sum = docs.reduce(function (s, x) { return s + x.amount; }, 0);
      // Pago parcial: el total de la opción es menor al saldo; no asignar más que lo disponible.
      var cap = [total, isNum(limit) ? num(limit) : null].filter(function (v) { return v !== null; });
      var max = cap.length ? Math.min.apply(null, cap) : null;
      if (max !== null && sum > max) {
        var left = max;
        docs.forEach(function (x) { x.amount = Math.max(0, Math.min(x.amount, left)); left -= x.amount; });
        docs = docs.filter(function (x) { return x.amount > 0; });
        sum = docs.reduce(function (s, x) { return s + x.amount; }, 0);
        if (!tipo) tipo = 'parcial';
      }
      return { docs: docs, total: sum, tipo: tipo };
    }).filter(function (o) { return o.docs.length; });
  }
  var OPT_TIPOS = { exacto: 'Coincide exacto', combinacion: 'Suma de varias facturas', parcial: 'Pago parcial', anticipo: 'Anticipo (factura emitida después del pago)' };
  function optionsHtml(opts, prefix) {
    if (!opts.length) return '<p class="muted">No hay facturas que sumen exactamente este monto. Puedes marcarlas a mano abajo.</p>';
    return '<div class="options">' + opts.map(function (o, i) {
      return '<div class="option"><div class="docs">' + (OPT_TIPOS[o.tipo] ? '<span class="sub"><strong>' + esc(OPT_TIPOS[o.tipo]) + '</strong></span>' : '') +
        o.docs.map(function (x) {
          return '<span class="alloc">' + esc(docLabel(x.doc)) + (x.doc.fecha ? ' · ' + esc(fdate(x.doc.fecha)) : '') + ' · ' + esc(clp(x.amount)) + '</span>';
        }).join('') + '<span class="sub">Suma ' + esc(clp(o.total)) + '</span></div>' +
        '<button type="button" class="btn small" data-opt="' + prefix + '-' + i + '">Usar esta opción</button></div>';
    }).join('') + '</div>';
  }
  function postAllocations(movementId, items) {
    // Una sola llamada: el servidor guarda todas o ninguna (si una falla, no queda nada a medias).
    return api('POST', '/api/allocations', {
      movement_id: +movementId,
      items: items.map(function (it) { return { document_id: +it.document_id, amount: Math.round(it.amount) }; })
    });
  }
  function bindOptions(root, opts, prefix, mov, done) {
    opts.forEach(function (o, i) {
      var b = $('[data-opt="' + prefix + '-' + i + '"]', root);
      if (!b) return;
      b.addEventListener('click', function () {
        busy(b, true, 'Asignando…');
        postAllocations(mov.id, o.docs.map(function (x) { return { document_id: docId(x.doc), amount: x.amount }; }))
          .then(function () {
            toast('Pago asignado.', 'ok');
            var card = b.closest('.card') || b.closest('.option');
            if (card && root.id === 'autoResult') card.innerHTML = '<p class="form-ok">Asignado.</p>';
            done();
          })
          .catch(function (e) { busy(b, false); toastErr(e); });
      });
    });
  }

  function openAssignDialog(m, onDone) {
    if (!m) return;
    var rem = movRemaining(m);
    var changed = false;
    var body = '<dl class="kv"><dt>Fecha</dt><dd>' + esc(fdate(m.fecha)) + '</dd><dt>Descripción</dt><dd>' + esc(m.descripcion || '—') + (m.documento ? ' · Doc ' + esc(m.documento) : '') + '</dd>' +
      (m.payer_rut ? '<dt>RUT de quien pagó</dt><dd>' + esc(m.payer_rut) + '</dd>' : '') +
      (m.notes ? '<dt>Nota</dt><dd>' + esc(m.notes) + '</dd>' : '') +
      '<dt>Monto del abono</dt><dd><strong>' + esc(clp(m.abono)) + '</strong></dd>' +
      (movAssigned(m) > 0 ? '<dt>Ya asignado</dt><dd>' + esc(clp(movAssigned(m))) + '</dd>' : '') +
      '<dt>Por asignar</dt><dd><strong>' + esc(clp(rem)) + '</strong></dd></dl>' +
      '<div class="form-grid">' + fld({ label: '¿Qué cliente hizo este pago?', name: 'client_id', id: 'asgClient', type: 'select', optionsHtml: clientOptions(m.client_id, 'Elige un cliente…'),
        help: 'Al elegirlo, el sistema recuerda que este movimiento es de ese cliente.' }) + '</div>' +
      '<h3>Sugerencias</h3><div id="asgSug"><p class="muted">Elige un cliente para ver sugerencias.</p></div>' +
      '<h3>Facturas abiertas del cliente</h3><p class="help">Marca la(s) factura(s) que paga este abono. Puedes ajustar el monto si es un pago parcial.</p>' +
      '<div id="asgDocs"><p class="muted">Elige un cliente.</p></div>' +
      '<div class="sum-line" id="asgSum" aria-live="polite"></div><div id="asgMsg"></div>' +
      '<div class="form-actions"><button type="button" class="btn danger left" id="asgIgnore">Ignorar este movimiento</button>' +
      '<button type="button" class="btn secondary" id="asgIgnoreAll" title="Útil para traspasos propios, por ejemplo TRASPASO DESDE LINEA SOBREGIRO">Ignorar todos los iguales</button>' +
      '<button type="button" class="btn secondary" data-close>Cancelar</button><button type="button" class="btn" id="asgSave" disabled>Asignar seleccionadas</button></div>';
    var dlg = openDialog('Asignar pago', body, { wide: true, onClose: function () { if (changed) onDone(); } });
    var sel = $('#asgClient', dlg), msg = $('#asgMsg', dlg);
    var openDocs = [];

    var updateSum = function () {
      var total = 0, n = 0, over = null;
      $$('input[data-doc-chk]', dlg).forEach(function (c) {
        if (!c.checked) return;
        var id = c.getAttribute('data-doc-chk');
        var amt = parseCLP($('input[data-doc-amt="' + id + '"]', dlg).value) || 0;
        n += 1; total += amt;
        var doc = openDocs.filter(function (x) { return String(x.id) === id; })[0];
        if (doc && amt > num(doc.saldo) && !over) over = doc;
      });
      var diff = rem - total;
      $('#asgSum', dlg).innerHTML = '<span>Seleccionado: ' + esc(clp(total)) + ' (' + n + ' factura' + (n === 1 ? '' : 's') + ')</span>' +
        (over ? '<span class="bad">El monto para ' + esc(docLabel(over)) + ' es mayor que lo que se debe de ella (' + esc(clp(over.saldo)) + ')</span>' :
          '<span class="' + (diff < 0 ? 'bad' : diff === 0 && n ? 'ok' : '') + '">' + (diff < 0 ? 'Te pasaste por ' + esc(clp(-diff)) : 'Queda por asignar ' + esc(clp(diff))) + '</span>');
      $('#asgSave', dlg).disabled = !n || diff < 0 || !!over;
    };

    var loadDocs = function (cid) {
      var box = $('#asgDocs', dlg);
      if (!cid) { box.innerHTML = '<p class="muted">Elige un cliente.</p>'; openDocs = []; updateSum(); return; }
      box.innerHTML = loadingHtml();
      api('GET', '/api/documents' + qs({ client_id: cid })).then(function (r) {
        openDocs = list(r, 'documents', 'documentos').filter(function (d) {
          return +d.tipo !== 61 && num(d.saldo) > 0 && ['pendiente', 'parcial', 'reclamada_sin_nc', 'cedida'].indexOf(d.estado) >= 0;
        }).sort(function (a, b) { return String(a.fecha || '').localeCompare(String(b.fecha || '')); });
        if (!openDocs.length) { box.innerHTML = '<p class="muted">Este cliente no tiene facturas con saldo pendiente.</p>'; updateSum(); return; }
        box.innerHTML = '<div class="table-wrap"><table><thead><tr><th scope="col">Pagar</th><th scope="col">Documento</th><th scope="col">Fecha</th><th scope="col">Mes servicio</th>' +
          '<th scope="col">Estado</th><th scope="col" class="num">Saldo</th><th scope="col" class="num">Monto a asignar</th></tr></thead><tbody>' +
          openDocs.map(function (d) {
            var cid2 = 'chk' + esc(d.id);
            var match = num(d.saldo) === rem;
            return '<tr class="' + (match ? 'row-highlight' : '') + '"><td><input type="checkbox" id="' + cid2 + '" data-doc-chk="' + esc(d.id) + '"></td>' +
              '<td><label for="' + cid2 + '"><strong>' + esc(docLabel(d)) + '</strong></label>' + (match ? '<span class="sub">Coincide con el monto</span>' : '') + '</td>' +
              '<td class="nowrap">' + esc(fdate(d.fecha)) + '</td><td class="nowrap">' + esc(fmes(d.servicio_mes || d.periodo)) + '</td><td>' + chip(d.estado, d) + '</td>' +
              '<td class="num">' + esc(clp(d.saldo)) + '</td>' +
              '<td class="num"><input type="text" inputmode="numeric" class="num" data-money data-doc-amt="' + esc(d.id) + '" aria-label="Monto a asignar a ' + esc(docLabel(d)) + '" value="' + esc(clp(Math.min(num(d.saldo), rem))) + '"></td></tr>';
          }).join('') + '</tbody></table></div>';
        bindMoney(box);
        $$('input[data-doc-chk], input[data-doc-amt]', box).forEach(function (el) { el.addEventListener('input', updateSum); el.addEventListener('change', updateSum); });
        updateSum();
      }).catch(function (e) { box.innerHTML = errorHtml(e); });
    };

    /* Pide sugerencias al servidor. Si el movimiento no tiene cliente, el servidor intenta reconocerlo. */
    var loadSug = function (first) {
      var box = $('#asgSug', dlg);
      box.innerHTML = loadingHtml('Buscando combinaciones…');
      api('GET', '/api/match/suggest/' + encodeURIComponent(m.id) + qs({ client_id: sel.value || m.client_id })).then(function (r) {
        var detected = r && !Array.isArray(r) ? r.client_id : null;
        if (first && !sel.value && detected) {
          sel.value = String(detected);
          if (sel.value) {
            $('#asgSug', dlg).insertAdjacentHTML('beforebegin', '<p class="form-ok" id="asgDetected">El sistema reconoció al cliente por la glosa del banco. Revisa que sea correcto.</p>');
            loadDocs(sel.value);
          }
        }
        if (!sel.value) { box.innerHTML = '<p class="muted">Elige un cliente para ver sugerencias.</p>'; return; }
        var opts = normOptions(r, rem);
        box.innerHTML = optionsHtml(opts, 'sug');
        bindOptions(box, opts, 'sug', m, function () { changed = true; dlg.close(); });
      }).catch(function (e) { box.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; });
    };

    sel.addEventListener('change', function () {
      var cid = sel.value;
      showMsg(msg, '');
      var note = $('#asgDetected', dlg);
      if (note) note.remove();
      if (String(cid || '') === String(m.client_id || '')) return;
      var prev = m.client_id;
      api('PUT', '/api/bank/movements/' + encodeURIComponent(m.id), { client_id: cid ? +cid : null })
        .then(function () { m.client_id = cid ? +cid : null; changed = true; loadSug(); loadDocs(cid); })
        .catch(function (e) { sel.value = prev || ''; showMsg(msg, e.message); });
    });

    $('#asgIgnoreAll', dlg).addEventListener('click', function () {
      if (!confirm('¿Ignorar TODOS los abonos por asignar con la glosa "' + (m.descripcion || '') + '"?\n\nÚsalo para movimientos que no son pagos de clientes (traspasos propios, sobregiro, devoluciones). Puedes volver a considerarlos uno por uno.')) return;
      api('POST', '/api/bank/movements/ignore', { descripcion: m.descripcion || '' })
        .then(function (r) { changed = true; toast(entero(r && r.ignorados) + ' movimiento(s) ignorado(s).', 'ok'); dlg.close(); })
        .catch(function (e) { showMsg(msg, e.message); });
    });
    $('#asgIgnore', dlg).addEventListener('click', function () {
      api('PUT', '/api/bank/movements/' + encodeURIComponent(m.id), { ignored: 1 })
        .then(function () { changed = true; toast('Movimiento ignorado.', 'ok'); dlg.close(); })
        .catch(function (e) { showMsg(msg, e.message); });
    });

    $('#asgSave', dlg).addEventListener('click', function () {
      var items = [];
      $$('input[data-doc-chk]', dlg).forEach(function (c) {
        if (!c.checked) return;
        var id = c.getAttribute('data-doc-chk');
        var amt = parseCLP($('input[data-doc-amt="' + id + '"]', dlg).value) || 0;
        if (amt > 0) items.push({ document_id: id, amount: amt });
      });
      if (!items.length) { showMsg(msg, 'Marca al menos una factura con monto mayor a cero.'); return; }
      var btn = $('#asgSave', dlg);
      busy(btn, true, 'Asignando…');
      postAllocations(m.id, items).then(function () {
        changed = true; toast('Pago asignado a ' + items.length + ' documento(s).', 'ok'); dlg.close();
      }).catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
    });

    loadSug(true);
    if (m.client_id) loadDocs(m.client_id);
    updateSum();
  }

  /* ======================================================================
   * 7. IVA
   * ==================================================================== */
  var IVA_FIELDS = [
    ['debito_facturas', 'IVA de facturas emitidas'],
    ['debito_nd', 'IVA de notas de débito'],
    ['debito_nc', 'IVA de notas de crédito (se resta)'],
    ['debito_total', 'Débito total (lo que se debe al SII)'],
    ['credito', 'Crédito (IVA de tus compras)'],
    ['postergado', 'IVA postergado'],
    ['impuesto_pagar', 'Impuesto a pagar']
  ];
  var ACCIONES = { descuento_f29: 'Descontar en el F29', f2117: 'Pedir devolución (F2117)' };
  var ACC_ESTADOS = [['pendiente', 'Pendiente'], ['presentado', 'Presentado'], ['aprobado', 'Aprobado'], ['rechazado', 'Rechazado'], ['aplicado', 'Aplicado / listo']];
  // Devoluciones F2117: a mano solo se decide "sin decidir" o "no se pide"; el resto lo pone la solicitud.
  var F2117_ESTADOS = [['pendiente', 'Sin decidir'], ['no_se_pide', 'No se pide (anota el motivo)']];
  var F2117_DE_SOLICITUD = { en_solicitud: 1, presentada: 1, devuelta: 1 };
  var SOL_ESTADOS = [['borrador', 'Borrador (juntando requisitos)'], ['lista', 'Lista para presentar'], ['presentada', 'Presentada al SII'],
    ['resuelta', 'Resuelta (IVA devuelto)'], ['rechazada', 'Rechazada']];
  var SOL_CHIP = { borrador: 'warn', lista: 'info', presentada: 'info', resuelta: 'ok', rechazada: 'bad' };
  var REQUISITOS_SUGERIDOS = ['Confirmar con el contador qué NC se incluyen', 'Juntar las facturas y sus NC (PDF o XML)',
    'Revisar que el IVA de esos meses esté pagado (F29)', 'Preparar el formulario 2117 en sii.cl'];

  function accionLabel(a) {
    var doc = a.factura || {};
    var nc = a.nc || {};
    var cname = (a.client_id !== undefined && a.client_id !== null ? clientName(a.client_id) : '') || a.client_name || '—';
    return cname + ' · ' + (TIPO_CORTO[+doc.tipo] || 'FA') + ' ' + (doc.folio !== undefined ? doc.folio : '?') +
      (nc.folio !== undefined ? ' · NC ' + nc.folio : '') + ' · IVA ' + clp(a.iva);
  }
  // NC sin decidir agrupadas por cliente, desmarcadas (cada solicitud suele ser de un cliente), con "Marcar todas"
  // por grupo y un resumen de cuántas NC y qué monto se van a incluir.
  function accionesCheckHtml(libres) {
    if (!libres.length) return '<p class="muted">No hay NC fuera de plazo sin decidir.</p>';
    var grupos = {}, orden = [];
    libres.forEach(function (a) {
      var k = (a.client_id !== undefined && a.client_id !== null ? clientName(a.client_id) : '') || a.client_name || '—';
      if (!grupos[k]) { grupos[k] = []; orden.push(k); }
      grupos[k].push(a);
    });
    orden.sort();
    return '<div class="fld full acc-groups"><p class="help">Marca las NC que incluye esta solicitud.</p>' + orden.map(function (k) {
      var g = grupos[k];
      return '<fieldset class="acc-check" data-acc-grupo><legend>' + esc(k) + ' <span class="muted small">(' + esc(g.length === 1 ? '1 NC' : g.length + ' NC') + ', ' +
        esc(clp(g.reduce(function (s, a) { return s + num(a.iva); }, 0))) + ')</span></legend>' +
        '<button type="button" class="btn link small" data-acc-todas>Marcar todas</button>' + g.map(function (a) {
          var id = uid('ac');
          return '<div class="fld check"><input type="checkbox" id="' + id + '" data-acc-id="' + esc(a.id) + '" data-acc-iva="' + esc(num(a.iva)) + '">' +
            '<label for="' + id + '">' + esc(accionLabel(a)) + '</label></div>';
        }).join('') + '</fieldset>';
    }).join('') + '<p class="acc-resumen" aria-live="polite">Ninguna NC marcada.</p></div>';
  }
  function bindAccionesCheck(root) {
    var res = $('.acc-resumen', root);
    function upd() {
      var cs = $$('[data-acc-id]', root).filter(function (c) { return c.checked; });
      var m = cs.reduce(function (s, c) { return s + num(c.getAttribute('data-acc-iva')); }, 0);
      if (res) res.textContent = cs.length ? 'Se incluyen ' + (cs.length === 1 ? '1 NC' : cs.length + ' NC') + ' por ' + clp(m) + ' de IVA.' : 'Ninguna NC marcada.';
    }
    $$('[data-acc-todas]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var cs = $$('[data-acc-id]', b.parentNode);
        var todas = cs.every(function (c) { return c.checked; });
        cs.forEach(function (c) { c.checked = !todas; });
        b.textContent = todas ? 'Marcar todas' : 'Desmarcar todas';
        upd();
      });
    });
    $$('[data-acc-id]', root).forEach(function (c) { c.addEventListener('change', upd); });
    upd();
  }
  function checkedIds(root) {
    return $$('[data-acc-id]', root).filter(function (c) { return c.checked; }).map(function (c) { return +c.getAttribute('data-acc-id'); });
  }

  function openSolicitudDialog(libres) {
    var dlg = openDialog('Crear solicitud de devolución (F2117)',
      '<form id="solForm" novalidate><div class="form-grid">' +
      fld({ label: 'Nombre', name: 'nombre', required: true, full: true, placeholder: 'Ej: Kyndryl 2026', help: 'Para reconocerla en la lista.' }) +
      fld({ label: 'Requisitos (uno por línea)', name: 'requisitos', type: 'textarea', full: true, value: REQUISITOS_SUGERIDOS.join('\n'),
        help: 'Cada línea queda como una tarea por cumplir. Puedes cambiarlos o agregar más después.' }) +
      accionesCheckHtml(libres) +
      fld({ label: 'Notas (opcional)', name: 'notas', type: 'textarea', full: true }) +
      '</div><div id="solMsg"></div><div class="form-actions"><button type="button" class="btn secondary" data-close>Cancelar</button>' +
      '<button type="submit" class="btn">Crear solicitud</button></div></form>', { wide: true });
    var form = $('#solForm', dlg), msg = $('#solMsg', dlg);
    bindAccionesCheck(form);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var d = readForm(form);
      if (!d.nombre) { showMsg(msg, 'Ponle un nombre a la solicitud.'); return; }
      var resumen = $('.acc-resumen', form);
      if (resumen && !confirm('Crear la solicitud «' + d.nombre + '». ' + resumen.textContent + ' ¿Seguir?')) return;
      var btn = $('button[type=submit]', form);
      busy(btn, true, 'Creando…');
      api('POST', '/api/iva/solicitudes', { nombre: d.nombre, notas: d.notas || null, requisitos: splitLines(d.requisitos), accion_ids: checkedIds(form) })
        .then(function () { dlg.close(); toast('Solicitud creada.', 'ok'); rerenderKeepScroll(); })
        .catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
    });
  }
  function splitLines(s) { return String(s || '').split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean); }

  function openAgregarAccionesDialog(sol, libres) {
    var dlg = openDialog('Agregar NC a «' + (sol.nombre || '') + '»',
      '<form id="saForm" novalidate>' + accionesCheckHtml(libres) + '<div id="saMsg"></div><div class="form-actions">' +
      '<button type="button" class="btn secondary" data-close>Cancelar</button>' +
      (libres.length ? '<button type="submit" class="btn">Agregar</button>' : '') + '</div></form>', { wide: true });
    var form = $('#saForm', dlg), msg = $('#saMsg', dlg);
    bindAccionesCheck(form);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var ids = checkedIds(form);
      if (!ids.length) { showMsg(msg, 'Marca al menos una NC.'); return; }
      var btn = $('button[type=submit]', form);
      busy(btn, true, 'Agregando…');
      api('POST', '/api/iva/solicitudes/' + encodeURIComponent(sol.id) + '/acciones', { agregar: ids })
        .then(function () { dlg.close(); toast('NC agregadas a la solicitud.', 'ok'); rerenderKeepScroll(); })
        .catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
    });
  }

  function solicitudHtml(s) {
    var editable = s.estado === 'borrador' || s.estado === 'lista';
    var est = SOL_ESTADOS.filter(function (e) { return e[0] === s.estado; })[0];
    var acts = list(s.acciones);
    var reqs = list(s.requisitos);
    var faltan = list(s.faltan).length;
    var h = '<article class="sol" data-sol="' + esc(s.id) + '"><div class="sol-head"><h3>' + esc(s.nombre || ('Solicitud ' + s.id)) + '</h3>' +
      '<span class="chip ' + (SOL_CHIP[s.estado] || 'muted') + '">' + esc(est ? est[1] : s.estado) + '</span>' +
      '<span class="sol-monto"><strong>' + esc(clp(s.monto)) + '</strong> <span class="muted">de IVA · ' + esc(acts.length === 1 ? '1 NC' : acts.length + ' NC') +
      ' · ' + esc(s.n_facturas === 1 ? '1 factura' : (s.n_facturas || 0) + ' facturas') + '</span></span></div>';
    h += '<div class="form-grid sol-form">' +
      fld({ label: 'Estado', name: 'estado', type: 'select', value: s.estado, options: SOL_ESTADOS }) +
      fld({ label: 'Fecha de presentación', name: 'fecha_presentacion', type: 'date', value: s.fecha_presentacion }) +
      fld({ label: 'Folio en el SII', name: 'folio_sii', value: s.folio_sii }) +
      fld({ label: 'Monto devuelto', name: 'monto_resuelto', type: 'money', value: s.monto_resuelto, help: 'Cuando el SII resuelva.' }) +
      fld({ label: 'Notas', name: 'notas', type: 'textarea', value: s.notas, full: true }) + '</div>' +
      '<div class="btn-row"><button type="button" class="btn small" data-sol-save="' + esc(s.id) + '">Guardar</button>' +
      (editable ? '<button type="button" class="btn small secondary" data-sol-add="' + esc(s.id) + '">Agregar NC</button>' : '') +
      (editable || s.estado === 'rechazada' ? '<button type="button" class="btn small danger" data-sol-del="' + esc(s.id) + '">Borrar solicitud</button>' : '') + '</div>';
    h += '<h4>NC incluidas</h4><div class="table-wrap"><table><thead><tr><th scope="col">Cliente</th><th scope="col">Factura</th><th scope="col">NC</th>' +
      '<th scope="col">Mes de la factura</th><th scope="col" class="num">IVA</th>' + (editable ? '<th scope="col"><span class="sr-only">Quitar</span></th>' : '') + '</tr></thead><tbody>';
    if (!acts.length) h += emptyRow(editable ? 6 : 5, 'Sin NC asignadas. Usa «Agregar NC».');
    acts.forEach(function (a) {
      h += '<tr><td>' + esc(a.cliente || '—') + '</td><td class="nowrap">' + esc((TIPO_CORTO[+a.tipo] || 'FA') + ' ' + (a.folio !== null && a.folio !== undefined ? a.folio : '?')) + '</td>' +
        '<td class="nowrap">' + (a.nc_folio ? 'NC ' + esc(a.nc_folio) + (a.nc_periodo ? '<span class="sub">' + esc(fmes(a.nc_periodo)) + '</span>' : '') : '—') + '</td>' +
        '<td class="nowrap">' + esc(fmes(a.periodo || a.periodo_origen)) + '</td><td class="num">' + esc(clp(a.iva)) + '</td>' +
        (editable ? '<td class="actions"><button type="button" class="btn link small" data-sol-quitar="' + esc(s.id) + ':' + esc(a.id) + '">Quitar</button></td>' : '') + '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<h4>Requisitos ' + (reqs.length ? '<span class="muted small">(' + (faltan ? (faltan === 1 ? 'falta 1' : 'faltan ' + faltan) : 'todos listos') + ')</span>' : '') + '</h4>' +
      '<ul class="req-list">' + (reqs.length ? reqs.map(function (t) {
        var id = uid('rq');
        return '<li class="' + (t.estado === 'hecha' ? 'hecho' : '') + '"><input type="checkbox" id="' + id + '" data-req-id="' + esc(t.id) + '"' + (t.estado === 'hecha' ? ' checked' : '') + '>' +
          '<label for="' + id + '">' + esc(t.titulo) + (t.vence ? ' <span class="muted small">(vence ' + esc(fdate(t.vence)) + ')</span>' : '') + '</label>' +
          ' <button type="button" class="btn link small" data-req-quitar="' + esc(t.id) + '">Quitar</button></li>';
      }).join('') : '<li class="muted">Sin requisitos.</li>') + '</ul>' +
      '<button type="button" class="btn link small" data-req-add="' + esc(s.id) + '">Agregar requisito</button></article>';
    return h;
  }

  /* Valores calculados desde los documentos: objeto anidado o campos "calc_*". */
  function ivaCalc(p) {
    var o = p.calculado || p.calc || p.calculated || p.desde_documentos;
    if (o && typeof o === 'object') return o;
    var out = null;
    Object.keys(p || {}).forEach(function (k) {
      if (k.indexOf('calc_') === 0) { out = out || {}; out[k.slice(5)] = p[k]; }
    });
    return out;
  }
  var IVA_ESTADO_PAGO = {
    pagado: ['Pagado', 'ok'], pagado_sin_fecha: ['Pagado (falta la fecha)', 'warn'], postergado: ['Postergado', 'info'], declarado: ['Declarado, sin pago', 'warn'],
    pendiente: ['Por declarar', 'warn'], sin_declarar: ['Sin declarar', 'muted']
  };

  function viewIva(ctx) {
    return Promise.all([
      api('GET', '/api/iva'),
      api('GET', '/api/iva/pendientes').catch(function (e) { if (e.status === 401) throw e; return { _error: e }; }),
      api('GET', '/api/documents' + qs({ estado: 'reclamada_sin_nc' })).catch(function (e) { if (e.status === 401) throw e; return []; }),
      getClients().catch(function () { return []; }),
      api('GET', '/api/iva/solicitudes').catch(function (e) { if (e.status === 401) throw e; return { _error: e }; })
    ]).then(function (res) {
      if (ctx.stale()) return;
      var periodos = list(res[0], 'periodos', 'periods').slice().sort(function (a, b) { return String(b.periodo || '').localeCompare(String(a.periodo || '')); });
      var acciones = res[1] && res[1]._error ? null : list(res[1], 'acciones', 'pendientes', 'actions');
      var sols = res[4] && res[4]._error ? null : list(res[4], 'solicitudes');
      var libres = (acciones || []).filter(function (a) { return a.accion === 'f2117' && a.estado === 'pendiente' && !a.solicitud_id; });
      var reclamadas = list(res[2], 'documents', 'documentos');
      var mesActual = monthISO(0);

      var html = pageHead('IVA', 'Seguimiento mensual del IVA: lo declarado en el F29, lo que se pagó y el IVA de facturas reclamadas que puedes recuperar.',
        '<button type="button" class="btn" id="addPerBtn">Agregar mes</button>');

      // Reclamadas sin NC: IVA en riesgo
      var riesgo = reclamadas.reduce(function (s, d) { return s + num(d.iva_en_riesgo !== undefined ? d.iva_en_riesgo : d.iva); }, 0);
      html += '<section class="card" aria-labelledby="rkTitle"><div class="card-head"><h2 id="rkTitle">IVA en riesgo: facturas reclamadas sin nota de crédito</h2><strong>' + esc(clp(riesgo)) + '</strong></div>' +
        '<p class="help">Cuando un cliente reclama una factura, igual pagaste su IVA. Para recuperarlo hay que emitir una nota de crédito (NC). Si la NC se emite a más tardar el mes siguiente al de la factura, se descuenta directo en el F29; si no, hay que pedir la devolución con el formulario 2117.</p>' +
        '<div class="table-wrap"><table><thead><tr><th scope="col">Cliente</th><th scope="col">Factura</th><th scope="col">Fecha</th><th scope="col" class="num">Total</th><th scope="col" class="num">IVA</th><th scope="col">Plazo para descontar en F29</th></tr></thead><tbody>';
      if (!reclamadas.length) html += emptyRow(6, 'No hay facturas reclamadas pendientes de NC.');
      reclamadas.forEach(function (d) {
        var per = d.periodo || String(d.fecha || '').slice(0, 7);
        var limite = addMonths(per, 1);
        var plazo;
        if (!limite) plazo = '—';
        else if (limite === mesActual) plazo = '<span class="chip bad">¡Este mes es el último! (' + esc(fmes(limite)) + ')</span>';
        else if (limite < mesActual) plazo = '<span class="chip muted">Vencido: usar F2117</span>';
        else plazo = '<span class="chip warn">Hasta ' + esc(fmes(limite)) + '</span>';
        html += '<tr><td>' + (d.client_id ? '<a href="#/cliente/' + esc(d.client_id) + '?doc=' + esc(d.id) + '">' + esc(d.client_short || d.client_name || clientName(d.client_id)) + '</a>' : '—') + '</td>' +
          '<td class="nowrap">' + esc(docLabel(d)) + '</td><td class="nowrap">' + esc(fdate(d.fecha)) + '</td><td class="num">' + esc(clp(d.total)) + '</td><td class="num"><strong>' + esc(clp(d.iva)) + '</strong></td><td>' + plazo + '</td></tr>';
      });
      html += '</tbody></table></div></section>';

      // Acciones pendientes
      // trámites cerrados: aplicados en el F29 y devoluciones F2117 ya devueltas o que no se piden
      var CERRADOS = { aplicado: 1, devuelta: 1, no_se_pide: 1 };
      var nAplic = (acciones || []).filter(function (a) { return CERRADOS[a.estado]; }).length;
      html += '<section class="card" aria-labelledby="acTitle"><div class="card-head"><h2 id="acTitle">Trámites de IVA por notas de crédito</h2>' +
        (nAplic ? '<div class="fld check"><input type="checkbox" id="hideApl" checked><label for="hideApl">Ocultar los ya cerrados (' + esc(nAplic) + ')</label></div>' : '') + '</div>' +
        '<p class="help">Cada nota de crédito de una factura reclamada genera un trámite: descontar el IVA en el F29 o pedir la devolución (F2117). Actualiza el estado cuando avances.</p>';
      if (acciones === null) html += errorHtml(res[1]._error);
      else {
        html += '<div class="table-wrap"><table><thead><tr><th scope="col">Cliente</th><th scope="col">Documento</th><th scope="col" class="num">IVA</th><th scope="col">Qué hacer</th>' +
          '<th scope="col">Mes origen</th><th scope="col">Mes en que se aplica</th><th scope="col">Estado</th><th scope="col">Notas</th><th scope="col"><span class="sr-only">Guardar</span></th></tr></thead><tbody>';
        if (!acciones.length) html += emptyRow(9, 'No hay trámites de IVA registrados.');
        acciones.forEach(function (a) {
          var doc = a.factura || a.document || a.documento || {};
          if (!a.nc_folio && a.nc && a.nc.folio !== undefined) a.nc_folio = a.nc.folio;
          var folio = a.folio !== undefined ? a.folio : (a.document_folio !== undefined ? a.document_folio : doc.folio);
          var tipo = a.tipo !== undefined ? a.tipo : (doc.tipo !== undefined ? doc.tipo : 33);
          var cid = a.client_id !== undefined ? a.client_id : doc.client_id;
          var cname = (cid !== undefined && cid !== null ? clientName(cid) : "") || a.client_name || a.cliente || doc.client_name;
          var sid = uid('ae'), nid = uid('an');
          html += '<tr' + (CERRADOS[a.estado] ? ' class="row-aplicado hidden"' : '') + '><td>' + esc(cname || '—') + '</td><td class="nowrap">' + (folio !== undefined ? esc((TIPO_CORTO[+tipo] || '') + ' ' + folio) : '#' + esc(a.document_id)) +
            (a.nc_folio ? '<span class="sub">NC ' + esc(a.nc_folio) + '</span>' : '') + '</td>' +
            '<td class="num">' + esc(clp(a.iva)) + '</td><td>' + esc(ACCIONES[a.accion] || a.accion || '') + '</td>' +
            '<td class="nowrap">' + esc(fmes(a.periodo_origen)) + '</td><td class="nowrap">' + esc(fmes(a.periodo_aplica)) + '</td>' +
            '<td>' + estadoAccionHtml(a, sid) + '</td>' +
            '<td><label class="sr-only" for="' + nid + '">Notas</label><input type="text" id="' + nid + '" data-act-notes="' + esc(a.id) + '" value="' + esc(a.notes || '') + '"></td>' +
            '<td class="actions"><button type="button" class="btn small" data-act-save="' + esc(a.id) + '">Guardar</button></td></tr>';
        });
        html += '</tbody></table></div>';
      }
      html += '</section>';

      // Solicitudes de devolución (F2117)
      var montoLibres = libres.reduce(function (s, a) { return s + num(a.iva); }, 0);
      html += '<section class="card" aria-labelledby="solTitle"><div class="card-head"><h2 id="solTitle">Solicitudes de devolución (F2117)</h2>' +
        '<button type="button" class="btn" id="newSolBtn">Crear solicitud</button></div>' +
        '<p class="help">Agrupa las NC emitidas fuera de plazo cuyo IVA se va a pedir de vuelta al SII con el formulario 2117. Los requisitos son tareas: márcalos a medida que los completes. ' +
        'Al pasar la solicitud a «Presentada» sus NC quedan como presentadas; al pasarla a «Resuelta», como devueltas. Si el SII la rechaza, sus NC vuelven a quedar sin decidir.</p>' +
        (libres.length ? '<p class="help warn">' + esc(libres.length === 1 ? 'Hay 1 NC fuera de plazo sin decidir' : 'Hay ' + libres.length + ' NC fuera de plazo sin decidir') +
          ' (' + esc(clp(montoLibres)) + ' de IVA): agrégalas a una solicitud o márcalas «No se pide» en la tabla de trámites (se te pedirá el motivo).</p>' : '');
      if (sols === null) html += errorHtml(res[4]._error);
      else if (!sols.length) html += '<p class="muted">Aún no hay solicitudes.</p>';
      else html += sols.map(solicitudHtml).join('');
      html += '</section>';

      // Períodos
      html += '<section class="card" aria-labelledby="pdTitle"><h2 id="pdTitle">Meses (F29)</h2>' +
        '<p class="help">Débito = IVA de tus ventas. Crédito = IVA de tus compras. El F29 se paga hasta el día 20 del mes siguiente. Usa <strong>Editar</strong> para anotar lo que declaraste y pagaste.</p>' +
        '<div class="table-wrap"><table class="tbl-opt"><thead><tr><th scope="col">Mes</th><th scope="col" class="num">Débito facturas</th><th scope="col" class="num opt">NC (resta)</th><th scope="col" class="num opt">ND</th>' +
        '<th scope="col" class="num">Débito total</th><th scope="col" class="num opt">Crédito</th><th scope="col" class="num opt">Postergado</th><th scope="col" class="num">A pagar</th>' +
        '<th scope="col" class="num">Pagado</th><th scope="col">Fecha pago</th><th scope="col">Estado</th><th scope="col"><span class="sr-only">Editar</span></th></tr></thead><tbody>';
      if (!periodos.length) html += emptyRow(12, 'Sin meses registrados. Se llenan al importar documentos o con "Agregar mes".');
      periodos.forEach(function (p) {
        var calc = ivaCalc(p);
        var aPagar = isNum(p.impuesto_pagar) ? num(p.impuesto_pagar) : null;
        var st;
        if (p.estado_pago && IVA_ESTADO_PAGO[p.estado_pago]) {
          var ep = IVA_ESTADO_PAGO[p.estado_pago];
          st = '<span class="chip ' + ep[1] + '">' + esc(ep[0]) + '</span>';
          if (p.estado_pago === 'pagado' && aPagar !== null && isNum(p.pagado_monto) && num(p.pagado_monto) < aPagar) st = '<span class="chip warn">Pagado en parte</span>';
        } else if (p.pagado_fecha || num(p.pagado_monto) > 0) st = (aPagar !== null && num(p.pagado_monto) < aPagar) ? '<span class="chip warn">Pagado en parte</span>' : '<span class="chip ok">Pagado</span>';
        else if (num(p.postergado) > 0) st = '<span class="chip info">Postergado</span>';
        else if (p.f29_folio) st = '<span class="chip warn">Declarado, sin pago</span>';
        else st = '<span class="chip muted">Sin declarar</span>';
        if (p.pagado_por === 'banco') st += '<span class="sub">Pago encontrado en la cartola</span>';
        else if (p.pagado_por === 'tarea') {
          st += '<span class="sub">Marcado como pagado en «Qué hacer»</span>' + (p.giro_tarea_id ?
            '<button type="button" class="btn link small" data-tarea-id="' + esc(p.giro_tarea_id) + '" data-tarea-estado="pendiente"' +
            ' data-tarea-confirm="¿Volver a marcar este IVA como impago? El aviso de pago vuelve a aparecer en «Qué hacer».">No está pagado</button>' : '');
        }
        var diff = '';
        var hasDiff = isNum(p.diferencia) ? num(p.diferencia) !== 0 :
          (calc && isNum(calc.debito_total) && isNum(p.debito_total) && num(calc.debito_total) !== num(p.debito_total));
        if (hasDiff && calc && isNum(calc.debito_total)) {
          diff = '<span class="sub" title="Lo declarado no coincide con los documentos cargados"><span class="chip warn">Distinto</span> Según documentos: ' + esc(clp(calc.debito_total)) + '</span>';
        }
        var calcOnly = p.declarado === false;
        var cell = function (k) {
          var v = p[k];
          var sign = k === 'debito_nc' ? -1 : 1;  // las NC restan
          var show = function (x) { return isNum(x) ? clp(sign * Math.abs(num(x))) : clp(x); };
          if ((!isNum(v) || (calcOnly && k.indexOf('debito') === 0)) && calc && isNum(calc[k])) return '<span class="muted" title="Calculado desde los documentos (aún no declarado)">' + esc(show(calc[k])) + '</span>';
          return esc(show(v));
        };
        html += '<tr><td class="nowrap"><strong>' + esc(fmes(p.periodo)) + '</strong>' + (p.f29_folio ? '<span class="sub">F29 ' + esc(p.f29_folio) + '</span>' : '') + '</td>' +
          '<td class="num">' + cell('debito_facturas') + '</td><td class="num opt">' + cell('debito_nc') + '</td><td class="num opt">' + cell('debito_nd') + '</td>' +
          '<td class="num">' + cell('debito_total') + diff + '</td><td class="num opt">' + cell('credito') + '</td><td class="num opt">' + cell('postergado') + '</td>' +
          '<td class="num">' + cell('impuesto_pagar') + (p.giro_vence ? '<span class="sub">Vence ' + esc(fdate(p.giro_vence)) + '</span>' : '') + '</td>' +
          '<td class="num">' + esc(clp(p.pagado_monto)) + '</td><td class="nowrap">' + esc(fdate(p.pagado_fecha)) + '</td><td>' + st + '</td>' +
          '<td class="actions"><button type="button" class="btn small secondary" data-per="' + esc(p.periodo) + '">Editar</button></td></tr>';
      });
      html += '</tbody></table></div></section>';
      viewEl.innerHTML = html;

      $$('[data-per]', viewEl).forEach(function (b) {
        b.addEventListener('click', function () {
          var per = b.getAttribute('data-per');
          openIvaDialog(periodos.filter(function (x) { return x.periodo === per; })[0]);
        });
      });
      $('#addPerBtn').addEventListener('click', function () { openIvaDialog(null); });
      var hideApl = $('#hideApl');
      if (hideApl) hideApl.addEventListener('change', function () {
        $$('tr.row-aplicado', viewEl).forEach(function (tr) { tr.classList.toggle('hidden', hideApl.checked); });
      });
      $$('[data-act-save]', viewEl).forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-act-save');
          var sel = $('[data-act-estado="' + id + '"]', viewEl);
          var body = { notes: $('[data-act-notes="' + id + '"]', viewEl).value.trim() || null };
          if (sel) body.estado = sel.value;
          var orig = (acciones || []).filter(function (x) { return String(x.id) === String(id); })[0] || {};
          if (body.estado === 'no_se_pide' && orig.estado !== 'no_se_pide' && (body.notes || '') === String(orig.notes || '').trim()) {
            // la nota precargada la escribe el sistema: el motivo se pide aparte
            var motivo = window.prompt('¿Por qué no se pide de vuelta este IVA? (por ejemplo: "El contador lo deja en el F29")', '');
            if (motivo === null) return;
            motivo = motivo.trim();
            if (!motivo) { toast('Anota el motivo por el que no se pide.', 'bad'); return; }
            body.notes = motivo;
          }
          busy(b, true);
          api('PUT', '/api/iva/actions/' + encodeURIComponent(id), body)
            .then(function () { busy(b, false); toast('Trámite actualizado.', 'ok'); rerenderKeepScroll(); })
            .catch(function (e) { busy(b, false); toastErr(e); });
        });
      });
      bindMoney(viewEl);
      var solById = {};
      (sols || []).forEach(function (s) { solById[String(s.id)] = s; });
      $('#newSolBtn').addEventListener('click', function () { openSolicitudDialog(libres); });
      $$('[data-sol-add]', viewEl).forEach(function (b) {
        b.addEventListener('click', function () { openAgregarAccionesDialog(solById[b.getAttribute('data-sol-add')], libres); });
      });
      $$('[data-sol-save]', viewEl).forEach(function (b) {
        b.addEventListener('click', function () {
          var sid = b.getAttribute('data-sol-save'), s = solById[sid];
          var d = readForm($('[data-sol="' + sid + '"] .sol-form', viewEl));
          if (d.estado === 'rechazada' && s.estado !== 'rechazada' &&
            !confirm('Al marcarla rechazada, sus NC vuelven a quedar sin decidir (se anota en las notas cuáles incluía). ¿Seguir?')) return;
          busy(b, true, 'Guardando…');
          api('PATCH', '/api/iva/solicitudes/' + encodeURIComponent(sid), {
            estado: d.estado, fecha_presentacion: d.fecha_presentacion || null, folio_sii: d.folio_sii || null,
            monto_resuelto: d.monto_resuelto, notas: d.notas || null
          }).then(function () { toast('Solicitud actualizada.', 'ok'); rerenderKeepScroll(); })
            .catch(function (e) { busy(b, false); toastErr(e); });
        });
      });
      $$('[data-sol-del]', viewEl).forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm('¿Borrar esta solicitud? Sus NC vuelven a quedar sin decidir y se borran sus requisitos.')) return;
          busy(b, true);
          api('DELETE', '/api/iva/solicitudes/' + encodeURIComponent(b.getAttribute('data-sol-del')))
            .then(function () { toast('Solicitud borrada.', 'ok'); rerenderKeepScroll(); })
            .catch(function (e) { busy(b, false); toastErr(e); });
        });
      });
      $$('[data-sol-quitar]', viewEl).forEach(function (b) {
        b.addEventListener('click', function () {
          var p = b.getAttribute('data-sol-quitar').split(':');
          busy(b, true);
          api('POST', '/api/iva/solicitudes/' + encodeURIComponent(p[0]) + '/acciones', { quitar: [+p[1]] })
            .then(function () { toast('NC quitada de la solicitud.', 'ok'); rerenderKeepScroll(); })
            .catch(function (e) { busy(b, false); toastErr(e); });
        });
      });
      $$('[data-req-id]', viewEl).forEach(function (c) {
        c.addEventListener('change', function () {
          c.disabled = true;
          api('PATCH', '/api/tareas/' + encodeURIComponent(c.getAttribute('data-req-id')), { estado: c.checked ? 'hecha' : 'pendiente' })
            .then(function () { rerenderKeepScroll(); })
            .catch(function (e) { c.disabled = false; c.checked = !c.checked; toastErr(e); });
        });
      });
      $$('[data-req-quitar]', viewEl).forEach(function (b) {
        b.addEventListener('click', function () {
          busy(b, true);
          api('PATCH', '/api/tareas/' + encodeURIComponent(b.getAttribute('data-req-quitar')), { estado: 'descartada' })
            .then(function () { toast('Requisito quitado.', 'ok'); rerenderKeepScroll(); })
            .catch(function (e) { busy(b, false); toastErr(e); });
        });
      });
      $$('[data-req-add]', viewEl).forEach(function (b) {
        b.addEventListener('click', function () { openTareaDialog({ solicitud_id: +b.getAttribute('data-req-add') }); });
      });
    });
  }

  // Estado de un trámite de IVA: las devoluciones F2117 muestran si están en una solicitud, presentadas, devueltas o
  // si se decidió no pedirlas; a mano solo se elige "sin decidir" o "no se pide".
  function estadoAccionHtml(a, sid) {
    if (a.accion === 'f2117' && F2117_DE_SOLICITUD[a.estado]) {
      return '<span class="chip ' + (a.estado === 'devuelta' ? 'ok' : 'info') + '">' + esc(a.estado_texto || a.estado) + '</span>';
    }
    var opts = a.accion === 'f2117' ? F2117_ESTADOS.slice() : ACC_ESTADOS.slice();
    if (!opts.some(function (e) { return e[0] === a.estado; })) opts.push([a.estado, a.estado_texto || a.estado]);
    return '<label class="sr-only" for="' + sid + '">Estado</label><select id="' + sid + '" data-act-estado="' + esc(a.id) + '">' +
      opts.map(function (e) { return '<option value="' + esc(e[0]) + '"' + (e[0] === a.estado ? ' selected' : '') + '>' + esc(e[1]) + '</option>'; }).join('') + '</select>';
  }

  function openIvaDialog(p) {
    var isNew = !p;
    p = p || {};
    var calc = ivaCalc(p) || {};
    var body = '<form id="ivaForm" novalidate><div class="form-grid">' +
      (isNew ? fld({ label: 'Mes', name: 'periodo', type: 'month', value: monthISO(-1), required: true }) : '') +
      IVA_FIELDS.map(function (f) {
        // Si el mes no está declarado, el servidor rellena el débito con lo calculado: no lo proponemos como declarado.
        var val = p.declarado === false && f[0].indexOf('debito') === 0 ? '' : p[f[0]];
        return fld({ label: f[1], name: f[0], type: 'money', value: val, help: isNum(calc[f[0]]) ? 'Según documentos: ' + clp(calc[f[0]]) : '' });
      }).join('') +
      fld({ label: 'Folio del F29', name: 'f29_folio', value: p.f29_folio }) +
      fld({ label: 'Fecha de presentación F29', name: 'f29_fecha', type: 'date', value: p.f29_fecha }) +
      fld({ label: 'Vencimiento del giro', name: 'giro_vence', type: 'date', value: p.giro_vence, help: 'Si postergaste el IVA, hasta cuándo hay plazo para pagarlo.' }) +
      fld({ label: 'Fecha en que pagaste', name: 'pagado_fecha', type: 'date', value: p.pagado_fecha }) +
      fld({ label: 'Monto pagado', name: 'pagado_monto', type: 'money', value: p.pagado_monto }) +
      fld({ label: 'Notas', name: 'notes', type: 'textarea', value: p.notes, full: true }) +
      '</div><div id="ivaMsg"></div><div class="form-actions"><button type="button" class="btn secondary" data-close>Cancelar</button><button type="submit" class="btn">Guardar</button></div></form>';
    var saved = false;
    var dlg = openDialog(isNew ? 'Agregar mes de IVA' : 'IVA de ' + fmesLargo(p.periodo), body, { wide: true, onClose: function () { if (saved) render(); } });
    var form = $('#ivaForm', dlg), msg = $('#ivaMsg', dlg);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = readForm(form);
      var per = isNew ? f.periodo : p.periodo;
      if (!/^\d{4}-\d{2}$/.test(per || '')) { showMsg(msg, 'Elige el mes.'); return; }
      var payload = {};
      IVA_FIELDS.forEach(function (x) { payload[x[0]] = f[x[0]]; });
      ['f29_folio', 'f29_fecha', 'giro_vence', 'pagado_fecha', 'notes'].forEach(function (k) { payload[k] = f[k] || null; });
      payload.pagado_monto = f.pagado_monto;
      if (num(payload.pagado_monto) > 0 && !payload.pagado_fecha &&
          !confirm('Escribiste un monto pagado sin la fecha de pago. ¿Guardar igual? (El mes quedará como "Pagado, falta la fecha").')) return;
      var btn = $('button[type=submit]', form);
      busy(btn, true, 'Guardando…');
      api('PUT', '/api/iva/' + encodeURIComponent(per), payload)
        .then(function () { saved = true; toast('IVA de ' + fmesLargo(per) + ' guardado.', 'ok'); dlg.close(); })
        .catch(function (e) { busy(btn, false); showMsg(msg, e.message); });
    });
  }

  /* ======================================================================
   * 8. Ajustes
   * ==================================================================== */
  function secretField(label, name, value, help) {
    var set = value === '***' || (value && value !== '');
    var id = uid('f');
    return '<div class="fld"><label for="' + id + '">' + esc(label) + '</label>' +
      '<input type="password" id="' + id + '" name="' + esc(name) + '" value="" autocomplete="new-password" data-secret' +
      (set ? ' placeholder="•••••• (guardada; escribe para cambiarla)"' : '') + '>' +
      (help ? '<small>' + esc(help) + '</small>' : '') +
      (set ? '<label class="inline-check"><input type="checkbox" data-clear-secret="' + esc(name) + '"> Quitar la clave guardada</label>' : '') + '</div>';
  }

  function settingsStatus(s) {
    var parts = [];
    if (s.smtp_configurado !== undefined) parts.push(s.smtp_configurado ? '<span class="chip ok">Envío de correo configurado</span>' : '<span class="chip warn">Envío de correo sin configurar</span>');
    if (s.imap_configurado !== undefined) parts.push(s.imap_configurado ? '<span class="chip ok">Lectura de correo configurada</span>' : '<span class="chip warn">Lectura de correo sin configurar</span>');
    var lp = s.email_last_poll;
    var last = '';
    if (lp && typeof lp === 'object') {
      var errs = jsonList(lp.errors);
      last = '<p class="small muted">Última revisión del correo: ' + esc(fdatetime(lp.fecha)) +
        (isNum(lp.revisados) ? ' · ' + esc(entero(lp.revisados)) + ' correo(s) revisado(s)' : '') +
        (isNum(lp.movimientos_nuevos) ? ' · ' + esc(entero(lp.movimientos_nuevos)) + ' movimiento(s) nuevo(s)' : '') +
        (errs.length ? ' · <span class="chip bad">Error</span> ' + esc(errs.join(' · ')) : '') + '</p>';
    }
    if (s.admin_email) last += '<p class="small muted">Los correos de prueba se envían a ' + esc(s.admin_email) + '.</p>';
    return (parts.length ? '<p class="tag-list">' + parts.join('') + '</p>' : '') + last;
  }

  /* Resultado de la última sincronización con el Registro de Compras y Ventas del SII (facturas emitidas). */
  function siiVentasHtml(v) {
    if (!v || typeof v !== 'object') return '<p class="small muted">Registro de Ventas del SII: aún no se sincroniza.</p>';
    var errs = list(v.errores), pers = list(v.periodos).map(fmes).join(' y ');
    var h = '<div class="sii-ventas"><h3>Registro de Ventas del SII</h3><p class="small' + (v.ok ? ' muted' : '') + '">Última sincronización: ' +
      esc(fdatetime(v.fin || v.fecha)) + (pers ? ' (' + esc(pers) + ')' : '') + ' · ' +
      (v.ok ? '<span class="chip ok">OK</span>' : '<span class="chip bad">Con errores</span>' +
        (v.ultima_ok ? ' (última buena: ' + esc(fdatetime(v.ultima_ok)) + ')' : '')) + ' · ' +
      esc(entero(v.filas)) + ' documento(s) leído(s) · ' + esc(entero(v.nuevos)) + ' nuevo(s) en TX · ' + esc(entero(v.actualizados)) + ' actualizado(s)' +
      (num(v.clientes_nuevos) ? ' · ' + esc(entero(v.clientes_nuevos)) + ' cliente(s) nuevo(s)' : '') +
      ' · ' + esc(entero(v.aceptadas_nuevas)) + ' aceptada(s) y ' + esc(entero(v.reclamadas_nuevas)) + ' reclamada(s) nuevas' +
      (num(v.reclamadas_anuladas) ? ' · ' + esc(entero(v.reclamadas_anuladas)) + ' reclamada(s) ya anulada(s) con su NC (sin aviso)' : '') + '</p>';
    if (errs.length) h += '<ul class="small text-bad">' + errs.slice(0, 8).map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>';
    var nd = list(v.nuevos_docs);
    if (nd.length) h += '<p class="small">Agregados desde el SII: ' + nd.slice(0, 20).map(function (x) {
      return esc(docLabel(x) + (x.cliente ? ' (' + x.cliente + ')' : ''));
    }).join(', ') + (nd.length > 20 ? '…' : '') + '. Completa su glosa y mes de servicio si hace falta.</p>';
    var noSii = list(v.no_en_sii);
    if (noSii.length) h += '<p class="small text-bad">Están en TX pero no en el Registro de Ventas del SII (revisa si se emitieron): ' +
      noSii.map(function (x) { return esc(docLabel(x)); }).join(', ') + '.</p>';
    var distinto = list(v.cliente_distinto);
    if (distinto.length) h += '<p class="small text-bad">Cliente distinto al del SII (no se cambió; revisa el cliente cargado en TX): ' + distinto.map(function (x) {
      return esc(docLabel(x) + ': TX ' + (x.cliente_tx || '') + ' (' + (x.rut_tx || '') + ') / SII ' + (x.cliente_sii || '') + ' (' + (x.rut_sii || '') + ')');
    }).join(' · ') + '.</p>';
    var dif = list(v.diferencias);
    if (dif.length) h += '<p class="small text-bad">Total distinto al del SII (no se cambió): ' + dif.map(function (x) {
      return esc(docLabel(x) + ': TX ' + clp(x.total_tx) + ' / SII ' + clp(x.total_sii));
    }).join(' · ') + '.</p>';
    return h + '</div>';
  }

  /* SII · monitoreo de reclamos: certificado digital (.pfx/.p12 + clave), opciones y última revisión. */
  function siiSectionHtml(st) {
    var c = st.certificado || null;
    var horas = (st.horas || []).join(' y ');
    var h = '<p class="help">Con el certificado digital (archivo .pfx o .p12 y su clave), TX entra solo al SII ' +
      (horas ? 'a las ' + esc(horas) + ' (hora de Chile)' : 'dos veces al día') + ' y revisa si algún cliente reclamó las facturas de los últimos ' +
      esc(entero(st.dias)) + ' días. Antes lee el Registro de Compras y Ventas del SII (mes actual y anterior): agrega a TX las facturas, notas de crédito y de débito emitidas que falten ' +
      '(con su cliente por RUT; no cambia glosas, meses de servicio ni montos ya cargados) y marca cuáles aceptó o reclamó el cliente. ' +
      'Si encuentra un reclamo, marca la factura como reclamada, te lo avisa en "Qué hacer" y te manda un correo. ' +
      'El titular del certificado debe ser representante legal o usuario autorizado de BizNet en el SII. El certificado y su clave se guardan cifrados: nunca se muestran ni van en los respaldos.</p>';
    var chips = [];
    if (!st.configurado || !c) chips.push('<span class="chip warn">Sin certificado</span>');
    else if (c.vencido) chips.push('<span class="chip bad">Certificado vencido</span>');
    else if (isNum(c.dias_para_vencer) && Number(c.dias_para_vencer) <= 30) chips.push('<span class="chip warn">El certificado vence en ' + esc(entero(c.dias_para_vencer)) + ' días</span>');
    else chips.push('<span class="chip ok">Certificado cargado</span>');
    if (st.configurado) chips.push(st.habilitado ? '<span class="chip ok">Revisión automática activa</span>' : '<span class="chip warn">Revisión automática desactivada</span>');
    if (num(st.alertas_no_vistas)) chips.push('<span class="chip bad">' + esc(entero(st.alertas_no_vistas)) + ' reclamo(s) sin ver</span>');
    h += '<p class="tag-list">' + chips.join('') + '</p>';
    if (st.llave && st.llave.aviso && st.configurado) h += '<p class="help warn">' + esc(st.llave.aviso) + '</p>';
    if (c) {
      h += '<dl class="kv"><dt>Titular</dt><dd>' + esc(c.titular || '—') + '</dd>' +
        '<dt>RUT del titular</dt><dd>' + esc(c.rut || 'no viene en el certificado') + '</dd>' +
        '<dt>Emitido por</dt><dd>' + esc(c.emisor || '—') + '</dd>' +
        '<dt>Vigente</dt><dd>desde ' + esc(fdate(c.desde)) + ' hasta el <strong>' + esc(fdate(c.vence)) + '</strong></dd>' +
        '<dt>Cargado</dt><dd>' + esc(fdatetime(c.subido)) + (c.subido_por ? ' por ' + esc(c.subido_por) : '') + '</dd></dl>';
    }
    var u = st.ultima;
    if (u && typeof u === 'object') {
      var errs = jsonList(u.errors);
      h += '<p class="small muted">Última revisión: ' + esc(fdatetime(u.fin || u.fecha)) + (u.manual ? ' (manual)' : ' (automática)') +
        ' · ' + esc(entero(u.revisadas)) + ' factura(s) revisada(s) · ' + esc(entero(u.nuevas_reclamadas)) + ' reclamo(s) nuevo(s)' +
        (u.correo && u.correo !== 'enviado' ? ' · ' + esc(u.correo) : '') +
        (num(u.errores) ? ' · <span class="chip bad">' + esc(entero(u.errores)) + ' error(es)</span> ' + esc(errs.join(' · ')) : '') + '</p>';
    }
    h += siiVentasHtml(st.ventas);
    if (st.en_curso) h += '<p class="small muted">Hay una revisión en curso…</p>';
    if (st.proxima) h += '<p class="small muted">Próxima revisión automática: ' + esc(fdatetime(st.proxima)) +
      (st.automatico === false ? ' (la revisión automática está apagada en este servidor)' : '') + '.</p>';
    if (!st.es_admin) {
      h += '<p class="help">Solo la cuenta administradora puede subir el certificado o cambiar estas opciones.</p>';
    } else {
      h += '<div class="split"><form id="siiCertForm" novalidate><h3>' + (c ? 'Reemplazar certificado' : 'Subir certificado') + '</h3>' +
        fld({ label: 'Archivo del certificado (.pfx o .p12)', name: 'file', type: 'file', attrs: 'accept=".pfx,.p12,application/x-pkcs12"' }) +
        fld({ label: 'Clave del certificado', name: 'password', type: 'password', attrs: 'autocomplete="off"' }) +
        '<div class="form-actions">' + (c ? '<button type="button" class="btn danger left" id="siiDelBtn">Eliminar certificado</button>' : '') +
        '<button type="submit" class="btn">Validar y guardar</button></div><div id="siiCertMsg" aria-live="polite"></div></form>' +
        '<form id="siiOptForm" novalidate><h3>Opciones</h3><div class="form-grid">' +
        fld({ label: 'Revisar automáticamente', name: 'habilitado', type: 'checkbox', value: st.habilitado ? 1 : 0 }) +
        fld({ label: 'Horas de revisión (hora de Chile)', name: 'horas', value: (st.horas || []).join(', '), placeholder: '08:30, 17:30', help: 'Formato HH:MM, separadas por coma (máximo 4).' }) +
        fld({ label: 'Revisar facturas de los últimos (días)', name: 'dias', type: 'number', value: st.dias, attrs: 'min="1" max="120" step="1"' }) +
        fld({ label: 'Correo de aviso', name: 'email', type: 'email', value: st.email, placeholder: st.email_destino || '',
          help: 'Vacío = correo del administrador' + (st.email_destino ? ' (' + st.email_destino + ')' : '') + '.' + (st.smtp_configurado ? '' : ' Ojo: el envío de correo (SMTP) aún no está configurado.') }) +
        '</div><div class="form-actions"><button type="button" class="btn secondary" id="siiRunBtn"' + (st.configurado ? '' : ' disabled') + '>Revisar ahora</button>' +
        '<button type="submit" class="btn">Guardar opciones</button></div><div id="siiOptMsg" aria-live="polite"></div></form></div>';
    }
    var al = list(st.alertas, 'alertas');
    if (al.length) {
      h += '<h3>Reclamos detectados</h3><ul class="alerts">' + al.map(function (a) {
        var lvl = a.vista ? 'Visto' : (a.resuelta ? 'Resuelto' : 'Nuevo');
        return '<li class="alert ' + (a.vista || a.resuelta ? 'info' : 'roja') + '"><span><span class="lvl">' + lvl + '</span>' + esc(a.texto) +
          (a.resuelta && a.motivo ? ' <span class="muted">(' + esc(a.motivo) + ')</span>' : '') + '</span>' +
          (a.vista ? '' : '<button type="button" class="btn small secondary" data-sii-vista="' + esc(a.id) + '">Marcar como vista</button>') + '</li>';
      }).join('') + '</ul>';
    }
    return h;
  }

  function loadSii() {
    var box = $('#siiBody');
    if (!box) return;
    api('GET', '/api/sii/monitor').then(function (st) { showSii(st || {}); })
      .catch(function (e) { if (e.status !== 401 && $('#siiBody')) $('#siiBody').innerHTML = errorHtml(e); });
  }

  function showSii(st, msgId, msg, ok) {
    var box = $('#siiBody');
    if (!box) return;
    box.innerHTML = siiSectionHtml(st);
    if (msgId && $(msgId)) showMsg($(msgId), msg, ok);
    var cf = $('#siiCertForm');
    if (cf) cf.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var inp = $('input[type=file]', cf), pw = $('[name=password]', cf), mb = $('#siiCertMsg');
      if (!inp.files || !inp.files.length) { showMsg(mb, 'Elige el archivo del certificado (.pfx o .p12).'); return; }
      if (!pw.value) { showMsg(mb, 'Escribe la clave del certificado.'); return; }
      var fd = new FormData();
      fd.append('file', inp.files[0], inp.files[0].name);
      fd.append('password', pw.value);
      var btn = $('button[type=submit]', cf);
      busy(btn, true, 'Validando…');
      api('POST', '/api/sii/certificado', fd).then(function (st2) {
        pw.value = '';
        showSii(st2 || {}, '#siiCertMsg', 'Certificado válido y guardado' + (st2 && st2.certificado ? ': ' + st2.certificado.titular + ', vence el ' + fdate(st2.certificado.vence) : '') + '.', true);
      }).catch(function (e) { busy(btn, false); pw.value = ''; showMsg(mb, e.message); });
    });
    var del = $('#siiDelBtn');
    if (del) del.addEventListener('click', function () {
      if (!confirm('¿Eliminar el certificado digital guardado? La revisión de reclamos en el SII se detiene hasta que subas otro.')) return;
      busy(del, true, 'Eliminando…');
      api('DELETE', '/api/sii/certificado').then(function (st2) { showSii(st2 || {}, '#siiCertMsg', 'Certificado eliminado.', true); })
        .catch(function (e) { busy(del, false); toastErr(e); });
    });
    var of = $('#siiOptForm');
    if (of) of.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = readForm(of), btn = $('button[type=submit]', of);
      busy(btn, true, 'Guardando…');
      api('POST', '/api/sii/opciones', { habilitado: !!f.habilitado, horas: f.horas, dias: Number(f.dias), email: f.email })
        .then(function (st2) { showSii(st2 || {}, '#siiOptMsg', 'Opciones guardadas.', true); })
        .catch(function (e) { busy(btn, false); showMsg($('#siiOptMsg'), e.message); });
    });
    var run = $('#siiRunBtn');
    if (run) run.addEventListener('click', function () {
      var prev = st.ultima ? (st.ultima.fin || st.ultima.fecha || '') : '';
      busy(run, true, 'Revisando en el SII…');
      api('POST', '/api/sii/revisar').then(function () {
        var n = 0;
        var poll = function () {
          if (!$('#siiBody')) return; // se fue de Ajustes
          n += 1;
          api('GET', '/api/sii/monitor').then(function (st2) {
            var u = st2 && st2.ultima, fin = u ? (u.fin || u.fecha || '') : '';
            if ((st2.en_curso || fin === prev) && n < 100) { setTimeout(poll, 3000); return; }
            var vt = (u && u.ventas) || null;
            var txt = u && fin !== prev ? ('Revisión terminada: ' + (vt && vt.ok ? entero(vt.filas) + ' documento(s) leído(s) del Registro de Ventas (' + entero(vt.nuevos) + ' nuevo(s)), ' : '') +
              entero(u.revisadas) + ' factura(s) revisada(s), ' + entero(u.nuevas_reclamadas) +
              ' reclamo(s) nuevo(s)' + (num(u.errores) ? ', ' + entero(u.errores) + ' error(es).' : '.')) : 'La revisión sigue en curso: vuelve a mirar en unos minutos.';
            showSii(st2 || {}, '#siiOptMsg', txt, !!(u && u.ok && fin !== prev));
          }).catch(function (e) { busy(run, false); toastErr(e); });
        };
        setTimeout(poll, 2000);
      }).catch(function (e) { busy(run, false); showMsg($('#siiOptMsg'), e.message); });
    });
  }

  function viewSettings(ctx) {
    return Promise.all([api('GET', '/api/settings'), api('GET', '/api/auth/me').catch(function (e) { if (e.status === 401) throw e; return {}; })]).then(function (res) {
      if (ctx.stale()) return;
      var r = res[0], me = res[1] || {};
      var s = (r && (r.settings || r.ajustes)) || r || {};
      var u = currentUser() || {};
      if (me.email) u.email = me.email;
      var html = pageHead('Ajustes', 'Correo, cartolas, certificado del SII, tu clave, importación de datos, respaldo y registro de cambios.');

      html += '<section class="card" aria-labelledby="mailTitle"><h2 id="mailTitle">Correo</h2>' +
        '<p class="help">Para Yahoo debes usar una <strong>clave de aplicación</strong> (no tu clave normal): en Yahoo ve a Seguridad de la cuenta → Generar clave de aplicación. ' +
        'El envío (SMTP) se usa para mandarte el enlace de recuperar clave. La lectura (IMAP) se usa para cargar solas las cartolas del BCI que lleguen a tu correo. El sistema nunca borra ni marca tus correos.</p>' +
        settingsStatus(s) +
        '<form id="mailForm" novalidate><h3>Envío de correos (SMTP)</h3><div class="form-grid">' +
        fld({ label: 'Servidor SMTP', name: 'smtp_host', value: s.smtp_host, placeholder: 'smtp.mail.yahoo.com' }) +
        fld({ label: 'Puerto SMTP', name: 'smtp_port', type: 'number', value: s.smtp_port, placeholder: '465' }) +
        fld({ label: 'Usuario SMTP (tu correo)', name: 'smtp_user', value: s.smtp_user, attrs: 'autocomplete="off"' }) +
        secretField('Clave de aplicación SMTP', 'smtp_pass', s.smtp_pass) +
        fld({ label: 'Remitente', name: 'smtp_from', value: s.smtp_from, placeholder: 'Igual al usuario' }) +
        '</div><h3>Lectura de cartolas desde el correo (IMAP)</h3><div class="form-grid">' +
        fld({ label: 'Servidor IMAP', name: 'imap_host', value: s.imap_host, placeholder: 'imap.mail.yahoo.com' }) +
        fld({ label: 'Puerto IMAP', name: 'imap_port', type: 'number', value: s.imap_port, placeholder: '993' }) +
        fld({ label: 'Usuario IMAP (tu correo)', name: 'imap_user', value: s.imap_user, attrs: 'autocomplete="off"' }) +
        secretField('Clave de aplicación IMAP', 'imap_pass', s.imap_pass) +
        fld({ label: 'Revisar cada (minutos)', name: 'imap_interval_min', type: 'number', value: s.imap_interval_min, placeholder: '30', attrs: 'min="5" step="1"' }) +
        (s.imap_days !== undefined ? fld({ label: 'Buscar correos de los últimos (días)', name: 'imap_days', type: 'number', value: s.imap_days, placeholder: '60', attrs: 'min="1" step="1"' }) : '') +
        (s.imap_folder !== undefined ? fld({ label: 'Carpeta del correo', name: 'imap_folder', value: s.imap_folder, placeholder: 'INBOX' }) : '') +
        (s.imap_enabled !== undefined ? fld({ label: 'Revisar el correo automáticamente', name: 'imap_enabled', type: 'checkbox', value: s.imap_enabled }) : '') +
        (s.imap_remitentes !== undefined ? fld({ label: 'Dominios de remitente aceptados', name: 'imap_remitentes', value: s.imap_remitentes, placeholder: 'bci.cl',
          help: 'Solo se cargan cartolas que vengan de estos dominios (separados por coma).' }) : '') +
        (s.imap_require_auth !== undefined ? fld({ label: 'Exigir remitente verificado (firma DKIM/DMARC)', name: 'imap_require_auth', type: 'checkbox', value: s.imap_require_auth,
          help: 'Recomendado. Evita que alguien te mande una cartola falsa escribiendo "BCI" en el remitente.' }) : '') +
        '</div><h3>Cartolas</h3><div class="form-grid">' +
        secretField('Clave de los PDF del banco', 'pdf_password', s.pdf_password, 'Si el BCI te manda las cartolas en PDF con clave (por ejemplo, parte de tu RUT).') +
        (s.auto_match_on_import !== undefined ? fld({ label: 'Conciliar automáticamente al subir cartolas', name: 'auto_match_on_import', type: 'checkbox', value: s.auto_match_on_import }) : '') +
        '</div><div id="mailMsg"></div>' +
        '<p class="help">El correo de prueba y la revisión del correo usan los ajustes <strong>guardados</strong>: guarda antes de probar. Si cambias el servidor o el usuario, vuelve a escribir la clave de aplicación.</p>' +
        '<div class="form-actions">' +
        '<button type="button" class="btn secondary" id="testMailBtn">Enviar correo de prueba</button>' +
        '<button type="button" class="btn secondary" id="pollBtn2">Revisar correo ahora</button>' +
        '<button type="submit" class="btn">Guardar ajustes</button></div><div id="mailResult" aria-live="polite"></div></form></section>';

      html += '<section class="card" id="siiBox" aria-labelledby="siiTitle"><h2 id="siiTitle">SII · monitoreo de reclamos</h2>' +
        '<div id="siiBody">' + loadingHtml() + '</div></section>';

      html += '<section class="card" aria-labelledby="pwTitle"><h2 id="pwTitle">Mi clave</h2>' +
        '<p class="help">Usuario: <strong>' + esc(u.username || '—') + '</strong>' + (u.email ? ' · Correo de recuperación: ' + esc(u.email) : '') + '</p>' +
        changePasswordForm(false) + '</section>';

      html += '<section class="card" aria-labelledby="mfaTitle"><h2 id="mfaTitle">Doble validación y correo de recuperación</h2>' +
        '<p>' + (me.mfa_enabled ? '<span class="chip ok">Doble validación activa</span>' : '<span class="chip bad">Doble validación sin activar</span>') +
        (isNum(me.recovery_codes_left) ? ' <span class="muted small">Códigos de recuperación disponibles: ' + esc(entero(me.recovery_codes_left)) + '</span>' : '') + '</p>' +
        '<div class="split"><form id="rcForm" novalidate><h3>Códigos de recuperación nuevos</h3>' +
        '<p class="help">Si usaste o perdiste tus códigos, genera 10 nuevos (los anteriores dejan de servir).</p>' +
        fld({ label: 'Código actual de la app autenticadora', name: 'code', attrs: 'autocomplete="one-time-code" inputmode="numeric" maxlength="7"' }) +
        '<div class="form-actions"><button type="submit" class="btn secondary">Generar códigos nuevos</button></div><div id="rcMsg" aria-live="polite"></div></form>' +
        '<form id="emForm" novalidate><h3>Cambiar correo de recuperación</h3>' +
        '<p class="help">A este correo llega el enlace de "¿Olvidaste tu clave?". Se avisará del cambio al correo anterior.</p>' +
        fld({ label: 'Correo nuevo', name: 'email', type: 'email', value: u.email || '', attrs: 'autocomplete="email"' }) +
        fld({ label: 'Tu clave actual', name: 'current_password', type: 'password', attrs: 'autocomplete="current-password"' }) +
        fld({ label: 'Código actual de la app autenticadora', name: 'code', attrs: 'autocomplete="one-time-code" inputmode="numeric" maxlength="7"' }) +
        '<div class="form-actions"><button type="submit" class="btn secondary">Cambiar correo</button></div><div id="emMsg" aria-live="polite"></div></form></div></section>';

      html += '<section class="card" aria-labelledby="impTitle"><h2 id="impTitle">Importar datos</h2><div class="split">' +
        '<form id="rcvForm" novalidate><h3>Registro de Ventas del SII (CSV)</h3>' +
        '<p class="help">En el SII: Servicios online → Factura electrónica → Registro de Compras y Ventas → Ventas → Descargar detalles. Sube ese archivo CSV. Los clientes nuevos se crean solos.</p>' +
        fld({ label: 'Archivo CSV del RCV', name: 'file', type: 'file', attrs: 'accept=".csv,.txt,text/csv"' }) +
        '<div class="form-actions"><button type="submit" class="btn">Importar RCV</button></div><div id="rcvMsg" aria-live="polite"></div></form>' +
        '<form id="jsonForm" novalidate><h3>Archivo JSON (respaldo o carga masiva)</h3>' +
        '<p class="help">Sirve para restaurar un respaldo o cargar clientes, documentos, movimientos, IVA y asignaciones preparados. Lo que ya existe se actualiza, no se duplica.</p>' +
        fld({ label: 'Archivo JSON', name: 'file', type: 'file', attrs: 'accept=".json,application/json"' }) +
        '<div class="form-actions"><button type="submit" class="btn">Importar JSON</button></div><div id="jsonMsg" aria-live="polite"></div></form>' +
        '</div></section>';

      html += '<section class="card" aria-labelledby="expTitle"><h2 id="expTitle">Respaldo</h2>' +
        '<p class="help">Descarga una copia completa de todos los datos en un archivo. Guárdala en un lugar seguro.</p>' +
        '<button type="button" class="btn secondary" id="exportBtn">Descargar respaldo</button></section>';

      html += '<details class="card" id="auditBox"><summary>Registro de cambios (auditoría)</summary><p class="help">Los últimos 200 cambios: quién hizo qué y cuándo.</p><div id="auditList"></div></details>';
      viewEl.innerHTML = html;

      // Guardar ajustes
      var mailForm = $('#mailForm'), mailMsg = $('#mailMsg');
      mailForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var f = readForm(mailForm);
        var payload = {};
        Object.keys(f).forEach(function (k) {
          var el = $('[name=' + k + ']', mailForm);
          if (el && el.hasAttribute('data-secret')) { if (f[k] !== '') payload[k] = el.value; }
          else payload[k] = f[k];
        });
        // Campo vacío = volver al valor por defecto del servidor.
        Object.keys(payload).forEach(function (k) { if (payload[k] === '') payload[k] = null; });
        $$('[data-clear-secret]', mailForm).forEach(function (c) {
          if (c.checked && !payload[c.getAttribute('data-clear-secret')]) payload[c.getAttribute('data-clear-secret')] = null;
        });
        var btn = $('button[type=submit]', mailForm);
        busy(btn, true, 'Guardando…');
        api('PUT', '/api/settings', payload).then(function (s2) {
          busy(btn, false);
          s2 = s2 || {};
          $$('[data-secret]', mailForm).forEach(function (el) {
            el.value = '';
            el.placeholder = s2[el.name] ? '•••••• (guardada; escribe para cambiarla)' : '';
          });
          $$('[data-clear-secret]', mailForm).forEach(function (c) {
            if (!s2[c.getAttribute('data-clear-secret')]) c.closest('label').remove(); else c.checked = false;
          });
          var lost = ['smtp_pass', 'imap_pass'].filter(function (k) { return s[k] && !s2[k] && payload[k] !== null; });
          s = s2;
          showMsg(mailMsg, lost.length ? 'Ajustes guardados. Como cambiaste el servidor o el usuario, la clave de aplicación guardada se borró: escríbela de nuevo.' : 'Ajustes guardados.', !lost.length);
        }).catch(function (e) { busy(btn, false); showMsg(mailMsg, e.message); });
      });
      $('#testMailBtn').addEventListener('click', function () {
        var b = $('#testMailBtn');
        busy(b, true, 'Enviando…');
        api('POST', '/api/settings/test-email').then(function (r) {
          busy(b, false);
          showMsg(mailMsg, (r && (r.message || r.detail)) || ('Correo de prueba enviado' + (r && r.to ? ' a ' + r.to : '') + '. Revisa tu bandeja de entrada.'), true);
        }).catch(function (e) { busy(b, false); showMsg(mailMsg, /^no se pudo/i.test(e.message) ? e.message : 'No se pudo enviar: ' + e.message); });
      });
      $('#pollBtn2').addEventListener('click', function () {
        var b = $('#pollBtn2');
        busy(b, true, 'Revisando…');
        api('POST', '/api/email/poll').then(function (r) {
          busy(b, false);
          $('#mailResult').innerHTML = '<h3>Resultado de la revisión</h3>' + resultHtml(r);
        }).catch(function (e) { busy(b, false); showMsg(mailMsg, e.message); });
      });

      bindChangePassword(viewEl, false);
      loadSii();

      // Códigos de recuperación nuevos
      $('#rcForm').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var f = this, box = $('#rcMsg');
        var code = $('[name=code]', f).value.replace(/\s/g, '');
        if (!/^\d{6}$/.test(code)) { showMsg(box, 'Escribe los 6 dígitos de la app autenticadora.'); return; }
        var btn = $('button[type=submit]', f);
        busy(btn, true, 'Generando…');
        api('POST', '/api/auth/mfa/recovery-codes', { code: code }).then(function (r) {
          busy(btn, false); f.reset();
          var codes = (r && r.recovery_codes) || [];
          box.innerHTML = '<div class="form-ok" role="status">Códigos nuevos generados. Guárdalos: no se volverán a mostrar.</div>' + recoveryCodesHtml(codes) +
            '<button type="button" class="btn secondary small" id="dlCodes2">Descargar códigos</button>';
          $('#dlCodes2').addEventListener('click', function () { downloadCodes(codes); });
        }).catch(function (e) { busy(btn, false); showMsg(box, e.message); });
      });
      // Correo de recuperación
      $('#emForm').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var f = this, box = $('#emMsg'), d = readForm(f);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) { showMsg(box, 'Escribe un correo válido.'); return; }
        if (!$('[name=current_password]', f).value) { showMsg(box, 'Escribe tu clave actual.'); return; }
        if (!/^\d{6}$/.test(String(d.code || '').replace(/\s/g, ''))) { showMsg(box, 'Escribe los 6 dígitos de la app autenticadora.'); return; }
        var btn = $('button[type=submit]', f);
        busy(btn, true, 'Guardando…');
        api('PUT', '/api/auth/me', { email: d.email, current_password: $('[name=current_password]', f).value, code: d.code.replace(/\s/g, '') }).then(function (r) {
          busy(btn, false);
          var cu = currentUser() || {};
          cu.email = (r && r.email) || d.email;
          ss('set', USER_KEY, JSON.stringify(cu));
          $('[name=current_password]', f).value = ''; $('[name=code]', f).value = '';
          showMsg(box, 'Correo de recuperación cambiado a ' + cu.email + '.', true);
        }).catch(function (e) { busy(btn, false); showMsg(box, e.message); });
      });

      // Importaciones
      var bindImport = function (formId, path, msgId) {
        var form = $(formId), box = $(msgId);
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var inp = $('input[type=file]', form);
          if (!inp.files || !inp.files.length) { box.innerHTML = '<div class="form-error" role="alert">Elige un archivo primero.</div>'; return; }
          var fd = new FormData();
          fd.append('file', inp.files[0], inp.files[0].name);
          var btn = $('button[type=submit]', form);
          busy(btn, true, 'Importando…');
          box.innerHTML = loadingHtml('Importando…');
          api('POST', path, fd).then(function (r) {
            busy(btn, false); inp.value = '';
            cache.clients = null;
            box.innerHTML = '<div class="form-ok" role="status">Importación terminada.</div>' + resultHtml(r);
          }).catch(function (e) { busy(btn, false); box.innerHTML = errorHtml(e); });
        });
      };
      bindImport('#rcvForm', '/api/import/rcv', '#rcvMsg');
      bindImport('#jsonForm', '/api/import/json', '#jsonMsg');

      // Respaldo
      $('#exportBtn').addEventListener('click', function () {
        var b = $('#exportBtn');
        busy(b, true, 'Preparando…');
        api('GET', '/api/export', undefined, { blob: true }).then(function (blob) {
          busy(b, false);
          downloadBlob(blob, 'tx-respaldo-' + todayISO() + '.json');
        }).catch(function (e) { busy(b, false); toastErr(e); });
      });

      // Auditoría (se carga al abrir)
      var auditLoaded = false;
      $('#auditBox').addEventListener('toggle', function () {
        if (!this.open || auditLoaded) return;
        auditLoaded = true;
        var box = $('#auditList');
        box.innerHTML = loadingHtml();
        api('GET', '/api/audit?limit=200').then(function (r) {
          var rows = list(r, 'audit', 'items');
          box.innerHTML = '<div class="table-wrap"><table><thead><tr><th scope="col">Fecha</th><th scope="col">Usuario</th><th scope="col">Acción</th><th scope="col">Detalle</th></tr></thead><tbody>' +
            (rows.length ? rows.map(function (a) {
              var det = a.detail;
              if (det && typeof det === 'object') det = JSON.stringify(det);
              return '<tr><td class="nowrap">' + esc(fdatetime(a.ts)) + '</td><td>' + esc(a.username || a.user || '') + '</td><td>' + esc(a.action || '') + '</td><td class="desc">' + esc(det || '') + '</td></tr>';
            }).join('') : emptyRow(4, 'Sin registros.')) + '</tbody></table></div>';
        }).catch(function (e) { auditLoaded = false; if (e.status !== 401) box.innerHTML = errorHtml(e); });
      });
    });
  }

  /* ======================================================================
   * Arranque
   * ==================================================================== */
  function init() {
    document.getElementById('menuBtn').addEventListener('click', function () {
      var nav = document.getElementById('mainnav');
      var open = !nav.classList.contains('open');
      nav.classList.toggle('open', open);
      this.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.getElementById('logoutBtn').addEventListener('click', logout);
    document.getElementById('skipLink').addEventListener('click', function (e) {
      e.preventDefault();
      var h1 = $('h1', viewEl);
      (h1 || document.getElementById('main')).focus();
    });
    window.addEventListener('hashchange', render);
    // "Marcar como vista" de los reclamos detectados en el SII (Resumen, ficha de cliente y Ajustes)
    document.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-sii-vista]') : null;
      if (!b) return;
      b.disabled = true;
      api('POST', '/api/sii/alertas/' + encodeURIComponent(b.getAttribute('data-sii-vista')) + '/vista', {})
        .then(function () { toast('Reclamo marcado como visto.', 'ok'); render(); })
        .catch(function (e) { b.disabled = false; toastErr(e); });
    });
    // "Qué hacer": Hecho / Descartar / F29 presentado / Ya lo pagué (tareas) y "Agregar tarea"
    document.addEventListener('click', function (ev) {
      // varios avisos juntos (meses que faltan de un servicio recurrente): se descartan todos
      var bd = ev.target && ev.target.closest ? ev.target.closest('[data-tareas-descartar]') : null;
      if (bd) {
        var ids = bd.getAttribute('data-tareas-descartar').split(',').filter(Boolean);
        if (!confirm('¿Descartar estos ' + ids.length + ' avisos? Dejarán de aparecer en "Qué hacer" (puedes reabrirlos desde las tareas cerradas).')) return;
        bd.disabled = true;
        ids.reduce(function (p, tid) {
          return p.then(function () { return api('PATCH', '/api/tareas/' + encodeURIComponent(tid), { estado: 'descartada' }); });
        }, Promise.resolve()).then(function () {
          toast('Avisos descartados.', 'ok');
          rerenderKeepScroll();
        }).catch(function (e) { bd.disabled = false; toastErr(e); rerenderKeepScroll(); });
        return;
      }
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-tarea-id][data-tarea-estado]') : null;
      if (b) {
        var est = b.getAttribute('data-tarea-estado');
        var tid = b.getAttribute('data-tarea-id');
        var conf = b.getAttribute('data-tarea-confirm');
        if (conf && !confirm(conf)) return;
        if (est === 'descartada' && !confirm('¿Descartar esta tarea? Dejará de aparecer en "Qué hacer".')) return;
        b.disabled = true;
        api('PATCH', '/api/tareas/' + encodeURIComponent(tid), { estado: est })
          .then(function () {
            if (est === 'pendiente') toast('Tarea reabierta: vuelve a aparecer en «Qué hacer».', 'ok');
            else {
              // un clic por error se deshace desde el aviso (o con "Reabrir" en la lista de tareas cerradas)
              toastUndo(est === 'hecha' ? 'Listo, marcado como hecho.' : 'Tarea descartada.', function () {
                api('PATCH', '/api/tareas/' + encodeURIComponent(tid), { estado: 'pendiente' })
                  .then(function () { toast('Deshecho: la tarea vuelve a estar pendiente.', 'ok'); rerenderKeepScroll(); })
                  .catch(toastErr);
              });
            }
            rerenderKeepScroll();
          })
          .catch(function (e) { b.disabled = false; toastErr(e); });
        return;
      }
      var c = ev.target && ev.target.closest ? ev.target.closest('[data-tareas-cerradas]') : null;
      if (c) { cargarTareasCerradas(c); return; }
      var n = ev.target && ev.target.closest ? ev.target.closest('[data-tarea-nueva]') : null;
      if (n) openTareaDialog({ client_id: n.getAttribute('data-tarea-nueva') || null });
    });

    // Si hay sesión, refrescar datos del usuario (y must_change) antes de mostrar.
    var r = parseHash();
    var isPublic = /^#\/(login|olvide|reset\/)/.test(r.path);
    if (getToken() && !isPublic) {
      api('GET', '/api/auth/me').then(function (me) {
        if (me) {
          var user = me.user || me;
          var mc = me.must_change !== undefined ? me.must_change : user.must_change;
          if (mc !== undefined) ss('set', MC_KEY, mc && mc !== '0' ? '1' : '0');
          if (me.mfa_setup !== undefined) ss('set', MFA_KEY, me.mfa_setup ? '1' : '0');
          if (user && user.username) ss('set', USER_KEY, JSON.stringify({ username: user.username, email: user.email }));
        }
        render();
      }).catch(function (e) { if (e.status !== 401) render(); });
    } else {
      render();
    }
  }

  init();
})();
