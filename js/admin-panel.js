/**
 * Futunet Admin Panel Logic
 * CRUD operations for inventory, users, discounts, orders, config, banners, categories, brands, searches, audit
 */
(function () {
  'use strict';

  var db, storage, currentUserData, ordersChart, searchesChart;
  var lastAdminModalFocus = null;

  function compressToWebP(file, quality) {
    return new Promise(function(resolve, reject) {
      if (!file || !file.type.match(/image.*/)) {
        resolve(file);
        return;
      }
      var reader = new FileReader();
      reader.onload = function(e) {
        var img = new Image();
        img.onload = function() {
          var canvas = document.createElement('canvas');
          var max_width = 1200;
          var max_height = 1200;
          var width = img.width;
          var height = img.height;
          
          if (width > height) {
            if (width > max_width) {
              height = Math.round((height * max_width) / width);
              width = max_width;
            }
          } else {
            if (height > max_height) {
              width = Math.round((width * max_height) / height);
              height = max_height;
            }
          }
          
          canvas.width = width;
          canvas.height = height;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          
          canvas.toBlob(function(blob) {
            if (blob) {
              var newFileName = file.name.substring(0, file.name.lastIndexOf('.')) + '.webp';
              var compressedFile = new File([blob], newFileName, {
                type: 'image/webp',
                lastModified: Date.now()
              });
              resolve(compressedFile);
            } else {
              resolve(file);
            }
          }, 'image/webp', quality || 0.82);
        };
        img.onerror = function() { resolve(file); };
        img.src = e.target.result;
      };
      reader.onerror = function() { resolve(file); };
      reader.readAsDataURL(file);
    });
  }

  var currentHistoryUserId = null;
  var currentPageInventory = 1;
  var currentPageUsers = 1;
  var currentPageOrders = 1;
  var currentPageDiscounts = 1;
  var currentPageAudit = 1;
  var itemsPerPage = 20;

  var allOrders = [];
  var currentOrdersSearchQuery = '';
  var currentOrdersStatusFilter = 'all';

  var allDiscounts = [];
  var currentDiscountSearchQuery = '';

  var allAuditLogs = [];
  var currentAuditSearchQuery = '';
  var loadedPanels = {};
  var dashboardRefreshInProgress = false;

  function checkPermission(allowedRoles, errorMessage) {
    if (!currentUserData) return false;
    var roles = Array.isArray(currentUserData.roles) ? currentUserData.roles : [currentUserData.role || 'user'];
    var isSuper = roles.includes('superadmin');
    var hasAccess = isSuper || roles.some(function (r) { return allowedRoles.includes(r); });
    if (!hasAccess) {
      showToast(errorMessage || 'No tienes permisos para realizar esta acción.', 'error');
      return false;
    }
    return true;
  }

  function currentUserHasRole(role) {
    if (!currentUserData) return false;
    var roles = Array.isArray(currentUserData.roles) ? currentUserData.roles : [];
    return currentUserData.role === role || roles.includes(role);
  }

  function sanitizeAdminUserInput(val, maxLen) {
    var max = maxLen || 100;
    return String(val || '')
      .replace(/<[^>]*>/g, '')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      .trim()
      .slice(0, max);
  }

  function init() {
    db = window.FutunetFirebase.db;
    storage = window.FutunetFirebase.storage;
    currentUserData = FutunetAuth.getUserData();

    var greetingName = document.getElementById('dashboard-greeting-name');
    if (greetingName) {
      var preferredName = String(currentUserData.displayName || currentUserData.name || currentUserData.email || 'equipo').trim();
      greetingName.textContent = preferredName.includes('@') ? preferredName.split('@')[0] : preferredName.split(/\s+/)[0];
    }

    // Seed only from a catalog role. Other scoped roles must never attempt writes.
    if (currentUserHasRole('superadmin') || currentUserHasRole('admin') || currentUserHasRole('editor')) {
      seedDefaultCategoriesAndBrands();
    }

    // Load only the visible section. Remaining panels are fetched on first use.
    loadPanel('dashboard');

    // Setup logout button listener
    var logoutBtn = document.getElementById('btn-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async function () {
        if (await showConfirmModal('Cerrar sesión', '¿Estás seguro de que deseas salir del panel de administración?')) {
          try {
            await window.FutunetFirebase.auth.signOut();
            showToast('Sesión cerrada con éxito', 'success');
            setTimeout(function () { window.location.href = 'login.html'; }, 1000);
          } catch (err) {
            showToast('Error al cerrar sesión: ' + err.message, 'error');
          }
        }
      });
    }

    setupModals();
    initImageUploader();
    initBannerUploader();
    initBrandUploader();
    initRealTimeBadges();

    // Auto-migrate hidden items ONCE without user intervention (only if DB is empty)
    if (currentUserData.role === 'superadmin' && !localStorage.getItem('futunet_auto_migrated_v2')) {
      localStorage.setItem('futunet_auto_migrated_v2', 'true');
      db.collection('products').limit(1).get().then(function (snapshot) {
        if (snapshot.empty) {
          syncToFirebase();
        }
      }).catch(function (err) {
        console.warn('Error checking products collection for auto-migrate:', err);
      });
    }
  }

  function loadPanel(panelName, forceReload) {
    if (!db || (!forceReload && loadedPanels[panelName])) return Promise.resolve();
    loadedPanels[panelName] = true;

    var loaders = {
      dashboard: function () { return loadDashboardStats(); },
      inventory: function () { return loadInventory(); },
      users: function () { return loadUsers(); },
      'financing-management': function () { return window.AdminFinancing ? window.AdminFinancing.load() : Promise.resolve(); },
      discounts: function () { return loadDiscounts(); },
      orders: function () { return loadOrders(); },
      banners: function () { return loadBanners(); },
      'marketing-calendar': function () { updateCopywritingAssistant(); },
      'categories-brands': function () { return Promise.all([loadCategories(), loadBrands()]); },
      searches: function () { return loadSearchQueries(); },
      audit: function () { return loadAuditLogs(); },
      'service-requests': function () { return loadServiceRequests(); },
      suggestions: function () { return loadSuggestions(); },
      'internet-management': function () { return Promise.all([loadInternetClients(), loadInternetPayments()]); },
      'clients-map': function () { return initClientsMap(); },
      'visual-editor': function () { return loadLayout(); },
      config: function () { return loadConfig(); },
      competitors: function () { return loadCompetitors(); },
      'ai-server': function () { if (window.AdminAIServer) window.AdminAIServer.init(); return Promise.resolve(); }
    };

    if (!loaders[panelName]) return Promise.resolve();
    return Promise.resolve(loaders[panelName]()).then(function () { return true; }).catch(function (error) {
      loadedPanels[panelName] = false;
      if (panelName === 'dashboard') setDashboardUpdated('No se pudieron cargar todos los datos. Intenta actualizar.');
      console.warn('Error loading admin panel "' + panelName + '":', error);
      return false;
    });
  }

  function setDashboardUpdated(message) {
    var updated = document.getElementById('dashboard-updated');
    if (!updated) return;
    if (message) {
      updated.innerHTML = '<span class="admin-live-dot" aria-hidden="true"></span> ' + escapeHtml(message);
      return;
    }
    var formatted = new Intl.DateTimeFormat('es-DO', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(new Date());
    updated.innerHTML = '<span class="admin-live-dot" aria-hidden="true"></span> Datos actualizados a las ' + escapeHtml(formatted);
  }

  function updateDashboardOperationalStatus() {
    var status = document.getElementById('dashboard-operational-status');
    if (!status) return;
    var visibleValues = Array.from(document.querySelectorAll('.admin-queue-card:not([hidden]) strong')).map(function (el) {
      var value = Number(String(el.textContent || '').replace(/[^0-9.-]/g, ''));
      return Number.isFinite(value) ? value : null;
    });
    if (!visibleValues.length || visibleValues.some(function (value) { return value == null; })) {
      status.textContent = 'Consultando pendientes…';
      status.className = 'admin-operational-status';
      return;
    }
    var total = visibleValues.reduce(function (sum, value) { return sum + value; }, 0);
    status.textContent = total ? total + (total === 1 ? ' pendiente por atender' : ' pendientes por atender') : 'Todo al día';
    status.className = 'admin-operational-status ' + (total ? 'has-pending' : 'is-clear');
  }

  function setDashboardQueueCount(id, value) {
    setText(id, value == null ? '—' : value);
    updateDashboardOperationalStatus();
  }

  async function refreshDashboard() {
    if (dashboardRefreshInProgress) return;
    dashboardRefreshInProgress = true;
    var button = document.getElementById('btn-refresh-dashboard');
    var panel = document.querySelector('[data-admin-panel="dashboard"]');
    if (button) {
      button.disabled = true;
      button.classList.add('is-loading');
    }
    if (panel) panel.setAttribute('aria-busy', 'true');
    setDashboardUpdated('Actualizando información…');
    try {
      var refreshed = await loadPanel('dashboard', true);
      showToast(refreshed === false ? 'No fue posible actualizar todos los datos.' : 'Dashboard actualizado.', refreshed === false ? 'error' : 'success');
    } catch (error) {
      showToast('No fue posible actualizar todos los datos.', 'error');
    } finally {
      dashboardRefreshInProgress = false;
      if (button) {
        button.disabled = false;
        button.classList.remove('is-loading');
      }
      if (panel) panel.removeAttribute('aria-busy');
    }
  }

  // ═══════════════════════════════════
  // SEED DEFAULT DATA
  // ═══════════════════════════════════
  async function seedDefaultCategoriesAndBrands() {
    try {
      var catsSnapshot = await db.collection('categories').get();
      if (catsSnapshot.empty) {
        var defaultCats = [
          { name: 'Cámaras de seguridad', icon: 'shield-check' },
          { name: 'Control de accesos', icon: 'key' },
          { name: 'Cerraduras', icon: 'lock' },
          { name: 'Laptops corporativas', icon: 'laptop' },
          { name: 'Computadoras', icon: 'monitor' },
          { name: 'Impresoras y consumibles', icon: 'printer' },
          { name: 'Periféricos y partes', icon: 'mouse' },
          { name: 'Componentes de red wifi', icon: 'wifi' },
          { name: 'Infraestructura de datos', icon: 'server' },
          { name: 'Cristalería y divisiones', icon: 'layout' },
          { name: 'Remozamiento profesional', icon: 'hammer' },
          { name: 'Papelería y suministros', icon: 'paperclip' },
          { name: 'Escritorios', icon: 'table' },
          { name: 'Sillas y sillones', icon: 'armchair' },
          { name: 'Estantes y archivos', icon: 'archive' },
          { name: 'Energía y respaldo', icon: 'battery-charging' },
          { name: 'Servicios', icon: 'briefcase' }
        ];
        var batch = db.batch();
        defaultCats.forEach(function (c) {
          var ref = db.collection('categories').doc();
          batch.set(ref, c);
        });
        await batch.commit();
        console.log('Default categories seeded.');
      }
      
      var brandsSnapshot = await db.collection('brands').get();
      if (brandsSnapshot.empty) {
        var defaultBrands = [
          { name: 'Dell', logo: 'img/marcas/dell.svg' },
          { name: 'HP', logo: 'img/marcas/hp.svg' },
          { name: 'Hikvision', logo: 'img/marcas/hikvision.svg' },
          { name: 'Epson', logo: 'img/marcas/epson.svg' },
          { name: 'Lenovo', logo: 'img/marcas/lenovo.svg' }
        ];
        var batch = db.batch();
        defaultBrands.forEach(function (b) {
          var ref = db.collection('brands').doc();
          batch.set(ref, b);
        });
        await batch.commit();
        console.log('Default brands seeded.');
      }
    } catch (e) {
      console.warn('Seeding error:', e);
    }
  }

  // ═══════════════════════════════════
  // AUDIT LOGS LOGGER
  // ═══════════════════════════════════
  async function writeAuditLog(action, details, metadata) {
    try {
      var logData = {
        action: action,
        details: details,
        userEmail: currentUserData.email || 'Anónimo',
        userId: currentUserData.uid || '',
        timestamp: firebase.firestore.FieldValue.serverTimestamp()
      };
      if (metadata) {
        logData.metadata = metadata;
      }
      await db.collection('audit_logs').add(logData);
      loadAuditLogs();
    } catch (e) {
      console.warn('Error writing audit log:', e);
    }
  }

  // ═══════════════════════════════════
  // DASHBOARD STATS & ALERTS
  // ═══════════════════════════════════
  async function loadDashboardStatsLegacy() {
    try {
      var products = await db.collection('products').get();
      var users = await db.collection('users').get();
      var orders = await db.collection('orders').get();
      var discounts = await db.collection('discounts').where('isActive', '==', true).get();

      setText('stat-products', products.size);
      setText('stat-users', users.size);
      setText('stat-orders', orders.size);
      setText('stat-discounts', discounts.size);

      // Inventory alerts
      var alertsContainer = document.getElementById('dashboard-stock-alerts');
      if (alertsContainer) {
        var html = '';
        products.forEach(function (doc) {
          var p = doc.data();
          if (p.stock != null) {
            var stock = parseInt(p.stock);
            if (stock === 0) {
              html += '<div style="display:flex; justify-content:space-between; align-items:center; background:#fee2e2; border-left:4px solid #ef4444; padding:10px 14px; border-radius:8px; font-size:0.85rem;"><span style="color:#991b1b; font-weight:600;">' + escapeHtml(p.title) + '</span><span style="background:#ef4444; color:white; padding:2px 8px; border-radius:12px; font-size:0.75rem; font-weight:700;">AGOTADO</span></div>';
            } else if (stock <= 5) {
              html += '<div style="display:flex; justify-content:space-between; align-items:center; background:#fef3c7; border-left:4px solid #f59e0b; padding:10px 14px; border-radius:8px; font-size:0.85rem;"><span style="color:#92400e; font-weight:600;">' + escapeHtml(p.title) + '</span><span style="background:#f59e0b; color:white; padding:2px 8px; border-radius:12px; font-size:0.75rem; font-weight:700;">BAJO STOCK (' + stock + ')</span></div>';
            }
          }
        });
        alertsContainer.innerHTML = html || '<div style="color:#10b981; text-align:center; padding:16px; font-weight:500;">✓ Todo el inventario en buen estado</div>';
      }

      // Recent Activity
      var activityContainer = document.getElementById('dashboard-audit-activity');
      if (activityContainer) {
        var logs = await db.collection('audit_logs').orderBy('timestamp', 'desc').limit(5).get();
        var html = '';
        logs.forEach(function (doc) {
          var log = doc.data();
          var time = log.timestamp ? new Date(log.timestamp.seconds * 1000).toLocaleTimeString('es-DO', {hour: '2-digit', minute:'2-digit'}) : '';
          var date = log.timestamp ? new Date(log.timestamp.seconds * 1000).toLocaleDateString('es-DO') : '';
          html += '<div style="background:#f3f7fc; padding:10px 14px; border-radius:8px; font-size:0.82rem; border:1px solid #e5eef8; margin-bottom:8px;">' +
            '<div style="display:flex; justify-content:space-between; margin-bottom:4px; font-weight:600; color:#394c60;">' +
            '<span>' + escapeHtml(log.userEmail) + '</span>' +
            '<span style="font-size:0.75rem; color:#76889e;">' + date + ' ' + time + '</span>' +
            '</div>' +
            '<div style="color:#0a101d;">' + escapeHtml(log.action) + ': <span style="color:#76889e;">' + escapeHtml(log.details) + '</span></div>' +
            '</div>';
        });
        activityContainer.innerHTML = html || '<div style="color:#76889e; text-align:center; padding:16px;">Sin actividad registrada</div>';
      }

      // Render monthly orders chart (line chart)
      var monthlyCounts = {};
      orders.forEach(function (doc) {
        var o = doc.data();
        var date;
        if (o.createdAt && typeof o.createdAt.toDate === 'function') {
          date = o.createdAt.toDate();
        } else if (o.createdAt && o.createdAt.seconds) {
          date = new Date(o.createdAt.seconds * 1000);
        } else if (o.createdAt) {
          date = new Date(o.createdAt);
        } else {
          return;
        }
        var year = date.getFullYear();
        var month = date.getMonth(); // 0-11
        var key = year + '-' + (month < 9 ? '0' : '') + (month + 1);
        monthlyCounts[key] = (monthlyCounts[key] || 0) + 1;
      });

      var monthKeys = [];
      var now = new Date();
      for (var i = 5; i >= 0; i--) {
        var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        var y = d.getFullYear();
        var m = d.getMonth();
        var k = y + '-' + (m < 9 ? '0' : '') + (m + 1);
        monthKeys.push(k);
      }

      var monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
      var labels = monthKeys.map(function (k) {
        var parts = k.split('-');
        var y = parts[0];
        var mIndex = parseInt(parts[1], 10) - 1;
        return monthNames[mIndex] + ' ' + y;
      });

      var dataPoints = monthKeys.map(function (k) {
        return monthlyCounts[k] || 0;
      });

      var ctxOrders = document.getElementById('chart-orders');
      if (ctxOrders && typeof Chart !== 'undefined') {
        if (ordersChart) {
          ordersChart.destroy();
        }
        ordersChart = new Chart(ctxOrders, {
          type: 'line',
          data: {
            labels: labels,
            datasets: [{
              label: 'Pedidos',
              data: dataPoints,
              borderColor: '#2ecc71',
              backgroundColor: 'rgba(46, 204, 113, 0.1)',
              borderWidth: 2,
              fill: true,
              tension: 0.3,
              pointBackgroundColor: '#2ecc71',
              pointRadius: 4
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false }
            },
            scales: {
              y: {
                beginAtZero: true,
                ticks: {
                  stepSize: 1,
                  precision: 0
                }
              }
            }
          }
        });
      }

      // Render search query frequency chart (bar chart)
      var searchSnap = await db.collection('search_queries').get();
      var searchFreq = {};
      searchSnap.forEach(function (doc) {
        var data = doc.data();
        var q = String(data.query || '').trim().toLowerCase();
        if (q) {
          searchFreq[q] = (searchFreq[q] || 0) + 1;
        }
      });

      var topSearches = Object.entries(searchFreq)
        .sort(function (a, b) { return b[1] - a[1]; })
        .slice(0, 5);

      var searchLabels = topSearches.map(function (x) { return x[0]; });
      var searchCounts = topSearches.map(function (x) { return x[1]; });

      var ctxSearches = document.getElementById('chart-searches');
      if (ctxSearches && typeof Chart !== 'undefined') {
        if (searchesChart) {
          searchesChart.destroy();
        }
        searchesChart = new Chart(ctxSearches, {
          type: 'bar',
          data: {
            labels: searchLabels.length > 0 ? searchLabels : ['Sin búsquedas'],
            datasets: [{
              label: 'Frecuencia',
              data: searchCounts.length > 0 ? searchCounts : [0],
              backgroundColor: '#f1c40f',
              borderRadius: 4,
              barThickness: 24
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false }
            },
            scales: {
              y: {
                beginAtZero: true,
                ticks: {
                  stepSize: 1,
                  precision: 0
                }
              }
            }
          }
        });
      }

    } catch (e) {
      console.warn('Stats load error:', e);
    }
  }

  // ═══════════════════════════════════
  // INVENTORY
  // ═══════════════════════════════════
  async function loadDashboardStats() {
    var canReadInventory = ['superadmin', 'admin', 'editor'].some(currentUserHasRole);
    var canReadUsers = ['superadmin', 'admin', 'support_agent'].some(currentUserHasRole);
    var canReadOrders = ['superadmin', 'admin', 'editor', 'support_agent', 'billing_clerk'].some(currentUserHasRole);
    var canReadDiscounts = ['superadmin', 'admin', 'marketing_manager'].some(currentUserHasRole);
    var canReadSearches = ['superadmin', 'admin', 'marketing_manager'].some(currentUserHasRole);
    var canReadAudit = ['superadmin', 'admin'].some(currentUserHasRole);

    function countDocuments(query) {
      if (typeof query.count === 'function') {
        return query.count().get().then(function (snapshot) { return snapshot.data().count; });
      }
      return query.limit(1000).get().then(function (snapshot) { return snapshot.size; });
    }

    var taskMap = {
      products: canReadInventory ? db.collection('products').limit(1000).get() : Promise.resolve(null),
      productCount: canReadInventory ? countDocuments(db.collection('products')) : Promise.resolve(null),
      users: canReadUsers ? countDocuments(db.collection('users')) : Promise.resolve(null),
      orders: canReadOrders ? db.collection('orders').orderBy('createdAt', 'desc').limit(500).get() : Promise.resolve(null),
      orderCount: canReadOrders ? countDocuments(db.collection('orders')) : Promise.resolve(null),
      pendingOrders: canReadOrders ? countDocuments(db.collection('orders').where('status', '==', 'pending')) : Promise.resolve(null),
      discounts: canReadDiscounts ? countDocuments(db.collection('discounts').where('isActive', '==', true)) : Promise.resolve(null),
      searches: canReadSearches ? db.collection('search_queries').limit(1000).get() : Promise.resolve(null),
      audit: canReadAudit ? db.collection('audit_logs').orderBy('timestamp', 'desc').limit(5).get() : Promise.resolve(null)
    };
    var taskKeys = Object.keys(taskMap);
    var settled = await Promise.allSettled(taskKeys.map(function (key) { return taskMap[key]; }));
    var result = {};
    settled.forEach(function (entry, index) {
      result[taskKeys[index]] = entry.status === 'fulfilled' ? entry.value : null;
      if (entry.status === 'rejected') {
        console.warn('Dashboard query failed (' + taskKeys[index] + '):', entry.reason);
      }
    });

    setText('stat-products', result.productCount == null ? '—' : result.productCount);
    setText('stat-users', result.users == null ? '—' : result.users);
    setText('stat-orders', result.orderCount == null ? '—' : result.orderCount);
    setText('stat-orders-pending', result.pendingOrders == null ? '—' : result.pendingOrders);
    setDashboardQueueCount('queue-orders', result.pendingOrders);
    setText('stat-discounts', result.discounts == null ? '—' : result.discounts);

    var alertsContainer = document.getElementById('dashboard-stock-alerts');
    if (alertsContainer) {
      var alerts = [];
      if (result.products) {
        result.products.forEach(function (doc) {
          var product = doc.data();
          if (product.isActive === false || product.stock == null) return;
          var stock = Number(product.stock);
          var threshold = Number(product.lowStockThreshold == null ? 5 : product.lowStockThreshold);
          if (stock <= threshold) alerts.push({ product: product, stock: stock });
        });
      }
      alerts.sort(function (a, b) { return a.stock - b.stock; });
      if (!result.products) {
        setText('stat-low-stock', '—');
        setDashboardQueueCount('queue-stock', null);
        alertsContainer.innerHTML = '<div class="admin-dashboard-empty">No se pudo consultar el inventario en este momento.</div>';
      } else {
        setText('stat-low-stock', alerts.length);
        setDashboardQueueCount('queue-stock', alerts.length);
        alertsContainer.innerHTML = alerts.slice(0, 30).map(function (entry) {
          var exhausted = entry.stock <= 0;
          return '<div class="admin-dashboard-alert' + (exhausted ? ' is-exhausted' : '') + '">' +
            '<strong>' + escapeHtml(entry.product.title || entry.product.name || 'Producto sin nombre') + '</strong>' +
            '<span class="admin-dashboard-pill">' +
            (exhausted ? 'AGOTADO' : 'QUEDAN ' + entry.stock) + '</span></div>';
        }).join('') || '<div class="admin-dashboard-empty is-success">✓ Todo el inventario está en buen estado</div>';
      }
    }

    var activityContainer = document.getElementById('dashboard-audit-activity');
    if (activityContainer) {
      if (!canReadAudit) {
        activityContainer.innerHTML = '<div class="admin-dashboard-empty">Actividad visible solo para roles autorizados</div>';
      } else {
        var activityHtml = '';
        if (result.audit) {
          result.audit.forEach(function (doc) {
            var log = doc.data();
            var logDate = log.timestamp && typeof log.timestamp.toDate === 'function' ? log.timestamp.toDate() : null;
            activityHtml += '<div class="admin-dashboard-activity">' +
              '<div class="admin-dashboard-activity-head"><strong>' + escapeHtml(log.userEmail || 'Sistema') + '</strong><time' +
              (logDate ? ' datetime="' + logDate.toISOString() + '"' : '') + '>' +
              (logDate ? logDate.toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '') + '</time></div>' +
              '<p>' + escapeHtml(log.action || '') + (log.details ? ': ' + escapeHtml(log.details) : '') + '</p></div>';
          });
        }
        activityContainer.innerHTML = activityHtml || '<div class="admin-dashboard-empty">Sin actividad registrada</div>';
      }
    }

    var monthKeys = [];
    var monthlyCounts = {};
    var now = new Date();
    for (var monthOffset = 5; monthOffset >= 0; monthOffset--) {
      var monthDate = new Date(now.getFullYear(), now.getMonth() - monthOffset, 1);
      monthKeys.push(monthDate.getFullYear() + '-' + String(monthDate.getMonth() + 1).padStart(2, '0'));
    }
    if (result.orders) {
      result.orders.forEach(function (doc) {
        var order = doc.data();
        var date = order.createdAt && typeof order.createdAt.toDate === 'function' ? order.createdAt.toDate() : null;
        if (!date) return;
        var key = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
        if (monthKeys.includes(key)) monthlyCounts[key] = (monthlyCounts[key] || 0) + 1;
      });
    }
    var monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    var ctxOrders = document.getElementById('chart-orders');
    if (ctxOrders && typeof Chart !== 'undefined') {
      if (ordersChart) ordersChart.destroy();
      ordersChart = new Chart(ctxOrders, {
        type: 'line',
        data: {
          labels: monthKeys.map(function (key) {
            var parts = key.split('-');
            return monthNames[Number(parts[1]) - 1] + ' ' + parts[0];
          }),
          datasets: [{
            label: 'Pedidos',
            data: monthKeys.map(function (key) { return monthlyCounts[key] || 0; }),
            borderColor: '#2ecc71',
            backgroundColor: 'rgba(46,204,113,0.1)',
            borderWidth: 2,
            fill: true,
            tension: 0.3,
            pointBackgroundColor: '#2ecc71',
            pointRadius: 4
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, ticks: { stepSize: 1, precision: 0 } } }
        }
      });
    }

    var searchFrequency = {};
    if (result.searches) {
      result.searches.forEach(function (doc) {
        var query = String(doc.data().query || '').trim().toLowerCase();
        if (query) searchFrequency[query] = (searchFrequency[query] || 0) + 1;
      });
    }
    var topSearches = Object.entries(searchFrequency)
      .sort(function (a, b) { return b[1] - a[1]; })
      .slice(0, 5);
    var ctxSearches = document.getElementById('chart-searches');
    if (ctxSearches && typeof Chart !== 'undefined') {
      if (searchesChart) searchesChart.destroy();
      searchesChart = new Chart(ctxSearches, {
        type: 'bar',
        data: {
          labels: topSearches.length ? topSearches.map(function (entry) { return entry[0]; }) : ['Sin datos disponibles'],
          datasets: [{
            label: 'Frecuencia',
            data: topSearches.length ? topSearches.map(function (entry) { return entry[1]; }) : [0],
            backgroundColor: '#f1c40f',
            borderRadius: 4,
            barThickness: 24
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, ticks: { stepSize: 1, precision: 0 } } }
        }
      });
    }
    setDashboardUpdated();
  }

  var allProducts = [];
  var currentCategoryFilter = 'all';
  var currentSearchQuery = '';

  async function loadInventory() {
    if (currentUserData.role === 'superadmin') {
      var syncBtn = document.getElementById('btn-sync-firebase');
      if (syncBtn) syncBtn.style.display = 'inline-flex';
    }

    var sourceFilter = document.getElementById('inventory-source-filter');
    if (sourceFilter) {
      if (currentUserData.role === 'admin' || currentUserData.role === 'superadmin') {
        sourceFilter.style.display = 'inline-flex';
      } else {
        sourceFilter.style.display = 'none';
        sourceFilter.value = 'futunet';
      }
    }

    var tbody = document.getElementById('inventory-table-body');
    if (!tbody) return;
    tbody.innerHTML = getTableSkeletonHtml(6, 6);

    try {
      var source = sourceFilter ? sourceFilter.value : 'futunet';
      var snapshot;
      allProducts = [];
      
      var catFilterEl = document.getElementById('inventory-category-filter');

      if (source === 'creaticos') {
        if (catFilterEl) catFilterEl.style.display = 'none';
        snapshot = await db.collection('creaticos_products').get();
        snapshot.forEach(function (doc) {
          var data = doc.data();
          allProducts.push({
            id: doc.id,
            title: data.name || '',
            desc: data.description || '',
            price: data.price || 0,
            tax: data.tax || 18,
            category: 'Creaticos',
            stock: data.stock == null ? null : data.stock,
            isActive: data.isActive !== false,
            _isCreaticos: true,
            sku: data.sku || '',
            reference: data.reference || '',
            barcode: data.barcode || ''
          });
        });
      } else {
        if (catFilterEl) catFilterEl.style.display = 'inline-flex';
        snapshot = await db.collection('products').orderBy('title').get();
        snapshot.forEach(function (doc) {
          allProducts.push({ id: doc.id, ...doc.data(), _isCreaticos: false });
        });
        populateCategoryFilter(allProducts);
      }
      filterAndRenderInventory();
    } catch (e) {
      console.error('Inventory load error:', e);
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar inventario. Verifica las reglas de Firestore.</td></tr>';
    }
  }

  function renderInventoryTable(products) {
    var tbody = document.getElementById('inventory-table-body');
    if (!tbody) return;

    if (products.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#76889e;">No hay productos. Click "Agregar producto" para comenzar.</td></tr>';
      return;
    }

    var html = '';
    products.forEach(function (p) {
      var img = p.img || (p.gallery && p.gallery[0]) || 'img/logo.webp';
      var statusBadge = (p.isActive !== false) ? 
        '<span style="background:#d1fae5; color:#065f46; padding:2px 8px; border-radius:12px; font-size:0.75rem; font-weight:600; margin-left:8px;">Visible</span>' : 
        '<span style="background:#fee2e2; color:#991b1b; padding:2px 8px; border-radius:12px; font-size:0.75rem; font-weight:600; margin-left:8px;">Oculto</span>';
      
      var eyeIcon = (p.isActive !== false) ? 
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>' : 
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>';

      var eyeBtn = '  <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.toggleProductActive(\'' + p.id + '\', ' + (p.isActive !== false) + ')" title="Ocultar/Mostrar">' + eyeIcon + '</button>';

      var codeInfo = '';
      if (p.sku || p.reference) {
        var parts = [];
        if (p.sku) parts.push('SKU: ' + p.sku);
        if (p.reference) parts.push('Ref: ' + p.reference);
        codeInfo = '<br><span style="font-size:0.75rem; color:#76889e; font-weight:500;">' + escapeHtml(parts.join(' | ')) + '</span>';
      }

      html += '<tr>' +
        '<td data-label="Imagen"><img src="' + escapeAttr(img) + '" style="width:48px;height:48px;object-fit:cover;border-radius:10px;" alt="" onerror="this.onerror=null;this.src=\'img/logo.webp\'"></td>' +
        '<td data-label="Nombre"><strong style="color:#0a101d;">' + escapeHtml(p.title || 'Sin nombre') + '</strong>' + (p._isCreaticos ? '' : statusBadge) + codeInfo + '</td>' +
        '<td data-label="Categoría" class="col-hide-mobile">' + escapeHtml(p.category || p.department || '-') + '</td>' +
        '<td data-label="Precio">' + formatPrice(p.price) + '</td>' +
        '<td data-label="Stock" class="col-hide-mobile">' + (p.stock != null ? p.stock : '-') + '</td>' +
        '<td data-label="Acciones">' +
        eyeBtn +
        '  <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.editProduct(\'' + p.id + '\')" title="Editar"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>' +
        '  <button class="admin-btn admin-btn-danger admin-btn-sm" onclick="AdminPanel.deleteProduct(\'' + p.id + '\')" title="Archivar"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></button>' +
        '</td>' +
        '</tr>';
    });
    tbody.innerHTML = html;
  }

  function normalizeSearchText(str) {
    return String(str || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\u00f1/g, 'n').replace(/\u00d1/g, 'n')
      .replace(/[^a-z0-9\s]/g, '')
      .trim();
  }

  function filterAndRenderInventory() {
    var filtered = allProducts;
    
    // 1. Filter by category
    if (currentCategoryFilter !== 'all') {
      filtered = filtered.filter(function (p) {
        var cat = p.category || p.department || '';
        return cat.trim() === currentCategoryFilter;
      });
    }
    
    // 2. Filter by smart search query (all query words must match somewhere)
    var cleanQuery = normalizeSearchText(currentSearchQuery);
    if (cleanQuery) {
      var queryWords = cleanQuery.split(/\s+/).filter(Boolean);
      filtered = filtered.filter(function (p) {
        var title = normalizeSearchText(p.title);
        var brand = normalizeSearchText(p.brand);
        var category = normalizeSearchText(p.category || p.department);
        var desc = normalizeSearchText(p.desc);
        var combinedText = title + ' ' + brand + ' ' + category + ' ' + desc;
        
        return queryWords.every(function (word) {
          return combinedText.includes(word);
        });
      });
    }
    
    var totalItems = filtered.length;
    var startIndex = (currentPageInventory - 1) * itemsPerPage;
    var pagedProducts = filtered.slice(startIndex, startIndex + itemsPerPage);

    renderInventoryTable(pagedProducts);

    renderPagination('inventory-pagination', totalItems, itemsPerPage, currentPageInventory, function (newPage) {
      currentPageInventory = newPage;
      filterAndRenderInventory();
    });
  }

  function populateCategoryFilter(products) {
    var select = document.getElementById('inventory-category-filter');
    if (!select) return;
    
    var currentVal = select.value;
    var categories = new Set();
    products.forEach(function (p) {
      var cat = p.category || p.department;
      if (cat) categories.add(cat.trim());
    });
    
    var sortedCategories = Array.from(categories).sort();
    var html = '<option value="all">Todas las categorías</option>';
    sortedCategories.forEach(function (cat) {
      html += '<option value="' + escapeAttr(cat) + '">' + escapeHtml(cat) + '</option>';
    });
    
    select.innerHTML = html;
    
    if (sortedCategories.includes(currentVal)) {
      select.value = currentVal;
    } else {
      select.value = 'all';
    }
  }

  function searchInventory(query) {
    currentSearchQuery = query;
    filterAndRenderInventory();
  }

  async function saveProduct(data, productId) {
    if (!checkPermission(['superadmin', 'admin', 'editor'], 'No tienes permisos para modificar el catálogo.')) return;
    try {
      data.updatedAt = firebase.firestore.FieldValue.serverTimestamp();
      data.updatedBy = currentUserData.uid || '';
      
      var sourceFilter = document.getElementById('inventory-source-filter');
      var isCreaticos = sourceFilter && sourceFilter.value === 'creaticos';

      if (isCreaticos) {
        var taxVal = parseFloat(getVal('product-tax')) || 0;
        var creaticosData = {
          name: data.title,
          description: data.desc,
          price: data.price,
          tax: taxVal,
          sku: data.sku || '',
          reference: data.reference || '',
          barcode: data.barcode || ''
        };

        if (productId) {
          var prevSnap = await db.collection('creaticos_products').doc(productId).get();
          var prevData = prevSnap.exists ? prevSnap.data() : null;
          await db.collection('creaticos_products').doc(productId).update(creaticosData);
          writeAuditLog('Editar Producto (Creaticos)', creaticosData.name, {
            collection: 'creaticos_products',
            docId: productId,
            type: 'update',
            previousData: prevData,
            newData: creaticosData
          });
          showToast('Producto de Creaticos actualizado', 'success');
        } else {
          var docRef = await db.collection('creaticos_products').add(creaticosData);
          writeAuditLog('Crear Producto (Creaticos)', creaticosData.name, {
            collection: 'creaticos_products',
            docId: docRef.id,
            type: 'create',
            newData: creaticosData
          });
          showToast('Producto de Creaticos creado', 'success');
        }
      } else {
        if (productId) {
          var prevSnap = await db.collection('products').doc(productId).get();
          var prevData = prevSnap.exists ? prevSnap.data() : null;
          await db.collection('products').doc(productId).update(data);
          writeAuditLog('Editar Producto', data.title, {
            collection: 'products',
            docId: productId,
            type: 'update',
            previousData: prevData,
            newData: data
          });
          showToast('Producto actualizado', 'success');
        } else {
          data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
          data.isActive = true;
          var docRef = await db.collection('products').add(data);
          writeAuditLog('Crear Producto', data.title, {
            collection: 'products',
            docId: docRef.id,
            type: 'create',
            newData: data
          });
          showToast('Producto creado', 'success');
        }
      }
      closeModal('product-modal');
      loadInventory();
      loadDashboardStats();
    } catch (e) {
      console.error('Save product error:', e);
      showToast('Error al guardar: ' + e.message, 'error');
    }
  }

  async function syncToFirebase() {
    var backupItems = (typeof window !== 'undefined' && Array.isArray(window.backupDatabase)) ? window.backupDatabase : [];
    
    var selektronicItems = [];
    if (window.supplierInventory && window.supplierInventory.feeds && window.supplierInventory.feeds.selektronic) {
      var feed = window.supplierInventory.feeds.selektronic;
      for (var i = 0; i < feed.length; i++) {
        var norm = window.supplierInventory.normalizeSupplierProduct('selektronic', feed[i], i);
        if (norm) {
          selektronicItems.push(norm);
        }
      }
    }

    var totalItemsToSync = backupItems.length + selektronicItems.length;
    if (totalItemsToSync === 0) {
      showToast('No se encontraron artículos locales para restaurar.', 'error');
      return;
    }

    if (!(await showConfirmModal('Restaurar Inventario', '¿Deseas restaurar los ' + totalItemsToSync + ' artículos del inventario anterior? Las computadoras Selektronic y escritorios se configurarán como VISIBLES por defecto, mientras que el resto estará OCULTO. Se conservará el estado actual de los que ya existan en la base de datos.'))) {
      return;
    }

    try {
      showToast('Iniciando sincronización...', 'success');
      
      var snapshot = await db.collection('products').get();
      var existingStatus = {};
      snapshot.forEach(function (doc) {
        var data = doc.data();
        if (data && data.isActive !== undefined) {
          existingStatus[doc.id] = data.isActive;
        }
      });

      var batch = db.batch();
      var count = 0;

      for (var i = 0; i < backupItems.length; i++) {
        var p = { ...backupItems[i] };
        
        if (p.id.startsWith('mob_oficina_')) {
          p.isActive = true;
        } else if (existingStatus[p.id] !== undefined) {
          p.isActive = existingStatus[p.id];
        } else {
          p.isActive = false;
        }

        var docRef = db.collection('products').doc(p.id);
        batch.set(docRef, p);
        count++;
        if (count === 400) {
          await batch.commit();
          batch = db.batch();
          count = 0;
        }
      }

      for (var j = 0; j < selektronicItems.length; j++) {
        var p = { ...selektronicItems[j] };
        
        if (p.id.startsWith('supplier_selektronic_')) {
          p.isActive = true;
        } else if (existingStatus[p.id] !== undefined) {
          p.isActive = existingStatus[p.id];
        } else {
          p.isActive = true;
        }

        var docRef = db.collection('products').doc(p.id);
        batch.set(docRef, p);
        count++;
        if (count === 400) {
          await batch.commit();
          batch = db.batch();
          count = 0;
        }
      }

      if (count > 0) {
        await batch.commit();
      }

      writeAuditLog('Restaurar Inventario', 'Sincronizados ' + totalItemsToSync + ' artículos de fallbacks locales');
      showToast('Sincronización de ' + totalItemsToSync + ' artículos completada', 'success');
      loadInventory();
      loadDashboardStats();
    } catch (e) {
      console.error('Sync error:', e);
      showToast('Error en sincronización: ' + e.message, 'error');
    }
  }

  async function deleteProductLegacy(id) {
    if (!checkPermission(['superadmin', 'admin', 'editor'], 'No tienes permisos para modificar el catálogo.')) return;
    var product = allProducts.find(function (p) { return p.id === id; });
    var isCreaticos = product && product._isCreaticos;
    var coll = isCreaticos ? 'creaticos_products' : 'products';
    var titleField = isCreaticos ? 'name' : 'title';

    if (!(await showConfirmModal('Eliminar producto', '¿Eliminar este producto? Esta acción no se puede deshacer.'))) return;
    try {
      var prevSnap = await db.collection(coll).doc(id).get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;
      await db.collection(coll).doc(id).update({
        isActive: false,
        archivedAt: firebase.firestore.FieldValue.serverTimestamp(),
        archivedBy: currentUserData.uid,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      writeAuditLog('Eliminar Producto (' + (isCreaticos ? 'Creaticos' : 'Futunet') + ')', prevData ? (prevData[titleField] || prevData.title) : id, {
        collection: coll,
        docId: id,
        type: 'delete',
        previousData: prevData
      });
      showToast('Producto eliminado', 'success');
      loadInventory();
      loadDashboardStats();
    } catch (e) {
      showToast('Error al eliminar: ' + e.message, 'error');
    }
  }

  async function toggleProductActiveLegacy(id, currentStatus) {
    try {
      var prevSnap = await db.collection('products').doc(id).get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;
      var updatedFields = {
        isActive: !currentStatus,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      await db.collection('products').doc(id).update(updatedFields);
      var p = prevData || {};
      var nextData = { ...p, ...updatedFields };
      writeAuditLog(!currentStatus ? 'Mostrar Producto' : 'Ocultar Producto', p.title || id, {
        collection: 'products',
        docId: id,
        type: 'update',
        previousData: p,
        newData: nextData
      });
      showToast(!currentStatus ? 'Producto visible en la tienda' : 'Producto ocultado de la tienda', 'success');
      loadInventory();
      loadDashboardStats();
    } catch (e) {
      showToast('Error al actualizar estado: ' + e.message, 'error');
    }
  }

  async function deleteProduct(id) {
    if (!checkPermission(['superadmin', 'admin', 'editor'], 'No tienes permisos para modificar el catálogo.')) return;
    var product = allProducts.find(function (item) { return item.id === id; });
    var isCreaticos = product && product._isCreaticos;
    var collectionName = isCreaticos ? 'creaticos_products' : 'products';
    var titleField = isCreaticos ? 'name' : 'title';
    var confirmed = await showConfirmModal(
      'Archivar producto',
      '¿Archivar este producto? Dejará de aparecer en ventas, pero conservará su historial y podrá reactivarse.'
    );
    if (!confirmed) return;

    try {
      var productRef = db.collection(collectionName).doc(id);
      var previousSnapshot = await productRef.get();
      var previousData = previousSnapshot.exists ? previousSnapshot.data() : null;
      var archivedFields = {
        isActive: false,
        archivedAt: firebase.firestore.FieldValue.serverTimestamp(),
        archivedBy: currentUserData.uid,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      await productRef.update(archivedFields);
      writeAuditLog('Archivar Producto (' + (isCreaticos ? 'Creaticos' : 'Futunet') + ')', previousData ? (previousData[titleField] || previousData.title) : id, {
        collection: collectionName,
        docId: id,
        type: 'update',
        previousData: previousData,
        newData: { ...(previousData || {}), isActive: false }
      });
      showToast('Producto archivado sin borrar su historial', 'success');
      loadInventory();
      loadDashboardStats();
    } catch (error) {
      showToast('Error al archivar: ' + error.message, 'error');
    }
  }

  async function toggleProductActive(id, currentStatus) {
    if (!checkPermission(['superadmin', 'admin', 'editor'], 'No tienes permisos para modificar el catálogo.')) return;
    try {
      var product = allProducts.find(function (item) { return item.id === id; });
      var collectionName = product && product._isCreaticos ? 'creaticos_products' : 'products';
      var productRef = db.collection(collectionName).doc(id);
      var previousSnapshot = await productRef.get();
      var previousData = previousSnapshot.exists ? previousSnapshot.data() : {};
      var updatedFields = {
        isActive: !currentStatus,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      if (!currentStatus) {
        updatedFields.archivedAt = firebase.firestore.FieldValue.delete();
        updatedFields.archivedBy = firebase.firestore.FieldValue.delete();
      }
      await productRef.update(updatedFields);
      writeAuditLog(!currentStatus ? 'Mostrar Producto' : 'Ocultar Producto', previousData.title || previousData.name || id, {
        collection: collectionName,
        docId: id,
        type: 'update',
        previousData: previousData,
        newData: { ...previousData, isActive: !currentStatus }
      });
      showToast(!currentStatus ? 'Producto visible en ventas' : 'Producto archivado', 'success');
      loadInventory();
      loadDashboardStats();
    } catch (error) {
      showToast('Error al actualizar estado: ' + error.message, 'error');
    }
  }

  function adjustProductModalFields(source) {
    var isCreaticos = source === 'creaticos';
    
    var taxWrapper = document.getElementById('product-tax-wrapper');
    if (taxWrapper) taxWrapper.style.display = isCreaticos ? 'block' : 'none';
    
    var fieldsToToggle = [
      'product-active',
      'product-images',
      'image-upload-zone',
      'image-preview-container',
      'product-stock',
      'product-category',
      'product-condition',
      'product-brand',
      'product-service-sub',
      'product-specs'
    ];
    
    fieldsToToggle.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) {
        var wrapper = (id === 'product-active' || id === 'product-images' || id === 'image-upload-zone' || id === 'image-preview-container') ? el.closest('.auth-form-group') : el.closest('.auth-form-group') || el;
        if (wrapper) {
          wrapper.style.display = isCreaticos ? 'none' : '';
        }
      }
    });

    var titleLabel = document.querySelector('label[for="product-title"]');
    if (titleLabel) titleLabel.textContent = isCreaticos ? 'Nombre del producto / servicio' : 'Título del producto';
    
    var descLabel = document.querySelector('label[for="product-desc"]');
    if (descLabel) descLabel.textContent = isCreaticos ? 'Descripción del servicio o artículo' : 'Descripción';

    var categorySelect = document.getElementById('product-category');
    if (categorySelect) {
      if (isCreaticos) {
        categorySelect.removeAttribute('required');
      } else {
        categorySelect.setAttribute('required', 'required');
      }
    }
    
    var btn = document.getElementById('btn-save-product');
    if (btn) {
      btn.textContent = isCreaticos ? 'Guardar Producto/Servicio' : 'Publicar producto';
    }
  }

  function editProduct(id) {
    var product = allProducts.find(function (p) { return p.id === id; });
    if (!product) return;

    var source = product._isCreaticos ? 'creaticos' : 'futunet';
    adjustProductModalFields(source);

    setVal('product-id', product.id);
    setVal('product-title', product.title || '');
    setVal('product-desc', product.desc || '');
    setVal('product-price', product.price || '');
    setVal('product-sku', product.sku || '');
    setVal('product-reference', product.reference || '');
    setVal('product-barcode', product.barcode || '');
    
    if (product._isCreaticos) {
      setVal('product-tax', product.tax || 18);
    } else {
      setVal('product-brand', product.brand || '');
      setVal('product-stock', product.stock != null ? product.stock : '');
      setVal('product-condition', product.condition || 'Nuevo');
      
      // Auto-select category
      populateProductCategorySelect();
      setVal('product-category', product.category || product.department || '');
      setVal('product-service-sub', product.serviceSubcategory || '');
      
      var cb = document.getElementById('product-active');
      if(cb) cb.checked = product.isActive !== false;

      var specsStr = Array.isArray(product.specs) ? product.specs.join('\n') : (product.specs || '');
      setVal('product-specs', specsStr);

      existingGallery = [];
      uploadFiles = [];
      if(product.gallery && product.gallery.length) {
        existingGallery = [...product.gallery];
      } else if (product.img) {
        existingGallery = [product.img];
      }
      renderPreview();
    }

    var modalTitle = document.querySelector('#product-modal .admin-modal-header h3');
    if (modalTitle) modalTitle.textContent = product._isCreaticos ? 'Editar Producto (Creaticos)' : 'Editar producto (Futunet)';
    openModal('product-modal');
  }

  function openNewProduct() {
    var sourceFilter = document.getElementById('inventory-source-filter');
    var source = sourceFilter ? sourceFilter.value : 'futunet';
    adjustProductModalFields(source);

    document.getElementById('product-form')?.reset();
    setVal('product-id', '');
    setVal('product-sku', '');
    setVal('product-reference', '');
    setVal('product-barcode', '');
    existingGallery = [];
    uploadFiles = [];
    
    if (source === 'creaticos') {
      setVal('product-tax', 18);
    } else {
      populateProductCategorySelect();
      setVal('product-service-sub', '');
      renderPreview();
      var cb = document.getElementById('product-active');
      if(cb) cb.checked = true;
    }
    
    var modalTitle = document.querySelector('#product-modal .admin-modal-header h3');
    if (modalTitle) modalTitle.textContent = source === 'creaticos' ? 'Agregar Producto (Creaticos)' : 'Agregar producto (Futunet)';
    openModal('product-modal');
  }

  // ═══════════════════════════════════
  var allUsers = [];
  var currentUserSearchQuery = '';

  function filterAndRenderUsers() {
    var query = (currentUserSearchQuery || '').toLowerCase().trim();
    var filtered = allUsers;
    if (query) {
      filtered = allUsers.filter(function (u) {
        var name = (u.displayName || '').toLowerCase();
        var email = (u.email || '').toLowerCase();
        var role = (u.role || '').toLowerCase();
        var status = (u.status || '').toLowerCase();
        return name.indexOf(query) !== -1 || email.indexOf(query) !== -1 || role.indexOf(query) !== -1 || status.indexOf(query) !== -1;
      });
    }

    var totalItems = filtered.length;
    var startIndex = (currentPageUsers - 1) * itemsPerPage;
    var pagedUsers = filtered.slice(startIndex, startIndex + itemsPerPage);

    renderUsersTable(pagedUsers);

    renderPagination('users-pagination', totalItems, itemsPerPage, currentPageUsers, function (newPage) {
      currentPageUsers = newPage;
      filterAndRenderUsers();
    });
  }

  async function loadUsers() {
    if (currentUserData && currentUserData.role === 'superadmin') {
      var btn = document.getElementById('btn-create-user');
      if (btn) btn.style.display = 'inline-flex';
    }

    var tbody = document.getElementById('users-table-body');
    if (!tbody) return;
    tbody.innerHTML = getTableSkeletonHtml(6, 5);

    try {
      var snapshot = await db.collection('users').orderBy('createdAt', 'desc').get();
      allUsers = [];
      snapshot.forEach(function (doc) { allUsers.push({ id: doc.id, ...doc.data() }); });
      filterAndRenderUsers();
    } catch (e) {
      console.error('Users load error:', e);
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar usuarios</td></tr>';
    }
  }

  function renderUsersTable(users) {
    var tbody = document.getElementById('users-table-body');
    if (!tbody) return;

    if (users.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;">No hay usuarios registrados.</td></tr>';
      return;
    }

    var html = '';
    users.forEach(function (u) {
      var canEdit = currentUserData.role === 'superadmin' || (u.role !== 'superadmin' && u.role !== 'admin');
      var historyBtn = '';
      if (currentUserData && currentUserData.role === 'superadmin') {
        historyBtn = '<button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.showUserHistory(\'' + u.id + '\')" title="Ver historial" style="margin-left:4px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg></button>';
      }
      var docDisplay = u.documentNumber
        ? '<span style="font-family:monospace;font-weight:600;color:#0A70A2;">' + escapeHtml(u.documentNumber) + '</span>'
        : '<span style="color:#a0b0c4;font-size:0.75rem;">Sin registrar (Básico)</span>';

      html += '<tr>' +
        '<td data-label="Nombre"><strong style="color:#0a101d;">' + escapeHtml(u.displayName || 'Sin nombre') + '</strong></td>' +
        '<td data-label="Email">' + escapeHtml(u.email || '') + '</td>' +
        '<td data-label="Documento">' + docDisplay + '</td>' +
        '<td data-label="Rol"><span class="admin-role-badge role-' + (u.role || 'user') + '">' + (u.role || 'user') + '</span></td>' +
        '<td data-label="Estado"><span class="admin-status-badge status-' + (u.status || 'active') + '">' + (u.status || 'active') + '</span></td>' +
        '<td data-label="Acciones">' +
        (canEdit
          ? '<button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.editUser(\'' + u.id + '\')" title="Editar"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>' + historyBtn
          : historyBtn || '<span style="font-size:0.75rem;color:#a0b0c4;">—</span>') +
        '</td>' +
        '</tr>';
    });
    tbody.innerHTML = html;
  }

  function editUser(id) {
    var user = allUsers.find(function (u) { return u.id === id; });
    if (!user) return;

    setVal('user-id', user.id);
    setVal('user-name-input', user.displayName || '');
    setVal('user-email-input', user.email || '');
    setVal('user-role-select', user.role || 'user');

    // Build roles array string
    var rolesList = Array.isArray(user.roles) ? user.roles : [user.role || 'user'];
    rolesList = rolesList.filter(function(v, i, a) { return a.indexOf(v) === i; });
    setVal('user-roles-list-input', rolesList.join(', '));
    renderRoleToggles(rolesList);

    var statusCheck = document.getElementById('user-status-check');
    if (statusCheck) statusCheck.checked = user.status === 'active';

    var roleSelect = document.getElementById('user-role-select');
    if (roleSelect) {
      var opts = roleSelect.options;
      for (var i = 0; i < opts.length; i++) {
        if (opts[i].value === 'superadmin' && currentUserData.role !== 'superadmin') {
          opts[i].disabled = true;
        } else {
          opts[i].disabled = false;
        }
      }
    }

    openModal('user-modal');
  }

  function renderRoleToggles(activeRoles) {
    var container = document.getElementById('role-quick-toggles');
    if (!container) return;
    container.innerHTML = '';

    var availableRoles = [
      { id: 'superadmin', label: 'Superadmin' },
      { id: 'admin', label: 'Admin Plataforma' },
      { id: 'editor', label: 'Editor Plataforma' },
      { id: 'user', label: 'Usuario General' },
      { id: 'revendedor', label: 'Revendedor' },
      { id: 'cliente', label: 'Cliente Plataforma' },
      { id: 'cliente_internet', label: 'Cliente Internet' },
      { id: 'creaticos_admin', label: 'Creaticos Admin' },
      { id: 'creaticos_operator', label: 'Creaticos Operador' },
      { id: 'futunetsrl_admin', label: 'Futunet Admin' },
      { id: 'futunetsrl_operator', label: 'Futunet Operador' }
    ];

    availableRoles.forEach(function(r) {
      var btn = document.createElement('button');
      btn.type = 'button';
      var isActive = activeRoles.includes(r.id);
      var isProtectedRole = r.id === 'superadmin' && !currentUserHasRole('superadmin');
      btn.className = 'admin-btn admin-btn-sm';
      btn.style.fontSize = '0.7rem';
      btn.style.padding = '4px 8px';
      btn.style.borderRadius = '6px';
      btn.style.border = '1px solid ' + (isActive ? 'var(--primary)' : '#cbd5e1');
      btn.style.background = isActive ? 'rgba(10, 112, 162, 0.1)' : '#f8fafc';
      btn.style.color = isActive ? 'var(--primary)' : '#475569';
      btn.style.fontWeight = isActive ? '700' : '500';
      btn.style.cursor = isProtectedRole ? 'not-allowed' : 'pointer';
      btn.style.opacity = isProtectedRole ? '0.5' : '1';
      btn.textContent = r.label;
      btn.disabled = isProtectedRole;
      btn.setAttribute('aria-disabled', String(isProtectedRole));
      if (isProtectedRole) {
        btn.title = 'Solo un superadministrador puede asignar este rol';
      }

      btn.onclick = function() {
        if (isProtectedRole) return;
        var input = document.getElementById('user-roles-list-input');
        if (!input) return;
        var currentRoles = input.value.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
        if (currentRoles.includes(r.id)) {
          currentRoles = currentRoles.filter(function(x) { return x !== r.id; });
        } else {
          currentRoles.push(r.id);
        }
        input.value = currentRoles.join(', ');
        renderRoleToggles(currentRoles);
      };

      container.appendChild(btn);
    });
  }

  async function saveUser() {
    if (!checkPermission(['superadmin', 'admin'], 'No tienes permisos para gestionar usuarios.')) return;
    var userId = getVal('user-id');
    var role = getVal('user-role-select');
    var statusCheck = document.getElementById('user-status-check');
    var status = (statusCheck && statusCheck.checked) ? 'active' : 'disabled';
    var displayName = sanitizeAdminUserInput(getVal('user-name-input'), 100);

    var rolesInput = getVal('user-roles-list-input');
    var roles = rolesInput.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
    if (!currentUserHasRole('superadmin') && (role === 'superadmin' || roles.includes('superadmin'))) {
      showToast('Solo un superadministrador puede asignar el rol superadmin.', 'error');
      return;
    }

    // Keep primary role in sync with select if changed, or set from first element of roles
    if (roles.length > 0 && !roles.includes(role)) {
      role = roles[0];
    } else if (roles.length === 0) {
      roles = [role];
    }

    if (!userId) return;

    try {
      var prevSnap = await db.collection('users').doc(userId).get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;

      // Determine companyCode automatically from tenant roles if present
      let companyCode = prevData ? (prevData.companyCode || '') : '';
      const lowerRoles = roles.map(function(r) { return r.toLowerCase(); });
      
      if (lowerRoles.includes('creaticos_admin') || lowerRoles.includes('creaticos_operator') || lowerRoles.includes('creaticos_user') || lowerRoles.includes('creaticos_usuario')) {
        companyCode = 'CREATICOS';
      } else if (lowerRoles.includes('futunetsrl_admin') || lowerRoles.includes('futunetsrl_operator') || lowerRoles.includes('futunetsrl_user') || lowerRoles.includes('futunetsrl_usuario')) {
        companyCode = 'FUTUNETSRL';
      } else if (lowerRoles.includes('panitas_admin') || lowerRoles.includes('panitas_operator') || lowerRoles.includes('panitas_user') || lowerRoles.includes('panitas_usuario')) {
        companyCode = 'PANITAS';
      }

      var updatedFields = {
        displayName: displayName,
        role: role,
        roles: roles,
        companyCode: companyCode,
        status: status
      };

      await db.collection('users').doc(userId).update(updatedFields);
      var u = prevData || {};
      var nextData = { ...u, ...updatedFields };
      writeAuditLog('Editar Usuario', (u.email || userId) + ' (Rol: ' + role + ', Roles: ' + roles.join(',') + ', Estado: ' + status + ')', {
        collection: 'users',
        docId: userId,
        type: 'update',
        previousData: u,
        newData: nextData
      });
      showToast('Usuario actualizado', 'success');
      closeModal('user-modal');
      loadUsers();
      loadDashboardStats();
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    }
  }

  async function createUser(email, password, displayName, role, identityData) {
    var firebaseConfig = window.FutunetFirebase.config;
    var secondaryAppName = 'SecondaryApp_' + Date.now();
    var secondaryApp = firebase.initializeApp(firebaseConfig, secondaryAppName);

    try {
      var cred = await secondaryApp.auth().createUserWithEmailAndPassword(email, password);
      var uid = cred.user.uid;

      await cred.user.updateProfile({ displayName: displayName });

      var identity = FutunetAuth.normalizeIdentityDocument(identityData.documentType, identityData.documentNumber);

      var userRef = db.collection('users').doc(uid);
      await userRef.set({
        displayName: displayName,
        email: email,
        phone: '',
        address: '',
        documentType: identity.documentType,
        documentNumber: identity.documentNumber,
        identityProfileComplete: true,
        termsAccepted: false,
        termsAcceptedAt: null,
        termsVersion: '',
        role: role,
        roles: [role],
        status: 'active',
        favorites: [],
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        lastLogin: null
      });

      await writeAuditLog('Crear Usuario Directo', displayName + ' (' + email + ', Rol: ' + role + ')', {
        collection: 'users',
        docId: uid,
        type: 'create',
        newData: {
          displayName: displayName,
          email: email,
          role: role,
          status: 'active'
        }
      });

      await secondaryApp.auth().signOut();
      return uid;
    } finally {
      await secondaryApp.delete();
    }
  }

  // ═══════════════════════════════════
  // DISCOUNTS
  // ═══════════════════════════════════
  async function loadDiscounts() {
    var tbody = document.getElementById('discounts-table-body');
    if (!tbody) return;
    tbody.innerHTML = getTableSkeletonHtml(6, 5);

    try {
      var snapshot = await db.collection('discounts').get();
      allDiscounts = [];
      snapshot.forEach(function (doc) {
        allDiscounts.push({ id: doc.id, ...doc.data() });
      });
      filterAndRenderDiscounts();
    } catch (e) {
      console.error('Discounts load error:', e);
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar descuentos</td></tr>';
    }
  }

  function filterAndRenderDiscounts() {
    var query = (currentDiscountSearchQuery || '').toLowerCase().trim();
    var filtered = allDiscounts;
    if (query) {
      filtered = allDiscounts.filter(function (d) {
        var code = (d.id || '').toLowerCase();
        var type = (d.type || '').toLowerCase();
        return code.indexOf(query) !== -1 || type.indexOf(query) !== -1;
      });
    }

    var totalItems = filtered.length;
    var startIndex = (currentPageDiscounts - 1) * itemsPerPage;
    var pagedDiscounts = filtered.slice(startIndex, startIndex + itemsPerPage);

    renderDiscountsTable(pagedDiscounts);

    renderPagination('discounts-pagination', totalItems, itemsPerPage, currentPageDiscounts, function (newPage) {
      currentPageDiscounts = newPage;
      filterAndRenderDiscounts();
    });
  }

  function renderDiscountsTable(discounts) {
    var tbody = document.getElementById('discounts-table-body');
    if (!tbody) return;

    if (discounts.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#76889e;">No hay códigos de descuento que coincidan.</td></tr>';
      return;
    }

    var html = '';
    discounts.forEach(function (d) {
      var typeLabel = d.type === 'percent' ? d.value + '%' : 'RD$' + d.value;
      var statusClass = d.isActive ? 'status-active' : 'status-disabled';
      var statusLabel = d.isActive ? 'Activo' : 'Inactivo';

      html += '<tr>' +
        '<td data-label="Código"><strong style="color:#0a101d;font-family:monospace;">' + escapeHtml(d.id) + '</strong></td>' +
        '<td data-label="Tipo">' + (d.type === 'percent' ? 'Porcentaje' : 'Monto fijo') + '</td>' +
        '<td data-label="Valor">' + typeLabel + '</td>' +
        '<td data-label="Uso">' + (d.usageCount || 0) + '/' + (d.maxUses || '∞') + '</td>' +
        '<td data-label="Estado"><span class="admin-status-badge ' + statusClass + '">' + statusLabel + '</span></td>' +
        '<td data-label="Acciones">' +
        '  <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.toggleDiscount(\'' + d.id + '\', ' + !d.isActive + ')" title="' + (d.isActive ? 'Desactivar' : 'Activar') + '">' + (d.isActive ? '⏸' : '▶') + '</button>' +
        '  <button class="admin-btn admin-btn-danger admin-btn-sm" onclick="AdminPanel.deleteDiscount(\'' + d.id + '\')" title="Eliminar">✕</button>' +
        '</td>' +
        '</tr>';
    });
    tbody.innerHTML = html;
  }

  async function saveDiscount() {
    var rawCode = getVal('discount-code');
    var code = sanitizeAdminUserInput(rawCode, 50).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    var type = getVal('discount-type');
    var value = parseFloat(getVal('discount-value')) || 0;
    var minPurchase = parseFloat(getVal('discount-min')) || 0;
    var maxUses = parseInt(getVal('discount-max-uses')) || 0;
    var expiry = getVal('discount-expiry');

    if (!code) { showToast('Ingresa un código', 'error'); return; }
    if (value <= 0) { showToast('El valor debe ser mayor a 0', 'error'); return; }

    var typeLabel = type === 'percent' ? value + '%' : 'RD$' + value;

    try {
      var prevSnap = await db.collection('discounts').doc(code).get();
      var isUpdate = prevSnap.exists;
      var prevData = isUpdate ? prevSnap.data() : null;

      var data = {
        type: type,
        value: value,
        minPurchase: minPurchase,
        maxUses: maxUses,
        usageCount: isUpdate ? (prevData.usageCount || 0) : 0,
        expiresAt: expiry ? firebase.firestore.Timestamp.fromDate(new Date(expiry)) : null,
        isActive: isUpdate ? (prevData.isActive !== false) : true,
        createdAt: isUpdate ? (prevData.createdAt || firebase.firestore.FieldValue.serverTimestamp()) : firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };

      await db.collection('discounts').doc(code).set(data);
      writeAuditLog(
        isUpdate ? 'Editar Descuento' : 'Crear Descuento',
        code + ' (' + typeLabel + ')',
        {
          collection: 'discounts',
          docId: code,
          type: isUpdate ? 'update' : 'create',
          previousData: prevData,
          newData: data
        }
      );
      showToast(isUpdate ? 'Código de descuento actualizado' : 'Código de descuento creado', 'success');
      closeModal('discount-modal');
      loadDiscounts();
      loadDashboardStats();
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    }
  }

  async function toggleDiscount(code, newState) {
    try {
      var prevSnap = await db.collection('discounts').doc(code).get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;
      var updatedFields = { isActive: newState };
      await db.collection('discounts').doc(code).update(updatedFields);
      var nextData = prevData ? { ...prevData, ...updatedFields } : null;
      writeAuditLog(newState ? 'Activar Descuento' : 'Desactivar Descuento', code, {
        collection: 'discounts',
        docId: code,
        type: 'update',
        previousData: prevData,
        newData: nextData
      });
      showToast(newState ? 'Descuento activado' : 'Descuento desactivado', 'success');
      loadDiscounts();
    } catch (e) { showToast('Error: ' + e.message, 'error'); }
  }

  async function deleteDiscount(code) {
    if (!(await showConfirmModal('Eliminar descuento', '¿Estás seguro de que deseas eliminar el código de descuento "' + code + '"?'))) return;
    try {
      var prevSnap = await db.collection('discounts').doc(code).get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;
      await db.collection('discounts').doc(code).delete();
      writeAuditLog('Eliminar Descuento', code, {
        collection: 'discounts',
        docId: code,
        type: 'delete',
        previousData: prevData
      });
      showToast('Descuento eliminado', 'success');
      loadDiscounts();
      loadDashboardStats();
    } catch (e) { showToast('Error: ' + e.message, 'error'); }
  }

  // ═══════════════════════════════════
  // ORDERS
  // ═══════════════════════════════════
  async function loadOrders() {
    var tbody = document.getElementById('orders-table-body');
    if (!tbody) return;
    tbody.innerHTML = getTableSkeletonHtml(6, 5);

    try {
      var snapshot = await db.collection('orders').orderBy('createdAt', 'desc').limit(1000).get();
      allOrders = [];
      snapshot.forEach(function (doc) {
        allOrders.push({ id: doc.id, ...doc.data() });
      });
      filterAndRenderOrders();
    } catch (e) {
      console.error('Orders load error:', e);
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar pedidos</td></tr>';
    }
  }

  function filterAndRenderOrders() {
    var query = (currentOrdersSearchQuery || '').toLowerCase().trim();
    var statusFilter = currentOrdersStatusFilter || 'all';

    var filtered = allOrders;

    if (statusFilter !== 'all') {
      filtered = filtered.filter(function (o) {
        return o.status === statusFilter;
      });
    }

    if (query) {
      filtered = filtered.filter(function (o) {
        var id = (o.id || '').toLowerCase();
        var clientName = (o.userName || '').toLowerCase();
        return id.indexOf(query) !== -1 || clientName.indexOf(query) !== -1;
      });
    }

    var totalItems = filtered.length;
    var startIndex = (currentPageOrders - 1) * itemsPerPage;
    var pagedOrders = filtered.slice(startIndex, startIndex + itemsPerPage);

    renderOrdersTable(pagedOrders);

    renderPagination('orders-pagination', totalItems, itemsPerPage, currentPageOrders, function (newPage) {
      currentPageOrders = newPage;
      filterAndRenderOrders();
    });
  }

  function renderOrdersTable(orders) {
    var tbody = document.getElementById('orders-table-body');
    if (!tbody) return;

    if (orders.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#76889e;">No hay pedidos que coincidan.</td></tr>';
      return;
    }

    var html = '';
    orders.forEach(function (o) {
      var date = o.createdAt ? new Date(o.createdAt.seconds * 1000).toLocaleDateString('es-DO') : '—';
      var statusMap = { pending: 'Pendiente', processing: 'Procesando', shipped: 'Enviado', delivered: 'Entregado' };
      var statusLabel = statusMap[o.status] || o.status || 'Pendiente';

      html += '<tr>' +
        '<td data-label="ID" style="font-family:monospace;font-size:0.78rem;">' + o.id.substring(0, 8) + '...</td>' +
        '<td data-label="Cliente">' + escapeHtml(o.userName || '—') + '</td>' +
        '<td data-label="Total"><strong>' + formatPrice(o.total) + '</strong></td>' +
        '<td data-label="Estado"><span class="admin-role-badge role-' + (o.status === 'delivered' ? 'editor' : o.status === 'processing' ? 'admin' : 'user') + '">' + statusLabel + '</span></td>' +
        '<td data-label="Fecha" class="col-hide-mobile">' + date + '</td>' +
        '<td data-label="Acciones">' +
        '  <select onchange="AdminPanel.updateOrderStatus(\'' + escapeJs(o.id) + '\', this.value)" style="padding:4px 8px;border:1px solid #e5eef8;border-radius:8px;font-size:0.78rem;font-family:Outfit;">' +
        '    <option value="pending"' + (o.status === 'pending' ? ' selected' : '') + '>Pendiente</option>' +
        '    <option value="processing"' + (o.status === 'processing' ? ' selected' : '') + '>Procesando</option>' +
        '    <option value="shipped"' + (o.status === 'shipped' ? ' selected' : '') + '>Enviado</option>' +
        '    <option value="delivered"' + (o.status === 'delivered' ? ' selected' : '') + '>Entregado</option>' +
        '  </select>' +
        '  <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.showOrderDetail(\'' + escapeJs(o.id) + '\')" title="Ver detalles" style="margin-left:4px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></button>' +
        '</td>' +
        '</tr>';
    });
    tbody.innerHTML = html;
  }

  async function updateOrderStatus(orderId, newStatus) {
    try {
      var prevSnap = await db.collection('orders').doc(orderId).get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;
      var updatedFields = {
        status: newStatus,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      await db.collection('orders').doc(orderId).update(updatedFields);
      var nextData = prevData ? { ...prevData, ...updatedFields } : null;
      writeAuditLog('Cambiar Estado de Pedido', orderId.substring(0, 8) + ' → ' + newStatus, {
        collection: 'orders',
        docId: orderId,
        type: 'update',
        previousData: prevData,
        newData: nextData
      });
      showToast('Estado actualizado', 'success');
    } catch (e) { showToast('Error: ' + e.message, 'error'); }
  }

  async function showOrderDetail(orderId) {
    try {
      var doc = await db.collection('orders').doc(orderId).get();
      if (!doc.exists) return;
      var o = doc.data();
      
      var itemsHtml = '';
      var subtotal = 0;
      var items = o.items || [];
      
      items.forEach(function (item) {
        var price = typeof item.price === 'number' ? item.price : (parseFloat(String(item.price || '').replace(/[^0-9.-]+/g, '')) || 0);
        var qty = parseInt(item.qty) || 1;
        var totalItem = price * qty;
        subtotal += totalItem;
        
        var img = item.img || 'img/logo.webp';
        itemsHtml += '<div style="display:flex; align-items:center; gap:12px; padding:8px 0; border-bottom:1px solid #e5eef8;">' +
          '<img src="' + escapeAttr(img) + '" style="width:40px; height:40px; object-fit:cover; border-radius:6px;" onerror="this.onerror=null;this.src=\'img/logo.webp\'">' +
          '<div style="flex-grow:1;">' +
          '<div style="font-weight:600; color:#0a101d; font-size:0.88rem;">' + escapeHtml(item.title) + '</div>' +
          '<div style="font-size:0.78rem; color:#76889e;">' + formatPrice(price) + ' x ' + qty + '</div>' +
          '</div>' +
          '<div style="font-weight:600; color:#0a101d; font-size:0.88rem;">' + formatPrice(totalItem) + '</div>' +
          '</div>';
      });
      
      var discountLabel = '—';
      var discountVal = 0;
      if (o.discount) {
        discountVal = typeof o.discount.amount === 'number' ? o.discount.amount : (parseFloat(String(o.discount.amount || '').replace(/[^0-9.-]+/g, '')) || 0);
        discountLabel = escapeHtml(o.discount.code) + ' (-' + formatPrice(discountVal) + ')';
      }
      
      var phone = o.userPhone || '';
      var cleanPhone = phone.replace(/[^0-9]/g, '');
      if (cleanPhone && !cleanPhone.startsWith('1') && cleanPhone.length === 10) {
        cleanPhone = '1' + cleanPhone;
      }
      
      var whatsappText = '*FUTUNET - Factura / Detalle de Pedido*\n' +
        '--------------------------------------------\n' +
        '*Pedido ID:* ' + orderId.substring(0, 8) + '\n' +
        '*Cliente:* ' + (o.userName || '—') + '\n' +
        '*Email:* ' + (o.userEmail || '—') + '\n' +
        '*Teléfono:* ' + (o.userPhone || '—') + '\n' +
        '*Dirección:* ' + (o.shippingAddress || '—') + '\n' +
        '--------------------------------------------\n' +
        '*Artículos:*\n';
      
      items.forEach(function(item) {
        var price = typeof item.price === 'number' ? item.price : (parseFloat(String(item.price || '').replace(/[^0-9.-]+/g, '')) || 0);
        var qty = parseInt(item.qty) || 1;
        whatsappText += '- ' + item.title + ' (' + qty + 'x ' + formatPrice(price) + ')\n';
      });
      
      whatsappText += '--------------------------------------------\n' +
        '*Subtotal:* ' + formatPrice(subtotal) + '\n';
      if (discountVal > 0) {
        whatsappText += '*Descuento:* -' + formatPrice(discountVal) + ' (' + o.discount.code + ')\n';
      }
      whatsappText += '*Total General:* ' + formatPrice(o.total) + '\n\n' +
        '¡Gracias por preferirnos! Su pedido está siendo procesado.';
        
      var waUrl = 'https://wa.me/' + cleanPhone + '?text=' + encodeURIComponent(whatsappText);
      
      var voucherHtml = '';
      if (o.paymentMethod === 'bank_transfer' || o.paymentVoucherUrl) {
        voucherHtml += '<div style="margin-bottom:20px; padding:16px; background:#f3f7fc; border-radius:12px; border:1px solid #e5eef8;">' +
          '<div style="font-size:0.75rem; color:#76889e; text-transform:uppercase; font-weight:700; margin-bottom:8px;">Comprobante de Transferencia Bancaria</div>';
        if (o.paymentVoucherUrl) {
          var safeVoucherUrl = (o.paymentVoucherUrl || '').trim();
          var isSafeUrl = false;
          try {
            var parsedVoucherUrl = new URL(safeVoucherUrl);
            var vHost = (parsedVoucherUrl.hostname || '').toLowerCase();
            if (parsedVoucherUrl.protocol === 'https:' && 
                (vHost === 'firebasestorage.googleapis.com' || vHost.endsWith('.firebasestorage.app'))) {
              isSafeUrl = true;
            }
          } catch (_) {
            isSafeUrl = false;
          }
          if (isSafeUrl) {
            var escapedVoucherUrl = escapeAttr(safeVoucherUrl);
            if (safeVoucherUrl.indexOf('.pdf') > -1) {
              voucherHtml += '<div style="border-radius:8px; overflow:hidden; border:1px solid #e5eef8; height:250px;">' +
                '<iframe src="' + escapedVoucherUrl + '" style="width:100%; height:100%; border:none;"></iframe>' +
                '</div>';
            } else {
              voucherHtml += '<div style="text-align:center; background:#fff; border:1px solid #e5eef8; border-radius:8px; padding:8px;">' +
                '<a href="' + escapedVoucherUrl + '" target="_blank" rel="noopener noreferrer">' +
                '<img src="' + escapedVoucherUrl + '" style="max-width:100%; max-height:220px; object-fit:contain; border-radius:6px;">' +
                '</a>' +
                '</div>';
            }
            voucherHtml += '<div style="margin-top:10px; text-align:right;">' +
              '<a href="' + escapedVoucherUrl + '" target="_blank" rel="noopener noreferrer" class="admin-btn admin-btn-ghost admin-btn-sm" style="display:inline-flex; align-items:center; gap:6px; font-size:0.75rem;">' +
              '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>' +
              'Descargar Comprobante</a>' +
              '</div>';
          } else {
            voucherHtml += '<div style="padding:10px 14px; background:#fef2f2; border:1px solid #fecaca; border-radius:8px; color:#b91c1c; font-size:0.82rem; line-height:1.4;">' +
              '<strong>Aviso de seguridad DevSecOps:</strong> El origen del comprobante no pertenece a Firebase Storage y fue bloqueado para proteger la sesión del panel.' +
              '</div>';
          }
        } else {
          voucherHtml += '<div style="color:#e74c3c; font-size:0.85rem; font-weight:600;">No se ha cargado comprobante de pago aún.</div>';
        }
        voucherHtml += '</div>';
      }
      
      var docLabel = o.userDocumentType === 'passport' ? 'Pasaporte' : 'Cédula';
      var docInfo = o.userDocumentNumber ? '<div style="font-size:0.85rem; color:#394c60; margin-top:2px;">' + docLabel + ': <strong style="color:#0a70a2;">' + escapeHtml(o.userDocumentNumber) + '</strong></div>' : '';

      var contentHtml = '<div style="font-family:Outfit, sans-serif;">' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-bottom:20px; background:#f3f7fc; padding:16px; border-radius:12px; border:1px solid #e5eef8;">' +
        '<div>' +
        '<div style="font-size:0.75rem; color:#76889e; text-transform:uppercase; font-weight:700;">Información del Cliente</div>' +
        '<div style="font-weight:700; color:#0a101d; margin-top:4px; font-size:1rem;">' + escapeHtml(o.userName || '—') + '</div>' +
        docInfo +
        '<div style="font-size:0.85rem; color:#394c60; margin-top:2px;">Email: ' + escapeHtml(o.userEmail || '—') + '</div>' +
        '<div style="font-size:0.85rem; color:#394c60; margin-top:2px;">Teléfono: ' + escapeHtml(o.userPhone || '—') + '</div>' +
        '</div>' +
        '<div>' +
        '<div style="font-size:0.75rem; color:#76889e; text-transform:uppercase; font-weight:700;">Detalles del Envío</div>' +
        '<div style="font-size:0.85rem; color:#394c60; margin-top:4px;">Dirección: ' + escapeHtml(o.shippingAddress || '—') + '</div>' +
        '<div style="font-size:0.85rem; color:#394c60; margin-top:2px;">Notas: ' + escapeHtml(o.shippingNotes || '—') + '</div>' +
        '</div>' +
        '</div>' +
        
        '<div style="margin-bottom:20px;">' +
        '<div style="font-size:0.75rem; color:#76889e; text-transform:uppercase; font-weight:700; margin-bottom:8px;">Artículos Comprados</div>' +
        itemsHtml +
        '</div>' +
        
        '<div style="background:#f9fafc; padding:16px; border-radius:12px; border:1px solid #e5eef8; margin-bottom:20px;">' +
        '<div style="display:flex; justify-content:space-between; margin-bottom:6px; font-size:0.88rem; color:#394c60;"><span>Subtotal:</span><span>' + formatPrice(subtotal) + '</span></div>' +
        '<div style="display:flex; justify-content:space-between; margin-bottom:6px; font-size:0.88rem; color:#394c60;"><span>Código de Descuento:</span><span>' + discountLabel + '</span></div>' +
        '<div style="display:flex; justify-content:space-between; font-weight:700; color:#0a101d; font-size:1.05rem; padding-top:8px; border-top:1px dashed #e5eef8;"><span>Total General:</span><span>' + formatPrice(o.total) + '</span></div>' +
        '</div>' +
        
        voucherHtml +
        
        '<div style="display:flex; gap:12px; justify-content:flex-end;">' +
        '<button class="admin-btn admin-btn-ghost" data-close-modal onclick="AdminPanel.closeModal(\'order-detail-modal\')">Cerrar</button>' +
        (cleanPhone ? '<a href="' + waUrl + '" target="_blank" rel="noopener noreferrer" class="admin-btn admin-btn-primary" style="display:inline-flex; align-items:center; gap:6px; background-color:#25d366; border-color:#25d366;"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.06 5.348 5.397.01 12.008.01c3.202.001 6.212 1.246 8.477 3.514 2.266 2.268 3.507 5.28 3.505 8.484-.004 6.657-5.34 11.997-11.953 11.997-2.005-.001-3.973-.501-5.734-1.453L0 24zm6.59-4.846c1.6.95 3.188 1.449 4.625 1.451 5.436 0 9.851-4.388 9.854-9.782.002-2.613-1.013-5.07-2.861-6.92C16.371 2.05 13.915.825 12.009.825 6.613.825 2.225 5.216 2.221 10.61c0 1.54.437 3.047 1.266 4.386L2.52 19.3l4.127-1.08c1.6.953 3.19 1.45 4.62 1.451z"/></svg>Enviar WhatsApp</a>' : '') +
        '</div>' +
        '</div>';
        
      var el = document.getElementById('order-detail-content');
      if (el) el.innerHTML = contentHtml;
      openModal('order-detail-modal');
    } catch (e) {
      showToast('Error al ver pedido: ' + e.message, 'error');
    }
  }

  // ═══════════════════════════════════
  // CONFIG
  // ═══════════════════════════════════
  async function loadConfig() {
    try {
      var doc = await db.collection('config').doc('site').get();
      if (doc.exists) {
        var data = doc.data();
        setVal('config-whatsapp', data.whatsappNumber || '');
        setVal('config-sitename', data.siteName || 'Futunet');
        setVal('config-advisor', data.advisorName || 'Orbis Espinal');
        setVal('config-address', data.address || 'Santiago, República Dominicana');
        setVal('config-map-url', data.mapUrl || '');
        setVal('config-instagram', data.instagramUrl || '');
        setVal('config-facebook', data.facebookUrl || '');
        setVal('config-maintenance-msg', data.maintenanceMessage || '');
        
        var maint = document.getElementById('config-maintenance');
        if (maint) maint.checked = data.maintenanceMode || false;
      }
    } catch (e) { console.warn('Config load error:', e); }
  }

  async function saveConfig(e) {
    if (e) e.preventDefault();
    if (!checkPermission(['superadmin', 'admin'], 'No tienes permisos para cambiar la configuración del sistema.')) return;
    var whatsapp = getVal('config-whatsapp');
    var siteName = getVal('config-sitename');
    var advisor = getVal('config-advisor');
    var address = getVal('config-address');
    var mapUrl = getVal('config-map-url');
    var instagram = getVal('config-instagram');
    var facebook = getVal('config-facebook');
    var maintMsg = getVal('config-maintenance-msg');
    
    var maint = document.getElementById('config-maintenance');
    var maintenanceMode = maint ? maint.checked : false;

    try {
      var prevSnap = await db.collection('config').doc('site').get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;

      var data = {
        whatsappNumber: whatsapp,
        siteName: siteName,
        advisorName: advisor,
        address: address,
        mapUrl: mapUrl,
        instagramUrl: instagram,
        facebookUrl: facebook,
        maintenanceMessage: maintMsg,
        maintenanceMode: maintenanceMode,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };

      await db.collection('config').doc('site').set(data, { merge: true });
      writeAuditLog('Actualizar Configuración', 'Se modificaron los ajustes del sitio', {
        collection: 'config',
        docId: 'site',
        type: 'update',
        previousData: prevData,
        newData: data
      });
      showToast('Configuración guardada', 'success');
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    }
  }

  // ═══════════════════════════════════

  // ═══════════════════════════════════
  // VISUAL EDITOR / LAYOUT
  // ═══════════════════════════════════
  var layoutSections = [];

  async function loadLayout() {
    try {
      var doc = await db.collection('config').doc('layout').get();
      if (doc.exists) {
        var data = doc.data();
        if (data.sections && Array.isArray(data.sections)) {
          layoutSections = data.sections;
        } else {
          layoutSections = getDefaultLayout();
        }
      } else {
        layoutSections = getDefaultLayout();
      }
    } catch (e) {
      console.warn('Failed to load layout, using defaults:', e);
      layoutSections = getDefaultLayout();
    }
    renderLayoutControls();
    updateLivePreview();
  }

  function getDefaultLayout() {
    return [
      { id: 'inicio', name: 'Banner Rotativo', visible: true, title: 'La tecnología del<br><span class="hero-title-accent">futuro</span>', subtitle: '' },
      { id: 'productos-categoria', name: 'Accesos por Categoría', visible: true, title: 'Encuentra lo que necesitas', subtitle: '' },
      { id: 'destacados-catalogo', name: 'Artículos Destacados', visible: true, title: 'Artículos destacados del catálogo', subtitle: 'Descubre productos listos para cotizar y entra directo al detalle que más se parezca a lo que estás buscando.' },
      { id: 'servicios', name: 'Nuestros Servicios / Soluciones', visible: true, title: 'Soluciones para vender, operar y proteger mejor', subtitle: 'Explora las áreas en las que acompañamos a empresas, instituciones y hogares con equipos, instalación y soporte.' },
      { id: 'equipa-oficina', name: 'Equipa tu Oficina', visible: true, title: 'Equipa tu oficina', subtitle: 'Encuentra desde computadoras hasta mobiliario. Todo para que tu espacio de trabajo funcione al máximo.' },
      { id: 'productos-carrusel', name: 'Carrusel de Categorías', visible: true, title: 'Productos por categoría', subtitle: 'Explora nuestro catálogo organizado por departamento y encuentra lo que necesitas.' },
      { id: 'marcas', name: 'Logos de Marcas', visible: true, title: 'Marcas con las que trabajamos', subtitle: 'Pasa el cursor sobre una marca para descubrir sus productos destacados.' },
      { id: 'nosotros', name: 'Quiénes Somos', visible: true, title: 'Tecnología con criterio, servicio con respaldo', subtitle: '' },
      { id: 'proyecto-cta', name: 'Llamado a la Acción (Proyecto)', visible: true, title: '¿Tienes un proyecto en mente?', subtitle: 'Cuéntanos lo que necesitas y te ayudamos a aterrizar una solución realista, clara y lista para cotizar.' },
      { id: 'contacto', name: 'Contacto / Mensaje', visible: true, title: 'Conversemos sobre lo que necesitas', subtitle: 'Escríbenos y recibe una orientación clara para tu compra, tu instalación o tu próximo proyecto.' }
    ];
  }

  function renderLayoutControls() {
    var container = document.getElementById('visual-editor-controls');
    if (!container) return;
    container.innerHTML = '';

    layoutSections.forEach(function (sec, idx) {
      var item = document.createElement('div');
      item.className = 'visual-editor-item';
      item.style.cssText = 'border: 1px solid #e5eef8; border-radius: 12px; padding: 16px; background: #ffffff; box-shadow: 0 2px 4px rgba(0,0,0,0.02); display: flex; flex-direction: column; gap: 12px;';
      
      var isFirst = idx === 0;
      var isLast = idx === layoutSections.length - 1;
      
      var html = `
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-weight: 700; color: #0a101d; font-family: 'Space Grotesk', sans-serif; font-size: 0.9rem;">${escapeHtml(sec.name)}</span>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.moveSectionUp('${escapeJs(sec.id)}')" style="padding: 4px 8px;" title="Subir" ${isFirst ? 'disabled style="opacity:0.4; pointer-events:none;"' : ''}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m18 15-6-6-6 6"/></svg>
            </button>
            <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.moveSectionDown('${escapeJs(sec.id)}')" style="padding: 4px 8px;" title="Bajar" ${isLast ? 'disabled style="opacity:0.4; pointer-events:none;"' : ''}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <label class="admin-switch">
              <input type="checkbox" ${sec.visible ? 'checked' : ''} onchange="AdminPanel.toggleSectionVisibility('${escapeJs(sec.id)}', this.checked)" aria-label="Visibilidad de la sección ${escapeAttr(sec.name)}">
              <span class="admin-slider"></span>
            </label>
          </div>
        </div>
        
        <div style="display: flex; flex-direction: column; gap: 8px; ${sec.visible ? '' : 'display: none;'}">
          <div>
            <label style="font-size: 0.72rem; color: #76889e; font-weight: 600; text-transform: uppercase;">Título</label>
            <input type="text" value="${escapeAttr(sec.title)}" maxlength="150" oninput="AdminPanel.updateSectionTitle('${escapeJs(sec.id)}', this.value)" style="width: 100%; padding: 6px 10px; border: 1px solid #e5eef8; border-radius: 8px; font-family: Outfit; font-size: 0.85rem; box-sizing: border-box;" aria-label="Título de la sección ${escapeAttr(sec.name)}">
          </div>
          ${sec.id !== 'inicio' && sec.id !== 'nosotros' ? `
          <div>
            <label style="font-size: 0.72rem; color: #76889e; font-weight: 600; text-transform: uppercase;">Subtítulo</label>
            <textarea rows="2" maxlength="300" oninput="AdminPanel.updateSectionSubtitle('${escapeJs(sec.id)}', this.value)" style="width: 100%; padding: 6px 10px; border: 1px solid #e5eef8; border-radius: 8px; font-family: Outfit; font-size: 0.85rem; resize: vertical; box-sizing: border-box;" aria-label="Subtítulo de la sección ${escapeAttr(sec.name)}">${escapeHtml(sec.subtitle || '')}</textarea>
          </div>
          ` : ''}
        </div>
      `;
      item.innerHTML = html;
      container.appendChild(item);
    });
  }

  function updateLivePreview() {
    var iframe = document.getElementById('visual-preview-iframe');
    if (!iframe) return;
    try {
      if (iframe.contentWindow && iframe.contentWindow.FutunetLayout) {
        iframe.contentWindow.FutunetLayout.applyLiveChanges(layoutSections);
      } else {
        iframe.onload = function() {
          if (iframe.contentWindow && iframe.contentWindow.FutunetLayout) {
            iframe.contentWindow.FutunetLayout.applyLiveChanges(layoutSections);
          }
        };
      }
    } catch(e) {
      console.warn('Cannot push live preview changes directly:', e);
    }
  }

  async function saveLayoutConfig() {
    try {
      var prevSnap = await db.collection('config').doc('layout').get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;

      var data = {
        sections: layoutSections,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };

      await db.collection('config').doc('layout').set(data);
      writeAuditLog('Actualizar Portada', 'Se modificó el diseño y reordenamiento de secciones de la portada', {
        collection: 'config',
        docId: 'layout',
        type: 'update',
        previousData: prevData,
        newData: data
      });
      showToast('Diseño de portada guardado exitosamente', 'success');
      updateLivePreview();
    } catch (e) {
      showToast('Error al guardar: ' + e.message, 'error');
    }
  }

  async function resetDefaultLayout() {
    if (await showConfirmModal('Restaurar diseño de portada', '¿Está seguro de que desea restaurar el diseño original de la portada? Esto restablecerá el orden, visibilidad y títulos de fábrica.')) {
      layoutSections = getDefaultLayout();
      renderLayoutControls();
      updateLivePreview();
      showToast('Valores restaurados (debe hacer clic en "Guardar Cambios" para aplicarlos)', 'info');
    }
  }

  function moveSectionUp(id) {
    var idx = layoutSections.findIndex(function(s) { return s.id === id; });
    if (idx > 0) {
      var temp = layoutSections[idx];
      layoutSections[idx] = layoutSections[idx - 1];
      layoutSections[idx - 1] = temp;
      renderLayoutControls();
      updateLivePreview();
    }
  }

  function moveSectionDown(id) {
    var idx = layoutSections.findIndex(function(s) { return s.id === id; });
    if (idx >= 0 && idx < layoutSections.length - 1) {
      var temp = layoutSections[idx];
      layoutSections[idx] = layoutSections[idx + 1];
      layoutSections[idx + 1] = temp;
      renderLayoutControls();
      updateLivePreview();
    }
  }

  function toggleSectionVisibility(id, visible) {
    var sec = layoutSections.find(function(s) { return s.id === id; });
    if (sec) {
      sec.visible = visible;
      renderLayoutControls();
      updateLivePreview();
    }
  }

  function updateSectionTitle(id, title) {
    var sec = layoutSections.find(function(s) { return s.id === id; });
    if (sec) {
      sec.title = title;
      updateLivePreview();
    }
  }

  function updateSectionSubtitle(id, subtitle) {
    var sec = layoutSections.find(function(s) { return s.id === id; });
    if (sec) {
      sec.subtitle = subtitle;
      updateLivePreview();
    }
  }

  // ═══════════════════════════════════
  // BANNERS CRUD
  // ═══════════════════════════════════
  var allBanners = [];
  async function loadBanners() {
    var tbody = document.getElementById('banners-table-body');
    if (!tbody) return;
    tbody.innerHTML = getTableSkeletonHtml(6, 4);
    try {
      var snapshot = await db.collection('banners').orderBy('order').get();
      allBanners = [];
      var html = '';
      if (snapshot.empty) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#76889e;">No hay banners promocionales creados.</td></tr>';
        return;
      }
      snapshot.forEach(function (doc) {
        var b = doc.data();
        allBanners.push({ id: doc.id, ...b });
        var img = b.image || 'img/logo.webp';
        var now = new Date();
        var statusBadge = '';
        if (b.isActive === false) {
          statusBadge = '<span style="background:#fee2e2; color:#991b1b; padding:2px 8px; border-radius:12px; font-size:0.75rem; font-weight:600;">Inactivo</span>';
        } else {
          var isScheduledFuture = false;
          var isExpired = false;
          if (b.startDate) {
            var start = new Date(b.startDate);
            if (now < start) isScheduledFuture = true;
          }
          if (b.endDate) {
            var endLimit = b.endDate.includes('T') ? new Date(b.endDate) : new Date(b.endDate + 'T23:59:59');
            if (now > endLimit) isExpired = true;
          }
          
          if (isScheduledFuture) {
            statusBadge = '<span style="background:#dbeafe; color:#1e40af; padding:2px 8px; border-radius:12px; font-size:0.75rem; font-weight:600;" title="Comienza: ' + b.startDate + '">Programado</span>';
          } else if (isExpired) {
            statusBadge = '<span style="background:#fef3c7; color:#92400e; padding:2px 8px; border-radius:12px; font-size:0.75rem; font-weight:600;" title="Expiró el: ' + b.endDate + '">Expirado</span>';
          } else {
            statusBadge = '<span style="background:#d1fae5; color:#065f46; padding:2px 8px; border-radius:12px; font-size:0.75rem; font-weight:600;">Activo</span>';
          }
        }

        html += '<tr>' +
          '<td data-label="Imagen"><img src="' + escapeAttr(img) + '" style="width:120px;height:48px;object-fit:cover;border-radius:6px;"></td>' +
          '<td data-label="Título"><strong style="color:#0a101d;">' + escapeHtml(b.title) + '</strong> ' + statusBadge + '</td>' +
          '<td data-label="Subtítulo">' + escapeHtml(b.subtitle || '—') + '</td>' +
          '<td data-label="Enlace">' + escapeHtml(b.link || '—') + '</td>' +
          '<td data-label="Orden">' + (b.order || 1) + '</td>' +
          '<td data-label="Acciones">' +
          '  <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.editBanner(\'' + escapeJs(doc.id) + '\')">Editar</button>' +
          '  <button class="admin-btn admin-btn-danger admin-btn-sm" onclick="AdminPanel.deleteBanner(\'' + escapeJs(doc.id) + '\')">Eliminar</button>' +
          '</td>' +
          '</tr>';
      });
      tbody.innerHTML = html;
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar banners</td></tr>';
    }
  }

  function openNewBanner() {
    document.getElementById('banner-form')?.reset();
    setVal('banner-id', '');
    setVal('banner-start-date', '');
    setVal('banner-end-date', '');
    bannerUploadFile = null;
    renderBannerPreview();
    var cb = document.getElementById('banner-active');
    if (cb) cb.checked = true;
    openModal('banner-modal');
  }

  function editBanner(id) {
    var banner = allBanners.find(function (b) { return b.id === id; });
    if (!banner) return;
    setVal('banner-id', banner.id);
    setVal('banner-title', banner.title);
    setVal('banner-subtitle', banner.subtitle || '');
    setVal('banner-link', banner.link || '');
    setVal('banner-order', banner.order || 1);
    setVal('banner-start-date', banner.startDate || '');
    setVal('banner-end-date', banner.endDate || '');
    
    var cb = document.getElementById('banner-active');
    if (cb) cb.checked = banner.isActive !== false;
    
    bannerUploadFile = banner.image || null;
    renderBannerPreview();
    openModal('banner-modal');
  }

  async function saveBanner(e) {
    if (e) e.preventDefault();
    var id = getVal('banner-id');
    var title = getVal('banner-title').trim();
    var subtitle = getVal('banner-subtitle').trim();
    var link = getVal('banner-link').trim();
    var order = parseInt(getVal('banner-order')) || 1;
    var startDate = getVal('banner-start-date') || '';
    var endDate = getVal('banner-end-date') || '';
    var cb = document.getElementById('banner-active');
    var isActive = cb ? cb.checked : true;
    
    if (!title) return;
    
    var btn = document.getElementById('btn-save-banner');
    if (btn) { btn.disabled = true; btn.textContent = 'Guardando...'; }
    
    try {
      var imageUrl = '';
      if (bannerUploadFile) {
        if (typeof bannerUploadFile === 'string') {
          imageUrl = bannerUploadFile;
        } else {
          var compressed = await compressToWebP(bannerUploadFile, 0.85);
          var fileName = 'banner_' + Date.now() + '.webp';
          var ref = storage.ref('banners/' + fileName);
          await ref.put(compressed);
          imageUrl = await ref.getDownloadURL();
        }
      }
      
      var data = {
        title: title,
        subtitle: subtitle,
        link: link,
        order: order,
        image: imageUrl,
        isActive: isActive,
        startDate: startDate,
        endDate: endDate
      };
      
      if (id) {
        var prevSnap = await db.collection('banners').doc(id).get();
        var prevData = prevSnap.exists ? prevSnap.data() : null;
        await db.collection('banners').doc(id).update(data);
        writeAuditLog('Editar Banner', title, {
          collection: 'banners',
          docId: id,
          type: 'update',
          previousData: prevData,
          newData: data
        });
        showToast('Banner actualizado', 'success');
      } else {
        var docRef = await db.collection('banners').add(data);
        writeAuditLog('Crear Banner', title, {
          collection: 'banners',
          docId: docRef.id,
          type: 'create',
          newData: data
        });
        showToast('Banner creado', 'success');
      }
      closeModal('banner-modal');
      loadBanners();
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Guardar Banner'; }
    }
  }

  async function deleteBanner(id) {
    var banner = allBanners.find(function (b) { return b.id === id; });
    if (!banner) return;
    if (!(await showConfirmModal('Eliminar banner', '¿Eliminar el banner "' + banner.title + '"?'))) return;
    try {
      var prevSnap = await db.collection('banners').doc(id).get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;
      await db.collection('banners').doc(id).delete();
      writeAuditLog('Eliminar Banner', banner.title, {
        collection: 'banners',
        docId: id,
        type: 'delete',
        previousData: prevData
      });
      showToast('Banner eliminado', 'success');
      loadBanners();
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    }
  }

  function removeBannerImage() {
    bannerUploadFile = null;
    renderBannerPreview();
  }

  // ═══════════════════════════════════
  // CATEGORIES & BRANDS CRUD
  // ═══════════════════════════════════
  var currentCatBrandsTab = 'categories';
  function switchCatBrandsTab(tab) {
    currentCatBrandsTab = tab;
    var btnCats = document.getElementById('btn-tab-categories');
    var btnBrands = document.getElementById('btn-tab-brands');
    var contentCats = document.getElementById('tab-content-categories');
    var contentBrands = document.getElementById('tab-content-brands');
    
    if (tab === 'categories') {
      btnCats.className = 'admin-btn admin-btn-primary';
      btnBrands.className = 'admin-btn admin-btn-ghost';
      contentCats.style.display = 'block';
      contentBrands.style.display = 'none';
    } else {
      btnCats.className = 'admin-btn admin-btn-ghost';
      btnBrands.className = 'admin-btn admin-btn-primary';
      contentCats.style.display = 'none';
      contentBrands.style.display = 'block';
    }
  }

  // Categories management
  var allCategories = [];
  async function loadCategories() {
    var tbody = document.getElementById('categories-table-body');
    if (!tbody) return;
    tbody.innerHTML = getTableSkeletonHtml(3, 4);
    try {
      var snapshot = await db.collection('categories').orderBy('name').get();
      allCategories = [];
      var html = '';
      if (snapshot.empty) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:32px;color:#76889e;">No hay categorías.</td></tr>';
        return;
      }
      snapshot.forEach(function (doc) {
        var c = doc.data();
        allCategories.push({ id: doc.id, ...c });
        html += '<tr>' +
          '<td data-label="Nombre"><strong style="color:#0a101d;">' + escapeHtml(c.name) + '</strong></td>' +
          '<td data-label="Icono / Lucide">' + escapeHtml(c.icon || '—') + '</td>' +
          '<td data-label="Acciones">' +
          '  <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.editCategory(\'' + escapeJs(doc.id) + '\')">Editar</button>' +
          '  <button class="admin-btn admin-btn-danger admin-btn-sm" onclick="AdminPanel.deleteCategory(\'' + escapeJs(doc.id) + '\')">Eliminar</button>' +
          '</td>' +
          '</tr>';
      });
      tbody.innerHTML = html;
      populateProductCategorySelect();
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar categorías</td></tr>';
    }
  }

  function populateProductCategorySelect() {
    var select = document.getElementById('product-category');
    if (!select) return;
    var html = '<option value="">Selecciona categoría</option>';
    allCategories.forEach(function (c) {
      html += '<option value="' + escapeAttr(c.name) + '">' + escapeHtml(c.name) + '</option>';
    });
    select.innerHTML = html;
  }

  function openNewCategory() {
    document.getElementById('category-form')?.reset();
    setVal('category-id', '');
    openModal('category-modal');
  }

  function editCategory(id) {
    var cat = allCategories.find(function (c) { return c.id === id; });
    if (!cat) return;
    setVal('category-id', cat.id);
    setVal('category-name', cat.name);
    setVal('category-icon', cat.icon || '');
    openModal('category-modal');
  }

  async function saveCategory(e) {
    if (e) e.preventDefault();
    var id = getVal('category-id');
    var name = sanitizeAdminUserInput(getVal('category-name'), 80);
    var icon = sanitizeAdminUserInput(getVal('category-icon'), 80);
    if (!name) return;
    
    try {
      var data = { name: name, icon: icon };
      if (id) {
        var prevSnap = await db.collection('categories').doc(id).get();
        var prevData = prevSnap.exists ? prevSnap.data() : null;
        await db.collection('categories').doc(id).update(data);
        writeAuditLog('Editar Categoría', name, {
          collection: 'categories',
          docId: id,
          type: 'update',
          previousData: prevData,
          newData: data
        });
        showToast('Categoría actualizada', 'success');
      } else {
        var docRef = await db.collection('categories').add(data);
        writeAuditLog('Crear Categoría', name, {
          collection: 'categories',
          docId: docRef.id,
          type: 'create',
          newData: data
        });
        showToast('Categoría creada', 'success');
      }
      closeModal('category-modal');
      loadCategories();
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    }
  }

  async function deleteCategory(id) {
    var cat = allCategories.find(function (c) { return c.id === id; });
    if (!cat) return;
    if (!(await showConfirmModal('Eliminar categoría', '¿Eliminar la categoría "' + cat.name + '"?'))) return;
    try {
      var prevSnap = await db.collection('categories').doc(id).get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;
      await db.collection('categories').doc(id).delete();
      writeAuditLog('Eliminar Categoría', cat.name, {
        collection: 'categories',
        docId: id,
        type: 'delete',
        previousData: prevData
      });
      showToast('Categoría eliminada', 'success');
      loadCategories();
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    }
  }

  // Brands management
  var allBrands = [];
  async function loadBrands() {
    var tbody = document.getElementById('brands-table-body');
    if (!tbody) return;
    tbody.innerHTML = getTableSkeletonHtml(3, 4);
    try {
      var snapshot = await db.collection('brands').orderBy('name').get();
      allBrands = [];
      var html = '';
      if (snapshot.empty) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:32px;color:#76889e;">No hay marcas.</td></tr>';
        return;
      }
      snapshot.forEach(function (doc) {
        var b = doc.data();
        allBrands.push({ id: doc.id, ...b });
        var logo = b.logo || 'img/logo.webp';
        html += '<tr>' +
          '<td data-label="Logo"><img src="' + escapeAttr(logo) + '" style="width:48px;height:48px;object-fit:contain;background:#f8f9fa;padding:4px;border-radius:8px;"></td>' +
          '<td data-label="Nombre"><strong style="color:#0a101d;">' + escapeHtml(b.name) + '</strong></td>' +
          '<td data-label="Acciones">' +
          '  <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.editBrand(\'' + escapeJs(doc.id) + '\')">Editar</button>' +
          '  <button class="admin-btn admin-btn-danger admin-btn-sm" onclick="AdminPanel.deleteBrand(\'' + escapeJs(doc.id) + '\')">Eliminar</button>' +
          '</td>' +
          '</tr>';
      });
      tbody.innerHTML = html;
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar marcas</td></tr>';
    }
  }

  function openNewBrand() {
    document.getElementById('brand-form')?.reset();
    setVal('brand-id', '');
    brandUploadFile = null;
    renderBrandPreview();
    openModal('brand-modal');
  }

  function editBrand(id) {
    var brand = allBrands.find(function (b) { return b.id === id; });
    if (!brand) return;
    setVal('brand-id', brand.id);
    setVal('brand-name', brand.name);
    brandUploadFile = brand.logo || null;
    renderBrandPreview();
    openModal('brand-modal');
  }

  async function saveBrand(e) {
    if (e) e.preventDefault();
    var id = getVal('brand-id');
    var name = sanitizeAdminUserInput(getVal('brand-name'), 80);
    if (!name) return;
    
    var btn = document.getElementById('btn-save-brand');
    if (btn) { btn.disabled = true; btn.textContent = 'Guardando...'; }
    
    try {
      var logoUrl = '';
      if (brandUploadFile) {
        if (typeof brandUploadFile === 'string') {
          logoUrl = brandUploadFile;
        } else {
          var compressed = await compressToWebP(brandUploadFile, 0.85);
          var fileName = 'brand_' + Date.now() + '.webp';
          var ref = storage.ref('brands/' + fileName);
          await ref.put(compressed);
          logoUrl = await ref.getDownloadURL();
        }
      }
      
      var data = { name: name, logo: logoUrl };
      if (id) {
        var prevSnap = await db.collection('brands').doc(id).get();
        var prevData = prevSnap.exists ? prevSnap.data() : null;
        await db.collection('brands').doc(id).update(data);
        writeAuditLog('Editar Marca', name, {
          collection: 'brands',
          docId: id,
          type: 'update',
          previousData: prevData,
          newData: data
        });
        showToast('Marca actualizada', 'success');
      } else {
        var docRef = await db.collection('brands').add(data);
        writeAuditLog('Crear Marca', name, {
          collection: 'brands',
          docId: docRef.id,
          type: 'create',
          newData: data
        });
        showToast('Marca creada', 'success');
      }
      closeModal('brand-modal');
      loadBrands();
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Guardar Marca'; }
    }
  }

  async function deleteBrand(id) {
    var brand = allBrands.find(function (b) { return b.id === id; });
    if (!brand) return;
    if (!(await showConfirmModal('Eliminar marca', '¿Eliminar la marca "' + brand.name + '"?'))) return;
    try {
      var prevSnap = await db.collection('brands').doc(id).get();
      var prevData = prevSnap.exists ? prevSnap.data() : null;
      await db.collection('brands').doc(id).delete();
      writeAuditLog('Eliminar Marca', brand.name, {
        collection: 'brands',
        docId: id,
        type: 'delete',
        previousData: prevData
      });
      showToast('Marca eliminada', 'success');
      loadBrands();
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    }
  }

  function removeBrandImage() {
    brandUploadFile = null;
    renderBrandPreview();
  }

  // ═══════════════════════════════════
  // SEARCH ANALYTICS
  // ═══════════════════════════════════
  async function loadSearchQueries() {
    var tbody = document.getElementById('searches-table-body');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="2" style="text-align:center;padding:32px;color:#76889e;">Cargando...</td></tr>';
    try {
      var snapshot = await db.collection('search_queries').get();
      if (snapshot.empty) {
        tbody.innerHTML = '<tr><td colspan="2" style="text-align:center;padding:32px;color:#76889e;">No hay búsquedas registradas.</td></tr>';
        return;
      }
      
      var frequencies = {};
      snapshot.forEach(function (doc) {
        var data = doc.data();
        var q = String(data.query || '').trim().toLowerCase();
        if (q) {
          frequencies[q] = (frequencies[q] || 0) + 1;
        }
      });
      
      var sorted = Object.entries(frequencies).sort((a, b) => b[1] - a[1]);
      var html = '';
      sorted.forEach(function ([term, count]) {
        html += '<tr>' +
          '<td data-label="Término"><strong style="color:#0a101d;">' + escapeHtml(term) + '</strong></td>' +
          '<td data-label="Frecuencia (Búsquedas)">' + count + '</td>' +
          '</tr>';
      });
      tbody.innerHTML = html || '<tr><td colspan="2" style="text-align:center;padding:32px;color:#76889e;">No hay búsquedas válidas.</td></tr>';
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan="2" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar búsquedas</td></tr>';
    }
  }

  async function clearSearchQueries() {
    if (!(await showConfirmModal('Limpiar búsquedas', '¿Deseas vaciar todas las analíticas de búsqueda? Esto eliminará todos los registros de búsqueda.'))) return;
    try {
      var snapshot = await db.collection('search_queries').get();
      var batch = db.batch();
      snapshot.forEach(function (doc) {
        batch.delete(doc.ref);
      });
      await batch.commit();
      writeAuditLog('Limpiar Búsquedas', 'Se vació el historial de analíticas');
      showToast('Historial de búsquedas eliminado', 'success');
      loadSearchQueries();
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    }
  }

  // ═══════════════════════════════════
  // AUDIT LOGS
  // ═══════════════════════════════════
  async function loadAuditLogs() {
    var tbody = document.getElementById('audit-table-body');
    if (!tbody) return;
    tbody.innerHTML = getTableSkeletonHtml(5, 5);
    try {
      var snapshot = await db.collection('audit_logs').orderBy('timestamp', 'desc').limit(1000).get();
      allAuditLogs = [];
      snapshot.forEach(function (doc) {
        allAuditLogs.push({ id: doc.id, ...doc.data() });
      });
      filterAndRenderAuditLogs();
    } catch (e) {
      console.error('Audit logs load error:', e);
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar auditoría</td></tr>';
    }
  }

  function filterAndRenderAuditLogs() {
    var query = (currentAuditSearchQuery || '').toLowerCase().trim();
    var filtered = allAuditLogs;
    if (query) {
      filtered = allAuditLogs.filter(function (log) {
        var userEmail = (log.userEmail || '').toLowerCase();
        var action = (log.action || '').toLowerCase();
        var details = (log.details || '').toLowerCase();
        return userEmail.indexOf(query) !== -1 || action.indexOf(query) !== -1 || details.indexOf(query) !== -1;
      });
    }

    var totalItems = filtered.length;
    var startIndex = (currentPageAudit - 1) * itemsPerPage;
    var pagedAudit = filtered.slice(startIndex, startIndex + itemsPerPage);

    renderAuditTable(pagedAudit);

    renderPagination('audit-pagination', totalItems, itemsPerPage, currentPageAudit, function (newPage) {
      currentPageAudit = newPage;
      filterAndRenderAuditLogs();
    });
  }

  function renderAuditTable(logs) {
    var tbody = document.getElementById('audit-table-body');
    if (!tbody) return;

    if (logs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:32px;color:#76889e;">No hay registros de auditoría que coincidan.</td></tr>';
      return;
    }

    var html = '';
    logs.forEach(function (log) {
      var time = log.timestamp ? new Date(log.timestamp.seconds * 1000).toLocaleString('es-DO') : '—';
      var revertBtn = '';
      if (currentUserData.role === 'superadmin' && log.metadata && log.metadata.collection && log.metadata.type) {
        revertBtn = '<button class="admin-btn admin-btn-ghost admin-btn-sm" style="color:#e74c3c;border-color:rgba(231,76,60,0.15);padding:4px 8px;font-size:0.75rem;border-radius:6px;" onclick="AdminPanel.revertAction(\'' + escapeJs(log.id) + '\')"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:4px;vertical-align:middle;"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>Revertir</button>';
      } else {
        revertBtn = '<span style="font-size:0.75rem;color:#a0b0c4;">—</span>';
      }

      html += '<tr>' +
        '<td data-label="Fecha/Hora" style="font-size:0.8rem;color:#76889e;">' + time + '</td>' +
        '<td data-label="Usuario"><strong style="color:#394c60;">' + escapeHtml(log.userEmail) + '</strong></td>' +
        '<td data-label="Acción"><span class="admin-role-badge role-admin" style="text-transform:none;">' + escapeHtml(log.action) + '</span></td>' +
        '<td data-label="Detalles">' + escapeHtml(log.details) + '</td>' +
        '<td data-label="Acciones" style="text-align:right;">' + revertBtn + '</td>' +
        '</tr>';
    });
    tbody.innerHTML = html;
  }

  async function showUserHistory(userId) {
    currentHistoryUserId = userId;
    var u = allUsers.find(function (usr) { return usr.id === userId; });
    var name = u ? (u.displayName || 'Sin nombre') : 'Usuario desconocido';
    var email = u ? (u.email || '') : '';

    var nameEl = document.getElementById('history-user-name');
    var emailEl = document.getElementById('history-user-email');
    if (nameEl) nameEl.textContent = name;
    if (emailEl) emailEl.textContent = email;

    var tbody = document.getElementById('user-history-table-body');
    if (tbody) tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:32px;color:#76889e;">Cargando historial...</td></tr>';

    openModal('user-history-modal');

    try {
      var snapshot = await db.collection('audit_logs').where('userId', '==', userId).get();
      var logs = [];
      snapshot.forEach(function (doc) {
        logs.push({ id: doc.id, ...doc.data() });
      });

      // Sort by timestamp desc (in-memory)
      logs.sort(function (a, b) {
        var tA = a.timestamp ? (a.timestamp.seconds || 0) : 0;
        var tB = b.timestamp ? (b.timestamp.seconds || 0) : 0;
        return tB - tA;
      });

      if (tbody) {
        if (logs.length === 0) {
          tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:32px;color:#76889e;">No hay acciones registradas para este usuario.</td></tr>';
          return;
        }

        var html = '';
        logs.forEach(function (log) {
          var time = log.timestamp ? new Date(log.timestamp.seconds * 1000).toLocaleString('es-DO') : '—';
          var revertBtn = '';
          if (currentUserData.role === 'superadmin' && log.metadata && log.metadata.collection && log.metadata.type) {
            revertBtn = '<button class="admin-btn admin-btn-ghost admin-btn-sm" style="color:#e74c3c;border-color:rgba(231,76,60,0.15);padding:4px 8px;font-size:0.75rem;border-radius:6px;" onclick="AdminPanel.revertAction(\'' + escapeJs(log.id) + '\')"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:4px;vertical-align:middle;"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>Revertir</button>';
          } else {
            revertBtn = '<span style="font-size:0.75rem;color:#a0b0c4;">—</span>';
          }

          html += '<tr>' +
            '<td data-label="Fecha/Hora" style="font-size:0.8rem;color:#76889e;">' + time + '</td>' +
            '<td data-label="Acción"><span class="admin-role-badge role-admin" style="text-transform:none;">' + escapeHtml(log.action) + '</span></td>' +
            '<td data-label="Detalles">' + escapeHtml(log.details) + '</td>' +
            '<td data-label="Acciones" style="text-align:right;">' + revertBtn + '</td>' +
            '</tr>';
        });
        tbody.innerHTML = html;
      }
    } catch (e) {
      console.error('Error loading user history:', e);
      if (tbody) tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar historial: ' + escapeHtml(e.message) + '</td></tr>';
    }
  }

  async function revertAction(logId) {
    if (currentUserData.role !== 'superadmin') {
      showToast('Acceso denegado: solo el superadmin puede realizar esta acción.', 'error');
      return;
    }

    try {
      var logSnap = await db.collection('audit_logs').doc(logId).get();
      if (!logSnap.exists) {
        showToast('El registro de auditoría no existe.', 'error');
        return;
      }

      var logData = logSnap.data();
      var metadata = logData.metadata;
      if (!metadata || !metadata.collection || !metadata.docId || !metadata.type) {
        showToast('Este registro no contiene metadatos válidos para ser revertido.', 'error');
        return;
      }

      var collection = metadata.collection;
      var docId = metadata.docId;
      var type = metadata.type;
      var previousData = metadata.previousData || null;

      var confirmMsg = '¿Estás seguro de que deseas deshacer la acción "' + logData.action + '" (' + logData.details + ')?';
      if (!(await showConfirmModal('Revertir Acción', confirmMsg))) return;

      showToast('Revirtiendo acción...', 'info');

      if (type === 'create') {
        await db.collection(collection).doc(docId).delete();
      } else if (type === 'update') {
        if (!previousData) {
          throw new Error('No se encontraron los datos previos para realizar la restauración.');
        }
        await db.collection(collection).doc(docId).set(previousData);
      } else if (type === 'delete') {
        if (!previousData) {
          throw new Error('No se encontraron los datos previos para recrear el documento.');
        }
        await db.collection(collection).doc(docId).set(previousData);
      } else {
        throw new Error('Tipo de cambio no compatible para reversión.');
      }

      var revertDetails = 'Revertido log ID: ' + logId + ' (' + logData.action + ' en ' + collection + '/' + docId + ')';
      await writeAuditLog('Revertir Acción', revertDetails, {
        collection: collection,
        docId: docId,
        type: 'revert',
        revertedLogId: logId,
        userId: currentUserData.uid
      });

      showToast('Acción revertida con éxito', 'success');

      if (collection === 'products') {
        loadInventory();
        loadDashboardStats();
      } else if (collection === 'users') {
        loadUsers();
        loadDashboardStats();
      } else if (collection === 'discounts') {
        loadDiscounts();
        loadDashboardStats();
      } else if (collection === 'banners') {
        loadBanners();
      } else if (collection === 'categories') {
        loadCategories();
      } else if (collection === 'brands') {
        loadBrands();
      } else if (collection === 'orders') {
        loadOrders();
      } else if (collection === 'config') {
        if (docId === 'site') {
          loadConfig();
        } else if (docId === 'layout') {
          loadLayout();
        }
      }

      loadAuditLogs();

      if (currentHistoryUserId) {
        showUserHistory(currentHistoryUserId);
      }

    } catch (err) {
      console.error('Reversion error:', err);
      showToast('Error al revertir: ' + err.message, 'error');
    }
  }

  // ═══════════════════════════════════
  // MODALS & EVENT HANDLERS
  // ═══════════════════════════════════
  function setupModals() {


    // Product form
    var productForm = document.getElementById('product-form');
    if (productForm) {
      productForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        var btn = document.getElementById('btn-save-product');
        if(btn) { btn.disabled = true; btn.textContent = 'Subiendo...'; }

        try {
          var specsRaw = getVal('product-specs');
          var specsArr = specsRaw ? specsRaw.split('\n').map(function(s){ return sanitizeAdminUserInput(s, 200); }).filter(function(s){return s.trim()!==''}) : [];
          var activeCb = document.getElementById('product-active');

          var finalGallery = [...existingGallery];

          for(var i=0; i<uploadFiles.length; i++) {
            var file = uploadFiles[i];
            var compressed = await compressToWebP(file, 0.82);
            var fileName = 'product_' + Date.now() + '_' + Math.floor(Math.random()*1000) + '.webp';
            var ref = storage.ref('products/' + fileName);
            await ref.put(compressed);
            var url = await ref.getDownloadURL();
            finalGallery.push(url);
          }

          var selectedCategory = sanitizeAdminUserInput(getVal('product-category'), 80);

          var data = {
            title: sanitizeAdminUserInput(getVal('product-title'), 160),
            desc: sanitizeAdminUserInput(getVal('product-desc'), 2500),
            price: parseFloat(getVal('product-price')) || 0,
            category: selectedCategory,
            department: selectedCategory ? selectedCategory.toLowerCase() : 'otros',
            brand: sanitizeAdminUserInput(getVal('product-brand'), 80),
            serviceSubcategory: sanitizeAdminUserInput(getVal('product-service-sub'), 80) || '',
            stock: parseInt(getVal('product-stock')) || 0,
            condition: sanitizeAdminUserInput(getVal('product-condition'), 40) || 'Nuevo',
            isActive: activeCb ? activeCb.checked : true,
            specs: specsArr,
            gallery: finalGallery,
            img: finalGallery.length > 0 ? finalGallery[0] : '',
            sku: sanitizeAdminUserInput(getVal('product-sku'), 50) || '',
            reference: sanitizeAdminUserInput(getVal('product-reference'), 50) || '',
            barcode: sanitizeAdminUserInput(getVal('product-barcode'), 50) || ''
          };

          var id = getVal('product-id');
          await saveProduct(data, id || null);
        } catch(err) {
          showToast('Error al subir: ' + err.message, 'error');
        } finally {
          if(btn) { btn.disabled = false; btn.textContent = 'Publicar producto'; }
        }
      });
    }

    // User form
    var userForm = document.getElementById('user-form');
    if (userForm) {
      userForm.addEventListener('submit', function (e) {
        e.preventDefault();
        saveUser();
      });
    }

    // Discount form
    var discountForm = document.getElementById('discount-form');
    if (discountForm) {
      discountForm.addEventListener('submit', function (e) {
        e.preventDefault();
        saveDiscount();
      });
    }

    // Config form
    var configForm = document.getElementById('config-form');
    if (configForm) {
      configForm.addEventListener('submit', function (e) {
        e.preventDefault();
        saveConfig();
      });
    }

    // Banner form
    var bannerForm = document.getElementById('banner-form');
    if (bannerForm) {
      bannerForm.addEventListener('submit', function (e) {
        saveBanner(e);
      });
    }

    // Category form
    var categoryForm = document.getElementById('category-form');
    if (categoryForm) {
      categoryForm.addEventListener('submit', function (e) {
        saveCategory(e);
      });
    }

    // Brand form
    var brandForm = document.getElementById('brand-form');
    if (brandForm) {
      brandForm.addEventListener('submit', function (e) {
        saveBrand(e);
      });
    }

    // Competitor form
    var competitorForm = document.getElementById('competitor-form');
    if (competitorForm) {
      competitorForm.addEventListener('submit', function (e) {
        e.preventDefault();
        saveCompetitor();
      });
    }

    // Close buttons
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var modal = this.closest('.admin-modal-overlay');
        if (modal) closeModal(modal.id);
      });
    });

    document.addEventListener('keydown', function (event) {
      var modal = document.querySelector('.admin-modal-overlay.is-open');
      if (!modal) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal(modal.id);
        return;
      }
      if (event.key !== 'Tab') return;
      var focusable = Array.from(modal.querySelectorAll(
        'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])'
      )).filter(function (element) { return element.offsetParent !== null; });
      if (!focusable.length) {
        event.preventDefault();
        modal.focus();
        return;
      }
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    // Inventory search
    var searchInput = document.getElementById('inventory-search');
    if (searchInput) {
      var debounceTimer;
      searchInput.addEventListener('input', function () {
        clearTimeout(debounceTimer);
        var q = this.value;
        debounceTimer = setTimeout(function () {
          currentSearchQuery = q;
          currentPageInventory = 1;
          filterAndRenderInventory();
        }, 300);
      });
    }

    // Inventory source filter
    var sourceFilter = document.getElementById('inventory-source-filter');
    if (sourceFilter) {
      sourceFilter.addEventListener('change', function () {
        currentPageInventory = 1;
        loadInventory();
      });
    }

    // Inventory category filter
    var categoryFilter = document.getElementById('inventory-category-filter');
    if (categoryFilter) {
      categoryFilter.addEventListener('change', function () {
        currentCategoryFilter = this.value;
        currentPageInventory = 1;
        filterAndRenderInventory();
      });
    }

    // Users search
    var usersSearchInput = document.getElementById('users-search');
    if (usersSearchInput) {
      var userDebounceTimer;
      usersSearchInput.addEventListener('input', function () {
        clearTimeout(userDebounceTimer);
        var q = this.value;
        userDebounceTimer = setTimeout(function () {
          currentUserSearchQuery = q;
          currentPageUsers = 1;
          filterAndRenderUsers();
        }, 300);
      });
    }

    // Password reset click listener
    var resetPwdBtn = document.getElementById('btn-reset-password');
    if (resetPwdBtn) {
      resetPwdBtn.addEventListener('click', function() {
        var email = getVal('user-email-input').trim();
        if (email) {
          sendUserPasswordReset(email);
        } else {
          showToast('No hay email seleccionado', 'error');
        }
      });
    }

    // Orders search & filter
    var ordersSearch = document.getElementById('orders-search');
    if (ordersSearch) {
      ordersSearch.addEventListener('input', function() {
        currentOrdersSearchQuery = this.value;
        currentPageOrders = 1;
        filterAndRenderOrders();
      });
    }
    var ordersStatusFilter = document.getElementById('orders-status-filter');
    if (ordersStatusFilter) {
      ordersStatusFilter.addEventListener('change', function() {
        currentOrdersStatusFilter = this.value;
        currentPageOrders = 1;
        filterAndRenderOrders();
      });
    }

    // Discounts search
    var discountsSearch = document.getElementById('discounts-search');
    if (discountsSearch) {
      discountsSearch.addEventListener('input', function() {
        currentDiscountSearchQuery = this.value;
        currentPageDiscounts = 1;
        filterAndRenderDiscounts();
      });
    }

    // Audit search
    var auditSearch = document.getElementById('audit-search');
    if (auditSearch) {
      auditSearch.addEventListener('input', function() {
        currentAuditSearchQuery = this.value;
        currentPageAudit = 1;
        filterAndRenderAuditLogs();
      });
    }

    // Create user form
    var createUserForm = document.getElementById('create-user-form');
    if (createUserForm) {
      createUserForm.addEventListener('submit', async function (e) {
        e.preventDefault();

        // 1. Trampa Honeypot anti-bots
        var hp = document.getElementById('create-user-hp-check');
        if (hp && hp.value) {
          console.warn('[DevSecOps] Intento de bot bloqueado por honeypot.');
          return;
        }

        // 2. Cooldown de seguridad en cliente (5 segundos)
        var now = Date.now();
        var lastCreateTs = 0;
        try {
          lastCreateTs = parseInt(sessionStorage.getItem('futunet_last_user_create_ts') || '0', 10);
        } catch (_) {}
        if (now - lastCreateTs < 5000) {
          showToast('Por favor espera unos segundos antes de crear otro usuario.', 'warning');
          return;
        }

        var rawName = getVal('create-user-name');
        var name = sanitizeAdminUserInput(rawName, 100);
        if (!name) {
          showToast('El nombre de usuario contiene caracteres inválidos o está vacío.', 'error');
          return;
        }

        var email = getVal('create-user-email').trim();
        var password = getVal('create-user-password');
        var role = getVal('create-user-role');
        var documentType = getVal('create-user-document-type');
        var rawDocNum = getVal('create-user-document-number');
        var documentNumber = sanitizeAdminUserInput(rawDocNum, 20);

        try {
          FutunetAuth.normalizeIdentityDocument(documentType, documentNumber);
        } catch (identityError) {
          showToast(identityError.message, 'error');
          return;
        }

        var passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#^_\.\-\/])[A-Za-z\d@$!%*?&#^_\.\-\/]{8,}$/;
        if (!passwordRegex.test(password)) {
          showToast('La contraseña debe tener al menos 8 caracteres, incluir una mayúscula, una minúscula, un número y un carácter especial.', 'error');
          return;
        }

        var submitBtn = createUserForm.querySelector('button[type="submit"]');
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Creando usuario...';
        }

        try {
          await createUser(email, password, name, role, {
            documentType: documentType,
            documentNumber: documentNumber
          });
          try {
            sessionStorage.setItem('futunet_last_user_create_ts', String(Date.now()));
          } catch (_) {}
          showToast('Usuario creado con éxito', 'success');
          createUserForm.reset();
          closeModal('create-user-modal');
          loadUsers();
          loadDashboardStats();
        } catch (err) {
          console.error('Error creating user:', err);
          var errorMsg = err.message;
          if (err.code === 'auth/email-already-in-use') {
            errorMsg = 'Este correo ya está registrado.';
          } else if (err.code === 'auth/invalid-email') {
            errorMsg = 'El formato del correo no es válido.';
          }
          showToast('Error al crear usuario: ' + errorMsg, 'error');
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Crear usuario';
          }
        }
      });
    }

    // Password fields togglers (admin panel general selector)
    document.querySelectorAll('[data-toggle-password]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var input = document.getElementById(this.getAttribute('data-toggle-password'));
        if (input) {
          var isPassword = input.type === 'password';
          input.type = isPassword ? 'text' : 'password';
          this.setAttribute('aria-label', isPassword ? 'Ocultar contraseña' : 'Mostrar contraseña');
        }
      });
    });
  }

  function openModal(id) {
    var modal = document.getElementById(id);
    if (!modal) return;
    lastAdminModalFocus = document.activeElement;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-hidden', 'false');
    modal.setAttribute('tabindex', '-1');
    modal.classList.add('is-open');
    setTimeout(function () {
      var first = modal.querySelector('input:not([type="hidden"]),select,textarea,button:not([disabled]),a[href]');
      (first || modal).focus();
    }, 0);
  }
  function closeModal(id) {
    var modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    if (lastAdminModalFocus && typeof lastAdminModalFocus.focus === 'function') {
      lastAdminModalFocus.focus();
    }
    lastAdminModalFocus = null;
  }

  // ═══════════════════════════════════
  // HELPERS
  // ═══════════════════════════════════
  function setText(id, text) { var el = document.getElementById(id); if (el) el.textContent = text; }
  function setVal(id, val) { var el = document.getElementById(id); if (el) el.value = val; }
  function getVal(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function escapeHtml(str) {
    if (str === undefined || str === null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function escapeAttr(s) { return (s || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function escapeJs(str) {
    if (str === undefined || str === null) return '';
    return String(str)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/</g, '\\x3c')
      .replace(/>/g, '\\x3e');
  }
  function formatPrice(p) {
    if (p == null || p === '' || p === 'Contactar') return '<span style="color:#0A70A2;font-weight:600;">Contactar</span>';
    var num = typeof p === 'number' ? p : (parseFloat(String(p).replace(/[^0-9.-]+/g, '')) || NaN);
    if (isNaN(num)) return '<span style="color:#0A70A2;font-weight:600;">' + p + '</span>';
    return 'RD$ ' + num.toLocaleString('es-DO', { minimumFractionDigits: 2 });
  }

  function showToast(msg, type) {
    var existing = document.querySelector('.admin-toast');
    if (existing) existing.remove();
    var t = document.createElement('div');
    t.className = 'admin-toast admin-toast-' + (type || 'success');
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('is-visible'); });
    setTimeout(function () { t.classList.remove('is-visible'); setTimeout(function () { t.remove(); }, 300); }, 3000);
  }

  function showConfirmModal(title, message) {
    return new Promise(function (resolve) {
      var modal = document.getElementById('confirm-modal');
      var titleEl = document.getElementById('confirm-title');
      var msgEl = document.getElementById('confirm-message');
      var btnAccept = document.getElementById('confirm-btn-accept');
      var btnCancel = document.getElementById('confirm-btn-cancel');
      var btnClose = document.getElementById('confirm-close');

      if (!modal) {
        resolve(confirm(message));
        return;
      }

      titleEl.textContent = title;
      msgEl.textContent = message;
      openModal('confirm-modal');

      function cleanup(result) {
        closeModal('confirm-modal');
        btnAccept.removeEventListener('click', onAccept);
        btnCancel.removeEventListener('click', onCancel);
        if (btnClose) btnClose.removeEventListener('click', onCancel);
        resolve(result);
      }

      function onAccept() { cleanup(true); }
      function onCancel() { cleanup(false); }

      btnAccept.addEventListener('click', onAccept);
      btnCancel.addEventListener('click', onCancel);
      if (btnClose) btnClose.addEventListener('click', onCancel);
    });
  }

  function getTableSkeletonHtml(cols, rows) {
    var html = '';
    for (var r = 0; r < rows; r++) {
      html += '<tr>';
      for (var c = 0; c < cols; c++) {
        if (c === 0) {
          html += '<td><div class="admin-skeleton-img"></div></td>';
        } else if (c === cols - 1) {
          html += '<td style="display:flex; gap:6px; align-items:center;"><div class="admin-skeleton-btn"></div><div class="admin-skeleton-btn"></div></td>';
        } else {
          html += '<td><div class="admin-skeleton"></div></td>';
        }
      }
      html += '</tr>';
    }
    return html;
  }

  function renderPagination(containerId, totalItems, itemsPerPage, currentPage, onPageChange) {
    var container = document.getElementById(containerId);
    if (!container) return;

    var totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
    
    if (totalItems === 0) {
      container.innerHTML = '';
      return;
    }

    var startItem = (currentPage - 1) * itemsPerPage + 1;
    var endItem = Math.min(currentPage * itemsPerPage, totalItems);

    var html = '<div class="admin-pagination">' +
      '<div class="admin-pagination-info">Mostrando ' + startItem + ' - ' + endItem + ' de ' + totalItems + ' elementos</div>' +
      '<div class="admin-pagination-buttons">' +
      '  <button class="admin-pagination-btn" id="' + containerId + '-prev" ' + (currentPage === 1 ? 'disabled' : '') + '>Anterior</button>' +
      '  <span style="display:flex; align-items:center; padding: 0 8px; font-weight:600; font-size:0.82rem;">Pág. ' + currentPage + ' de ' + totalPages + '</span>' +
      '  <button class="admin-pagination-btn" id="' + containerId + '-next" ' + (currentPage === totalPages ? 'disabled' : '') + '>Siguiente</button>' +
      '</div>' +
      '</div>';

    container.innerHTML = html;

    var prevBtn = document.getElementById(containerId + '-prev');
    var nextBtn = document.getElementById(containerId + '-next');

    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        if (currentPage > 1) {
          onPageChange(currentPage - 1);
        }
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        if (currentPage < totalPages) {
          onPageChange(currentPage + 1);
        }
      });
    }
  }

  async function sendUserPasswordReset(email) {
    try {
      await window.FutunetFirebase.auth.sendPasswordResetEmail(email);
      showToast('Correo de restablecimiento enviado a ' + email, 'success');
      writeAuditLog('Restablecer Contraseña', 'Se envió correo de restablecimiento a ' + email);
    } catch (e) {
      showToast('Error al enviar correo: ' + e.message, 'error');
    }
  }

  function exportToCSV(headers, dataKeys, filename, dataArray) {
    if (!dataArray || !dataArray.length) {
      showToast('No hay datos para exportar', 'error');
      return;
    }

    var csvRows = [];
    
    // Add header row
    function safeCsvCell(value) {
      var text = String(value == null ? '' : value);
      if (/^\s*[=+\-@\t\r%]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    }

    csvRows.push(headers.map(function (h) {
      return safeCsvCell(h);
    }).join(','));

    // Add data rows
    dataArray.forEach(function (item) {
      var row = dataKeys.map(function (key) {
        var val = '';
        if (typeof key === 'function') {
          val = key(item);
        } else {
          val = item[key];
        }
        return safeCsvCell(val);
      });
      csvRows.push(row.join(','));
    });

    var csvContent = '\uFEFF' + csvRows.join('\n');
    var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    
    if (navigator.msSaveBlob) { // IE 10+
      navigator.msSaveBlob(blob, filename);
    } else {
      var link = document.createElement('a');
      if (link.download !== undefined) {
        var url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', filename);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () { URL.revokeObjectURL(url); }, 0);
      }
    }
    showToast('Exportación completada', 'success');
  }

  function exportInventoryToCSV() {
    var headers = ['Nombre', 'Precio', 'Stock', 'Categoría', 'Marca', 'Condición', 'Estado'];
    var keys = [
      'title',
      'price',
      'stock',
      function(p) { return p.category || p.department || ''; },
      'brand',
      'condition',
      function(p) { return p.isActive !== false ? 'Visible' : 'Oculto'; }
    ];
    exportToCSV(headers, keys, 'inventario_futunet.csv', allProducts);
  }

  function exportUsersToCSV() {
    var headers = ['Nombre', 'Email', 'Rol', 'Estado', 'Fecha de Registro'];
    var keys = [
      'displayName',
      'email',
      'role',
      'status',
      function(u) { return u.createdAt ? new Date(u.createdAt.seconds * 1000).toLocaleString('es-DO') : ''; }
    ];
    exportToCSV(headers, keys, 'usuarios_futunet.csv', allUsers);
  }

  function exportOrdersToCSV() {
    var headers = ['Pedido ID', 'Cliente', 'Email', 'Teléfono', 'Dirección', 'Artículos', 'Subtotal', 'Descuento Código', 'Descuento Monto', 'Total', 'Estado', 'Fecha'];
    var keys = [
      'id',
      'userName',
      'userEmail',
      'userPhone',
      'shippingAddress',
      function(o) {
        var items = o.items || [];
        return items.map(function(it) { return it.title + ' (' + (it.qty || 1) + 'x RD$' + it.price + ')'; }).join(' | ');
      },
      function(o) {
        var sub = 0;
        (o.items || []).forEach(function(it) {
          var p = typeof it.price === 'number' ? it.price : (parseFloat(String(it.price || '').replace(/[^0-9.-]+/g, '')) || 0);
          sub += p * (parseInt(it.qty) || 1);
        });
        return sub;
      },
      function(o) { return o.discount ? o.discount.code : ''; },
      function(o) { return o.discount ? o.discount.amount : 0; },
      'total',
      'status',
      function(o) { return o.createdAt ? new Date(o.createdAt.seconds * 1000).toLocaleString('es-DO') : ''; }
    ];
    exportToCSV(headers, keys, 'pedidos_futunet.csv', allOrders);
  }

  // ─── SERVICES & INTERNET MANAGEMENT CODE ───
  var currentSelectedRequestId = null;
  var currentSelectedPaymentId = null;
  var currentSelectedPaymentData = null;
  var activeInternetTab = 'clients';

  // 1. Cargar Solicitudes de Servicio
  async function loadServiceRequests() {
    var tbody = document.getElementById('requests-table-body');
    if (!tbody) return;

    try {
      var filterStatus = getVal('requests-status-filter') || 'all';
      var query = db.collection('service_requests');
      
      if (filterStatus !== 'all') {
        query = query.where('status', '==', filterStatus);
      }
      
      var snapshot = await query.get();
      var html = '';
      
      if (snapshot.empty) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#76889e;">No hay solicitudes registradas.</td></tr>';
        return;
      }

      var requestsArray = [];
      snapshot.forEach(function(doc) {
        var d = doc.data();
        d.id = doc.id;
        requestsArray.push(d);
      });

      // Ordenar manualmente por fecha descendente
      requestsArray.sort(function(a, b) {
        var secA = a.createdAt ? a.createdAt.seconds : 0;
        var secB = b.createdAt ? b.createdAt.seconds : 0;
        return secB - secA;
      });

      requestsArray.forEach(function (req) {
        var date = req.createdAt ? new Date(req.createdAt.seconds * 1000).toLocaleDateString('es-DO') : '—';
        var statusClass = req.status === 'completed' ? 'badge-in-stock' : 'badge-out-of-stock';
        var statusLabel = req.status === 'completed' ? 'Completado' : 'Pendiente';
        
        html += '<tr data-search-req="' + escapeHtml((req.name + ' ' + (req.serviceTitle || '') + ' ' + (req.email || '')).toLowerCase()) + '">' +
          '  <td data-label="Cliente"><strong>' + escapeHtml(req.name) + '</strong><br><span style="font-size:0.75rem;color:#76889e;">' + escapeHtml(req.email || '') + '</span></td>' +
          '  <td data-label="Teléfono">' + escapeHtml(req.phone || '') + '</td>' +
          '  <td data-label="Servicio"><span class="up-role-badge up-role-admin" style="font-size:0.72rem;">' + escapeHtml(req.serviceTitle || 'General') + '</span></td>' +
          '  <td data-label="Estado"><span class="product-card-badge ' + statusClass + '" style="position:static;padding:3px 8px;font-size:0.7rem;">' + statusLabel + '</span></td>' +
          '  <td data-label="Fecha">' + date + '</td>' +
          '  <td data-label="Acciones" style="text-align:right;">' +
          '    <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.openRequestModal(\'' + escapeJs(req.id) + '\')">Ver detalle</button>' +
          '  </td>' +
          '</tr>';
      });
      tbody.innerHTML = html;
    } catch (err) {
      console.error('Error al cargar solicitudes de servicio:', err);
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar datos.</td></tr>';
    }
  }

  // Filtrar solicitudes
  function filterRequestsTable() {
    var query = getVal('requests-search').toLowerCase().trim();
    var rows = document.querySelectorAll('#requests-table-body tr');
    
    rows.forEach(function (row) {
      var searchAttr = row.getAttribute('data-search-req');
      if (!searchAttr) return;
      if (searchAttr.indexOf(query) > -1) {
        row.style.display = '';
      } else {
        row.style.display = 'none';
      }
    });
  }

  // Abrir Modal de Solicitud
  async function openRequestModal(id) {
    currentSelectedRequestId = id;
    try {
      var doc = await db.collection('service_requests').doc(id).get();
      if (!doc.exists) return;
      var req = doc.data();

      setText('sr-client-name', req.name || 'Cliente');
      setText('sr-client-email', req.email || 'correo@domain.com');
      setText('sr-client-phone', 'Teléfono: ' + (req.phone || '—'));
      setText('sr-client-company', req.company ? 'Empresa: ' + req.company : 'Empresa: No especificada');
      
      var profileLabel = 'Perfil: No especificado';
      if (req.profile === 'pyme') {
        profileLabel = 'Perfil: Pyme / Negocio Local / Local Comercial';
      } else if (req.profile === 'corporativo') {
        profileLabel = 'Perfil: Gran Empresa / Corporación / Nave Industrial';
      } else if (req.profile) {
        profileLabel = 'Perfil: ' + req.profile;
      }
      var profileEl = document.getElementById('sr-client-profile');
      if (profileEl) {
        profileEl.textContent = profileLabel;
        profileEl.style.display = req.profile ? 'block' : 'none';
      }

      setText('sr-client-message', req.message || 'Sin mensaje.');
      setText('sr-service-name', req.serviceTitle || 'General');
      setText('sr-created-date', req.createdAt ? new Date(req.createdAt.seconds * 1000).toLocaleString('es-DO') : '—');

      var btnComplete = document.getElementById('btn-complete-request');
      if (req.status === 'completed') {
        if (btnComplete) btnComplete.style.display = 'none';
      } else {
        if (btnComplete) btnComplete.style.display = 'block';
      }

      var btnWhatsApp = document.getElementById('sr-whatsapp-btn');
      if (btnWhatsApp) {
        var cleanPhone = String(req.phone || '').replace(/\D/g, '');
        if (cleanPhone) {
          if (cleanPhone.length === 10) cleanPhone = '1' + cleanPhone;
          var waMsg = encodeURIComponent('¡Hola ' + (req.name || '') + '! Nos comunicamos de Futunet respecto a su solicitud de ' + (req.serviceTitle || 'servicio') + '.');
          btnWhatsApp.href = 'https://wa.me/' + cleanPhone + '?text=' + waMsg;
          btnWhatsApp.style.display = 'inline-flex';
        } else {
          btnWhatsApp.style.display = 'none';
        }
      }

      var btnEmail = document.getElementById('sr-email-btn');
      if (btnEmail) {
        if (req.email && req.email.includes('@')) {
          var mailSubject = encodeURIComponent('Futunet - Respuesta a su solicitud de ' + (req.serviceTitle || 'servicio'));
          var mailBody = encodeURIComponent('Estimado/a ' + (req.name || 'cliente') + ',\n\nGracias por comunicarse con Futunet. Nos ponemos en contacto en relación con su solicitud:\n\n"' + (req.message || '') + '"\n\nQuedamos atentos a sus requerimientos.\n\nAtentamente,\nEquipo Futunet');
          btnEmail.href = 'mailto:' + encodeURIComponent(req.email) + '?subject=' + mailSubject + '&body=' + mailBody;
          btnEmail.style.display = 'inline-flex';
        } else {
          btnEmail.style.display = 'none';
        }
      }

      openModal('service-request-detail-modal');
    } catch (err) {
      showToast('Error al abrir solicitud', 'error');
    }
  }

  // Completar Solicitud
  async function markRequestCompleted() {
    if (!currentSelectedRequestId) return;
    try {
      await db.collection('service_requests').doc(currentSelectedRequestId).update({
        status: 'completed',
        completedAt: firebase.firestore.FieldValue.serverTimestamp(),
        completedBy: currentUserData.uid
      });
      showToast('Solicitud marcada como completada', 'success');
      closeModal('service-request-detail-modal');
      loadServiceRequests();
    } catch (err) {
      showToast('Error al completar solicitud', 'error');
    }
  }

  // Alternar Sub-pestañas de Internet
  function switchInternetTab(tab) {
    activeInternetTab = tab;
    var btnClients = document.getElementById('subtab-internet-clients');
    var btnPayments = document.getElementById('subtab-internet-payments');
    var panelClients = document.getElementById('internet-clients-subpanel');
    var panelPayments = document.getElementById('internet-payments-subpanel');

    if (tab === 'clients') {
      btnClients.className = 'admin-btn admin-btn-primary';
      btnPayments.className = 'admin-btn admin-btn-ghost';
      panelClients.style.display = 'block';
      panelPayments.style.display = 'none';
      loadInternetClients();
    } else {
      btnClients.className = 'admin-btn admin-btn-ghost';
      btnPayments.className = 'admin-btn admin-btn-primary';
      panelClients.style.display = 'none';
      panelPayments.style.display = 'block';
      loadInternetPayments();
    }
  }

  // Cargar Clientes de Internet
  async function loadInternetClients() {
    var tbody = document.getElementById('internet-clients-table-body');
    if (!tbody) return;

    try {
      var snapshot = await db.collection('users').where('isInternetClient', '==', true).get();
      var html = '';

      if (snapshot.empty) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#76889e;">No hay clientes de internet registrados.</td></tr>';
        return;
      }

      var plans = { '30mb': 'Plan Lite 30M', '50mb': 'Plan Blaze 50M', '100mb': 'Plan Extreme 100M' };

      snapshot.forEach(function (doc) {
        var client = doc.data();
        var id = doc.id;
        var statusLabel = 'Activo';
        var statusClass = 'badge-in-stock';
        
        if (client.internetStatus === 'suspended') {
          statusLabel = 'Suspendido';
          statusClass = 'badge-out-of-stock';
        } else if (client.internetStatus === 'inactive') {
          statusLabel = 'Inactivo';
          statusClass = 'badge-out-of-stock';
        }

        html += '<tr>' +
          '  <td data-label="Código"><strong>' + escapeHtml(client.clientCode || 'S/C') + '</strong></td>' +
          '  <td data-label="Nombre"><strong>' + escapeHtml(client.displayName || 'Sin nombre') + '</strong><br><span style="font-size:0.75rem;color:#76889e;">' + escapeHtml(client.email || '') + '</span></td>' +
          '  <td data-label="Plan">' + escapeHtml(plans[client.internetPlan] || client.internetPlan || '—') + '</td>' +
          '  <td data-label="Estado"><span class="product-card-badge ' + statusClass + '" style="position:static;padding:3px 8px;font-size:0.7rem;">' + statusLabel + '</span></td>' +
          '  <td data-label="Teléfono">' + escapeHtml(client.phone || '—') + '</td>' +
          '  <td data-label="Acciones" style="text-align:right;">' +
          '    <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.openInternetEdit(\'' + escapeJs(id) + '\')">Editar plan</button>' +
          '  </td>' +
          '</tr>';
      });
      tbody.innerHTML = html;
    } catch (err) {
      console.error('Error al cargar clientes:', err);
    }
  }

  // Cargar lista de usuarios registrados en el select del modal
  async function openInternetClientModal() {
    var select = document.getElementById('ic-user-select');
    if (!select) return;

    select.innerHTML = '<option value="">Cargando usuarios...</option>';
    openModal('internet-client-modal');

    try {
      var snapshot = await db.collection('users').get();
      var html = '<option value="">Selecciona un usuario</option>';
      snapshot.forEach(function (doc) {
        var user = doc.data();
        html += '<option value="' + doc.id + '">' + escapeHtml(user.displayName || user.email) + ' (' + user.email + ')</option>';
      });
      select.innerHTML = html;
      
      // Limpiar campos
      setVal('ic-client-code', '');
      setVal('ic-plan-select', '50mb');
      setVal('ic-status-select', 'active');
    } catch (err) {
      select.innerHTML = '<option value="">Error al cargar usuarios</option>';
    }
  }

  // Guardar datos de cliente de internet en el documento de usuario
  async function saveInternetClient(e) {
    e.preventDefault();
    var userId = getVal('ic-user-select');
    var clientCode = getVal('ic-client-code').trim();
    var internetPlan = getVal('ic-plan-select') || '50mb';
    var internetStatus = getVal('ic-status-select') || 'active';

    if (!userId) {
      showToast('Selecciona un usuario', 'error');
      return;
    }

    try {
      await db.collection('users').doc(userId).update({
        isInternetClient: true,
        clientCode: clientCode,
        internetPlan: internetPlan,
        internetStatus: internetStatus
      });

      showToast('Cliente de internet guardado', 'success');
      closeModal('internet-client-modal');
      loadInternetClients();
    } catch (err) {
      showToast('Error al guardar cliente', 'error');
    }
  }

  // Cargar edición rápida para cliente existente
  window.openInternetEdit = async function (userId) {
    await openInternetClientModal(); // Llena el select primero
    
    try {
      var doc = await db.collection('users').doc(userId).get();
      if (!doc.exists) return;
      var client = doc.data();

      setVal('ic-user-select', userId);
      setVal('ic-client-code', client.clientCode || '');
      setVal('ic-plan-select', client.internetPlan || '50mb');
      setVal('ic-status-select', client.internetStatus || 'active');
    } catch (err) {
      showToast('Error al editar cliente', 'error');
    }
  };

  // Cargar pagos por transferencia reportados
  async function loadInternetPayments() {
    var tbody = document.getElementById('internet-payments-table-body');
    if (!tbody) return;

    try {
      var snapshot = await db.collection('internet_payments').get();
      var html = '';

      if (snapshot.empty) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#76889e;">No hay pagos reportados.</td></tr>';
        return;
      }

      var paymentsArray = [];
      snapshot.forEach(function(doc) {
        var d = doc.data();
        d.id = doc.id;
        paymentsArray.push(d);
      });

      // Ordenar por fecha descendente
      paymentsArray.sort(function(a, b) {
        var secA = a.timestamp ? a.timestamp.seconds : 0;
        var secB = b.timestamp ? b.timestamp.seconds : 0;
        return secB - secA;
      });

      paymentsArray.forEach(function (pay) {
        var date = pay.timestamp ? new Date(pay.timestamp.seconds * 1000).toLocaleDateString('es-DO') : '—';
        
        var statusLabel = 'Pendiente';
        var statusClass = 'badge-out-of-stock';
        if (pay.status === 'approved') {
          statusLabel = 'Aprobado';
          statusClass = 'badge-in-stock';
        } else if (pay.status === 'rejected') {
          statusLabel = 'Rechazado';
          statusClass = 'badge-out-of-stock';
        }

        html += '<tr>' +
          '  <td data-label="Cliente"><strong>' + escapeHtml(pay.userName || '') + '</strong><br><span style="font-size:0.75rem;color:#76889e;">' + escapeHtml(pay.userEmail || '') + '</span></td>' +
          '  <td data-label="Monto"><strong>RD$ ' + pay.amount.toLocaleString('es-DO') + '</strong></td>' +
          '  <td data-label="Banco">' + escapeHtml(pay.bank || '') + '</td>' +
          '  <td data-label="Estado"><span class="product-card-badge ' + statusClass + '" style="position:static;padding:3px 8px;font-size:0.7rem;">' + statusLabel + '</span></td>' +
          '  <td data-label="Fecha">' + date + '</td>' +
          '  <td data-label="Acciones" style="text-align:right;">' +
          '    <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.openVoucherModal(\'' + escapeJs(pay.id) + '\')">Ver comprobante</button>' +
          '  </td>' +
          '</tr>';
      });
      tbody.innerHTML = html;
    } catch (err) {
      console.error('Error al cargar pagos:', err);
    }
  }

  // Abrir Modal de Voucher
  async function openVoucherModal(id) {
    currentSelectedPaymentId = id;
    try {
      var doc = await db.collection('internet_payments').doc(id).get();
      if (!doc.exists) return;
      currentSelectedPaymentData = doc.data();

      setText('iv-client-name', currentSelectedPaymentData.userName || 'Cliente');
      setText('iv-client-email', currentSelectedPaymentData.userEmail || '');
      setText('iv-amount', 'RD$ ' + Number(currentSelectedPaymentData.amount || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 }));
      setText('iv-bank', 'Vía ' + (currentSelectedPaymentData.bank || 'Transferencia'));

      var imgEl = document.getElementById('iv-voucher-img');
      var pdfEl = document.getElementById('iv-voucher-pdf');
      var downloadLink = document.getElementById('iv-download-link');

      var safeVoucherUrl = (currentSelectedPaymentData.voucherUrl || '').trim();
      var isSafeUrl = !safeVoucherUrl.toLowerCase().startsWith('javascript:') && 
                      !safeVoucherUrl.toLowerCase().startsWith('data:') &&
                      !safeVoucherUrl.toLowerCase().startsWith('vbscript:');

      if (downloadLink) {
        downloadLink.href = isSafeUrl ? safeVoucherUrl : '#';
        downloadLink.style.display = isSafeUrl ? 'inline-flex' : 'none';
      }

      if (isSafeUrl) {
        // Detectar si es PDF
        if (safeVoucherUrl.indexOf('.pdf') > -1) {
          if (imgEl) imgEl.style.display = 'none';
          if (pdfEl) {
            pdfEl.style.display = 'block';
            pdfEl.src = safeVoucherUrl;
          }
        } else {
          if (pdfEl) pdfEl.style.display = 'none';
          if (imgEl) {
            imgEl.style.display = 'block';
            imgEl.src = safeVoucherUrl;
          }
        }
      } else {
        if (pdfEl) pdfEl.style.display = 'none';
        if (imgEl) imgEl.style.display = 'none';
        showToast('Enlace de comprobante no seguro bloqueado.', 'error');
      }

      var btnApprove = document.getElementById('btn-approve-voucher');
      var btnReject = document.getElementById('btn-reject-voucher');

      if (currentSelectedPaymentData.status !== 'pending') {
        if (btnApprove) btnApprove.style.display = 'none';
        if (btnReject) btnReject.style.display = 'none';
      } else {
        if (btnApprove) btnApprove.style.display = 'inline-block';
        if (btnReject) btnReject.style.display = 'inline-block';
      }

      openModal('internet-voucher-detail-modal');
    } catch (err) {
      showToast('Error al abrir comprobante', 'error');
    }
  }

  // Aprobar Pago
  async function approveVoucherPaymentLegacy() {
    if (!currentSelectedPaymentId) return;
    try {
      // 1. Actualizar estado del pago a Aprobado
      await db.collection('internet_payments').doc(currentSelectedPaymentId).update({
        status: 'approved',
        approvedAt: firebase.firestore.FieldValue.serverTimestamp()
      });

      // 2. Si el servicio de internet del cliente estaba suspendido, reactivarlo
      var clientRef = db.collection('users').doc(currentSelectedPaymentData.userId);
      var clientDoc = await clientRef.get();
      if (clientDoc.exists) {
        var clientData = clientDoc.data();
        if (clientData.internetStatus === 'suspended') {
          await clientRef.update({
            internetStatus: 'active'
          });
        }
      }

      // 3. Registrar log de auditoría
      await db.collection('audit_logs').add({
        action: 'Aprobación de pago',
        details: 'Aprobado pago de RD$ ' + currentSelectedPaymentData.amount + ' para ' + (currentSelectedPaymentData.userEmail || ''),
        userId: (currentUserData && (currentUserData.uid || currentUserData.id)) || '',
        userEmail: (currentUserData && currentUserData.email) || 'Admin',
        timestamp: firebase.firestore.FieldValue.serverTimestamp()
      });

      showToast('Pago verificado y aprobado con éxito', 'success');
      closeModal('internet-voucher-detail-modal');
      loadInternetPayments();
    } catch (err) {
      showToast('Error al aprobar pago', 'error');
    }
  }

  async function approveVoucherPayment() {
    if (!currentSelectedPaymentId) return;
    try {
      var paymentRef = db.collection('internet_payments').doc(currentSelectedPaymentId);
      var auditRef = db.collection('audit_logs').doc();
      var approvedPayment = null;

      await db.runTransaction(async function (transaction) {
        var paymentSnapshot = await transaction.get(paymentRef);
        if (!paymentSnapshot.exists) throw new Error('El pago ya no existe.');
        var paymentData = paymentSnapshot.data();
        if (paymentData.status !== 'pending') throw new Error('Este pago ya fue procesado.');

        var clientRef = paymentData.userId ? db.collection('users').doc(paymentData.userId) : null;
        var clientSnapshot = clientRef ? await transaction.get(clientRef) : null;
        approvedPayment = {
          uid: paymentData.userId || '',
          paymentId: paymentRef.id,
          submittedAt: paymentData.timestamp && paymentData.timestamp.toDate ? paymentData.timestamp.toDate() : new Date(),
          wasSuspended: Boolean(clientSnapshot && clientSnapshot.exists && clientSnapshot.data().internetStatus === 'suspended')
        };

        transaction.update(paymentRef, {
          status: 'approved',
          approvedAt: firebase.firestore.FieldValue.serverTimestamp(),
          approvedBy: (currentUserData && currentUserData.uid) || ''
        });
        if (clientRef && clientSnapshot && clientSnapshot.exists && clientSnapshot.data().internetStatus === 'suspended') {
          transaction.update(clientRef, { internetStatus: 'active' });
        }
        transaction.set(auditRef, {
          action: 'Aprobación de pago',
          details: 'Aprobado pago de RD$ ' + Number(paymentData.amount || 0).toFixed(2) + ' para ' + (paymentData.userEmail || ''),
          userId: (currentUserData && (currentUserData.uid || currentUserData.id)) || '',
          userEmail: (currentUserData && currentUserData.email) || 'Admin',
          timestamp: firebase.firestore.FieldValue.serverTimestamp()
        });
      });

      showToast('Pago verificado y aprobado con éxito', 'success');
      closeModal('internet-voucher-detail-modal');
      loadInternetPayments();
      awardInternetLoyalty(approvedPayment);
    } catch (error) {
      showToast('Error al aprobar pago: ' + error.message, 'error');
    }
  }

  // Fidelidad: la mensualidad pagada dentro del mes suma puntos (no bloquea la aprobación).
  async function awardInternetLoyalty(approvedPayment) {
    if (!approvedPayment || !approvedPayment.uid || !window.FutunetLoyalty) return;
    try {
      var result = await window.FutunetLoyalty.awardOnTimeInternet(approvedPayment);
      if (result && !result.skipped) {
        showToast('Fidelidad: +' + result.points + ' puntos por pagar la mensualidad a tiempo', 'success');
      }
    } catch (error) {
      console.warn('Fidelidad: no se pudieron otorgar los puntos del pago de internet', error);
    }
  }

  // Rechazar Pago
  async function rejectVoucherPaymentLegacy() {
    if (!currentSelectedPaymentId) return;
    try {
      await db.collection('internet_payments').doc(currentSelectedPaymentId).update({
        status: 'rejected',
        rejectedAt: firebase.firestore.FieldValue.serverTimestamp()
      });

      // Registrar log de auditoría
      await db.collection('audit_logs').add({
        action: 'Rechazo de pago',
        details: 'Rechazado pago de RD$ ' + currentSelectedPaymentData.amount + ' para ' + (currentSelectedPaymentData.userEmail || ''),
        userId: (currentUserData && (currentUserData.uid || currentUserData.id)) || '',
        userEmail: (currentUserData && currentUserData.email) || 'Admin',
        timestamp: firebase.firestore.FieldValue.serverTimestamp()
      });

      showToast('Pago rechazado correctamente', 'info');
      closeModal('internet-voucher-detail-modal');
      loadInternetPayments();
    } catch (err) {
      showToast('Error al rechazar pago', 'error');
    }
  }

  // ─── LEAFLET MAP & REALTIME BADGES CODE ───
  async function rejectVoucherPayment() {
    if (!currentSelectedPaymentId) return;
    try {
      var paymentRef = db.collection('internet_payments').doc(currentSelectedPaymentId);
      var auditRef = db.collection('audit_logs').doc();
      await db.runTransaction(async function (transaction) {
        var paymentSnapshot = await transaction.get(paymentRef);
        if (!paymentSnapshot.exists) throw new Error('El pago ya no existe.');
        var paymentData = paymentSnapshot.data();
        if (paymentData.status !== 'pending') throw new Error('Este pago ya fue procesado.');

        transaction.update(paymentRef, {
          status: 'rejected',
          rejectedAt: firebase.firestore.FieldValue.serverTimestamp(),
          rejectedBy: (currentUserData && currentUserData.uid) || ''
        });
        transaction.set(auditRef, {
          action: 'Rechazo de pago',
          details: 'Rechazado pago de RD$ ' + Number(paymentData.amount || 0).toFixed(2) + ' para ' + (paymentData.userEmail || ''),
          userId: (currentUserData && (currentUserData.uid || currentUserData.id)) || '',
          userEmail: (currentUserData && currentUserData.email) || 'Admin',
          timestamp: firebase.firestore.FieldValue.serverTimestamp()
        });
      });

      showToast('Pago rechazado correctamente', 'info');
      closeModal('internet-voucher-detail-modal');
      loadInternetPayments();
    } catch (error) {
      showToast('Error al rechazar pago: ' + error.message, 'error');
    }
  }

  var techMap = null;
  var mapMarkersGroup = null;
  var tempMarker = null;
  var techLocationMarker = null;
  var pendingPaymentsCount = null;
  var pendingTicketsCount = null;

  function updateInternetBadge() {
    var hasCompleteCount = pendingPaymentsCount != null && pendingTicketsCount != null;
    var total = Number(pendingPaymentsCount || 0) + Number(pendingTicketsCount || 0);
    var sidebarBadge = document.getElementById('badge-internet');
    if (sidebarBadge) {
      if (total > 0) {
        sidebarBadge.textContent = total;
        sidebarBadge.style.display = 'inline-block';
      } else {
        sidebarBadge.style.display = 'none';
      }
    }
    setDashboardQueueCount('queue-internet', hasCompleteCount ? total : null);
  }

  function initRealTimeBadges() {
    // Keep listeners narrowly filtered: the previous implementation downloaded
    // every historical document in four collections on every admin login.
    if (['superadmin', 'admin', 'editor', 'support_agent', 'billing_clerk'].some(currentUserHasRole)) {
      db.collection('orders').where('status', '==', 'pending').onSnapshot(function (snapshot) {
        var pending = snapshot.size;
        var elPending = document.getElementById('orders-count-pending');
        if (elPending) elPending.textContent = pending;
        setText('stat-orders-pending', pending);
        setDashboardQueueCount('queue-orders', pending);
        var sidebarBadge = document.getElementById('badge-orders');
        if (sidebarBadge) {
          if (pending > 0) {
            sidebarBadge.textContent = pending;
            sidebarBadge.style.display = 'inline-block';
          } else {
            sidebarBadge.style.display = 'none';
          }
        }
      }, function (err) {
        setDashboardQueueCount('queue-orders', null);
        console.warn('Real-time orders badge error:', err);
      });
    }

    if (['superadmin', 'admin', 'support_agent'].some(currentUserHasRole)) {
      db.collection('service_requests').where('status', '==', 'pending').onSnapshot(function (snapshot) {
        var pending = snapshot.size;
        var elPending = document.getElementById('solicitudes-count-pending');
        if (elPending) elPending.textContent = pending;
        setDashboardQueueCount('queue-requests', pending);
        var sidebarBadge = document.getElementById('badge-requests');
        if (sidebarBadge) {
          if (pending > 0) {
            sidebarBadge.textContent = pending;
            sidebarBadge.style.display = 'inline-block';
          } else {
            sidebarBadge.style.display = 'none';
          }
        }
      }, function (err) {
        setDashboardQueueCount('queue-requests', null);
        console.warn('Real-time requests badge error:', err);
      });

      db.collection('suggestions').where('status', '==', 'pending').onSnapshot(function (snapshot) {
        var pending = snapshot.size;
        var elPending = document.getElementById('suggestions-count-pending');
        if (elPending) elPending.textContent = pending;
        var sidebarBadge = document.getElementById('badge-suggestions');
        if (sidebarBadge) {
          if (pending > 0) {
            sidebarBadge.textContent = pending;
            sidebarBadge.style.display = 'inline-block';
          } else {
            sidebarBadge.style.display = 'none';
          }
        }
      }, function (err) {
        console.warn('Real-time suggestions badge error:', err);
      });
    }

    if (['superadmin', 'admin', 'support_agent', 'billing_clerk'].some(currentUserHasRole)) {
      db.collection('internet_payments').where('status', '==', 'pending').onSnapshot(function (snapshot) {
        pendingPaymentsCount = snapshot.size;
        var elPending = document.getElementById('internet-payments-count-pending');
        if (elPending) elPending.textContent = pendingPaymentsCount;
        updateInternetBadge();
      }, function (err) {
        pendingPaymentsCount = null;
        updateInternetBadge();
        console.warn('Real-time internet payments badge error:', err);
      });

      db.collection('internet_tickets').where('status', '==', 'pending').onSnapshot(function (snapshot) {
        pendingTicketsCount = snapshot.size;
        var elPending = document.getElementById('internet-tickets-count-pending');
        if (elPending) elPending.textContent = pendingTicketsCount;
        updateInternetBadge();
      }, function (err) {
        pendingTicketsCount = null;
        updateInternetBadge();
        console.warn('Real-time internet tickets badge error:', err);
      });
    }

    if (currentUserHasRole('superadmin') || currentUserHasRole('admin')) {
      db.collection('financing_profiles').where('status', '==', 'pending_review').onSnapshot(function (snapshot) {
        var pending = snapshot.size;
        setDashboardQueueCount('queue-financing', pending);
        var badge = document.getElementById('badge-financing');
        if (badge) {
          badge.textContent = pending;
          badge.style.display = pending ? 'inline-flex' : 'none';
        }
      }, function (err) {
        setDashboardQueueCount('queue-financing', null);
        console.warn('Real-time financing badge error:', err);
      });
    }
  }

  // Initialize Leaflet Map
  async function initClientsMap() {
    var mapContainer = document.getElementById('admin-map');
    if (!mapContainer) return;

    if (typeof L === 'undefined') {
      showToast('Error: Leaflet.js no se ha cargado correctamente.', 'error');
      return;
    }

    // Initialize map if it doesn't exist
    if (!techMap) {
      techMap = L.map('admin-map').setView([19.4517, -70.6970], 13); // Santiago de los Caballeros
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap contributors'
      }).addTo(techMap);

      // Event listener for clicking on the map
      techMap.on('click', onMapClick);
      
      // Marker group to handle clean redraws
      mapMarkersGroup = L.layerGroup().addTo(techMap);
    } else {
      setTimeout(function() {
        techMap.invalidateSize();
      }, 100);
    }

    // Populate client selector select element
    var select = document.getElementById('map-client-select');
    if (select) {
      select.innerHTML = '<option value="">Cargando clientes de internet...</option>';
    }

    try {
      var snapshot = await db.collection('users').where('isInternetClient', '==', true).get();
      
      // Populate dropdown list
      if (select) {
        var dropdownHtml = '<option value="">Selecciona un cliente de internet</option>';
        snapshot.forEach(function (doc) {
          var user = doc.data();
          var hasLoc = (user.latitude && user.longitude) ? '📍 ' : '⚪ ';
          dropdownHtml += '<option value="' + doc.id + '">' + hasLoc + escapeHtml(user.displayName || user.email) + ' (' + escapeHtml(user.clientCode || 'S/C') + ')</option>';
        });
        select.innerHTML = dropdownHtml;
      }

      // Clear existing markers
      if (mapMarkersGroup) {
        mapMarkersGroup.clearLayers();
      }

      // Render markers for users with geolocations
      snapshot.forEach(function (doc) {
        var client = doc.data();
        if (client.latitude && client.longitude) {
          var status = client.internetStatus || 'active';
          
          var color = '#2ecc71'; // Green
          var statusLabel = 'Activo';
          var statusClass = 'badge-in-stock';
          
          if (status === 'suspended') {
            color = '#f39c12'; // Yellow/Orange
            statusLabel = 'Suspendido';
            statusClass = 'badge-out-of-stock';
          } else if (status === 'inactive') {
            color = '#e74c3c'; // Red
            statusLabel = 'Inactivo';
            statusClass = 'badge-out-of-stock';
          }

          var markerIcon = L.divIcon({
            className: 'custom-map-marker',
            html: '<svg width="28" height="36" viewBox="0 0 24 32" fill="none" xmlns="http://www.w3.org/2000/svg">' +
              '<path d="M12 0C5.373 0 0 5.373 0 12c0 9 12 20 12 20s12-11 12-20c0-6.627-5.373-12-12-12zm0 17c-2.761 0-5-2.239-5-5s2.239-5 5-5 5 2.239 5 5-2.239 5-5 5z" fill="' + color + '"/>' +
              '</svg>',
            iconSize: [28, 36],
            iconAnchor: [14, 36],
            popupAnchor: [0, -32]
          });

          // Create WhatsApp URL
          var waPhone = client.phone || '';
          var cleanWaPhone = waPhone.replace(/[^0-9]/g, '');
          if (cleanWaPhone && !cleanWaPhone.startsWith('1') && cleanWaPhone.length === 10) {
            cleanWaPhone = '1' + cleanWaPhone;
          }
          var waBtnHtml = cleanWaPhone ? '<a href="https://wa.me/' + cleanWaPhone + '" target="_blank" rel="noopener noreferrer" class="admin-btn admin-btn-sm" style="background:#25d366; color:white; border-color:#25d366; display:inline-flex; align-items:center; gap:4px; padding:4px 8px; margin-top:8px; font-size:0.75rem; text-decoration:none;"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.06 5.348 5.397.01 12.008.01c3.202.001 6.212 1.246 8.477 3.514 2.266 2.268 3.507 5.28 3.505 8.484-.004 6.657-5.34 11.997-11.953 11.997-2.005-.001-3.973-.501-5.734-1.453L0 24zm6.59-4.846c1.6.95 3.188 1.449 4.625 1.451 5.436 0 9.851-4.388 9.854-9.782.002-2.613-1.013-5.07-2.861-6.92C16.371 2.05 13.915.825 12.009.825 6.613.825 2.225 5.216 2.221 10.61c0 1.54.437 3.047 1.266 4.386L2.52 19.3l4.127-1.08c1.6.953 3.19 1.45 4.62 1.451z"/></svg> WhatsApp</a>' : '';

          var editLocBtnHtml = '<button onclick="AdminPanel.editClientLocationFromMap(\'' + doc.id + '\')" class="admin-btn admin-btn-ghost admin-btn-sm" style="padding:4px 8px; font-size:0.75rem; margin-top:8px; margin-left:6px;">Editar Ubicación</button>';

          var notesText = client.locationNotes ? '<div style="margin-top:6px; font-size:0.78rem; background:#f3f7fc; padding:4px 8px; border-radius:6px; border:1px solid #e5eef8; color:#394c60;"><strong>Notas:</strong> ' + escapeHtml(client.locationNotes) + '</div>' : '';

          var popupContent = '<div style="font-family:\'Outfit\', sans-serif; min-width: 180px; line-height: 1.4;">' +
            '<strong style="font-size:0.95rem; color:#0a101d;">' + escapeHtml(client.displayName || 'Cliente') + '</strong><br>' +
            '<span style="font-size:0.75rem; color:#76889e;">Cód: ' + escapeHtml(client.clientCode || 'S/C') + '</span><br>' +
            '<div style="margin-top:6px; font-size:0.8rem; color:#394c60;">' +
            '<strong>Plan:</strong> ' + (client.internetPlan === '30mb' ? 'Plan Lite 30M' : client.internetPlan === '50mb' ? 'Plan Blaze 50M' : client.internetPlan === '100mb' ? 'Plan Extreme 100M' : client.internetPlan || '—') + '<br>' +
            '<strong>Estado:</strong> <span class="product-card-badge ' + statusClass + '" style="position:static; display:inline-block; padding:2px 6px; font-size:0.68rem; margin-top:2px;">' + statusLabel + '</span>' +
            '</div>' +
            notesText +
            '<div style="display:flex; flex-wrap:wrap; gap:4px; align-items:center; margin-top:8px;">' +
            waBtnHtml +
            editLocBtnHtml +
            '</div>' +
            '</div>';

          L.marker([client.latitude, client.longitude], { icon: markerIcon })
            .bindPopup(popupContent)
            .addTo(mapMarkersGroup);
        }
      });
    } catch (err) {
      console.error('Error initializing clients map:', err);
      showToast('Error al cargar mapa de clientes.', 'error');
    }
  }

  function onMapClick(e) {
    var userId = getVal('map-client-select');
    if (!userId) {
      showToast('Por favor, selecciona un cliente en el formulario antes de marcar su ubicación.', 'info');
      return;
    }
    
    var lat = e.latlng.lat;
    var lng = e.latlng.lng;
    
    setText('map-lat', lat.toFixed(6));
    setText('map-lng', lng.toFixed(6));
    setText('map-accuracy', 'Click Mapa');
    var saveBtn = document.getElementById('map-save-btn');
    if (saveBtn) saveBtn.disabled = false;
    
    if (tempMarker) {
      tempMarker.setLatLng(e.latlng);
    } else {
      tempMarker = L.marker(e.latlng, {
        draggable: true,
        icon: L.divIcon({
          className: 'custom-map-marker',
          html: '<svg width="28" height="36" viewBox="0 0 24 32" fill="none" xmlns="http://www.w3.org/2000/svg">' +
            '<path d="M12 0C5.373 0 0 5.373 0 12c0 9 12 20 12 20s12-11 12-20c0-6.627-5.373-12-12-12zm0 17c-2.761 0-5-2.239-5-5s2.239-5 5-5 5 2.239 5 5-2.239 5-5 5z" fill="#3498db"/>' +
            '</svg>',
          iconSize: [28, 36],
          iconAnchor: [14, 36]
        })
      }).addTo(techMap);
      
      tempMarker.on('dragend', function(event) {
        var marker = event.target;
        var pos = marker.getLatLng();
        setText('map-lat', pos.lat.toFixed(6));
        setText('map-lng', pos.lng.toFixed(6));
        setText('map-accuracy', 'Arrastre');
      });
    }
  }

  async function loadMapClientCoordinates(userId) {
    if (!userId) {
      setText('map-lat', '-');
      setText('map-lng', '-');
      setText('map-accuracy', '-');
      setVal('map-install-notes', '');
      var saveBtn = document.getElementById('map-save-btn');
      if (saveBtn) saveBtn.disabled = true;
      if (tempMarker && techMap) {
        techMap.removeLayer(tempMarker);
        tempMarker = null;
      }
      return;
    }
    
    try {
      var doc = await db.collection('users').doc(userId).get();
      if (!doc.exists) return;
      var client = doc.data();
      
      setVal('map-install-notes', client.locationNotes || '');
      
      if (client.latitude && client.longitude) {
        var lat = parseFloat(client.latitude);
        var lng = parseFloat(client.longitude);
        
        setText('map-lat', lat.toFixed(6));
        setText('map-lng', lng.toFixed(6));
        setText('map-accuracy', client.locationAccuracy || 'Guardada');
        var saveBtn = document.getElementById('map-save-btn');
        if (saveBtn) saveBtn.disabled = false;
        
        var latlng = [lat, lng];
        if (techMap) {
          techMap.setView(latlng, 16);
          
          if (tempMarker) {
            tempMarker.setLatLng(latlng);
          } else {
            tempMarker = L.marker(latlng, {
              draggable: true,
              icon: L.divIcon({
                className: 'custom-map-marker',
                html: '<svg width="28" height="36" viewBox="0 0 24 32" fill="none" xmlns="http://www.w3.org/2000/svg">' +
                  '<path d="M12 0C5.373 0 0 5.373 0 12c0 9 12 20 12 20s12-11 12-20c0-6.627-5.373-12-12-12zm0 17c-2.761 0-5-2.239-5-5s2.239-5 5-5 5 2.239 5 5-2.239 5-5 5z" fill="#3498db"/>' +
                  '</svg>',
                iconSize: [28, 36],
                iconAnchor: [14, 36]
              })
            }).addTo(techMap);
            
            tempMarker.on('dragend', function(event) {
              var marker = event.target;
              var pos = marker.getLatLng();
              setText('map-lat', pos.lat.toFixed(6));
              setText('map-lng', pos.lng.toFixed(6));
              setText('map-accuracy', 'Arrastre');
            });
          }
        }
      } else {
        setText('map-lat', '-');
        setText('map-lng', '-');
        setText('map-accuracy', '-');
        var saveBtn = document.getElementById('map-save-btn');
        if (saveBtn) saveBtn.disabled = true;
        if (tempMarker && techMap) {
          techMap.removeLayer(tempMarker);
          tempMarker = null;
        }
      }
    } catch (err) {
      console.error('Error al cargar coordenadas del cliente:', err);
    }
  }

  function editClientLocationFromMap(userId) {
    var select = document.getElementById('map-client-select');
    if (select) {
      select.value = userId;
      loadMapClientCoordinates(userId);
    }
  }

  function locateTechnician() {
    var selectedClientId = getVal('map-client-select');
    if (!selectedClientId) {
      showToast('Por favor, selecciona un cliente primero.', 'error');
      return;
    }
    
    if (!navigator.geolocation) {
      showToast('La geolocalización no está soportada por tu navegador.', 'error');
      return;
    }
    
    showToast('Capturando señal de GPS...', 'info');
    
    navigator.geolocation.getCurrentPosition(
      function (position) {
        var lat = position.coords.latitude;
        var lng = position.coords.longitude;
        var accuracy = position.coords.accuracy;
        
        var formattedLat = lat.toFixed(6);
        var formattedLng = lng.toFixed(6);
        
        setText('map-lat', formattedLat);
        setText('map-lng', formattedLng);
        setText('map-accuracy', Math.round(accuracy));
        
        var saveBtn = document.getElementById('map-save-btn');
        if (saveBtn) saveBtn.disabled = false;
        
        var latlng = [lat, lng];
        
        if (techMap) {
          techMap.setView(latlng, 16);
          
          if (techLocationMarker) {
            techMap.removeLayer(techLocationMarker);
          }
          
          techLocationMarker = L.circle(latlng, {
            radius: accuracy,
            color: '#3498db',
            fillColor: '#3498db',
            fillOpacity: 0.15
          }).addTo(techMap);
          
          var blueDotIcon = L.divIcon({
            className: 'gps-blue-dot',
            html: '<div style="width:14px; height:14px; background:#3498db; border:2px solid white; border-radius:50%; box-shadow:0 0 6px rgba(0,0,0,0.3); animation: pulse 1.5s infinite;"></div>',
            iconSize: [14, 14],
            iconAnchor: [7, 7]
          });
          
          L.marker(latlng, { icon: blueDotIcon }).addTo(techMap);
          
          if (tempMarker) {
            tempMarker.setLatLng(latlng);
          } else {
            tempMarker = L.marker(latlng, {
              draggable: true,
              icon: L.divIcon({
                className: 'custom-map-marker',
                html: '<svg width="28" height="36" viewBox="0 0 24 32" fill="none" xmlns="http://www.w3.org/2000/svg">' +
                  '<path d="M12 0C5.373 0 0 5.373 0 12c0 9 12 20 12 20s12-11 12-20c0-6.627-5.373-12-12-12zm0 17c-2.761 0-5-2.239-5-5s2.239-5 5-5 5 2.239 5 5-2.239 5-5 5z" fill="#3498db"/>' +
                  '</svg>',
                iconSize: [28, 36],
                iconAnchor: [14, 36]
              })
            }).addTo(techMap);
            
            tempMarker.on('dragend', function(event) {
              var marker = event.target;
              var pos = marker.getLatLng();
              setText('map-lat', pos.lat.toFixed(6));
              setText('map-lng', pos.lng.toFixed(6));
              setText('map-accuracy', 'Arrastre');
            });
          }
        }
        
        showToast('Ubicación capturada con éxito (precisión: ' + Math.round(accuracy) + 'm)', 'success');
      },
      function (error) {
        var msg = 'Error de GPS: ';
        switch (error.code) {
          case error.PERMISSION_DENIED:
            msg += 'Permiso de ubicación denegado.';
            break;
          case error.POSITION_UNAVAILABLE:
            msg += 'Información de ubicación no disponible.';
            break;
          case error.TIMEOUT:
            msg += 'Tiempo de espera agotado.';
            break;
          default:
            msg += error.message;
        }
        showToast(msg, 'error');
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      }
    );
  }

  async function saveClientLocation() {
    var userId = getVal('map-client-select');
    var latText = document.getElementById('map-lat')?.textContent || '-';
    var lngText = document.getElementById('map-lng')?.textContent || '-';
    var accuracyText = document.getElementById('map-accuracy')?.textContent || '-';
    var notes = getVal('map-install-notes').trim();
    
    if (!userId || latText === '-' || lngText === '-') {
      showToast('Por favor, selecciona un cliente y captura o marca una ubicación en el mapa.', 'error');
      return;
    }
    
    var lat = parseFloat(latText);
    var lng = parseFloat(lngText);
    
    try {
      await db.collection('users').doc(userId).update({
        latitude: lat,
        longitude: lng,
        locationAccuracy: accuracyText,
        locationNotes: notes,
        locatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      
      await db.collection('audit_logs').add({
        action: 'Georreferenciación de Cliente',
        details: 'Actualizada ubicación del cliente ID ' + userId + ' (Lat: ' + lat + ', Lng: ' + lng + ')',
        userId: currentUserData.uid || '',
        userEmail: currentUserData.email || 'Admin',
        timestamp: firebase.firestore.FieldValue.serverTimestamp()
      });
      
      showToast('Ubicación del cliente guardada con éxito', 'success');
      initClientsMap();
    } catch (err) {
      showToast('Error al guardar ubicación: ' + err.message, 'error');
    }
  }

  async function clearClientLocation() {
    var userId = getVal('map-client-select');
    if (!userId) {
      showToast('Por favor, selecciona un cliente primero.', 'error');
      return;
    }
    
    if (!(await showConfirmModal('Limpiar ubicación', '¿Estás seguro de que deseas eliminar la ubicación guardada de este cliente?'))) {
      return;
    }
    
    try {
      await db.collection('users').doc(userId).update({
        latitude: firebase.firestore.FieldValue.delete(),
        longitude: firebase.firestore.FieldValue.delete(),
        locationAccuracy: firebase.firestore.FieldValue.delete(),
        locationNotes: firebase.firestore.FieldValue.delete(),
        locatedAt: firebase.firestore.FieldValue.delete()
      });
      
      await db.collection('audit_logs').add({
        action: 'Eliminar Georreferenciación',
        details: 'Eliminada ubicación del cliente ID ' + userId,
        userId: currentUserData.uid || '',
        userEmail: currentUserData.email || 'Admin',
        timestamp: firebase.firestore.FieldValue.serverTimestamp()
      });
      
      showToast('Ubicación eliminada con éxito', 'success');
      loadMapClientCoordinates(userId);
      initClientsMap();
    } catch (err) {
      showToast('Error al eliminar ubicación: ' + err.message, 'error');
    }
  }

  // ═══════════════════════════════════
  // COMPETITORS MARKETING ANALYSIS
  // ═══════════════════════════════════
  var competitorsList = [];
  var chartCompetitorsRadar = null;
  var chartCompetitorsBars = null;

  async function loadCompetitors() {
    try {
      await seedDefaultCompetitors();
      var snapshot = await db.collection('competitors').get();
      competitorsList = [];
      snapshot.forEach(function (doc) {
        var data = doc.data();
        data.id = doc.id;
        competitorsList.push(data);
      });

      // Sort by rank/threat (rank 1 is top threat, ascending)
      competitorsList.sort(function (a, b) {
        return (parseInt(a.rank) || 99) - (parseInt(b.rank) || 99);
      });

      renderCompetitorsUI();
      renderCompetitorCharts();
    } catch (err) {
      console.error("Error al cargar competidores: ", err);
      showToast("Error al cargar análisis de competencia: " + err.message, "error");
    }
  }

  function renderCompetitorsUI() {
    var totalCard = document.getElementById('comp-stat-total');
    var maxThreatCard = document.getElementById('comp-stat-max-threat');
    var shareCard = document.getElementById('comp-stat-market-share');
    var container = document.getElementById('competitors-list-container');

    if (!container) return;

    if (totalCard) totalCard.textContent = competitorsList.length;

    var maxThreatName = "Ninguno";
    var maxThreatVal = -1;
    var totalCompetitorShare = 0;

    competitorsList.forEach(function (c) {
      var threatScore = c.relevance === "Crítica" ? 100 : c.relevance === "Alta" ? 80 : c.relevance === "Media" ? 50 : 25;
      if (threatScore > maxThreatVal) {
        maxThreatVal = threatScore;
        maxThreatName = c.name;
      }
      totalCompetitorShare += parseFloat(c.marketShare) || 0;
    });

    if (maxThreatCard) maxThreatCard.textContent = maxThreatName;
    if (shareCard) shareCard.textContent = totalCompetitorShare + "%";

    if (competitorsList.length === 0) {
      container.innerHTML = '<div class="admin-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg><h4>No hay competidores registrados</h4><p>Usa el botón "Agregar Competidor" para iniciar el análisis.</p></div>';
      return;
    }

    var html = '';
    competitorsList.forEach(function (c) {
      var badgeClass = '';
      if (c.relevance === "Crítica") badgeClass = "role-superadmin";
      else if (c.relevance === "Alta") badgeClass = "role-admin";
      else if (c.relevance === "Media") badgeClass = "role-editor";
      else badgeClass = "role-user";

      var strengthsList = (c.strengths || '').split('\n').filter(Boolean).map(function(s){ return '<li>' + s + '</li>'; }).join('');
      var weaknessesList = (c.weaknesses || '').split('\n').filter(Boolean).map(function(w){ return '<li>' + w + '</li>'; }).join('');

      var escapedLogo = escapeAttr(c.logo || '');
      var escapedName = escapeHtml(c.name || '');
      var logoHtml = c.logo 
        ? '<img src="' + escapedLogo + '" alt="' + escapeAttr(c.name) + '" style="max-height: 40px; max-width: 120px; object-fit: contain;">'
        : '<div style="width:40px; height:40px; border-radius:8px; background:#f3f7fc; border:1px solid #e5eef8; display:flex; align-items:center; justify-content:center; font-family:\'Space Grotesk\',sans-serif; font-size:1.1rem; font-weight:700; color:#0A70A2;">' + escapedName.charAt(0).toUpperCase() + '</div>';

      html += '<div class="admin-table-card" style="padding: 24px; margin-bottom: 20px; border-left: 5px solid ' + 
              (c.relevance === "Crítica" ? "#e74c3c" : c.relevance === "Alta" ? "#e67e22" : c.relevance === "Media" ? "#f1c40f" : "#2ecc71") + ';">';
      
      // Card Header
      html += '<div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:16px; margin-bottom: 20px;">' +
                '<div style="display:flex; align-items:center; gap:16px;">' +
                  logoHtml +
                  '<div>' +
                    '<h3 style="font-family:\'Space Grotesk\',sans-serif; font-size:1.15rem; font-weight:700; margin:0; color:#0a101d;">' + escapedName + '</h3>' +
                    '<div style="display:flex; gap:8px; align-items:center; margin-top:4px;">' +
                      '<span class="admin-role-badge ' + badgeClass + '" style="font-size:0.65rem; padding: 2px 8px;">Amenaza: ' + escapeHtml(c.relevance) + '</span>' +
                      '<span style="font-size:0.75rem; color:#76889e; font-weight:600;">Rango: #' + escapeHtml(c.rank) + '</span>' +
                    '</div>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex; gap:8px;">' +
                  '<button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.editCompetitor(\'' + escapeJs(c.id) + '\')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg> Editar</button>' +
                  '<button class="admin-btn admin-btn-danger admin-btn-sm" onclick="AdminPanel.deleteCompetitor(\'' + escapeJs(c.id) + '\')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg> Eliminar</button>' +
                '</div>' +
              '</div>';

      // Competitor Metrics
      html += '<div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap:16px; margin-bottom: 20px; background:#f9fbff; padding:16px; border-radius:12px; border:1px solid #e5eef8;">' +
                '<div>' +
                  '<span style="font-size:0.72rem; color:#76889e; font-weight:700; text-transform:uppercase;">Cuota de Mercado</span>' +
                  '<div style="display:flex; align-items:center; gap:8px; margin-top:4px;">' +
                    '<div style="flex:1; background:#e5eef8; height:8px; border-radius:4px; overflow:hidden;"><div style="background:#0a7ab0; width:' + c.marketShare + '%; height:100%;"></div></div>' +
                    '<strong style="font-size:0.85rem; color:#0a101d;">' + c.marketShare + '%</strong>' +
                  '</div>' +
                '</div>' +
                '<div>' +
                  '<span style="font-size:0.72rem; color:#76889e; font-weight:700; text-transform:uppercase;">Índice Precios</span>' +
                  '<div style="display:flex; align-items:center; gap:8px; margin-top:4px;">' +
                    '<div style="flex:1; background:#e5eef8; height:8px; border-radius:4px; overflow:hidden;"><div style="background:#e17055; width:' + c.priceIndex + '%; height:100%;"></div></div>' +
                    '<strong style="font-size:0.85rem; color:#0a101d;">' + c.priceIndex + '/100</strong>' +
                  '</div>' +
                '</div>' +
                '<div>' +
                  '<span style="font-size:0.72rem; color:#76889e; font-weight:700; text-transform:uppercase;">Nivel Tecnológico</span>' +
                  '<div style="display:flex; align-items:center; gap:8px; margin-top:4px;">' +
                    '<div style="flex:1; background:#e5eef8; height:8px; border-radius:4px; overflow:hidden;"><div style="background:#6c5ce7; width:' + c.techIndex + '%; height:100%;"></div></div>' +
                    '<strong style="font-size:0.85rem; color:#0a101d;">' + c.techIndex + '/100</strong>' +
                  '</div>' +
                '</div>' +
                '<div>' +
                  '<span style="font-size:0.72rem; color:#76889e; font-weight:700; text-transform:uppercase;">Calidad de Servicio</span>' +
                  '<div style="display:flex; align-items:center; gap:8px; margin-top:4px;">' +
                    '<div style="flex:1; background:#e5eef8; height:8px; border-radius:4px; overflow:hidden;"><div style="background:#00c281; width:' + c.serviceIndex + '%; height:100%;"></div></div>' +
                    '<strong style="font-size:0.85rem; color:#0a101d;">' + c.serviceIndex + '/100</strong>' +
                  '</div>' +
                '</div>' +
              '</div>';

      // SWOT & Details
      html += '<div style="margin-bottom: 16px;">' +
                '<strong style="display:block; font-size:0.8rem; color:#394c60; text-transform:uppercase; font-weight:700; margin-bottom:4px;">¿Qué los diferencia?</strong>' +
                '<p style="margin:0; font-size:0.88rem; color:#0a101d; line-height:1.5;">' + c.differentiator + '</p>' +
              '</div>';

      html += '<div style="display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:16px;" class="swot-grid-wrapper">' +
                '<div style="background:#f4fbf7; border: 1px solid rgba(0,194,129,0.15); padding:16px; border-radius:12px;">' +
                  '<strong style="display:flex; align-items:center; gap:6px; font-size:0.82rem; color:#0e8a5f; text-transform:uppercase; font-weight:700; margin-bottom:8px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg> Fortalezas (FODA)</strong>' +
                  '<ul style="margin:0; padding-left:20px; font-size:0.82rem; color:#2c3e50; line-height:1.5;">' + strengthsList + '</ul>' +
                '</div>' +
                '<div style="background:#fff5f5; border: 1px solid rgba(231,76,60,0.12); padding:16px; border-radius:12px;">' +
                  '<strong style="display:flex; align-items:center; gap:6px; font-size:0.82rem; color:#c0392b; text-transform:uppercase; font-weight:700; margin-bottom:8px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18.36 6.64a9 9 0 1 1-12.73 0M12 2v10"/></svg> Debilidades (FODA)</strong>' +
                  '<ul style="margin:0; padding-left:20px; font-size:0.82rem; color:#2c3e50; line-height:1.5;">' + weaknessesList + '</ul>' +
                '</div>' +
              '</div>';

      html += '<div style="background:#eaf2fb; border: 1px solid rgba(10,112,162,0.15); padding:16px; border-radius:12px;">' +
                '<strong style="display:flex; align-items:center; gap:6px; font-size:0.82rem; color:#0A70A2; text-transform:uppercase; font-weight:700; margin-bottom:6px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg> Brecha de Mejora para Futunet</strong>' +
                '<p style="margin:0; font-size:0.85rem; color:#394c60; line-height:1.5;">' + c.improvements + '</p>' +
              '</div>';

      html += '</div>'; // End Card
    });

    container.innerHTML = html;
  }

  function renderCompetitorCharts() {
    var ctxRadar = document.getElementById('chart-competitors-radar');
    var ctxBars = document.getElementById('chart-competitors-bars');

    if (!ctxRadar || !ctxBars) return;

    if (chartCompetitorsRadar) chartCompetitorsRadar.destroy();
    if (chartCompetitorsBars) chartCompetitorsBars.destroy();

    var datasets = [];

    // FUTUNET baseline
    datasets.push({
      label: "FUTUNET (Nuestra Posición)",
      data: [75, 85, 95, 90, 60],
      backgroundColor: 'rgba(10, 122, 176, 0.15)',
      borderColor: '#0a7ab0',
      borderWidth: 3,
      pointBackgroundColor: '#0a7ab0',
      pointBorderColor: '#fff',
      pointHoverBackgroundColor: '#fff',
      pointHoverBorderColor: '#0a7ab0'
    });

    var colors = [
      'rgba(231, 76, 60, 1)',   // Claro - Red
      'rgba(230, 126, 34, 1)',  // Selektronic - Orange
      'rgba(155, 89, 182, 1)',  // Cecom - Purple
      'rgba(241, 196, 15, 1)'   // Ochoa - Yellow
    ];
    var bgColors = [
      'rgba(231, 76, 60, 0.05)',
      'rgba(230, 126, 34, 0.05)',
      'rgba(155, 89, 182, 0.05)',
      'rgba(241, 196, 15, 0.05)'
    ];

    competitorsList.slice(0, 4).forEach(function (c, idx) {
      var economicIndex = 100 - (c.priceIndex || 50);
      datasets.push({
        label: c.name,
        data: [
          economicIndex,
          c.techIndex || 50,
          c.serviceIndex || 50,
          c.relevance === "Crítica" ? 85 : c.relevance === "Alta" ? 70 : c.relevance === "Media" ? 50 : 35,
          c.marketShare || 20
        ],
        backgroundColor: bgColors[idx % bgColors.length],
        borderColor: colors[idx % colors.length],
        borderWidth: 2,
        pointBackgroundColor: colors[idx % colors.length],
        pointBorderColor: '#fff'
      });
    });

    chartCompetitorsRadar = new Chart(ctxRadar, {
      type: 'radar',
      data: {
        labels: ['Precio Competitivo', 'Tecnología', 'Servicio al Cliente', 'Soporte Técnico', 'Cuota de Mercado'],
        datasets: datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { family: 'Outfit', size: 10 } } }
        },
        scales: {
          r: {
            angleLines: { color: 'rgba(118, 136, 158, 0.15)' },
            grid: { color: 'rgba(118, 136, 158, 0.15)' },
            pointLabels: { font: { family: 'Outfit', size: 10, weight: 600 }, color: '#394c60' },
            ticks: { display: false },
            suggestedMin: 0,
            suggestedMax: 100
          }
        }
      }
    });

    // Bar chart: Market Share vs Threat
    var labels = [];
    var marketShares = [];
    var threatScores = [];

    competitorsList.forEach(function (c) {
      labels.push(c.name);
      marketShares.push(c.marketShare || 0);
      var threatScore = c.relevance === "Crítica" ? 100 : c.relevance === "Alta" ? 80 : c.relevance === "Media" ? 50 : 25;
      threatScores.push(threatScore);
    });

    chartCompetitorsBars = new Chart(ctxBars, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          {
            label: 'Cuota de Mercado (%)',
            data: marketShares,
            backgroundColor: '#0a7ab0',
            borderRadius: 8
          },
          {
            label: 'Nivel de Amenaza (Índice)',
            data: threatScores,
            backgroundColor: '#e17055',
            borderRadius: 8
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { family: 'Outfit', size: 10 } } }
        },
        scales: {
          y: {
            beginAtZero: true,
            max: 100,
            grid: { color: 'rgba(118, 136, 158, 0.08)' },
            ticks: { font: { family: 'Outfit', size: 10 } }
          },
          x: {
            grid: { display: false },
            ticks: { font: { family: 'Outfit', size: 10, weight: 600 } }
          }
        }
      }
    });
  }

  function openNewCompetitor() {
    var form = document.getElementById('competitor-form');
    if (!form) return;
    form.reset();
    setVal('competitor-id', '');
    setText('competitor-modal-title', 'Agregar Competidor');
    openModal('competitor-modal');
  }

  async function editCompetitor(id) {
    try {
      var doc = await db.collection('competitors').doc(id).get();
      if (!doc.exists) {
        showToast('El competidor no existe.', 'error');
        return;
      }
      var c = doc.data();

      setVal('competitor-id', id);
      setVal('competitor-name', c.name || '');
      setVal('competitor-rank', c.rank || '1');
      setVal('competitor-relevance', c.relevance || 'Media');
      setVal('competitor-market-share', c.marketShare || 0);
      setVal('competitor-price-idx', c.priceIndex || 50);
      setVal('competitor-tech-idx', c.techIndex || 50);
      setVal('competitor-service-idx', c.serviceIndex || 50);
      setVal('competitor-differentiator', c.differentiator || '');
      setVal('competitor-strengths', c.strengths || '');
      setVal('competitor-weaknesses', c.weaknesses || '');
      setVal('competitor-improvements', c.improvements || '');
      setVal('competitor-logo', c.logo || '');

      setText('competitor-modal-title', 'Editar Competidor');
      openModal('competitor-modal');
    } catch (err) {
      showToast('Error al cargar competidor: ' + err.message, 'error');
    }
  }

  async function saveCompetitor() {
    var id = getVal('competitor-id');
    var name = getVal('competitor-name');
    var rank = parseInt(getVal('competitor-rank')) || 1;
    var relevance = getVal('competitor-relevance');
    var marketShare = parseInt(getVal('competitor-market-share')) || 0;
    var priceIndex = parseInt(getVal('competitor-price-idx')) || 50;
    var techIndex = parseInt(getVal('competitor-tech-idx')) || 50;
    var serviceIndex = parseInt(getVal('competitor-service-idx')) || 50;
    var differentiator = getVal('competitor-differentiator');
    var strengths = getVal('competitor-strengths');
    var weaknesses = getVal('competitor-weaknesses');
    var improvements = getVal('competitor-improvements');
    var logo = getVal('competitor-logo');

    var data = {
      name: name,
      rank: rank,
      relevance: relevance,
      marketShare: marketShare,
      priceIndex: priceIndex,
      techIndex: techIndex,
      serviceIndex: serviceIndex,
      differentiator: differentiator,
      strengths: strengths,
      weaknesses: weaknesses,
      improvements: improvements,
      logo: logo,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    try {
      if (id) {
        await db.collection('competitors').doc(id).update(data);
        showToast('Competidor actualizado con éxito', 'success');

        await db.collection('audit_logs').add({
          action: 'Editar Competidor',
          details: 'Se actualizó el análisis de: ' + name,
          userId: currentUserData.uid || '',
          userEmail: currentUserData.email || 'Admin',
          timestamp: firebase.firestore.FieldValue.serverTimestamp()
        });
      } else {
        await db.collection('competitors').add(data);
        showToast('Competidor agregado con éxito', 'success');

        await db.collection('audit_logs').add({
          action: 'Crear Competidor',
          details: 'Se creó un nuevo competidor: ' + name,
          userId: currentUserData.uid || '',
          userEmail: currentUserData.email || 'Admin',
          timestamp: firebase.firestore.FieldValue.serverTimestamp()
        });
      }

      closeModal('competitor-modal');
      loadCompetitors();
    } catch (err) {
      showToast('Error al guardar competidor: ' + err.message, 'error');
    }
  }

  async function deleteCompetitor(id) {
    if (!(await showConfirmModal('Eliminar Competidor', '¿Estás seguro de que deseas eliminar este competidor? Esta acción no se puede deshacer.'))) {
      return;
    }

    try {
      var doc = await db.collection('competitors').doc(id).get();
      var name = doc.exists ? doc.data().name : 'Desconocido';

      await db.collection('competitors').doc(id).delete();
      showToast('Competidor eliminado con éxito', 'success');

      await db.collection('audit_logs').add({
        action: 'Eliminar Competidor',
        details: 'Se eliminó el competidor: ' + name,
        userId: currentUserData.uid || '',
        userEmail: currentUserData.email || 'Admin',
        timestamp: firebase.firestore.FieldValue.serverTimestamp()
      });

      loadCompetitors();
    } catch (err) {
      showToast('Error al eliminar competidor: ' + err.message, 'error');
    }
  }

  async function seedDefaultCompetitors() {
    try {
      var snapshot = await db.collection('competitors').get();
      if (snapshot.empty) {
        var defaultComps = [
          {
            name: "Claro Dominicana",
            rank: 1,
            relevance: "Crítica",
            marketShare: 45,
            priceIndex: 85,
            techIndex: 95,
            serviceIndex: 70,
            differentiator: "Líder corporativo de telecomunicaciones e internet de fibra óptica con red de distribución masiva y solvencia de marca establecida.",
            strengths: "Red de fibra de amplio alcance\nCapacidad de financiamiento y contratos premium\nSoporte corporativo técnico masivo",
            weaknesses: "Atención al cliente retail altamente burocrática\nTiempos de instalación tardíos\nPrecios de suscripción e infraestructura elevados",
            improvements: "Futunet puede superar a Claro ofreciendo agilidad técnica extrema (soporte/instalación en menos de 24h), tarifas sin contratos de permanencia leoninos, y asesoría de TI local cercana.",
            logo: ""
          },
          {
            name: "Selektronic",
            rank: 2,
            relevance: "Alta",
            marketShare: 25,
            priceIndex: 30,
            techIndex: 65,
            serviceIndex: 60,
            differentiator: "Mayorista comercializador de hardware informático y tecnología reacondicionada importada de bajo coste.",
            strengths: "Precios agresivos en hardware de oficina\nRotación rápida de inventario de ordenadores usados\nAcceso fácil para revendedores",
            weaknesses: "Equipos sin garantías extensas (30-90 días máximo)\nNulo servicio de integración, tendido de cableado estructurado u obra civil\nServicio al cliente post-venta muy básico",
            improvements: "Futunet destaca por vender equipos corporativos nuevos con garantía de fábrica directa (12 a 36 meses) y ofrecer la consultoría e instalación de redes empresariales integrales.",
            logo: ""
          },
          {
            name: "Cecom Seguridad",
            rank: 3,
            relevance: "Alta",
            marketShare: 20,
            priceIndex: 80,
            techIndex: 90,
            serviceIndex: 75,
            differentiator: "Integrador corporativo especializado en sistemas de seguridad electrónica avanzados, cercos eléctricos, videovigilancia IP y control de acceso industrial en la región norte.",
            strengths: "Ingeniería de proyectos robusta y normativas internacionales\nCatálogo de marcas premium especializadas\nCapacidad de ejecución industrial",
            weaknesses: "Precios sumamente costosos para pymes y particulares\nTiempos de respuesta lentos para servicios de mantenimiento menores\nPoca flexibilidad contractual",
            improvements: "Futunet puede competir con Cecom ofreciendo soluciones avanzadas para medianas empresas con márgenes más justos (precios un 20% más económicos) y un soporte directo de ingeniería más ágil.",
            logo: ""
          },
          {
            name: "Ferretería Ochoa",
            rank: 4,
            relevance: "Media",
            marketShare: 10,
            priceIndex: 65,
            techIndex: 55,
            serviceIndex: 65,
            differentiator: "Distribuidor ferretero masivo que vende cerraduras inteligentes básicas y de consumo (DIY) para instalar uno mismo.",
            strengths: "Presencia de marca icónica y alta afluencia de compradores\nFacilidad de autoservicio y stock inmediato en salas de exhibición\nPromociones de retail constantes",
            weaknesses: "Falta de consultoría personalizada para integración de sistemas complejos\nNo ofrecen servicios de cableado, configuración IP centralizada ni mantenimiento de redes\nEquipos limitados a líneas domésticas (no empresariales)",
            improvements: "Futunet proporciona el servicio integral: desde el diseño y cableado hasta la configuración centralizada y soporte in-situ continuo, algo que una tienda retail ferretera jamás realiza.",
            logo: ""
          }
        ];

        for (var i = 0; i < defaultComps.length; i++) {
          await db.collection('competitors').add({
            ...defaultComps[i],
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          });
        }
      }
    } catch (err) {
      console.error("Error al sembrar competidores por defecto: ", err);
    }
  }

  function exportCompetitorsToExcel() {
    if (competitorsList.length === 0) {
      showToast('No hay competidores cargados para exportar.', 'error');
      return;
    }

    try {
      var rows = [];
      competitorsList.forEach(function (c) {
        rows.push({
          "Rango de Amenaza": c.rank,
          "Competidor": c.name,
          "Nivel de Amenaza": c.relevance,
          "Cuota de Mercado (%)": c.marketShare + "%",
          "Índice Precios (0-100)": c.priceIndex,
          "Índice Tecnología (0-100)": c.techIndex,
          "Índice Servicio (0-100)": c.serviceIndex,
          "Diferenciadores Clave": c.differentiator,
          "Fortalezas (FODA)": c.strengths,
          "Debilidades (FODA)": c.weaknesses,
          "Oportunidades de Mejora Futunet": c.improvements
        });
      });

      var worksheet = XLSX.utils.json_to_sheet(rows);
      var workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Análisis de Competencia");
      XLSX.writeFile(workbook, "Futunet_Analisis_Competencia_" + new Date().toISOString().slice(0, 10) + ".xlsx");
      showToast('Archivo Excel exportado con éxito', 'success');
    } catch (err) {
      showToast('Error al exportar Excel: ' + err.message, 'error');
    }
  }

  function exportCompetitorsToWord() {
    if (competitorsList.length === 0) {
      showToast('No hay competidores cargados para exportar.', 'error');
      return;
    }

    try {
      var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">';
      html += '<head><meta charset="utf-8"><title>Análisis de Competencia - Futunet</title>';
      html += '<style>';
      html += 'body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; margin: 20px; }';
      html += 'h1 { color: #0b7eb5; border-bottom: 2px solid #0b7eb5; padding-bottom: 8px; font-size: 24px; }';
      html += 'h2 { color: #2c3e50; font-size: 18px; margin-top: 24px; }';
      html += 'table { width: 100%; border-collapse: collapse; margin-top: 12px; margin-bottom: 20px; }';
      html += 'th { background-color: #f2f2f2; border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 12px; color: #555; }';
      html += 'td { border: 1px solid #ddd; padding: 8px; font-size: 12px; vertical-align: top; }';
      html += 'ul { margin: 0; padding-left: 20px; }';
      html += '.badge { display: inline-block; padding: 3px 8px; border-radius: 4px; font-size: 11px; font-weight: bold; color: #fff; }';
      html += '.badge-critical { background-color: #e74c3c; }';
      html += '.badge-high { background-color: #e67e22; }';
      html += '.badge-medium { background-color: #f1c40f; color: #333; }';
      html += '.badge-low { background-color: #2ecc71; }';
      html += '</style></head><body>';

      html += '<h1>REPORTE DE ANÁLISIS DE MERCADOTECNIA Y COMPETENCIA</h1>';
      html += '<p><strong>Fecha del reporte:</strong> ' + new Date().toLocaleDateString('es-DO') + '</p>';
      html += '<p>Este informe detalla las características competitivas del mercado tecnológico, internet y seguridad en República Dominicana. Contiene las dimensiones de posicionamiento de cada competidor clave y las estrategias recomendadas para Futunet.</p>';

      html += '<h2>1. Resumen Tabular de Competencia</h2>';
      html += '<table>';
      html += '<thead><tr><th>Amenaza</th><th>Competidor</th><th>Criticidad</th><th>Mercado %</th><th>Precio Index</th><th>Tech Index</th><th>Servicio Index</th></tr></thead>';
      html += '<tbody>';
      
      competitorsList.forEach(function (c) {
        html += '<tr>' +
                  '<td>#' + escapeHtml(String(c.rank || '')) + '</td>' +
                  '<td><strong>' + escapeHtml(c.name || '') + '</strong></td>' +
                  '<td>' + escapeHtml(c.relevance || '') + '</td>' +
                  '<td>' + escapeHtml(String(c.marketShare || '0')) + '%</td>' +
                  '<td>' + escapeHtml(String(c.priceIndex || '0')) + '/100</td>' +
                  '<td>' + escapeHtml(String(c.techIndex || '0')) + '/100</td>' +
                  '<td>' + escapeHtml(String(c.serviceIndex || '0')) + '/100</td>' +
                '</tr>';
      });
      html += '</tbody></table>';

      html += '<h2>2. Análisis Detallado por Competidor (SWOT y Differentiators)</h2>';

      competitorsList.forEach(function (c) {
        var badgeColor = 'badge-medium';
        if (c.relevance === "Crítica") badgeColor = 'badge-critical';
        else if (c.relevance === "Alta") badgeColor = 'badge-high';
        else if (c.relevance === "Baja") badgeColor = 'badge-low';

        html += '<div style="border-bottom: 1px solid #ccc; padding-bottom: 16px; margin-bottom: 16px;">';
        html += '<h3>' + escapeHtml(c.name || '') + ' (Rango #' + escapeHtml(String(c.rank || '')) + ' - <span class="badge ' + badgeColor + '">' + escapeHtml(c.relevance || '') + '</span>)</h3>';
        html += '<p><strong>Diferenciador Clave:</strong> ' + escapeHtml(c.differentiator || '') + '</p>';
        
        html += '<table>';
        html += '<tr>';
        html += '<td style="width:50%; background-color:#f4fbf7;">';
        html += '<strong>Fortalezas:</strong><ul>' + (c.strengths || '').split('\n').filter(Boolean).map(function(s){ return '<li>' + escapeHtml(s) + '</li>'; }).join('') + '</ul>';
        html += '</td>';
        html += '<td style="width:50%; background-color:#fff5f5;">';
        html += '<strong>Debilidades:</strong><ul>' + (c.weaknesses || '').split('\n').filter(Boolean).map(function(w){ return '<li>' + escapeHtml(w) + '</li>'; }).join('') + '</ul>';
        html += '</td>';
        html += '</tr>';
        html += '</table>';

        html += '<p style="background-color:#eaf2fb; padding: 10px; border-left: 4px solid #0b7eb5; border-radius: 4px;">';
        html += '<strong>Estrategia de Mejora Futunet:</strong> ' + escapeHtml(c.improvements || '');
        html += '</p>';
        html += '</div>';
      });

      html += '</body></html>';

      var blob = new Blob(['\ufeff' + html], { type: 'application/msword' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = "Futunet_Analisis_Competencia_" + new Date().toISOString().slice(0, 10) + ".doc";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
      showToast('Archivo Word exportado con éxito', 'success');
    } catch (err) {
      showToast('Error al exportar Word: ' + err.message, 'error');
    }
  }

  function exportCompetitorsToPDF() {
    if (typeof html2pdf !== 'function') {
      showToast('El módulo generador de PDF no se encuentra disponible. Por favor recarga la página.', 'error');
      return;
    }
    var element = document.getElementById('competitors-report-area');
    if (!element) {
      showToast('No se encontró el área de impresión del reporte.', 'error');
      return;
    }

    var printTitle = document.createElement('div');
    printTitle.id = "temp-pdf-header";
    printTitle.style.cssText = "margin-bottom: 24px; padding-bottom: 16px; border-bottom: 2px solid #0a7ab0; display: flex; justify-content: space-between; align-items: center;";
    printTitle.innerHTML = '<div><img src="img/logo-navbar.webp" style="height: 36px; filter: brightness(0) invert(0.1);"><h1 style="font-family:\'Space Grotesk\', sans-serif; font-size: 1.5rem; color: #0a101d; margin: 4px 0 0 0;">Reporte Ejecutivo: Posicionamiento y Competencia</h1></div><div style="text-align: right;"><span style="font-size:0.75rem; color:#76889e; font-weight:700; font-family:\'Outfit\';">FUTUNET SRL</span><br><span style="font-size:0.75rem; color:#76889e; font-family:\'Outfit\';">Fecha: ' + new Date().toLocaleDateString('es-DO') + '</span></div>';
    element.insertBefore(printTitle, element.firstChild);

    var opt = {
      margin:       10,
      filename:     'Futunet_Analisis_Competitivo_' + new Date().toISOString().slice(0, 10) + '.pdf',
      image:        { type: 'jpeg', quality: 0.98 },
      html2canvas:  { scale: 2, useCORS: true },
      jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' },
      pagebreak:    { mode: ['avoid-all', 'css', 'legacy'] }
    };

    showToast('Generando PDF corporativo...', 'info');

    html2pdf().from(element).set(opt).save().then(function() {
      var tempHeader = document.getElementById('temp-pdf-header');
      if (tempHeader) tempHeader.remove();
      showToast('Reporte PDF descargado con éxito', 'success');
    }).catch(function(err) {
      var tempHeader = document.getElementById('temp-pdf-header');
      if (tempHeader) tempHeader.remove();
      showToast('Error al exportar PDF: ' + err.message, 'error');
    });
  }

  // ======= COPYWRITING ASSISTANT & MARKETING PLANNERS =======
  var copywritingData = {
    enero: {
      whatsapp: "¡Hola! Comienza el año renovando tu oficina. Pregunta por nuestros escritorios ergonómicos, cableado estructurado e internet de fibra óptica simétrica corporativa.",
      social: "¿Listo para llevar tu empresa al siguiente nivel en este 2026?  En Futunet diseñamos y equipamos tu oficina ideal: desde mobiliario ergonómico hasta redes de alta velocidad y cableado de datos. ¡Cotiza hoy mismo y empieza el año con el pie derecho! #FutunetSantiago #OficinaNueva #B2B",
      email: "Asunto: Diseña tu oficina para el éxito este 2026 con Futunet\n\nEstimado cliente,\n\nQueremos apoyarte en tus metas del nuevo año. Te ofrecemos soluciones completas para renovar tu espacio de trabajo:\n- Mobiliario corporativo\n- Cableado estructurado y redes WiFi 6\n- Laptops empresariales Dell y HP con garantía local.\n\nContáctanos para un levantamiento gratuito."
    },
    febrero: {
      whatsapp: "¡Hola! En el mes del amor, mantente conectado con quienes más quieres. Instala hoy Internet de Fibra Óptica Futunet y recibe el doble de velocidad por 3 meses.",
      social: "¡El amor se comparte mejor a alta velocidad! ❤️ Conecta tu hogar con la estabilidad del Internet de Fibra Óptica simétrica de Futunet en Santiago. Planes residenciales rápidos para streaming, teletrabajo y clases online. ¡Solicita tu instalación hoy! #InternetSantiago #FibraOptica #Futunet",
      email: "Asunto: Disfruta de la mejor conexión en el mes del amor con Futunet\n\nEstimado(a),\n\nQue la distancia no sea un límite. Descubre nuestros planes residenciales de Fibra Óptica Simétrica. Sin caídas, sin interrupciones. Conecta tu Smart Home con la red más estable del Cibao."
    },
    marzo: {
      whatsapp: "¡Hola! Aumenta el rendimiento de tus colaboradores. Cotiza laptops corporativas Dell, HP y UPS online de doble conversión para evitar interrupciones en tu oficina.",
      social: "¿Caídas de sistema o laptops lentas afectando tus operaciones? 📉 En Futunet te ayudamos a elevar la productividad de tu equipo con computadoras de alto rendimiento, impresoras eficientes y soporte técnico corporativo. ¡Contáctanos para una cotización formal! #Productividad #LaptopsCorporativas #FutunetB2B",
      email: "Asunto: Optimiza el rendimiento operativo de tu empresa con Futunet\n\nEstimados señores,\n\nPresentamos nuestra línea premium de laptops Dell Latitude e impresoras de alto volumen, diseñadas para responder a las exigencias operativas actuales de su negocio. Solicite su presupuesto hoy."
    },
    abril: {
      whatsapp: "¡Hola! Protege lo que más importa. Conoce nuestros kits de cámaras de seguridad Hikvision de alta definición y controles de acceso inteligentes.",
      social: "Mantén la tranquilidad de tu hogar o negocio las 24 horas del día. 🔐 En Futunet te ofrecemos sistemas completos de CCTV Hikvision con monitoreo desde tu móvil, alarmas y cerraduras inteligentes. ¡Cotiza tu auditoría de seguridad gratuita en Santiago! #SeguridadInteligente #CCTV #Futunet",
      email: "Asunto: Protege tu patrimonio comercial y residencial con Futunet\n\nEstimado cliente,\n\nLa seguridad no se improvisa. Ponemos a tu disposición tecnología avanzada de vigilancia y control de accesos biométricos. Agenda un levantamiento técnico de seguridad sin costo adicional."
    },
    mayo: {
      whatsapp: "¡Hola! Celebra a mamá con el mejor regalo tecnológico. Pregunta por nuestras cerraduras inteligentes, cámaras wifi y laptops de alto rendimiento.",
      social: "¡Mamá se merece estar siempre conectada y segura! 🌸 Sorpréndela con regalos de domótica: cámaras wifi de monitoreo inteligente, cerraduras digitales para su tranquilidad, o una laptop para sus proyectos. ¡Entra a nuestro catálogo Futunet! #DiaDeLasMadres #RegalosTech #Futunet",
      email: "Asunto: Encuentra el regalo tecnológico ideal para Mamá en Futunet\n\nQuerido cliente,\n\nSorprende a mamá en su mes especial con tecnología que facilita su vida. Desde cámaras wifi interiores para estar en contacto, hasta cerraduras inteligentes de alta seguridad. Conoce los combos especiales de Mayo."
    },
    junio: {
      whatsapp: "¡Hola! Temporada ciclónica activa. Asegura tu negocio con UPS de doble conversión, inversores y paneles solares. Usa el código RESPALDO2026 para un 10% de descuento.",
      social: "⛈️ Con el inicio de la temporada ciclónica este 1 de Junio, ¿está asegurada la energía de tu oficina o data center? Evita pérdidas de datos y daños en servidores con nuestras UPS Online de Doble Conversión e inversores profesionales. Cotiza con instalación prioritaria. #TemporadaCiclonica #UPS #RespaldoEléctrico #Futunet",
      email: "Asunto: Temporada de Huracanes 2026: Asegura la continuidad de tu empresa con Futunet\n\nEstimado cliente corporativo,\n\nLas interrupciones eléctricas son la principal causa de fallas en servidores y pérdidas financieras durante el invierno ciclónico. Futunet te ofrece:\n1. UPS de Doble Conversión (1KVA a 10KVA) con bypass automático.\n2. Inversores y baterías de ciclo profundo.\n3. Sistemas de paneles solares híbridos.\n\nContáctanos hoy y asegura continuidad operativa."
    },
    julio: {
      whatsapp: "¡Hola! ¿Buscas maximizar tu rendimiento o dar el salto en gaming? En Futunet disponemos de laptops de alto rendimiento, routers Wi-Fi 6 de baja latencia y monitores de alta tasa de refresco.",
      social: "¿Trabajo intensivo o pasión por el gaming? 💼 En Futunet te ofrecemos la potencia y conectividad que necesitas: laptops avanzadas, routers Wi-Fi 6 de largo alcance y periféricos de precisión. Visita nuestro catálogo en Santiago. #GamingRD #Rendimiento #Futunet",
      email: "Asunto: Tecnología de Alto Rendimiento y Gaming con Futunet\n\nEstimado cliente,\n\nEn Futunet hemos seleccionado laptops de alto rendimiento para diseño, ingeniería y gaming, junto a routers WiFi 6 de última generación. Conoce nuestro catálogo y cotiza hoy mismo."
    },
    agosto: {
      whatsapp: "¡Hola! Equípate con laptops estudiantiles, impresoras EcoTank de alta durabilidad e Internet de fibra óptica para el ciclo escolar y universitario.",
      social: "🎒 ¡Rendimiento para tus estudios! Laptops livianas, impresoras EcoTank de alta eficiencia y conexión de Fibra Óptica simétrica para clases y proyectos sin interrupciones. Descubre los equipos en nuestro catálogo Futunet. #EstudiantesRD #Tecnologia #Futunet",
      email: "Asunto: Soluciones de Cómputo e Impresión con Futunet\n\nEstimados clientes,\n\nFaciliten el aprendizaje y trabajo diario con herramientas tecnológicas confiables: impresoras multifuncionales de bajo costo por copia y laptops de gran durabilidad. Cotiza en línea hoy."
    },
    sprint_q3: {
      whatsapp: "¡Hola! Cuenta regresiva de fin de trimestre: restan menos de 72 horas para el cierre de Q3 (30 de Septiembre). En Futunet apoyamos a tu empresa a comprometer sus presupuestos de TI con un LEVANTAMIENTO TÉCNICO Y AUDITORÍA DE RED 100% GRATIS en Santiago con el código INFRA2026. Además, obtén 15% de descuento en cableado Cat 6A y switches. ¿Coordinamos la visita de un ingeniero antes del 30?",
      social: "⏱️ ¡Sprint Final de Cierre Q3: Últimas 72 Horas! ¿Tu empresa necesita comprometer el presupuesto tecnológico de este trimestre antes del 30 de septiembre? En Futunet realizamos levantamientos técnicos y auditorías de infraestructura sin costo en Santiago. Optimiza tu red con cableado Cat 6A, enlaces dedicados y racks peinados con 15% de descuento usando el código INFRA2026. #CierreQ3 #InfraestructuraTI #SantiagoRD #FutunetB2B #PresupuestoTI",
      email: "Asunto: [Urgente 72h Cierre Q3] Ejecución de Presupuesto TI y Auditoría de Red Gratuita - Código INFRA2026\n\nEstimados directores de TI, Operaciones y Finanzas:\n\nA solo 72 horas de finalizar el tercer trimestre (30 de septiembre), muchas organizaciones en Santiago y parques industriales buscan comprometer sus partidas presupuestarias remanentes de TI en activos de alto impacto y deducción fiscal formal (NCF).\n\nEn Futunet ponemos a su disposición a nuestro equipo de ingenieros para ejecutar:\n1. Auditoría física y lógica de racks y cableado estructurado Cat 6A (100% GRATIS).\n2. Certificación de enlaces troncales y cobertura Wi-Fi 6 de alta densidad.\n3. 15% de descuento en mano de obra e instalación con el código INFRA2026.\n4. Facturación con Comprobante Fiscal (NCF) y entrega de informe técnico de cierre.\n\nContáctenos hoy respondiendo a este correo o vía WhatsApp directo al 829-741-1041 para agendar antes del 30 de septiembre."
    },
    septiembre: {
      whatsapp: "¡Hola! En Futunet sabemos que una red lenta o inestable paraliza tus operaciones. Este mes de septiembre solicita un LEVANTAMIENTO TÉCNICO Y AUDITORÍA DE RED 100% GRATIS en Santiago con el código INFRA2026. Además, obtén 15% de descuento en cableado estructurado Cat 6A y peinado de racks. ¿Te gustaría coordinar una visita técnica esta semana?",
      social: "¿Tus racks de comunicaciones parecen una maraña de cables o experimentas caídas intermitentes en la oficina? 🔌 En Futunet optimizamos la infraestructura tecnológica de tu empresa con cableado estructurado Cat 6A certificado, Wi-Fi 6 empresarial y protección ininterrumpida con UPS Online. Solicita tu auditoría presencial GRATUITA en Santiago con el código INFRA2026. #RedesCorporativas #CableadoEstructurado #SantiagoRD #FutunetB2B",
      email: "Asunto: Auditoría de Red e Infraestructura 100% Gratuita para su empresa en Santiago - Cupón INFRA2026\n\nEstimados directores de TI y Operaciones:\n\nUn cableado obsoleto o switches desordenados pueden provocar caídas de servicio y reducir hasta un 30% la productividad de sus colaboradores. En Futunet ponemos a su disposición a nuestros ingenieros certificados para realizar un Levantamiento Técnico y Diagnóstico de Red completamente gratuito en sus instalaciones en Santiago.\n\nBeneficios incluidos:\n1. Diagnóstico físico y lógico de racks y patch panels.\n2. Certificación de velocidad de puntos de red y cobertura Wi-Fi.\n3. Evaluación de respaldo eléctrico para servidores (UPS).\n4. Presupuesto formal con 15% de descuento en mano de obra con el código INFRA2026.\n\nContáctenos hoy vía WhatsApp al 829-741-1041 o responda a este correo para coordinar la visita."
    },
    continuidad: {
      whatsapp: "¡Hola! ¿Cuánto le cuesta a tu empresa una hora sin internet o una caída de servidores por corte eléctrico? ⚡ Durante esta SEMANA DE LA CONTINUIDAD OPERATIVA en Futunet, solicita una AUDITORÍA DE RESPALDO Y CONTINGENCIA MULTI-WAN 100% GRATIS en Santiago con el código CONTINUIDAD2026. Además, obtén 15% de descuento en UPS Online de doble conversión y switches administrables. ¿Coordinamos la visita de un ingeniero a tu cuarto de servidores esta semana?",
      social: "El costo oculto de un corte eléctrico no es solo la luz que se va: son las transacciones perdidas, bases de datos corruptas y colaboradores de brazos cruzados. 🛑⚡ En el tejido empresarial de Santiago y el Cibao, la continuidad operativa no es un lujo; es una ventaja competitiva. En Futunet diseñamos arquitecturas de 'Zero Downtime': enlaces de fibra óptica redundantes con conmutación automática (failover) y sistemas UPS Online de doble conversión que entregan energía pura sin microcortes. Esta semana, aprovecha 15% de descuento y auditoría de contingencia gratuita con el cupón CONTINUIDAD2026. #ZeroDowntime #ContinuidadOperativa #Ciberseguridad #SantiagoRD #FutunetB2B #UPSOnline",
      email: "Asunto: [Semana de la Continuidad TI] Auditoría de Respaldo Crítico y Redundancia de Fibra en Santiago - Código CONTINUIDAD2026\n\nEstimados directores de TI y Operaciones:\n\nUna contingencia climática, fluctuaciones en la red pública o la caída del enlace principal de datos pueden costar millones en paradas no programadas de planta y oficinas.\n\nCon motivo de la Semana de la Ciberseguridad y Continuidad Operativa, el equipo de ingeniería de Futunet ofrece a su organización una Auditoría de Autonomía Eléctrica y Contingencia de Red completamente gratuita en sus instalaciones en Santiago utilizando el código CONTINUIDAD2026.\n\nSoluciones de Alta Disponibilidad Futunet:\n1. Enlaces Redundantes con Failover Automático: Si el enlace principal cae, su tráfico conmuta en milisegundos sin desconectar VPNs ni llamadas VoIP.\n2. Sistemas UPS Online Doble Conversión (1kVA a 10kVA): Aislamiento galvánico total frente a variaciones de voltaje, protegiendo conmutadores, servidores y NVRs.\n3. Switches Administrables y Segmentación VLAN: Ciberseguridad en capa 2/3 para blindar el tráfico de producción frente a intrusiones.\n4. 15% de descuento directo en equipamiento e instalación profesional con comprobante fiscal (NCF).\n\nCoordine su inspección técnica respondiendo a este correo o vía WhatsApp al 829-741-1041."
    },
    blackti: {
      whatsapp: "¡Hola! 🏢 En Futunet nos adelantamos a la temporada alta de noviembre con la PREVENTA EARLY BIRD BLACK TI 2026. Reserva cableado Cat 6A, enlaces dedicados de fibra óptica simétrica y UPS Online con 15% de descuento usando el código BLACKTI2026 y facturación con NCF. ¿Deseas asegurar inventario y coordinar la visita de un ingeniero a tus instalaciones?",
      social: "El peor momento para descubrir una falla en el enlace de datos o en el sistema de respaldo eléctrico es durante la temporada comercial más activa del año. 🛑💼 En Futunet abrimos nuestra ventana de Preventa Early Bird Black TI 2026 para empresas en Santiago y el Cibao: Fibra Óptica Dedicada con Failover, UPS Online Doble Conversión y Redes Gigabit con 15% off usando el cupón BLACKTI2026. #InfraestructuraTI #BlackFridayTI #SantiagoRD #FutunetB2B #FibraOptica",
      email: "Asunto: [Q4 TI] Preventa Early Bird Black TI: Reserva de Inventario y Descuento en Infraestructura - Cupón BLACKTI2026\n\nEstimados directores de TI y Operaciones:\n\nAl aproximarse el último bimestre del año, las interrupciones operativas representan un riesgo crítico para los flujos de facturación y logística.\n\nPara evitar demoras de inventario en noviembre, Futunet activa su Preventa Early Bird Black TI con beneficios exclusivos:\n1. Levantamiento técnico de infraestructura y plano de cobertura CCTV sin costo.\n2. 15% de descuento directo en switches administrables Layer 3, UPS Online y enlaces de fibra con el código BLACKTI2026.\n3. Facturación transparente con NCF y garantía local en Santiago.\n\nContáctenos vía WhatsApp al 829-741-1041 o responda a este correo para coordinar su visita técnica."
    },
    octubre: {
      whatsapp: "¡Hola! En Futunet sabemos que la seguridad de tu empresa no puede dejarse al azar. Durante este mes de octubre solicita una EVALUACIÓN PERIMETRAL Y PLANO DE COBERTURA CCTV 100% GRATIS en Santiago con el código SEGURIDAD2026. Además, obtén 15% de descuento en cámaras IP 4K ColorVu y control de acceso biométrico facial ZKTeco. ¿Coordinamos una visita técnica para evaluar tus instalaciones?",
      social: "¿Tienes certeza de quién entra y sale de tus almacenes u oficinas en tiempo real? 🏢🔒 La seguridad corporativa moderna combina inteligencia artificial visual con control biométrico sin contacto. En Futunet diseñamos e instalamos soluciones de CCTV IP con analíticas de intrusión, lectura de placas vehiculares y torniquetes con biometría facial. Aprovecha 15% de descuento y auditoría perimetral gratuita con el cupón SEGURIDAD2026. #SeguridadCorporativa #CCTV #ControlDeAcceso #SantiagoRD #FutunetB2B",
      email: "Asunto: Auditoría de Seguridad Perimetral y Biometría Gratuita para su empresa en Santiago - Cupón SEGURIDAD2026\n\nEstimados directores de Operaciones y Seguridad:\n\nProteger el patrimonio corporativo y optimizar el registro de jornadas laborales requiere equipamiento confiable, libre de puntos ciegos y con monitoreo en alta definición 24/7.\n\nDurante este mes, el equipo de ingeniería de Futunet pone a su disposición un Levantamiento Técnico de Seguridad y Cobertura CCTV completamente gratuito con el cupón SEGURIDAD2026.\n\nNuestras soluciones incluyen:\n1. Cámaras IP 4K con tecnología ColorVu (visión nocturna a color real 24/7).\n2. Control de asistencia y acceso con reconocimiento facial y tarjeta RFID (ZKTeco/Hikvision).\n3. Barreras vehiculares automáticas y cercos eléctricos perimetrales certificados.\n4. 15% de descuento directo en equipamiento e instalación profesional.\n\nContáctenos respondiendo a este correo o al WhatsApp 829-741-1041 para coordinar la inspección en sus instalaciones."
    },
    gaming: {
      whatsapp: "¡Hola! ¿Buscando máximo rendimiento para streaming y gaming competitivo? En Futunet tenemos fibra óptica simétrica con la menor latencia de Santiago y combos especiales con 10% de descuento usando el código GAMING2026.",
      social: "🎮 ¡Lleva tu setup al siguiente nivel! Conéctate con Fibra Óptica Simétrica de ultra-baja latencia y equípate con laptops gamer, monitores de 144Hz-240Hz y periféricos mecánicos pro. Usa el cupón GAMING2026 para 10% de descuento en la Zona Gaming de Futunet. #GamingRD #EsportsRD #SantiagoTech #FutunetGaming",
      email: "Asunto: Potencia tu rendimiento: Fibra Gamer y Periféricos Pro con Futunet\n\nHola Gamer / Creador:\n\nEn el gaming y el streaming profesional, cada milisegundo de ping cuenta. Futunet te ofrece enlaces de fibra óptica simétrica con enrutamiento prioritario y un catálogo seleccionado de hardware de alta tasa de refresco. Conoce los combos con 10% de descuento con el código GAMING2026."
    },
    pos: {
      whatsapp: "¡Hola! Moderniza el cobro en tu negocio. En Futunet tenemos terminales Touch Screen POS, impresoras térmicas de alta velocidad y lectores de código de barra con 12% de descuento usando el cupón POS2026.",
      social: "🛒 ¿Filas lentas en caja o descuadres en tu inventario? Automatiza tu punto de venta con Futunet: terminales POS táctiles, impresoras térmicas de 80mm ultrarrápidas y lectores 2D de alta precisión. Solicita una demostración y obtén 12% de descuento con el código POS2026. #RetailTech #PuntoDeVenta #SantiagoComercio #FutunetPOS",
      email: "Asunto: Modernice la facturación y cobro de su negocio con Sistemas POS Futunet\n\nEstimado comerciante / Gerente de Tienda:\n\nUn sistema de punto de venta rápido y estable evita pérdidas de clientes por demoras en caja y brinda control estricto de inventario. En Futunet le ofrecemos kits completos listos para operar con factura fiscal y garantía local. Aproveche 12% de descuento con el cupón POS2026."
    },
    remozamiento: {
      whatsapp: "¡Hola! ¿Planeando renovar o ampliar tus oficinas antes de fin de año? En Futunet realizamos remozamientos comerciales llave en mano: canalización, falso techo, iluminación LED y cableado de red.",
      social: "Transforma los espacios de trabajo de tu empresa. 🏗️ En Futunet nos encargamos del remozamiento integral de oficinas y naves comerciales: tabiquería, falsos techos, iluminación eficiente, puestos de trabajo ergonómicos y cableado estructurado estético. Proyectos ejecutados sin frenar tu operación. #Remozamiento #OficinasModernas #SantiagoRD #FutunetInfraestructura",
      email: "Asunto: Proyectos Llave en Mano: Remozamiento e Infraestructura de Oficinas con Futunet\n\nEstimados gerentes administrativos y de compras:\n\nCrear ambientes de trabajo modernos y productivos incrementa la satisfacción del equipo y la imagen ante sus clientes. Diseñamos, canalizamos y adecuamos sus oficinas con cronogramas de entrega garantizados y facturación fiscal NCF."
    },
    noviembre_semana2: {
      whatsapp: "¡Hola! ⚡ Durante esta SEMANA DE CONECTIVIDAD CRÍTICA & FIBRA DEDICADA en Futunet (Semana 2 de Black Month), asegura el ancho de banda y la estabilidad de tu empresa antes del tráfico masivo de fin de año. Obtén 15% de descuento en enlaces dedicados simétricos (SLA 99.8%), puntos de acceso Wi-Fi 6 y switches PoE+ con el cupón BLACKTI2026 y Comprobante Fiscal NCF. ¿Te gustaría agendar una auditoría de cobertura Wi-Fi y saturación de enlace sin costo en Santiago?",
      social: "¿Tu red colapsa cuando se conectan múltiples dispositivos o tus videoconferencias se entrecortan? 🌐⚡ En la era del trabajo híbrido y la automatización industrial, el ancho de banda no negociable es el simétrico y garantizado. Esta semana en Futunet destacamos soluciones de Conectividad Crítica: Enlaces Dedicados de Fibra Óptica con IP fija y SLA 99.8%, Puntos de Acceso Wi-Fi 6 de alta densidad (Cisco, Ubiquiti, MikroTik) y cableado Cat 6A con 15% OFF usando el código BLACKTI2026. Auditoría de red y cobertura 100% gratuita en Santiago. #ConectividadEmpresarial #FibraOptica #WiFi6 #SantiagoRD #FutunetB2B #BlackMonthTI",
      email: "Asunto: [Semana 2 Black Month] Conectividad Crítica, Enlaces de Fibra Dedicada y Wi-Fi 6 con 15% OFF - Código BLACKTI2026\n\nEstimados Directores de Tecnología y Gerentes de Operaciones:\n\nConforme nos acercamos al cierre del cuarto trimestre y a los picos de ventas de fin de año, la demanda sobre la red corporativa aumenta exponencialmente. Una infraestructura saturada se traduce en caídas de VPN, lentitud en los sistemas ERP/POS y pérdida de productividad.\n\nEn esta segunda semana de Black Month TI (8 al 14 de Noviembre), Futunet presenta su programa de Blindaje y Conectividad Crítica para empresas de Santiago y el Cibao:\n\n1. Enlaces Dedicados de Fibra Óptica Simétrica con SLA de disponibilidad del 99.8% e IP pública fija.\n2. Cobertura Wi-Fi 6 de Alta Densidad para oficinas, naves industriales de zonas francas y centros de distribución.\n3. Switches Administrables PoE+ y Cableado Estructurado Cat 6A certificado.\n4. 15% de Descuento directo en equipamiento e instalación formalizada con Comprobante Fiscal (NCF Tipo B01) usando el código BLACKTI2026.\n5. Auditoría de Red y Estudio de Cobertura Wi-Fi completamente gratuito en sus instalaciones.\n\nAgende su levantamiento respondiendo a este mensaje o vía WhatsApp al 829-741-1041."
    },
    noviembre_blackti: {
      whatsapp: "¡Hola! 🏢 En Futunet damos apertura oficial a BLACK MONTH TI 2026. Para directores de TI y gerentes de compras en Santiago y zonas francas: asegura disponibilidad de switches PoE+, cableado Cat 6A, enlaces dedicados de fibra y UPS Online con 15% de descuento usando el código BLACKTI2026 y facturación fiscal NCF. ¿Deseas coordinar un levantamiento técnico gratuito antes del colapso de inventario de fin de mes?",
      social: "🚀 ¡Apertura Oficial de Black Month TI 2026 para Empresas! 🛑 Las demoras logísticas y el quiebre de stock de finales de noviembre ponen en riesgo proyectos críticos. En Futunet iniciamos el mes congelando precios de Black Friday para infraestructura corporativa: Enlaces de Fibra Simétrica Dedicada, Switches Administrables Layer 3, UPS Online Doble Conversión y Racks peinados con 15% de descuento (Cupón BLACKTI2026) y entrega prioritaria en Santiago y el Cibao. Solicita tu auditoría de red sin costo. #BlackMonthTI #InfraestructuraEmpresarial #SantiagoRD #FutunetB2B #FibraOptica #Ciberseguridad",
      email: "Asunto: [Apertura Black Month TI] Reserva de Infraestructura, 15% OFF y Auditoría de Red en Santiago - Cupón BLACKTI2026\n\nEstimados Directores de TI, Operaciones y Finanzas:\n\nCon la llegada de noviembre, la demanda de equipamiento informático e infraestructura de telecomunicaciones alcanza su punto máximo del año, generando demoras en aduanas y saturación en agendas de instalación.\n\nPara garantizar la continuidad operativa de su organización, Futunet activa su programa exclusivo de Reserva Corporativa Black Month TI 2026 con tres beneficios fundamentales:\n\n1. Levantamiento Técnico y Auditoría de Infraestructura 100% GRATIS en sus instalaciones en Santiago.\n2. 15% de Descuento directo en enlaces dedicados de fibra óptica, UPS Online de 1kVA a 10kVA, cableado Cat 6A y switches administrables con el código BLACKTI2026.\n3. Emisión inmediata de Comprobante Fiscal (NCF Tipo B01 - Crédito Fiscal) y garantía local con respaldo directo de fábrica.\n\nEvite contratiempos de fin de año coordinando su visita técnica respondiendo a este mensaje o vía WhatsApp al 829-741-1041."
    },
    noviembre: {
      whatsapp: "¡Hola! 🚀 Llegó el Black Month 2026 a Futunet con los descuentos más esperados en Santiago: hasta 15% OFF en fibra óptica simétrica, laptops corporativas, UPS y sistemas de seguridad con el cupón NOVIEMBRE2026 o BLACKTI2026. ¿En qué solución te gustaría que te asesoremos hoy?",
      social: "🔥 ¡BLACK MONTH 2026 EN FUTUNET! Disfruta de un mes completo de descuentos agresivos en conectividad de Fibra Óptica, laptops de alto rendimiento, cámaras de seguridad 4K ColorVu y periféricos gaming de ultra-baja latencia. Usa los cupones NOVIEMBRE2026 y BLACKTI2026 para equipar tu hogar o empresa con garantía local y servicio VIP en Santiago. #BlackMonthRD #DescuentosTecnologia #Futunet #SantiagoRD",
      email: "Asunto: Apertura Black Month Futunet 2026: Descuentos Exclusivos en Tecnología y Conectividad\n\nEstimado cliente:\n\nLe damos la bienvenida a la temporada de Black Month en Futunet. Durante todo el mes de noviembre, acceda a condiciones preferenciales en nuestro catálogo de tecnología:\n\n- Internet de Fibra Óptica Residencial y Corporativa con instalación prioritaria.\n- 10% a 15% de descuento en cómputo, respaldo eléctrico (UPS) y seguridad electrónica con los cupones NOVIEMBRE2026 y BLACKTI2026.\n- Facilidades de pago, cotización digital instantánea y facturación formal con NCF.\n\nConsulte nuestras soluciones y cotice en línea en nuestro portal o al WhatsApp 829-741-1041."
    },
    diciembre: {
      whatsapp: "¡Hola! Cierra el año equipando tu negocio. Aprovecha el presupuesto anual y cotiza remozamiento, mobiliario o upgrades de redes con entrega rápida.",
      social: "🎄 ¡Cierra el año con proyectos completados! Invierte el remanente de tu presupuesto corporativo en modernizar tus servidores, red WiFi o remozamiento físico de tu oficina. Futunet se encarga del diseño e instalación llave en mano antes de fin de año. #NavidadCorporativa #Proyectos2027 #FutunetB2B",
      email: "Asunto: Ejecuta tu presupuesto de fin de año con Futunet - Remozamiento y Redes\n\nEstimados directores financieros,\n\nOptimicen sus recursos tributarios invirtiendo en infraestructura física y tecnológica depreciable para el nuevo año fiscal. Diseñamos, canalizamos e instalamos sus nuevos sistemas con factura de crédito fiscal (NCF)."
    }
  };

  function updateCopywritingAssistant() {
    var select = document.getElementById('marketing-assist-select');
    if (!select) return;
    var val = select.value;
    var data = copywritingData[val];
    if (!data) return;
    
    setVal('whatsapp-copy-text', data.whatsapp);
    setVal('social-copy-text', data.social);
    setVal('email-copy-text', data.email);
  }

  function copyToClipboard(elementId) {
    var el = document.getElementById(elementId);
    if (!el) return;
    
    var text = el.value || el.textContent || '';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast('Texto copiado al portapapeles', 'success');
      }).catch(function () {
        fallbackCopy();
      });
    } else {
      fallbackCopy();
    }

    function fallbackCopy() {
      try {
        el.select();
        el.setSelectionRange(0, 99999);
        document.execCommand('copy');
        showToast('Texto copiado al portapapeles', 'success');
      } catch (err) {
        showToast('Error al copiar texto', 'error');
      }
    }
  }

  function openNewBannerWithPreset(presetName) {
    openNewBanner();
    if (presetName === 'Sprint Cierre Q3' || presetName === 'Cierre Q3' || presetName === 'Presupuestos TI') {
      setVal('banner-title', '⚡ Sprint Cierre Q3: <strong>Presupuestos TI 2026</strong>');
      setVal('banner-subtitle', '¡Últimas 72 horas para comprometer tu presupuesto! Auditoría presencial 100% GRATIS en Santiago + 15% OFF con cupón INFRA2026.');
      setVal('banner-link', 'corporativo.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-09-20');
      setVal('banner-end-date', '2026-09-30');
    } else if (presetName === 'Respaldo Energético' || presetName === 'Respaldo & Continuidad') {
      setVal('banner-title', '⚡ Protege tus Servidores con <strong>Respaldo Ininterrumpido</strong>');
      setVal('banner-subtitle', 'UPS online de doble conversión e inversores ante la temporada ciclónica. 10% de descuento con el código RESPALDO2026.');
      setVal('banner-link', 'energia-climatizacion.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-09-01');
      setVal('banner-end-date', '2026-09-30');
    } else if (presetName === 'Infraestructura y Redes' || presetName === 'Redes & Infraestructura') {
      setVal('banner-title', '🏢 Moderniza tu Empresa con <strong>Redes de Alta Velocidad</strong>');
      setVal('banner-subtitle', 'Cableado estructurado Cat 6A, organización de racks y Wi-Fi 6 corporativo. Solicita tu levantamiento técnico gratuito en Santiago con el código INFRA2026.');
      setVal('banner-link', 'redes-datos.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-09-01');
      setVal('banner-end-date', '2026-09-30');
    } else if (presetName === 'Early Bird Black TI' || presetName === 'Black Season' || presetName === 'Preventa Black Friday') {
      setVal('banner-title', '🔥 Preventa Early Bird: <strong>Black TI 2026</strong>');
      setVal('banner-subtitle', 'Reserva enlaces de fibra óptica dedicada, UPS Online y cableado con 15% de descuento con el código BLACKTI2026.');
      setVal('banner-link', 'corporativo.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-10-24');
      setVal('banner-end-date', '2026-11-30');
    } else if (presetName === 'Continuidad Operativa' || presetName === 'Zero Downtime' || presetName === 'Ciberseguridad & Continuidad') {
      setVal('banner-title', '⚡ Continuidad Operativa: <strong>Zero Downtime B2B</strong>');
      setVal('banner-subtitle', 'UPS Online de doble conversión, enlaces redundantes de fibra y switches administrables. 15% de descuento con el código CONTINUIDAD2026.');
      setVal('banner-link', 'corporativo.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-10-12');
      setVal('banner-end-date', '2026-10-18');
    } else if (presetName === 'Protección Corporativa' || presetName === 'Seguridad Industrial' || presetName === 'Seguridad Electrónica') {
      setVal('banner-title', '🛡️ Protege tu Empresa con <strong>Seguridad Inteligente</strong>');
      setVal('banner-subtitle', 'CCTV IP 4K ColorVu, biometría facial ZKTeco y alarmas perimetrales. 15% de descuento con el código SEGURIDAD2026.');
      setVal('banner-link', 'seguridad-electronica.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-10-01');
      setVal('banner-end-date', '2026-10-31');
    } else if (presetName === 'Zona Gaming' || presetName === 'Gaming Pro') {
      setVal('banner-title', '🎮 Potencia tu Setup con <strong>Zona Gaming Futunet</strong>');
      setVal('banner-subtitle', 'Fibra simétrica de baja latencia, periféricos pro y monitores gamer. 10% de descuento con el cupón GAMING2026.');
      setVal('banner-link', 'gaming.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-09-01');
      setVal('banner-end-date', '2026-12-31');
    } else if (presetName === 'Punto de Venta POS' || presetName === 'Retail POS') {
      setVal('banner-title', '🛒 Automatiza tu Negocio con <strong>Sistemas POS</strong>');
      setVal('banner-subtitle', 'Terminales Touch, impresoras térmicas de 80mm y lectores 2D de alta velocidad. 12% de descuento con el cupón POS2026.');
      setVal('banner-link', 'punto-de-venta.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-09-01');
      setVal('banner-end-date', '2026-12-31');
    } else if (presetName === 'Conectividad Crítica' || presetName === 'Fibra Dedicada') {
      setVal('banner-title', '⚡ Black Month TI 2026: <strong>Conectividad Crítica & Fibra Dedicada</strong>');
      setVal('banner-subtitle', 'Enlaces simétricos con SLA 99.8%, Wi-Fi 6 de alta densidad y switches PoE+ con 15% de descuento con el código BLACKTI2026.');
      setVal('banner-link', 'redes-datos.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-11-08');
      setVal('banner-end-date', '2026-11-14');
    } else if (presetName === 'Black Month TI' || presetName === 'Black Month' || presetName === 'Reserva Corporativa') {
      setVal('banner-title', '🚀 Black Month TI 2026: <strong>Infraestructura & Telecomunicaciones</strong>');
      setVal('banner-subtitle', 'Reserva prioritaria en fibra óptica dedicada, UPS Online y switches administrables con 15% de descuento y Comprobante Fiscal con el código BLACKTI2026.');
      setVal('banner-link', 'corporativo.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-11-01');
      setVal('banner-end-date', '2026-11-30');
    } else if (presetName === 'Black Friday' || presetName === 'Black Friday Masivo') {
      setVal('banner-title', '💥 <strong>Black Friday Tecnológico 2026</strong>');
      setVal('banner-subtitle', 'Descuentos históricos de hasta 30% en tecnología, redes, laptops y fibra óptica para empresas y hogares.');
      setVal('banner-link', 'catalogo.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-11-15');
      setVal('banner-end-date', '2026-11-30');
    } else if (presetName === 'Cierre de Año' || presetName === 'Proyectos 2027') {
      setVal('banner-title', '🎄 Cierra el Año con <strong>Infraestructura Renovada</strong>');
      setVal('banner-subtitle', 'Ejecuta tu presupuesto en remozamiento, redes y equipamiento con entrega e instalación garantizada.');
      setVal('banner-link', 'corporativo.html');
      setVal('banner-order', 1);
      setVal('banner-start-date', '2026-12-01');
      setVal('banner-end-date', '2026-12-31');
    }
  }

  // ═══════════════════════════════════
  // BUZÓN DE SUGERENCIAS E IDEAS
  // ═══════════════════════════════════
  var currentSelectedSuggestionId = null;
  var cachedSuggestionsList = [];

  var suggestionCategoryLabels = {
    web_platform: 'Página Web',
    services_support: 'Servicios e Instalación',
    catalog_products: 'Catálogo y Productos',
    customer_service: 'Atención y Cobros',
    other: 'Otra Idea'
  };

  var suggestionStatusLabels = {
    pending: { label: 'Pendiente', cls: 'badge-out-of-stock' },
    in_review: { label: 'En evaluación', cls: 'up-role-editor' },
    planned: { label: 'Planificada', cls: 'up-role-admin' },
    implemented: { label: 'Implementada', cls: 'badge-in-stock' },
    archived: { label: 'Archivada', cls: 'badge-low' }
  };

  async function loadSuggestions() {
    var tbody = document.getElementById('suggestions-table-body');
    if (!tbody) return;

    try {
      var catFilter = getVal('suggestions-category-filter') || 'all';
      var statusFilter = getVal('suggestions-status-filter') || 'all';
      var audienceFilter = getVal('suggestions-audience-filter') || 'all';

      var query = db.collection('suggestions');
      if (statusFilter !== 'all') {
        query = query.where('status', '==', statusFilter);
      }
      if (catFilter !== 'all') {
        query = query.where('category', '==', catFilter);
      }

      var snapshot = await query.get();
      if (snapshot.empty) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:32px;color:#76889e;">No hay sugerencias registradas con estos filtros.</td></tr>';
        updateSuggestionCounters([]);
        return;
      }

      var list = [];
      snapshot.forEach(function (doc) {
        var d = doc.data();
        d.id = doc.id;
        list.push(d);
      });

      if (audienceFilter === 'anon') {
        list = list.filter(function (item) { return item.isAnonymous === true; });
      } else if (audienceFilter === 'client') {
        list = list.filter(function (item) { return item.targetAudience === 'client' && !item.isAnonymous; });
      } else if (audienceFilter === 'staff') {
        list = list.filter(function (item) { return item.targetAudience === 'staff'; });
      }

      list.sort(function (a, b) {
        var tA = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : 0;
        var tB = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : 0;
        return tB - tA;
      });

      cachedSuggestionsList = list;
      updateSuggestionCounters(list);

      var html = '';
      list.forEach(function (sug) {
        var dateStr = sug.createdAt && sug.createdAt.seconds ? new Date(sug.createdAt.seconds * 1000).toLocaleDateString('es-DO') : '—';
        var catName = suggestionCategoryLabels[sug.category] || sug.category || 'General';
        var statusInfo = suggestionStatusLabels[sug.status] || { label: sug.status || 'Pendiente', cls: 'badge-out-of-stock' };
        
        var authorHtml = '';
        if (sug.isAnonymous) {
          authorHtml = '<span class="up-role-badge" style="background:#f1f5f9; color:#64748b; font-size:0.7rem;">Anónimo</span>';
        } else {
          var authorName = sug.authorName || 'Cliente';
          var authorSub = sug.authorEmail || sug.authorPhone || '';
          authorHtml = '<strong>' + escapeHtml(authorName) + '</strong>';
          if (authorSub) {
            authorHtml += '<br><span style="font-size:0.75rem;color:#76889e;">' + escapeHtml(authorSub) + '</span>';
          }
        }

        var ratingHtml = '—';
        if (sug.rating && sug.rating > 0) {
          ratingHtml = '<span style="color:#f59e0b; font-weight:700;">' + '★'.repeat(sug.rating) + '</span>';
        }

        var refBadge = sug.refCode ? ('<br><span style="font-family:monospace;font-size:0.75rem;color:#0B7EB5;">' + escapeHtml(sug.refCode) + '</span>') : '';
        var respIndicator = sug.officialResponse ? (' <span title="Con respuesta oficial" style="color:#10b981;font-size:0.75rem;margin-left:4px;">✔ Respondida</span>') : '';
        var searchStr = (sug.title + ' ' + (sug.refCode || '') + ' ' + (sug.description || '') + ' ' + (sug.authorName || '') + ' ' + (sug.authorEmail || '')).toLowerCase();

        html += '<tr data-search-sug="' + escapeHtml(searchStr) + '">' +
          '  <td><strong>' + escapeHtml(sug.title) + '</strong>' + refBadge + '</td>' +
          '  <td><span class="up-role-badge up-role-admin" style="font-size:0.72rem;">' + escapeHtml(catName) + '</span></td>' +
          '  <td>' + authorHtml + '</td>' +
          '  <td>' + ratingHtml + '</td>' +
          '  <td><span class="product-card-badge ' + statusInfo.cls + '" style="position:static;padding:3px 8px;font-size:0.7rem;">' + escapeHtml(statusInfo.label) + '</span>' + respIndicator + '</td>' +
          '  <td>' + dateStr + '</td>' +
          '  <td style="text-align:right;">' +
          '    <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="AdminPanel.openSuggestionModal(\x27' + escapeJs(sug.id) + '\x27)">Ver y gestionar</button>' +
          '  </td>' +
          '</tr>';
      });

      tbody.innerHTML = html;
    } catch (err) {
      console.error('Error al cargar sugerencias:', err);
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:32px;color:#e74c3c;">Error al cargar sugerencias: ' + escapeHtml(err.message || '') + '</td></tr>';
    }
  }

  function updateSuggestionCounters(list) {
    var total = list.length;
    var pending = 0;
    var web = 0;
    var services = 0;
    var ratingSum = 0;
    var ratingCount = 0;

    list.forEach(function (s) {
      if (s.status === 'pending') pending++;
      if (s.category === 'web_platform') web++;
      else services++;
      if (s.rating && s.rating > 0) {
        ratingSum += s.rating;
        ratingCount++;
      }
    });

    setText('suggestions-count-total', total);
    setText('suggestions-count-pending', pending);
    setText('suggestions-count-web', web);
    setText('suggestions-count-services', services);
    setText('suggestions-rating-avg', ratingCount > 0 ? (ratingSum / ratingCount).toFixed(1) + ' ★' : '—');
  }

  function filterSuggestionsTable() {
    var searchEl = document.getElementById('suggestions-search');
    if (!searchEl) return;
    var query = searchEl.value.toLowerCase().trim();
    var rows = document.querySelectorAll('#suggestions-table-body tr');

    rows.forEach(function (row) {
      var attr = row.getAttribute('data-search-sug');
      if (!attr) return;
      row.style.display = attr.indexOf(query) > -1 ? '' : 'none';
    });
  }

  async function openSuggestionModal(id) {
    currentSelectedSuggestionId = id;
    try {
      var doc = await db.collection('suggestions').doc(id).get();
      if (!doc.exists) return;
      var sug = doc.data();

      setText('sug-modal-title', sug.title || 'Sin título');
      setText('sug-modal-cat-badge', suggestionCategoryLabels[sug.category] || sug.category || 'General');

      var authorText = 'Remitente: Anónimo';
      if (!sug.isAnonymous) {
        authorText = 'Remitente: ' + (sug.authorName || 'Cliente');
        if (sug.authorEmail) authorText += ' (' + sug.authorEmail + ')';
        if (sug.authorPhone) authorText += ' · Tel: ' + sug.authorPhone;
      }
      setText('sug-modal-author', authorText);

      setText('sug-modal-rating', sug.rating ? '★ ' + sug.rating + '/5' : 'Sin calificar');
      var dateStr = sug.createdAt && sug.createdAt.seconds ? new Date(sug.createdAt.seconds * 1000).toLocaleString('es-DO') : '—';
      setText('sug-modal-date', 'Fecha: ' + dateStr);

      var audienceText = sug.targetAudience === 'staff' ? 'Origen: Usuario del Sistema / Personal' : (sug.isAnonymous ? 'Origen: Visitante Anónimo' : 'Origen: Cliente');
      setText('sug-modal-audience', audienceText);
      setText('sug-modal-page', sug.pageUrl ? 'Página: ' + sug.pageUrl : 'Página: Web');

      setText('sug-modal-desc', sug.description || '');

      var benefitGroup = document.getElementById('sug-modal-benefit-group');
      if (benefitGroup) {
        if (sug.benefit) {
          benefitGroup.hidden = false;
          setText('sug-modal-benefit', sug.benefit);
        } else {
          benefitGroup.hidden = true;
        }
      }

      setText('sug-modal-refcode', sug.refCode || ('SUG-' + id.slice(0, 5).toUpperCase()));
      setVal('sug-modal-status-select', sug.status || 'pending');
      setVal('sug-modal-official-response', sug.officialResponse || '');
      setVal('sug-modal-admin-notes', sug.adminNotes || '');

      var emailBtn = document.getElementById('sug-modal-email-btn');
      if (emailBtn) {
        if (!sug.isAnonymous && sug.authorEmail) {
          emailBtn.style.display = 'inline-flex';
          var subject = encodeURIComponent('Respuesta a tu sugerencia en Futunet (' + (sug.refCode || id) + ')');
          var body = encodeURIComponent('Hola ' + (sug.authorName || 'estimado usuario') + ',\n\nGracias por compartir tu sugerencia "' + (sug.title || '') + '" con el equipo de Futunet.\n\nQueremos informarte sobre el estado de tu propuesta:\n\n' + (sug.officialResponse || 'Tu sugerencia ha sido revisada.') + '\n\nPuedes consultar el estado en cualquier momento con tu código en https://futunet.com.do/sugerencias.html\n\nAtentamente,\nEquipo de Futunet\nhttps://futunet.com.do');
          emailBtn.href = 'mailto:' + encodeURIComponent(sug.authorEmail) + '?subject=' + subject + '&body=' + body;
        } else {
          emailBtn.style.display = 'none';
        }
      }

      openModal('suggestion-detail-modal');
    } catch (err) {
      console.error('Error al abrir detalle de sugerencia:', err);
      showToast('No se pudo cargar el detalle de la sugerencia.', 'error');
    }
  }

  async function saveSuggestionChanges() {
    if (!currentSelectedSuggestionId) return;
    var btn = document.getElementById('btn-save-suggestion-modal');
    if (btn) btn.disabled = true;

    try {
      var newStatus = getVal('sug-modal-status-select');
      var newOfficialResponse = getVal('sug-modal-official-response').trim();
      var newNotes = getVal('sug-modal-admin-notes').trim();

      var currentUser = window.FutunetAuth ? window.FutunetAuth.getCurrentUser() : null;
      var reviewer = currentUser ? (currentUser.displayName || currentUser.email || 'Admin Futunet') : 'Admin Futunet';

      var updateData = {
        status: newStatus,
        adminNotes: newNotes,
        officialResponse: newOfficialResponse,
        reviewedBy: reviewer,
        reviewedAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };

      if (newOfficialResponse) {
        updateData.respondedBy = reviewer;
        updateData.respondedAt = firebase.firestore.FieldValue.serverTimestamp();
      }

      await db.collection('suggestions').doc(currentSelectedSuggestionId).update(updateData);

      closeModal('suggestion-detail-modal');
      await loadSuggestions();
      showToast('Gestión de sugerencia actualizada con éxito', 'success');
    } catch (err) {
      console.error('Error al guardar gestión de sugerencia:', err);
      showToast('Error al guardar los cambios: ' + (err.message || ''), 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function copySuggestionRefCode() {
    var refEl = document.getElementById('sug-modal-refcode');
    if (refEl && refEl.textContent) {
      var code = refEl.textContent.trim();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(function () {
          showToast('Código copiado al portapapeles: ' + code, 'success');
        }).catch(function () {
          prompt('Copia este código de referencia:', code);
        });
      } else {
        prompt('Copia este código de referencia:', code);
      }
    }
  }

  function openNewInternalSuggestionModal() {
    var form = document.getElementById('form-internal-suggestion');
    if (form) form.reset();
    openModal('internal-suggestion-modal');
  }

  async function submitInternalSuggestion() {
    // 1. Verificación Honeypot anti-bots
    var hpHit = document.getElementById('internal-sug-hp-check');
    if (hpHit && hpHit.value) {
      console.warn('Bot detectado vía trampa honeypot interna.');
      return;
    }

    // 2. Cooldown anti-flooding / rate-limiting en cliente (5 segundos)
    var now = Date.now();
    var lastTs = 0;
    try {
      lastTs = parseInt(sessionStorage.getItem('futunet_last_internal_sug_ts') || '0', 10);
    } catch (_) {}
    if (now - lastTs < 5000) {
      showToast('Por favor espera unos segundos antes de enviar otra propuesta.', 'warning');
      return;
    }

    // 3. Sanitización de inyecciones HTML y caracteres de control ASCII
    function sanitizeAdminSuggestionInput(val) {
      return String(val || '')
        .replace(/<[^>]*>/g, '')
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
        .trim();
    }

    var title = sanitizeAdminSuggestionInput(document.getElementById('internal-sug-title')?.value);
    var cat = (document.getElementById('internal-sug-cat')?.value || 'web_platform');
    var desc = sanitizeAdminSuggestionInput(document.getElementById('internal-sug-desc')?.value);
    var benefit = sanitizeAdminSuggestionInput(document.getElementById('internal-sug-benefit')?.value);

    if (title.length < 3) {
      showToast('Por favor escribe un título claro de al menos 3 caracteres.', 'error');
      return;
    }
    if (desc.length < 5) {
      showToast('Por favor describe la propuesta con al menos 5 caracteres.', 'error');
      return;
    }

    var btn = document.getElementById('btn-save-internal-suggestion');
    if (btn) btn.disabled = true;

    try {
      sessionStorage.setItem('futunet_last_internal_sug_ts', String(Date.now()));
      var currentUser = window.FutunetAuth ? window.FutunetAuth.getCurrentUser() : null;
      var userData = window.FutunetAuth ? window.FutunetAuth.getUserData() : null;

      var internalRefCode = 'SUG-' + Math.random().toString(36).substring(2, 7).toUpperCase();
      var sugData = {
        title: title,
        category: cat,
        description: desc,
        targetAudience: 'staff',
        status: 'pending',
        isAnonymous: false,
        refCode: internalRefCode,
        source: 'admin_internal',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      };

      if (benefit) sugData.benefit = benefit;
      if (currentUser) {
        sugData.authorName = currentUser.displayName || (userData && userData.nombre) || 'Personal de Futunet';
        sugData.authorEmail = currentUser.email || '';
        sugData.userId = currentUser.uid;
      }
      if (userData && userData.role) {
        sugData.userRole = userData.role;
      }

      await db.collection('suggestions').add(sugData);

      closeModal('internal-suggestion-modal');
      await loadSuggestions();
      showToast('¡Propuesta interna registrada exitosamente!', 'success');
    } catch (err) {
      console.error('Error al guardar sugerencia interna:', err);
      showToast('Error al registrar sugerencia interna: ' + (err.message || ''), 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // ─── Public API ───
  window.AdminPanel = {
    init: init,
    loadPanel: loadPanel,
    refreshDashboard: refreshDashboard,
    updateCopywritingAssistant: updateCopywritingAssistant,
    copyToClipboard: copyToClipboard,
    openNewBannerWithPreset: openNewBannerWithPreset,
    editProduct: editProduct,
    deleteProduct: deleteProduct,
    toggleProductActive: toggleProductActive,
    openNewProduct: openNewProduct,
    editUser: editUser,
    saveUser: saveUser,
    createUser: createUser,
    toggleDiscount: toggleDiscount,
    deleteDiscount: deleteDiscount,
    updateOrderStatus: updateOrderStatus,
    saveConfig: saveConfig,
    openModal: openModal,
    closeModal: closeModal,
    loadInventory: loadInventory,
    loadUsers: loadUsers,
    loadDiscounts: loadDiscounts,
    loadOrders: loadOrders,
    searchInventory: searchInventory,
    syncToFirebase: syncToFirebase,
    exportInventoryToCSV: exportInventoryToCSV,
    exportUsersToCSV: exportUsersToCSV,
    exportOrdersToCSV: exportOrdersToCSV,
    
    // Banners CRUD
    openNewBanner: openNewBanner,
    editBanner: editBanner,
    deleteBanner: deleteBanner,
    removeBannerImage: removeBannerImage,
    
    // Categories CRUD
    openNewCategory: openNewCategory,
    editCategory: editCategory,
    deleteCategory: deleteCategory,
    
    // Brands CRUD
    openNewBrand: openNewBrand,
    editBrand: editBrand,
    deleteBrand: deleteBrand,
    removeBrandImage: removeBrandImage,
    switchCatBrandsTab: switchCatBrandsTab,
    
    // Searches Methods
    clearSearchQueries: clearSearchQueries,
    
    // Order details
    showOrderDetail: showOrderDetail,

    // Visual Editor / Layout
    loadLayout: loadLayout,
    saveLayoutConfig: saveLayoutConfig,
    resetDefaultLayout: resetDefaultLayout,
    moveSectionUp: moveSectionUp,
    moveSectionDown: moveSectionDown,
    toggleSectionVisibility: toggleSectionVisibility,
    updateSectionTitle: updateSectionTitle,
    updateSectionSubtitle: updateSectionSubtitle,
    updateLivePreview: updateLivePreview,
    showUserHistory: showUserHistory,
    revertAction: revertAction,
    
    // Portal & Requests Exports
    loadServiceRequests: loadServiceRequests,
    filterRequestsTable: filterRequestsTable,
    openRequestModal: openRequestModal,
    markRequestCompleted: markRequestCompleted,
    
    // Suggestions Box Exports
    loadSuggestions: loadSuggestions,
    filterSuggestionsTable: filterSuggestionsTable,
    openSuggestionModal: openSuggestionModal,
    saveSuggestionChanges: saveSuggestionChanges,
    openNewInternalSuggestionModal: openNewInternalSuggestionModal,
    submitInternalSuggestion: submitInternalSuggestion,
    copySuggestionRefCode: copySuggestionRefCode,
    switchInternetTab: switchInternetTab,
    loadInternetClients: loadInternetClients,
    openInternetClientModal: openInternetClientModal,
    saveInternetClient: saveInternetClient,
    loadInternetPayments: loadInternetPayments,
    openVoucherModal: openVoucherModal,
    approveVoucherPayment: approveVoucherPayment,
    rejectVoucherPayment: rejectVoucherPayment,
    
    // Leaflet map and realtime badges
    initRealTimeBadges: initRealTimeBadges,
    initClientsMap: initClientsMap,
    loadMapClientCoordinates: loadMapClientCoordinates,
    editClientLocationFromMap: editClientLocationFromMap,
    locateTechnician: locateTechnician,
    saveClientLocation: saveClientLocation,
    clearClientLocation: clearClientLocation,

    // Competitors CRUD & exports
    loadCompetitors: loadCompetitors,
    openNewCompetitor: openNewCompetitor,
    editCompetitor: editCompetitor,
    saveCompetitor: saveCompetitor,
    deleteCompetitor: deleteCompetitor,
    exportCompetitorsToExcel: exportCompetitorsToExcel,
    exportCompetitorsToWord: exportCompetitorsToWord,
    exportCompetitorsToPDF: exportCompetitorsToPDF
  };
})();

// ======= IMAGE UPLOADER LOGIC =======
var uploadFiles = [];
var existingGallery = [];

function initImageUploader() {
  var zone = document.getElementById('image-upload-zone');
  var input = document.getElementById('product-images');
  if(!zone || !input) return;
  zone.addEventListener('click', function() { input.click(); });
  zone.addEventListener('dragover', function(e) { e.preventDefault(); zone.classList.add('dragover'); });
  zone.addEventListener('dragleave', function() { zone.classList.remove('dragover'); });
  zone.addEventListener('drop', function(e) {
    e.preventDefault(); zone.classList.remove('dragover');
    handleFiles(e.dataTransfer.files);
  });
  input.addEventListener('change', function(e) { handleFiles(e.target.files); });
}

function handleFiles(files) {
  for (var i=0; i<files.length; i++) {
    uploadFiles.push(files[i]);
  }
  renderPreview();
}

function renderPreview() {
  var container = document.getElementById('image-preview-container');
  if(!container) return;
  container.innerHTML = '';
  existingGallery.forEach(function(url, idx) {
    container.innerHTML += '<div class=\"image-thumb-wrapper\"><img src=\"'+escapeAttr(url)+'\"><button type=\"button\" class=\"image-thumb-remove\" onclick=\"removeExistingImage('+idx+')\">X</button></div>';
  });
  uploadFiles.forEach(function(file, idx) {
    var objectUrl = URL.createObjectURL(file);
    container.innerHTML += '<div class=\"image-thumb-wrapper\"><img src=\"'+escapeAttr(objectUrl)+'\"><button type=\"button\" class=\"image-thumb-remove\" onclick=\"removeUploadFile('+idx+')\">X</button></div>';
  });
}

window.removeExistingImage = function(idx) { existingGallery.splice(idx, 1); renderPreview(); };
window.removeUploadFile = function(idx) { uploadFiles.splice(idx, 1); renderPreview(); };

// ======= BANNERS UPLOADER LOGIC =======
var bannerUploadFile = null;

function initBannerUploader() {
  var zone = document.getElementById('banner-upload-zone');
  var input = document.getElementById('banner-image');
  if(!zone || !input) return;
  zone.addEventListener('click', function() { input.click(); });
  zone.addEventListener('dragover', function(e) { e.preventDefault(); zone.classList.add('dragover'); });
  zone.addEventListener('dragleave', function() { zone.classList.remove('dragover'); });
  zone.addEventListener('drop', function(e) {
    e.preventDefault(); zone.classList.remove('dragover');
    if (e.dataTransfer.files.length) {
      bannerUploadFile = e.dataTransfer.files[0];
      renderBannerPreview();
    }
  });
  input.addEventListener('change', function(e) {
    if (e.target.files.length) {
      bannerUploadFile = e.target.files[0];
      renderBannerPreview();
    }
  });
}

function renderBannerPreview() {
  var container = document.getElementById('banner-preview-container');
  if(!container) return;
  container.innerHTML = '';
  if (bannerUploadFile) {
    var url = typeof bannerUploadFile === 'string' ? bannerUploadFile : URL.createObjectURL(bannerUploadFile);
    container.innerHTML = '<div class="image-thumb-wrapper"><img src="'+escapeAttr(url)+'"><button type="button" class="image-thumb-remove" onclick="AdminPanel.removeBannerImage()">X</button></div>';
  }
}

// ======= BRANDS UPLOADER LOGIC =======
var brandUploadFile = null;

function initBrandUploader() {
  var zone = document.getElementById('brand-upload-zone');
  var input = document.getElementById('brand-logo');
  if(!zone || !input) return;
  zone.addEventListener('click', function() { input.click(); });
  zone.addEventListener('dragover', function(e) { e.preventDefault(); zone.classList.add('dragover'); });
  zone.addEventListener('dragleave', function() { zone.classList.remove('dragover'); });
  zone.addEventListener('drop', function(e) {
    e.preventDefault(); zone.classList.remove('dragover');
    if (e.dataTransfer.files.length) {
      brandUploadFile = e.dataTransfer.files[0];
      renderBrandPreview();
    }
  });
  input.addEventListener('change', function(e) {
    if (e.target.files.length) {
      brandUploadFile = e.target.files[0];
      renderBrandPreview();
    }
  });
}

function renderBrandPreview() {
  var container = document.getElementById('brand-preview-container');
  if(!container) return;
  container.innerHTML = '';
  if (brandUploadFile) {
    var url = typeof brandUploadFile === 'string' ? brandUploadFile : URL.createObjectURL(brandUploadFile);
    container.innerHTML = '<div class="image-thumb-wrapper"><img src="'+escapeAttr(url)+'"><button type="button" class="image-thumb-remove" onclick="AdminPanel.removeBrandImage()">X</button></div>';
  }
}
