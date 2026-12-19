/*
 * origen.js — apunta de dónde llega cada contacto. El mismo fichero en todas las webs.
 * Uso: <script src="/origen.js" defer></script>
 *  - Formulario HTML normal: añadir data-origen a la etiqueta <form>.
 *  - Formulario o chat que envía por JavaScript: sumar ScibaskuOrigen.datos() a lo que envía.
 *  - Sin aceptar cookies no se guarda nada en el navegador. Al aceptar, la web llama a
 *    ScibaskuOrigen.consentir() y se recuerda la llegada 90 días; si las retira, olvidar().
 */
(function (global) {
  'use strict';
  var CLAVE = 'scibasku_origen';
  var DIAS = 90;
  var IA = /(^|\.)(chatgpt\.com|chat\.openai\.com|perplexity\.ai|gemini\.google\.com|copilot\.microsoft\.com|claude\.ai)$/;
  var BUSCADOR = /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org|yandex\.[a-z]+)$/;
  var SOCIAL = /(^|\.)(facebook\.com|instagram\.com|youtube\.com|youtu\.be|tiktok\.com|t\.co|x\.com|linkedin\.com|lnkd\.in|pinterest\.com|reddit\.com)$/;

  function limpio(v) {
    // Sin "http" ni símbolos raros: algunos filtros antispam tiran mensajes con enlaces.
    var t = String(v || '');
    try { t = decodeURIComponent(t); } catch (e) { /* se deja como viene */ }
    return t.replace(/https?:\/\//gi, '').replace(/[^\p{L}\p{N}_ .\/\-]/gu, '').slice(0, 80);
  }

  function clasificar(url, referrer) {
    var u = new URL(url);
    var p = u.searchParams;
    var ref = '';
    try { ref = referrer ? new URL(referrer).hostname.toLowerCase().replace(/^www\./, '') : ''; } catch (e) { ref = ''; }
    var propia = u.hostname.toLowerCase().replace(/^www\./, '');
    // Viene de otra página de la misma web: no sabemos cómo llegó.
    var interna = ref === propia;
    if (interna) ref = '';
    var utmFuente = (p.get('utm_source') || '').toLowerCase();
    var medio = (p.get('utm_medium') || '').toLowerCase();
    var pago = /^(cpc|ppc|paid.*|display|ads?)$/.test(medio);
    var canal, fuente = utmFuente || ref;

    if (p.get('gclid') || p.get('gbraid') || p.get('wbraid')) { canal = 'anuncio'; fuente = 'google'; }
    else if (p.get('msclkid')) { canal = 'anuncio'; fuente = 'bing'; }
    else if (pago) canal = 'anuncio';
    else if (IA.test(ref) || /chatgpt|perplexity|gemini|copilot|claude/.test(utmFuente)) canal = 'ia';
    else if (/mail|boletin|newsletter/.test(medio + ' ' + utmFuente) || /^mail\.|^outlook\.|^com\.google\.android\.gm$/.test(ref)) canal = 'correo';
    else if (p.get('fbclid') || SOCIAL.test(ref) || medio === 'social') { canal = 'redes'; fuente = fuente || 'facebook/instagram'; }
    else if (BUSCADOR.test(ref)) canal = 'buscador';
    else if (ref || utmFuente) canal = 'otra-web';
    else { canal = interna ? 'desconocido' : 'directo'; fuente = ''; }

    return {
      canal: canal,
      fuente: limpio(fuente),
      campana: limpio(p.get('utm_campaign')),
      entrada: limpio(u.pathname)
    };
  }

  function referencia(web, datos) {
    return '(Ref: ' + web + ' · ' + datos.canal + (datos.campana ? ' ' + datos.campana : '') + ')';
  }

  function enlaceWhatsApp(href, ref) {
    var u = new URL(href);
    var texto = u.searchParams.get('text') || 'Hola, quería información.';
    if (texto.indexOf('(Ref: ') !== -1) return href;
    u.searchParams.delete('text');
    var resto = u.searchParams.toString();
    return u.origin + u.pathname + '?' + (resto ? resto + '&' : '') + 'text=' + encodeURIComponent(texto + ' ' + ref);
  }

  // Solo enlaces con número: los de "compartir por WhatsApp" no son un contacto.
  function esWhatsApp(href) {
    return /^https?:\/\/wa\.me\/\+?\d/i.test(href) || /^https?:\/\/(api|web)\.whatsapp\.com\/send\/?\?(.*&)?phone=/i.test(href);
  }
  // Una pista "fuerte" sustituye al origen recordado; volver desde otra web (pasarela de pago) no.
  function esFuerte(canal) { return /^(anuncio|ia|buscador|redes|correo)$/.test(canal); }

  function tipoEnlace(href) {
    if (esWhatsApp(href)) return 'whatsapp';
    if (/^tel:/i.test(href)) return 'telefono';
    if (/^mailto:/i.test(href)) return 'correo';
    return '';
  }

  function arrancar(win) {
    var doc = win.document;
    var web = win.location.hostname.replace(/^www\./, '');
    var llegada = clasificar(win.location.href, doc.referrer);

    function leer() {
      try {
        var g = JSON.parse(win.localStorage.getItem(CLAVE));
        return g && Date.now() - g.cuando < DIAS * 864e5 ? g : null;
      } catch (e) { return null; }
    }

    function actual() {
      var g = leer();
      return g && !esFuerte(llegada.canal) ? g : llegada;
    }

    function datos() {
      var o = actual();
      return {
        origen_web: web,
        origen_pagina: limpio(win.location.pathname),
        origen_entrada: o.entrada,
        origen_canal: o.canal,
        origen_fuente: o.fuente,
        origen_campana: o.campana
      };
    }

    function consentir() {
      var o = actual();
      try {
        win.localStorage.setItem(CLAVE, JSON.stringify({
          canal: o.canal, fuente: o.fuente, campana: o.campana, entrada: o.entrada,
          cuando: o.cuando || Date.now()
        }));
      } catch (e) { /* navegador sin almacenamiento */ }
    }

    function olvidar() {
      try { win.localStorage.removeItem(CLAVE); } catch (e) { /* idem */ }
    }

    // Si ya había consentido y llega con una pista nueva, se actualiza.
    if (leer() && esFuerte(llegada.canal)) consentir();

    function alPulsar(ev) {
      if (ev.type === 'auxclick' && ev.button !== 1) return; // el botón derecho no abre nada
      var a = ev.target && ev.target.closest && ev.target.closest('a[href]');
      if (!a) return;
      var tipo = tipoEnlace(a.href);
      if (!tipo) return;
      if (tipo === 'whatsapp') a.href = enlaceWhatsApp(a.href, referencia(web, actual()));
      if (win.umami && win.umami.track) {
        win.umami.track('contacto-' + tipo, { pagina: limpio(win.location.pathname), canal: actual().canal });
      }
    }

    function alEnviar(ev) {
      var f = ev.target;
      if (!f || !f.hasAttribute || !f.hasAttribute('data-origen')) return;
      var d = datos();
      Object.keys(d).forEach(function (k) {
        var campo = f.querySelector('input[name="' + k + '"]');
        if (!campo) {
          campo = doc.createElement('input');
          campo.type = 'hidden';
          campo.name = k;
          f.appendChild(campo);
        }
        campo.value = d[k];
      });
    }

    doc.addEventListener('click', alPulsar, true);
    doc.addEventListener('auxclick', alPulsar, true);
    doc.addEventListener('submit', alEnviar, true);
    return { datos: datos, consentir: consentir, olvidar: olvidar };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { clasificar: clasificar, referencia: referencia, enlaceWhatsApp: enlaceWhatsApp, tipoEnlace: tipoEnlace, arrancar: arrancar };
  } else {
    global.ScibaskuOrigen = arrancar(global);
  }
})(typeof window !== 'undefined' ? window : this);
