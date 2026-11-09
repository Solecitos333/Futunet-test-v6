/**
 * Futunet Service Page Controller
 * Handles dynamic content synchronization, related products integration, and request forms.
 */
(function () {
  'use strict';

  var db = null;
  var serviceId = '';

  function safeOpenWhatsApp(url) {
    if (typeof window !== 'undefined' && typeof window.safeOpenWhatsApp === 'function') {
      return window.safeOpenWhatsApp(url);
    }
    if (!url) return;
    try {
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => { if (link.parentNode) link.parentNode.removeChild(link); }, 200);
    } catch (e) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  // Inicialización de la Página de Servicio
  async function init() {
    var requestForm = document.getElementById('service-request-form');
    
    // Si la página tiene el formulario de solicitud, inicializar base de datos y configurarlo
    if (requestForm) {
      if (window.FutunetFirebase && window.FutunetFirebase.db) {
        db = window.FutunetFirebase.db;
      }
      
      // Determinar serviceId
      if (window.currentServiceCategory) {
        serviceId = window.currentServiceCategory === 'seguridad_electronica' ? 'seguridad' : 
                    (window.currentServiceCategory === 'redes_datos' ? 'redes' : 
                    (window.currentServiceCategory === 'energia_climatizacion' ? 'energia' : 'equipos'));
      } else {
        var container = document.getElementById('service-page-container');
        if (container) {
          serviceId = container.getAttribute('data-service-id') || '';
        } else {
          serviceId = 'corporativo';
        }
      }
      
      setupRequestForm();
      
      // Si tiene subcategorías dinámicas, disparar carga inicial
      if (window.currentServiceCategory === 'seguridad_electronica' || window.currentServiceCategory === 'redes_datos' || window.currentServiceCategory === 'energia_climatizacion' || window.currentServiceCategory === 'equipos_oficina') {
        var event = new CustomEvent('filterSubcategory', { detail: 'all' });
        document.dispatchEvent(event);
        return;
      }
      
      // Si no tiene contenedor dinámico de productos, no hay nada más que hacer
      if (!document.getElementById('service-page-container')) {
        return;
      }
    } else {
      // Si no hay formulario en absoluto, pero hay contenedor
      var container = document.getElementById('service-page-container');
      if (!container) return;
      serviceId = container.getAttribute('data-service-id');
    }

    // Carga de contenido dinámico si aplica y existe contenedor
    var container = document.getElementById('service-page-container');
    if (container) {
      if (window.FutunetFirebase && window.FutunetFirebase.db) {
        db = window.FutunetFirebase.db;
        await syncServiceContent();
      } else {
        console.warn('Firebase no inicializado. Utilizando contenido estático base.');
      }
    }
  }

  // Sincroniza textos, imágenes y productos relacionados de Firestore
  async function syncServiceContent() {
    try {
      // 1. Obtener los datos del servicio
      var doc = await db.collection('services').doc(serviceId).get();
      var serviceData = doc.exists ? doc.data() : null;

      if (serviceData) {
        // Reemplazar textos si el administrador los ha editado
        if (serviceData.title) {
          setText('service-title', serviceData.title);
        }
        if (serviceData.subtitle) {
          setText('service-subtitle', serviceData.subtitle);
        }
        if (serviceData.description) {
          setText('service-long-description', serviceData.description);
        }

        // Cambiar imagen de banner
        if (serviceData.bannerImg) {
          var banner = document.getElementById('service-hero-banner');
          if (banner) banner.style.backgroundImage = "url('" + serviceData.bannerImg + "')";
        }

        // Renderizar características si el admin las configuró
        if (serviceData.features && serviceData.features.length > 0) {
          renderFeaturesList(serviceData.features);
        }

        // 2. Cargar e Inyectar los productos asociados
        if (serviceData.products && serviceData.products.length > 0) {
          await loadRelatedProducts(serviceData.products);
        }
      } else {
        // Si no existe el documento en Firestore aún, intentamos buscar si hay productos predeterminados por categoría
        // Mapeo básico de serviceId a categoría del catálogo para mostrar productos iniciales
        var catMapping = {
          seguridad: 'Cámaras de seguridad',
          redes: 'Componentes de red wifi',
          energia: 'Energía y respaldo',
          equipos: 'Laptops corporativas',
          oficina: 'Mobiliario',
          infra: 'Remozamiento Profesional'
        };
        var defaultCategory = catMapping[serviceId];
        if (defaultCategory) {
          await loadProductsByCategory(defaultCategory);
        }
      }

      // 3. Cargar subcategorías de servicio si existen en la página
      var subcategoryContainers = document.querySelectorAll('[data-service-section]');
      if (subcategoryContainers.length > 0) {
        for (var i = 0; i < subcategoryContainers.length; i++) {
          var container = subcategoryContainers[i];
          var subcategory = container.getAttribute('data-service-section');
          if (subcategory) {
            await loadProductsBySubcategory(subcategory, container);
          }
        }
      }
    } catch (err) {
      console.error('Error al sincronizar contenidos de servicio:', err);
    }

    // Carga inicial para la página de seguridad electrónica, redes y datos, energía y clima, o equipos de oficina
    if (window.currentServiceCategory === 'seguridad_electronica' || window.currentServiceCategory === 'redes_datos' || window.currentServiceCategory === 'energia_climatizacion' || window.currentServiceCategory === 'equipos_oficina') {
      var event = new CustomEvent('filterSubcategory', { detail: 'all' });
      document.dispatchEvent(event);
    }
  }

  // Renderiza el bloque de características
  function renderFeaturesList(features) {
    var container = document.getElementById('service-features-list');
    if (!container) return;

    var html = '';
    features.forEach(function (feat) {
      var icon = feat.icon || 'check-circle-2';
      html += '<div class="feature-item">' +
        '  <div class="feature-icon-wrapper"><i data-lucide="' + icon + '"></i></div>' +
        '  <div class="feature-text">' +
        '    <h4>' + escapeHtml(feat.title || '') + '</h4>' +
        '    <p>' + escapeHtml(feat.desc || '') + '</p>' +
        '  </div>' +
        '</div>';
    });

    container.innerHTML = html;
    if (window.lucide) window.lucide.createIcons();
  }

  // Carga productos específicos asignados por sus IDs
  async function loadRelatedProducts(productIds) {
    var section = document.getElementById('related-products-section');
    var grid = document.getElementById('service-products-grid');
    if (!section || !grid) return;

    try {
      var products = [];
      // Firestore no permite consultas de 'in' con más de 30 elementos, lo cual es suficiente aquí
      var chunks = [];
      var tempIds = productIds.slice(0, 30); // Limitar a 30 productos relacionados
      
      var snapshot = await db.collection('products')
        .where('isActive', '==', true)
        .get();

      snapshot.forEach(function (doc) {
        var prod = doc.data();
        prod.id = doc.id;
        if (tempIds.includes(doc.id)) {
          products.push(prod);
        }
      });

      if (products.length > 0) {
        renderProductsGrid(products, grid);
        section.style.display = 'block';
      }
    } catch (err) {
      console.error('Error al cargar productos relacionados:', err);
    }
  }

  // Carga fallback: Busca productos de esa categoría
  async function loadProductsByCategory(categoryName) {
    var section = document.getElementById('related-products-section');
    var grid = document.getElementById('service-products-grid');
    if (!section || !grid) return;

    try {
      var snapshot = await db.collection('products')
        .where('isActive', '==', true)
        .where('category', '==', categoryName)
        .limit(8)
        .get();

      var products = [];
      snapshot.forEach(function (doc) {
        var prod = doc.data();
        prod.id = doc.id;
        products.push(prod);
      });

      if (products.length > 0) {
        renderProductsGrid(products, grid);
        section.style.display = 'block';
      }
    } catch (err) {
      console.error('Error al cargar productos fallback:', err);
    }
  }

  // Carga productos filtrados por subcategoría de servicio
  async function loadProductsBySubcategory(subcategory, container) {
    try {
      var snapshot = await db.collection('products')
        .where('isActive', '==', true)
        .where('serviceSubcategory', '==', subcategory)
        .get();

      var products = [];
      snapshot.forEach(function (doc) {
        var prod = doc.data();
        prod.id = doc.id;
        products.push(prod);
      });

      if (products.length > 0) {
        renderProductsGrid(products, container);
        container.style.display = 'grid';
      } else {
        container.innerHTML = '<div style="grid-column: 1/-1; text-align:center; padding:20px; background:#f9fafc; border:1px dashed #e5eef8; border-radius:16px; color:#76889e; font-size:0.8rem; font-weight:500; display:flex; align-items:center; justify-content:center; gap:6px; margin: 10px 0;">' +
          '<i data-lucide="check" style="width:14px; height:14px; color:#2ecc71;"></i> Equipos disponibles bajo cotización y pedido. Completa el formulario al final de la página o contáctanos por WhatsApp para recibir asesoría técnica.' +
          '</div>';
        if (window.lucide) window.lucide.createIcons();
      }
    } catch (err) {
      console.error('Error al cargar subcategoría ' + subcategory + ':', err);
    }
  }

  function renderProductsGrid(products, container) {
    var html = '';
    products.forEach(function (p) {
      var numPrice = typeof p.price === 'number' ? p.price : (parseFloat(String(p.price || '').replace(/[^0-9.-]+/g, '')) || 0);
      var priceLabel = numPrice > 0 ? 'RD$ ' + numPrice.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : (p.price && !String(p.price).toLowerCase().includes('cotizar') ? String(p.price) : 'A cotizar');
      var imgUrl = p.img || 'img/placeholder.svg';
      var escapedId = escapeHtml(p.id);
      var escapedImg = escapeHtml(imgUrl);
      
      html += '<div class="product-card reveal in">' +
        '  <div class="product-card-badge ' + (p.stock > 0 ? 'badge-in-stock' : 'badge-out-of-stock') + '">' +
        '    ' + (p.stock > 0 ? 'DISPONIBLE' : 'COTIZAR') +
        '  </div>' +
        '  <a href="producto.html?id=' + escapedId + '" class="product-card-img-wrapper">' +
        '    <img src="' + escapedImg + '" alt="' + escapeHtml(p.title) + '" loading="lazy">' +
        '  </a>' +
        '  <div class="product-card-body">' +
        '    <span class="product-card-brand">' + escapeHtml(p.brand || 'Futunet') + '</span>' +
        '    <h4 class="product-card-title">' +
        '      <a href="producto.html?id=' + escapedId + '">' + escapeHtml(p.title) + '</a>' +
        '    </h4>' +
        '    <div class="product-card-footer">' +
        '      <span class="product-card-price">' + priceLabel + '</span>' +
        '      <a href="producto.html?id=' + escapedId + '" class="btn btn-primary btn-sm product-card-btn" aria-label="Ver detalles de ' + escapeHtml(p.title) + '">Ver equipo</a>' +
        '    </div>' +
        '  </div>' +
        '</div>';
    });
    container.innerHTML = html;
  }

  // Configura el formulario de envío de solicitudes
  function setupRequestForm() {
    var form = document.getElementById('service-request-form');
    if (!form) return;

    // Inyectar campo trampa Honeypot para neutralizar bots
    if (!form.querySelector('[name="_hp_security_check"]')) {
      var hpContainer = document.createElement('div');
      hpContainer.style.cssText = 'position:absolute;left:-9999px;top:-9999px;opacity:0;height:0;width:0;overflow:hidden;pointer-events:none;';
      hpContainer.setAttribute('aria-hidden', 'true');
      hpContainer.innerHTML = '<label for="req-hp-check">No llenar este campo</label><input type="text" id="req-hp-check" name="_hp_security_check" tabindex="-1" autocomplete="off" maxlength="50" />';
      form.appendChild(hpContainer);
    }

    // Inyectar casilla de consentimiento de privacidad antes del botón de envío si no existe
    var submitBtnEl = document.getElementById('req-submit-btn');
    if (submitBtnEl && !document.getElementById('req-privacy-consent')) {
      var consentWrap = document.createElement('div');
      consentWrap.className = 'request-form-privacy';
      consentWrap.style.cssText = 'margin: 12px 0 16px; font-size: 0.82rem; color: #52616d;';
      consentWrap.innerHTML = '<label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;line-height:1.4;">' +
        '<input type="checkbox" id="req-privacy-consent" required style="width:16px;height:16px;margin-top:2px;flex:0 0 auto;accent-color:#0B7EB5;" />' +
        '<span>Acepto la <a href="privacidad.html" target="_blank" rel="noopener noreferrer" style="color:#0B7EB5;text-decoration:underline;font-weight:500;">política de privacidad</a> y autorizo el tratamiento de mis datos para esta propuesta comercial.</span>' +
        '</label>';
      form.insertBefore(consentWrap, submitBtnEl);
    }

    // Auto-completado de campos si el usuario está autenticado
    function autofillUserData(userData) {
      if (!userData) return;
      var nameField = document.getElementById('req-name');
      var emailField = document.getElementById('req-email');
      var phoneField = document.getElementById('req-phone');
      
      if (nameField && !nameField.value && userData.displayName) {
        nameField.value = userData.displayName;
      }
      if (emailField && !emailField.value && userData.email) {
        emailField.value = userData.email;
      }
      if (phoneField && !phoneField.value && userData.phone) {
        phoneField.value = userData.phone;
      }
    }

    if (window.FutunetAuth) {
      var userData = window.FutunetAuth.getUserData();
      if (userData) {
        autofillUserData(userData);
      }
    }

    window.addEventListener('futunet-auth-ready', function (e) {
      if (e.detail && e.detail.userData) {
        autofillUserData(e.detail.userData);
      }
    });

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      
      var btn = document.getElementById('req-submit-btn');
      if (btn) btn.disabled = true;

      // 1. Verificación Honeypot (Trampa antispam para bots)
      var hpInput = form.querySelector('[name="_hp_security_check"]');
      if (hpInput && hpInput.value) {
        console.warn('Bot submission blocked via honeypot.');
        showToast('Solicitud enviada exitosamente.', 'success');
        form.reset();
        if (btn) btn.disabled = false;
        return;
      }

      // 2. Cooldown / rate-limiting en cliente (15s)
      var lastReqKey = 'futunet_last_service_req_ts';
      var now = Date.now();
      var lastReq = sessionStorage.getItem(lastReqKey);
      if (lastReq && (now - Number(lastReq)) < 15000) {
        var remainingSecs = Math.ceil((15000 - (now - Number(lastReq))) / 1000);
        showToast('Por favor espera ' + remainingSecs + ' segundos antes de enviar otra solicitud.', 'error');
        if (btn) btn.disabled = false;
        return;
      }

      // 3. Verificación de Consentimiento de Privacidad (Ley 172-13 / RGPD)
      var consentBox = document.getElementById('req-privacy-consent');
      if (consentBox && !consentBox.checked) {
        showToast('Debes aceptar la política de privacidad para enviar tu solicitud.', 'error');
        consentBox.focus();
        if (btn) btn.disabled = false;
        return;
      }

      // Función de sanitización para mitigar inyecciones XSS y caracteres de control
      function sanitizeField(val) {
        if (!val) return '';
        return String(val)
          .replace(/<[^>]*>/g, '')
          .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
          .trim();
      }

      var nameEl = document.getElementById('req-name');
      var phoneEl = document.getElementById('req-phone');
      var emailEl = document.getElementById('req-email');

      var name = sanitizeField(nameEl ? nameEl.value : '');
      var phone = sanitizeField(phoneEl ? phoneEl.value : '');
      var email = sanitizeField(emailEl ? emailEl.value : '');
      
      // Validaciones de formato
      var emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
      var phoneRegex = /^\+?[0-9\s\-().]{7,25}$/;
      
      if (!emailRegex.test(email)) {
        showToast('Por favor introduce un correo electrónico válido.', 'error');
        if (btn) btn.disabled = false;
        return;
      }
      
      if (!phoneRegex.test(phone)) {
        showToast('Por favor introduce un número de teléfono válido (mín. 7 dígitos).', 'error');
        if (btn) btn.disabled = false;
        return;
      }
      
      // Validaciones de longitud para alinearse con Firestore rules
      if (name.length < 2 || name.length > 100) {
        showToast('El nombre debe tener entre 2 y 100 caracteres.', 'error');
        if (btn) btn.disabled = false;
        return;
      }
      if (email.length > 100) {
        showToast('El correo electrónico no debe superar los 100 caracteres.', 'error');
        if (btn) btn.disabled = false;
        return;
      }
      if (phone.length > 50) {
        showToast('El teléfono no debe superar los 50 caracteres.', 'error');
        if (btn) btn.disabled = false;
        return;
      }
      
      var companyEl = document.getElementById('req-company');
      var company = sanitizeField(companyEl ? companyEl.value : '');
      if (company.length > 100) {
        showToast('El nombre de la empresa no debe superar los 100 caracteres.', 'error');
        if (btn) btn.disabled = false;
        return;
      }
      
      var profileEl = document.getElementById('req-profile');
      var profile = profileEl ? profileEl.value : '';

      var msgEl = document.getElementById('req-message');
      var message = sanitizeField(msgEl ? msgEl.value : '');
      if (message.length > 1500) {
        showToast('El mensaje no debe superar los 1500 caracteres.', 'error');
        if (btn) btn.disabled = false;
        return;
      }

      var serviceTitleEl = document.getElementById('service-title');
      var serviceTitleText = serviceTitleEl ? serviceTitleEl.textContent.trim() : 'Servicio Corporativo';

      var requestData = {
        name: name,
        phone: phone,
        email: email,
        company: company,
        message: message,
        serviceId: serviceId,
        serviceTitle: serviceTitleText,
        status: 'pending',
        type: 'standard_service',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      };

      if (profile) {
        requestData.profile = profile;
      }

      try {
        if (db) {
          await db.collection('service_requests').add(requestData);
        } else {
          // Preguntar consentimiento explícito del usuario antes de abrir WhatsApp (respetar privacidad)
          var userConsent = confirm('La base de datos de solicitudes no está disponible temporalmente. ¿Deseas enviar tu solicitud a través de WhatsApp para recibir asistencia inmediata?');
          if (userConsent) {
            var waMessage = 'Hola Futunet, me interesa el servicio de ' + serviceTitleText + '.\n\n' +
                            'Nombre: ' + name + '\n' +
                            'Teléfono: ' + phone + '\n' +
                            'Email: ' + email + '\n';
            if (company) waMessage += 'Empresa: ' + company + '\n';
            if (profile) waMessage += 'Perfil: ' + (profile === 'pyme' ? 'Pyme / Negocio Local' : 'Gran Empresa / Corporación') + '\n';
            waMessage += 'Detalles: ' + message;
            
            var waText = encodeURIComponent(waMessage);
            var waUrl = 'https://wa.me/18297411041?text=' + waText;
            var win = window.open(waUrl, '_blank', 'noopener,noreferrer');
            if (!win || win.closed || typeof win.closed === 'undefined') {
              window.location.href = waUrl;
            }
            showToast('Enviando solicitud por WhatsApp...', 'success');
          } else {
            showToast('Solicitud cancelada.', 'info');
          }
          if (btn) btn.disabled = false;
          return;
        }

        // Registrar timestamp de envío para cooldown
        try {
          sessionStorage.setItem(lastReqKey, String(now));
        } catch (_) {}

        showToast('Solicitud enviada exitosamente. Nos pondremos en contacto contigo.', 'success');
        form.reset();
      } catch (err) {
        console.error('Error al registrar solicitud de servicio:', err);
        showToast('Ocurrió un error al enviar. Por favor intenta de nuevo.', 'error');
      }

      if (btn) btn.disabled = false;
    });
  }

  // Helpers de UI
  function setText(id, text) {
    var el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function escapeHtml(str) {
    if (str === undefined || str === null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Se eliminó showToast local en favor de window.showToast global de main.js

  // Escuchar eventos de filtro desde la landing de seguridad
  document.addEventListener('filterSubcategory', async function(e) {
    var subcategory = e.detail;
    var container = document.getElementById('service-products-grid');
    var noProductsMsg = document.getElementById('no-products-msg');
    
    if (!container) return;
    
    container.innerHTML = '<div class="loading-products" style="grid-column: 1/-1; text-align:center; padding: 2rem;"><i class="fas fa-spinner fa-spin"></i> Cargando catálogo...</div>';
    container.style.display = 'grid';
    if(noProductsMsg) noProductsMsg.style.display = 'none';

    try {
      // Esperar a que la base de datos en memoria cargue desde inventory_data.js
      if (window.FutunetData && window.FutunetData.readyPromise) {
        await window.FutunetData.readyPromise;
      }

      var localProducts = [];
      if (window.mockDatabase && window.mockDatabase.length > 0) {
        localProducts = window.mockDatabase;
      } else if (window.FutunetData && window.FutunetData.products && window.FutunetData.products.length > 0) {
        localProducts = window.FutunetData.products;
      }

      // Fallback si no hay productos cargados en memoria aún, intentar recuperarlos de firestore
      if (localProducts.length === 0 && window.FutunetFirebase && window.FutunetFirebase.db) {
        if (!db) db = window.FutunetFirebase.db;
        var snapshot = await db.collection('products')
          .where('isActive', '==', true)
          .get();
        snapshot.forEach(function (doc) {
          var prod = doc.data();
          prod.id = doc.id;
          localProducts.push(prod);
        });
      }

      var products = [];
      localProducts.forEach(function (prod) {
        var catLower = String(prod.category || '').toLowerCase().trim();
        var subCatLower = String(prod.serviceSubcategory || '').toLowerCase().trim();
        var titleLower = String(prod.title || '').toLowerCase();
        
        if (window.currentServiceCategory === 'seguridad_electronica') {
          if (subcategory === 'seguridad_cctv') {
            if (subCatLower === 'seguridad_cctv' || catLower === 'cámaras de seguridad' || catLower === 'cámara de seguridad' || catLower === 'cctv') {
              products.push(prod);
            }
          } else if (subcategory === 'seguridad_control_accesos') {
            if (subCatLower === 'seguridad_control_accesos' || catLower === 'control de accesos' || catLower === 'acceso' || catLower === 'accesos') {
              products.push(prod);
            }
          } else if (subcategory === 'seguridad_video_porteros') {
            if (subCatLower === 'seguridad_video_porteros' || catLower === 'video portero' || catLower === 'video porteros' || catLower === 'video porteros inteligentes') {
              products.push(prod);
            }
          } else if (subcategory === 'seguridad_cercos') {
            if (subCatLower === 'seguridad_cercos' || catLower === 'cercos eléctricos' || catLower === 'cercos') {
              products.push(prod);
            }
          } else if (subcategory === 'seguridad_motores') {
            if (subCatLower === 'seguridad_motores' || catLower === 'motores' || catLower === 'motores de portón') {
              products.push(prod);
            }
          } else if (subcategory === 'seguridad_alarmas') {
            if (subCatLower === 'seguridad_alarmas' || catLower === 'alarmas' || catLower === 'sistemas de alarma' || catLower === 'alarmas inteligentes') {
              products.push(prod);
            }
          } else {
            // 'all': Mostrar cualquier producto de seguridad
            var isSecurity = 
              subCatLower.indexOf('seguridad_') === 0 ||
              catLower === 'cámaras de seguridad' ||
              catLower === 'cámara de seguridad' ||
              catLower === 'cctv' ||
              catLower === 'control de accesos' ||
              catLower === 'cerraduras' ||
              catLower === 'seguridad electrónica' ||
              catLower === 'seguridad electronica';
            
            if (isSecurity) {
              products.push(prod);
            }
          }
        } else if (window.currentServiceCategory === 'redes_datos') {
          if (subcategory === 'redes_cableado') {
            if (subCatLower === 'redes_cableado' || catLower === 'componentes de red' && (titleLower.includes('cable') || titleLower.includes('rj45') || titleLower.includes('plug') || titleLower.includes('terminal') || titleLower.includes('patch panel') || titleLower.includes('faceplate') || titleLower.includes('keystone') || titleLower.includes('jack') || titleLower.includes('cat 6') || titleLower.includes('cat 5'))) {
              products.push(prod);
            }
          } else if (subcategory === 'redes_wifi') {
            if (subCatLower === 'redes_wifi' || catLower === 'componentes de red' && (titleLower.includes('wifi') || titleLower.includes('access point') || titleLower.includes('ap ') || titleLower.includes('router') || titleLower.includes('unifi') || titleLower.includes('omada') || titleLower.includes('deco') || titleLower.includes('tapo'))) {
              products.push(prod);
            }
          } else if (subcategory === 'redes_switches') {
            if (subCatLower === 'redes_switches' || catLower === 'componentes de red' && (titleLower.includes('switch') || titleLower.includes('hub') || titleLower.includes('poe'))) {
              products.push(prod);
            }
          } else if (subcategory === 'redes_racks') {
            if (subCatLower === 'redes_racks' || catLower === 'componentes de red' && (titleLower.includes('rack') || titleLower.includes('gabinete') || titleLower.includes('organizador') || titleLower.includes('bandeja'))) {
              products.push(prod);
            }
          } else if (subcategory === 'redes_fibra') {
            if (subCatLower === 'redes_fibra' || catLower === 'componentes de red' && (titleLower.includes('fibra') || titleLower.includes('optical') || titleLower.includes('gpon') || titleLower.includes('sfp') || titleLower.includes('gbic') || titleLower.includes('patch cord fibra'))) {
              products.push(prod);
            }
          } else if (subcategory === 'redes_herramientas') {
            if (subCatLower === 'redes_herramientas' || catLower === 'componentes de red' && (titleLower.includes('ponchadora') || titleLower.includes('crimpeadora') || titleLower.includes('crimpadora') || titleLower.includes('tester') || titleLower.includes('pelacables') || titleLower.includes('herramienta'))) {
              products.push(prod);
            }
          } else {
            // 'all': Mostrar cualquier producto de redes
            var isNetwork = 
              subCatLower.indexOf('redes_') === 0 ||
              catLower === 'componentes de red' ||
              catLower === 'componentes de red wifi' ||
              catLower === 'redes' ||
              catLower === 'redes y datos' ||
              titleLower.includes('switch') ||
              titleLower.includes('router') ||
              titleLower.includes('cable utp') ||
              titleLower.includes('access point') ||
              titleLower.includes('rj45') ||
              titleLower.includes('rack') ||
              titleLower.includes('gabinete');
            
            if (isNetwork) {
              products.push(prod);
            }
          }
        } else if (window.currentServiceCategory === 'energia_climatizacion') {
          if (subcategory === 'energia_solar') {
            if (subCatLower === 'energia_solar' || catLower === 'energía solar' || catLower === 'paneles solares' || catLower === 'inversores solares' || titleLower.includes('solar') || titleLower.includes('panel') || titleLower.includes('growatt')) {
              products.push(prod);
            }
          } else if (subcategory === 'energia_inversores') {
            if (subCatLower === 'energia_inversores' || catLower === 'inversores' || titleLower.includes('inversor') || titleLower.includes('growatt') || titleLower.includes('must') || titleLower.includes('tristar')) {
              products.push(prod);
            }
          } else if (subcategory === 'energia_baterias') {
            if (subCatLower === 'energia_baterias' || catLower === 'baterias' || catLower === 'baterías' || titleLower.includes('bater') || titleLower.includes('litio') || titleLower.includes('gel') || titleLower.includes('ciclo profundo')) {
              products.push(prod);
            }
          } else if (subcategory === 'energia_ups') {
            if (subCatLower === 'energia_ups' || catLower === 'ups' || titleLower.includes('ups') || titleLower.includes('apc') || titleLower.includes('tripplite') || titleLower.includes('respaldo')) {
              products.push(prod);
            }
          } else if (subcategory === 'energia_clima') {
            if (subCatLower === 'energia_clima' || catLower === 'climatizacion' || catLower === 'aire acondicionado' || catLower === 'aires acondicionados' || titleLower.includes('aire') || titleLower.includes('split') || titleLower.includes('clima') || titleLower.includes('lennox') || titleLower.includes('carrier') || titleLower.includes('inverter')) {
              products.push(prod);
            }
          } else if (subcategory === 'energia_accesorios') {
            if (subCatLower === 'energia_accesorios' || catLower === 'proteccion' || catLower === 'accesorios de energia' || titleLower.includes('breaker') || titleLower.includes('fusible') || titleLower.includes('protector') || titleLower.includes('supresor') || titleLower.includes('gabinete') || titleLower.includes('corte')) {
              products.push(prod);
            }
          } else {
            // 'all': Mostrar cualquier producto de energía y climatización
            var isEnergy = 
              subCatLower.indexOf('energia_') === 0 ||
              catLower === 'energía y respaldo' ||
              catLower === 'energia y respaldo' ||
              prod.department === 'energia' ||
              titleLower.includes('inversor') ||
              titleLower.includes('bateria') ||
              titleLower.includes('batería') ||
              titleLower.includes('ups') ||
              titleLower.includes('solar') ||
              titleLower.includes('panel') ||
              titleLower.includes('aire') ||
              titleLower.includes('clima') ||
              titleLower.includes('inverter');
            
            if (isEnergy) {
              products.push(prod);
            }
          }
        } else if (window.currentServiceCategory === 'equipos_oficina') {
          if (subcategory === 'equipos_laptops') {
            if (subCatLower === 'equipos_laptops' || catLower === 'laptops corporativas' || catLower === 'laptops' || titleLower.includes('laptop') || titleLower.includes('notebook') || titleLower.includes('dell latitude') || titleLower.includes('thinkpad') || titleLower.includes('macbook') || titleLower.includes('computadora port')) {
              products.push(prod);
            }
          } else if (subcategory === 'equipos_desktops') {
            if (subCatLower === 'equipos_desktops' || catLower === 'computadoras' || catLower === 'desktop' || catLower === 'computadoras de escritorio' || titleLower.includes('desktop') || titleLower.includes('all in one') || titleLower.includes('optiplex') || titleLower.includes('workstation') || titleLower.includes('computadora de escritorio')) {
              products.push(prod);
            }
          } else if (subcategory === 'equipos_impresoras') {
            if (subCatLower === 'equipos_impresoras' || catLower === 'impresoras y consumibles' || catLower === 'impresoras' || catLower === 'consumibles y tinta' || titleLower.includes('impresora') || titleLower.includes('multifuncional') || titleLower.includes('tinta') || titleLower.includes('toner') || titleLower.includes('epson') || titleLower.includes('laserjet')) {
              products.push(prod);
            }
          } else if (subcategory === 'equipos_servidores') {
            if (subCatLower === 'equipos_servidores' || catLower === 'energía y respaldo' || catLower === 'ups' || titleLower.includes('servidor') || titleLower.includes('nas') || titleLower.includes('synology') || titleLower.includes('rack') || titleLower.includes('ups') || titleLower.includes('apc') || titleLower.includes('back-ups')) {
              products.push(prod);
            }
          } else if (subcategory === 'equipos_accesorios') {
            if (subCatLower === 'equipos_accesorios' || catLower === 'periféricos y partes' || catLower === 'perifericos' || titleLower.includes('teclado') || titleLower.includes('mouse') || titleLower.includes('monitor') || titleLower.includes('logitech') || titleLower.includes('licencia') || titleLower.includes('office 365') || titleLower.includes('windows 11')) {
              products.push(prod);
            }
          } else if (subcategory === 'oficina_mobiliario') {
            if (subCatLower === 'oficina_mobiliario' || catLower === 'mobiliario' || catLower === 'papelería y suministros' || catLower === 'papeleria' || titleLower.includes('escritorio') || titleLower.includes('silla') || titleLower.includes('sillon') || titleLower.includes('estante') || titleLower.includes('archivador') || titleLower.includes('papel')) {
              products.push(prod);
            }
          } else {
            // 'all': Mostrar cualquier producto de cómputo o papelería/mobiliario de oficina
            var isOffice = 
              subCatLower.indexOf('equipos_') === 0 ||
              subCatLower.indexOf('oficina_') === 0 ||
              prod.department === 'equipos' ||
              prod.department === 'oficina' ||
              catLower === 'laptops corporativas' ||
              catLower === 'computadoras' ||
              catLower === 'impresoras y consumibles' ||
              catLower === 'periféricos y partes' ||
              catLower === 'mobiliario' ||
              catLower === 'papelería y suministros';
            
            if (isOffice) {
              products.push(prod);
            }
          }
        }
      });

      if (products.length > 0) {
        if (typeof window.renderProductsGrid === 'function') {
          container.innerHTML = '';
          window.renderProductsGrid(products, { target: container });
          if (typeof window.updateInlineCartButtons === 'function') {
            window.updateInlineCartButtons();
          }
        } else {
          renderProductsGrid(products, container);
        }
        container.style.display = 'grid';
      } else {
        container.innerHTML = '';
        container.style.display = 'none';
        if(noProductsMsg) noProductsMsg.style.display = 'block';
      }
    } catch (err) {
      console.error('Error al filtrar productos:', err);
      container.innerHTML = '<div style="grid-column: 1/-1; text-align:center; padding:20px;">Error al cargar los productos.</div>';
    }
  });

  // Auto-inicializar cuando el DOM esté listo (resiliente)
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})();
