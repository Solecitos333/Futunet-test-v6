/** Layout, auth-guard, and sidebar bootstrap for the billing workspace. */
(function () {
  'use strict';

  function updateNavGroupLabels() {
    document.querySelectorAll('.admin-nav-label').forEach(function (label) {
      var sibling = label.nextElementSibling;
      var hasVisibleItem = false;
      while (sibling && !sibling.classList.contains('admin-nav-label')) {
        var isHidden = sibling.style.display === 'none' || sibling.hidden || sibling.classList.contains('u-hidden');
        if (sibling.classList.contains('admin-nav-item') && !isHidden) {
          hasVisibleItem = true;
          break;
        }
        sibling = sibling.nextElementSibling;
      }
      label.style.display = hasVisibleItem ? 'block' : 'none';
    });
  }

  function initFacturacionLayout() {
    if (window.lucide) window.lucide.createIcons();

    var navItems = document.querySelectorAll('[data-nav]');
    var panels = document.querySelectorAll('.admin-panel');
    var navSearch = document.getElementById('admin-nav-search');
    var navEmpty = document.getElementById('admin-nav-empty');
    var toggleBtn = document.getElementById('admin-mobile-toggle');
    var closeBtn = document.getElementById('admin-sidebar-close');
    var sidebar = document.getElementById('admin-sidebar');
    var overlay = document.getElementById('admin-overlay');

    function openSidebar() {
      if (sidebar) sidebar.classList.add('is-open');
      if (overlay) overlay.classList.add('is-open');
      if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'true');
      setTimeout(function () { if (navSearch) navSearch.focus(); }, 80);
    }

    function closeSidebar() {
      if (sidebar) sidebar.classList.remove('is-open');
      if (overlay) overlay.classList.remove('is-open');
      if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
    }

    // Protect route - Only allow authorized ERP operators and admins
    FutunetGuard.requireErpAccess('erp_operator', function (user, userData) {
      var layout = document.getElementById('billing-layout');
      if (layout) layout.classList.add('is-loaded');

      // Set sidebar user details
      var avatar = document.getElementById('admin-avatar');
      var name = document.getElementById('admin-name');
      var role = document.getElementById('admin-role');
      if (avatar) avatar.textContent = (userData.displayName || '?').charAt(0).toUpperCase();
      if (name) name.textContent = userData.displayName || userData.email || '';

      // Map display role
      var rawRole = userData.role || 'user';
      var displayRole = 'Operador ERP';
      if (rawRole === 'superadmin') displayRole = 'Super Admin';
      else if (rawRole === 'admin' || rawRole === 'erp_admin') displayRole = 'Admin ERP';
      if (role) role.textContent = displayRole;

      // Hide settings tab for operators/non-admins
      var roles = Array.from(new Set([rawRole].concat(Array.isArray(userData.roles) ? userData.roles : [])));
      var activeCompanyCode = window.ERPBillingCore.resolveCompanyCode(
        userData,
        localStorage.getItem('active_company_code') || 'CREATICOS'
      );
      localStorage.setItem('active_company_code', activeCompanyCode);
      sessionStorage.setItem('active_company_code', activeCompanyCode);
      var activeCompany = activeCompanyCode.toLowerCase();
      var tenantAdminRole = activeCompany + '_admin';
      var isUserAdmin = roles.includes('superadmin') ||
                        roles.includes('admin') ||
                        roles.includes('erp_admin') ||
                        roles.includes(tenantAdminRole);

      var settingsBtn = document.getElementById('sidebar-nav-settings');
      var settingsLabel = document.getElementById('sidebar-nav-settings-label');
      if (settingsBtn) {
        settingsBtn.dataset.accessAllowed = isUserAdmin ? 'true' : 'false';
        settingsBtn.style.display = isUserAdmin ? 'flex' : 'none';
      }
      if (settingsLabel) settingsLabel.style.display = isUserAdmin ? 'block' : 'none';

      // Ensure legacy KDS button remains hidden for supported tenants
      var kdsBtn = document.getElementById('sidebar-nav-kds');
      if (kdsBtn) {
        kdsBtn.dataset.accessAllowed = 'false';
        kdsBtn.style.display = 'none';
      }

      // Hide return to global admin button if restricted to tenant
      var backToAdminBtn = document.getElementById('sidebar-nav-back-admin');
      if (backToAdminBtn) {
        var allowAdminBack = !userData.companyCode;
        backToAdminBtn.dataset.accessAllowed = allowAdminBack ? 'true' : 'false';
        backToAdminBtn.style.display = allowAdminBack ? 'flex' : 'none';
      }
      var topBackToAdmin = document.getElementById('sidebar-top-back-admin');
      if (topBackToAdmin) {
        topBackToAdmin.style.display = userData.companyCode ? 'none' : 'block';
      }

      updateNavGroupLabels();

      // Show company switcher for platform superadmins
      if (roles.includes('superadmin') && !userData.companyCode) {
        var switcher = document.getElementById('superadmin-company-switcher');
        var select = document.getElementById('superadmin-company-select');
        if (switcher && select) {
          switcher.style.display = 'block';

          // Set current active value
          var activeCode = (localStorage.getItem('active_company_code') || 'CREATICOS').toUpperCase();
          if (activeCode === 'CREATICOS' || activeCode === 'FUTUNETSRL') {
            select.value = activeCode;
          } else {
            select.value = 'CREATICOS';
            localStorage.setItem('active_company_code', 'CREATICOS');
            sessionStorage.setItem('active_company_code', 'CREATICOS');
          }

          select.addEventListener('change', function () {
            var selected = select.value;
            localStorage.setItem('active_company_code', selected);
            sessionStorage.setItem('active_company_code', selected);
            window.location.reload();
          });
        }
      }

      // Initialize billing modules in dependency order.
      var billingUser = Object.assign({}, userData, {
        uid: user.uid,
        email: user.email || userData.email || ''
      });
      Promise.resolve(ERPBilling.init(billingUser)).then(function () {
        ERPExtensions.init(billingUser);
        if (window.FutunetLoyaltyStaff) {
          try { FutunetLoyaltyStaff.init(billingUser); } catch (error) { console.warn('No se pudo iniciar Fidelidad.', error); }
        }
        return ERPBillingWorkflows.init(billingUser);
      }).catch(function (error) {
        console.error('No se pudieron iniciar todos los módulos de facturación.', error);
      });
    });

    // Sidebar module search
    if (navSearch) {
      navSearch.addEventListener('input', function () {
        var query = this.value.trim().toLocaleLowerCase('es');
        var visibleCount = 0;
        document.querySelectorAll('.admin-nav-item').forEach(function (item) {
          if (item.dataset.accessAllowed === 'false' || item.id === 'sidebar-nav-kds') return;
          var matches = !query || item.textContent.trim().toLocaleLowerCase('es').includes(query);
          item.classList.remove('u-hidden');
          item.style.display = matches ? 'flex' : 'none';
          if (matches) visibleCount += 1;
        });
        if (navEmpty) navEmpty.hidden = visibleCount > 0;
        updateNavGroupLabels();
      });
    }

    // Sidebar Logout button
    var logoutBtn = document.getElementById('btn-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async function () {
        var confirmed = (window.ERPBilling && typeof window.ERPBilling.confirmAction === 'function')
          ? await window.ERPBilling.confirmAction('¿Estás seguro de que deseas cerrar sesión en facturación?', {
              title: 'Cerrar sesión',
              confirmLabel: 'Cerrar sesión',
              tone: 'danger'
            })
          : true;
        if (!confirmed) return;
        try {
          if (window.FutunetAuth && typeof window.FutunetAuth.signOut === 'function') {
            await window.FutunetAuth.signOut();
          } else if (window.FutunetFirebase && window.FutunetFirebase.auth && typeof window.FutunetFirebase.auth.signOut === 'function') {
            await window.FutunetFirebase.auth.signOut();
          }
          if (window.ERPBilling && typeof window.ERPBilling.showToast === 'function') {
            window.ERPBilling.showToast('Sesión cerrada con éxito', 'success');
          }
          setTimeout(function () { window.location.href = 'login.html'; }, 150);
        } catch (err) {
          if (window.ERPBilling && typeof window.ERPBilling.showToast === 'function') {
            window.ERPBilling.showToast('Error al cerrar sesión: ' + (err && err.message ? err.message : 'Error'), 'danger');
          }
        }
      });
    }

    // Sidebar Navigation Tabs
    navItems.forEach(function (item) {
      item.addEventListener('click', function () {
        var target = this.getAttribute('data-nav');
        navItems.forEach(function (i) {
          i.classList.remove('is-active');
          i.removeAttribute('aria-current');
        });
        panels.forEach(function (p) { p.classList.remove('is-active'); });
        this.classList.add('is-active');
        this.setAttribute('aria-current', 'page');

        if (target === 'pos' || target === 'sessions') {
          if (typeof ERPBilling.switchPanel === 'function') {
            ERPBilling.switchPanel('invoices');
          } else {
            var invoicesPanel = document.getElementById('panel-invoices');
            if (invoicesPanel) invoicesPanel.classList.add('is-active');
          }
          ERPBilling.switchSubTab('invoices', target === 'pos' ? 'pos' : 'sessions');
        } else {
          var panel = document.getElementById('panel-' + target);
          if (panel) panel.classList.add('is-active');

          // Trigger special panel load events
          if (target === 'dashboard') {
            ERPBilling.initDashboard();
          } else if (target === 'invoices') {
            ERPBilling.switchSubTab('invoices', 'list');
            ERPBilling.renderInvoicesTable();
          } else if (target === 'clients') {
            ERPBilling.renderClientsTable();
          } else if (target === 'products') {
            ERPBilling.renderProductsTable();
          } else if (target === 'settings') {
            ERPBilling.loadSettingsForm();
          } else if (target === 'commercial') {
            ERPBillingWorkflows.load();
          } else if (target === 'loyalty' && window.FutunetLoyaltyStaff) {
            FutunetLoyaltyStaff.load().catch(function (error) { console.warn('Fidelidad', error); });
          } else if (['alerts', 'receivables', 'purchases', 'banking', 'inventory-audit'].includes(target)) {
            ERPExtensions.load(target);
          }
        }

        // Close mobile sidebar
        closeSidebar();
      });
    });

    if (toggleBtn) toggleBtn.addEventListener('click', openSidebar);
    if (closeBtn) closeBtn.addEventListener('click', closeSidebar);
    if (overlay) overlay.addEventListener('click', closeSidebar);

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && sidebar && sidebar.classList.contains('is-open')) {
        closeSidebar();
      }
      if (event.key === '/' && navSearch && document.activeElement && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        event.preventDefault();
        if (window.innerWidth <= 992) openSidebar();
        navSearch.focus();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFacturacionLayout);
  } else {
    initFacturacionLayout();
  }
})();
