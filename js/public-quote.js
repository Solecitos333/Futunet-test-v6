(function () {
  'use strict';
  const token = (new URLSearchParams(window.location.search).get('token') || '').trim().toLowerCase();
  const loading = document.getElementById('quote-loading');
  const errorState = document.getElementById('quote-error');
  const documentView = document.getElementById('quote-document');
  let quote = null;

  function money(value) { return new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP' }).format(Number(value || 0)); }
  function formatDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return '—';
    const [year, month, day] = value.split('-');
    return `${day}/${month}/${year}`;
  }
  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text !== undefined && text !== null ? text : '';
  }

  function fail(message) {
    const loadEl = document.getElementById('quote-loading');
    const errEl = document.getElementById('quote-error');
    const docEl = document.getElementById('quote-document');
    if (loadEl) loadEl.hidden = true;
    if (errEl) errEl.hidden = false;
    if (docEl) docEl.hidden = true;
    setText('quote-error-message', message);
  }
  function db() { return window.FutunetFirebase && window.FutunetFirebase.db; }
  function serverTime() {
    return (typeof firebase !== 'undefined' && firebase.firestore && firebase.firestore.FieldValue)
      ? firebase.firestore.FieldValue.serverTimestamp()
      : new Date();
  }

  function render(data) {
    quote = data;
    const issuer = data.issuer || {};
    const isCreaticos = (issuer.companyCode === 'CREATICOS' || data.companyCode === 'CREATICOS');
    let companyName = issuer.displayName || issuer.legalName || (isCreaticos ? 'Creaticos Group' : 'Futunet');
    if (!isCreaticos && (/Futunet\s+Suministros/i.test(String(companyName || '').trim()) || !companyName)) {
      companyName = 'Futunet';
    }
    setText('quote-document-type', data.docType === 'proforma' ? 'Factura proforma' : 'Cotización comercial');
    setText('quote-company-name', companyName);
    document.title = `${companyName} · Cotización ${data.invoiceNumber || ''}`;
    const quoteSloganEl = document.getElementById('quote-company-slogan');
    const quoteSlogan = isCreaticos
      ? (issuer.slogan || '')
      : (issuer.slogan || 'La Tecnología del Futuro');
    if (quoteSloganEl) {
      if (quoteSlogan) {
        quoteSloganEl.textContent = quoteSlogan;
        quoteSloganEl.style.display = 'block';
      } else {
        quoteSloganEl.style.display = 'none';
      }
    }
    const companyDetails = [
      issuer.rnc ? `RNC ${issuer.rnc}` : (!isCreaticos ? 'RNC 132-70207-7' : ''),
      issuer.phone || (!isCreaticos ? '829-741-1041' : ''),
      issuer.email || (!isCreaticos ? 'ventas@futunet.com.do' : ''),
      issuer.address || (!isCreaticos ? 'Calle 7 Las Colinas, Santiago' : '')
    ].filter(Boolean).join(' · ');
    setText('quote-company-details', companyDetails);
    setText('quote-number', data.invoiceNumber || '—');
    setText('quote-valid-until', formatDate(data.validUntil));
    setText('quote-client-name', data.clientName || 'Cliente');
    setText('quote-client-document', data.clientDocumentMasked ? `Documento ${data.clientDocumentMasked}` : '');
    setText('quote-date', formatDate(data.date));
    setText('quote-payment-terms', data.paymentTerms || '');
    setText('quote-notes', data.notes || 'Sin observaciones adicionales.');
    setText('quote-subtotal', money(data.subtotal));
    setText('quote-discount', money(data.discountAmount));
    setText('quote-tax', money(data.itbis));
    setText('quote-total', money(data.total));
    const body = document.getElementById('quote-items');
    if (body) {
      body.innerHTML = '';
      (Array.isArray(data.items) ? data.items : []).forEach(item => {
        const row = document.createElement('tr');
        [item.description || '', Number(item.qty || 0), money(item.price), money(item.tax), money(item.total)].forEach(value => {
          const cell = document.createElement('td'); cell.textContent = value; row.appendChild(cell);
        });
        body.appendChild(row);
      });
    }
    if (loading) loading.hidden = true;
    if (documentView) documentView.hidden = false;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const expired = data.validUntil && data.validUntil < today;
    if (['accepted', 'rejected'].includes(data.responseStatus)) showResult(data.responseStatus);
    else if (expired) {
      const wrapEl = document.getElementById('quote-response-form-wrap');
      if (wrapEl) wrapEl.hidden = true;
      showResult('expired');
    }
  }

  function showResult(status) {
    const wrapEl = document.getElementById('quote-response-form-wrap');
    if (wrapEl) wrapEl.hidden = true;
    const result = document.getElementById('quote-response-result');
    if (result) result.hidden = false;
    if (status === 'accepted') {
      setText('quote-response-icon', '✓'); setText('quote-response-title', 'Cotización aceptada');
      setText('quote-response-message', 'Tu respuesta quedó registrada. La empresa podrá continuar con el proceso comercial.');
    } else if (status === 'rejected') {
      setText('quote-response-icon', '×'); setText('quote-response-title', 'Cotización rechazada');
      setText('quote-response-message', 'Tu respuesta quedó registrada. La empresa podrá contactarte para revisar alternativas.');
    } else {
      setText('quote-response-icon', '!'); setText('quote-response-title', 'Cotización vencida');
      setText('quote-response-message', 'Solicita una versión actualizada antes de aceptar precios o condiciones.');
    }
  }

  function sanitizeQuoteInput(val) {
    return String(val || '')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      .replace(/<[^>]*>/g, '')
      .trim();
  }

  async function respond(status) {
    // 1. Trampa Honeypot contra bots automáticos (OWASP Anti-Automation)
    const hp = document.getElementById('quote-hp-check') || document.querySelector('#quote-response-form input[name="_hp_security_check"]');
    if (hp && hp.value) {
      showResult(status);
      return;
    }

    // 2. Cooldown de envío (Rate limiting en cliente 10s contra flooding)
    const cooldownKey = 'futunet_last_quote_response_ts';
    let lastSub = null;
    try {
      lastSub = sessionStorage.getItem(cooldownKey);
    } catch (_) {}
    const now = Date.now();
    if (lastSub && (now - Number(lastSub)) < 10000) {
      const remaining = Math.ceil((10000 - (now - Number(lastSub))) / 1000);
      if (window.showToast) {
        window.showToast('Por favor espera ' + remaining + ' segundos antes de enviar otra respuesta.', 'info');
      } else {
        alert('Por favor espera ' + remaining + ' segundos antes de enviar otra respuesta.');
      }
      return;
    }

    const nameEl = document.getElementById('quote-signer-name');
    const termsEl = document.getElementById('quote-accept-terms');
    const name = sanitizeQuoteInput(nameEl?.value);
    const acceptedTerms = !!termsEl?.checked;
    if (name.length < 3) { nameEl?.reportValidity(); return; }
    if (!acceptedTerms) { termsEl?.reportValidity(); return; }
    const buttons = document.querySelectorAll('#quote-response-form button');
    buttons.forEach(button => { button.disabled = true; });
    try {
      const database = db();
      if (!database) throw new Error('Base de datos no disponible');
      const noteVal = sanitizeQuoteInput(document.getElementById('quote-response-note')?.value);
      await database.collection('public_quote_links').doc(token).update({
        responseStatus: status, signerName: name, responseNote: noteVal,
        acceptedTerms: true, respondedAt: serverTime(), updatedAt: serverTime()
      });
      try {
        sessionStorage.setItem(cooldownKey, String(Date.now()));
      } catch (_) {}
      showResult(status);
    } catch (error) {
      buttons.forEach(button => { button.disabled = false; });
      fail('No se pudo registrar la respuesta. Actualiza la página y vuelve a intentarlo.');
    }
  }

  async function init() {
    if (!/^[a-f0-9]{48}$/i.test(token)) { fail('El enlace no contiene un token válido.'); return; }
    try {
      const database = db();
      if (!database) {
        fail('No pudimos conectar con el servicio. Revisa tu conexión a internet.');
        return;
      }
      const doc = await database.collection('public_quote_links').doc(token).get();
      if (!doc.exists) { fail('La cotización no existe o el enlace fue retirado.'); return; }
      render(doc.data());
      if (doc.data().responseStatus === 'pending') {
        try {
          await doc.ref.update({ responseStatus: 'viewed', viewedAt: serverTime(), updatedAt: serverTime() });
        } catch (viewError) {
          console.warn('No se pudo registrar la visualización; la cotización permanece disponible.', viewError);
        }
      }
    } catch (error) { fail('No pudimos verificar la cotización. Revisa tu conexión o solicita un enlace nuevo.'); }
  }

  function bindQuoteUI() {
    document.getElementById('quote-response-form')?.addEventListener('submit', event => { event.preventDefault(); respond('accepted'); });
    document.getElementById('quote-reject-button')?.addEventListener('click', () => respond('rejected'));
    document.getElementById('quote-print-button')?.addEventListener('click', () => window.print());
    init();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bindQuoteUI);
    } else {
      bindQuoteUI();
    }
  }
})();
