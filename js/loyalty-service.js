/**
 * Futunet Fidelidad — acceso a Firestore (SDK compat).
 * Colecciones:
 *   loyalty_settings/program        configuración (puntos, niveles, premios)
 *   loyalty_members/{uid}           tarjeta y saldo del cliente
 *   loyalty_cards/{cardNumber}      índice tarjeta → uid (garantiza números únicos)
 *   loyalty_transactions/{id}       movimientos inmutables; los IDs deterministas evitan duplicados
 */
window.FutunetLoyalty = (function () {
  'use strict';

  const Core = window.FutunetLoyaltyCore;
  if (!Core) throw new Error('No se pudo cargar el núcleo de fidelidad.');

  const SETTINGS_PATH = ['loyalty_settings', 'program'];
  let settingsCache = null;

  function db() { return window.FutunetFirebase.db; }
  function serverTime() { return firebase.firestore.FieldValue.serverTimestamp(); }
  function currentUid() {
    const user = firebase.auth().currentUser;
    if (!user) throw new Error('La sesión expiró. Inicia sesión nuevamente.');
    return user.uid;
  }

  function memberRef(uid) { return db().collection('loyalty_members').doc(uid); }
  function cardRef(cardNumber) { return db().collection('loyalty_cards').doc(cardNumber); }
  function txRef(id) {
    const col = db().collection('loyalty_transactions');
    return id ? col.doc(id) : col.doc();
  }

  /**
   * Lee la configuración. Si el documento no existe aún, se muestran los valores por defecto
   * con `saved: false`: las reglas no aceptan acumulaciones hasta que un administrador la guarde.
   * Si la lectura falla, se lanza el error (no se asume un programa activo).
   */
  async function loadSettings(force) {
    if (settingsCache && !force) return settingsCache;
    const snap = await db().collection(SETTINGS_PATH[0]).doc(SETTINGS_PATH[1]).get();
    settingsCache = Object.assign(Core.normalizeSettings(snap.exists ? snap.data() : {}), { saved: snap.exists });
    return settingsCache;
  }

  async function saveSettings(raw) {
    const settings = Core.normalizeSettings(raw);
    await db().collection(SETTINGS_PATH[0]).doc(SETTINGS_PATH[1]).set(Object.assign({}, settings, {
      updatedAt: serverTime(),
      updatedBy: currentUid()
    }));
    settingsCache = Object.assign({}, settings, { saved: true });
    return settingsCache;
  }

  async function getMember(uid) {
    const snap = await memberRef(uid).get();
    return snap.exists ? Object.assign({ id: snap.id }, snap.data()) : null;
  }

  /** El propio cliente activa su tarjeta. Reintenta si el número aleatorio ya existe. */
  async function enroll(profile) {
    const uid = currentUid();
    const existing = await getMember(uid);
    if (existing) return existing;
    const displayName = String(profile && profile.displayName || '').trim().slice(0, 100) || 'Cliente Futunet';
    const email = String(profile && profile.email || '').trim().slice(0, 150);
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const cardNumber = Core.generateCardNumber(max => {
        const buffer = new Uint32Array(1);
        crypto.getRandomValues(buffer);
        return buffer[0] % max;
      });
      const batch = db().batch();
      batch.set(memberRef(uid), {
        uid, displayName, email, cardNumber,
        points: 0, lifetimePoints: 0,
        createdAt: serverTime(), updatedAt: serverTime()
      });
      batch.set(cardRef(cardNumber), { uid, createdAt: serverTime() });
      try {
        await batch.commit();
        return getMember(uid);
      } catch (error) {
        lastError = error;
        if (error && error.code !== 'permission-denied') break;
      }
    }
    throw lastError || new Error('No se pudo activar la tarjeta.');
  }

  async function findMemberByCard(input) {
    const cardNumber = Core.normalizeCardNumber(input);
    if (!cardNumber) throw new Error('El número de tarjeta no es válido (formato FTN-XXXX-XXXX).');
    const cardSnap = await cardRef(cardNumber).get();
    if (!cardSnap.exists) throw new Error('No existe una tarjeta con ese número.');
    const member = await getMember(cardSnap.data().uid);
    if (!member) throw new Error('La tarjeta no tiene un cliente asociado.');
    return member;
  }

  async function listTransactions(uid, limit) {
    const snap = await db().collection('loyalty_transactions')
      .where('uid', '==', uid)
      .orderBy('createdAt', 'desc')
      .limit(limit || 20)
      .get();
    return snap.docs.map(doc => Object.assign({ id: doc.id }, doc.data()));
  }

  /**
   * Aplica un movimiento de puntos de forma atómica.
   * Si `id` ya existe, no hace nada y devuelve { skipped: true } (idempotente).
   */
  async function applyMovement(movement) {
    const uid = movement.uid;
    const points = Math.trunc(Number(movement.points) || 0);
    if (!uid) throw new Error('Falta el cliente.');
    if (!points) throw new Error('El movimiento no tiene puntos.');
    if (Math.abs(points) > Core.MAX_POINTS_PER_MOVEMENT) throw new Error('El movimiento excede el máximo permitido.');
    const actor = currentUid();
    const mRef = memberRef(uid);
    const tRef = txRef(movement.id);

    return db().runTransaction(async transaction => {
      const memberSnap = await transaction.get(mRef);
      if (!memberSnap.exists) throw new Error('El cliente no tiene tarjeta de fidelidad.');
      if (movement.id) {
        const existing = await transaction.get(tRef);
        if (existing.exists) return { skipped: true, id: tRef.id };
      }
      const member = memberSnap.data();
      const balance = Number(member.points || 0);
      const newBalance = balance + points;
      if (newBalance < 0) throw new Error(`Saldo insuficiente: tiene ${balance} puntos.`);
      const earned = points > 0 ? points : 0;

      transaction.set(tRef, {
        uid,
        type: movement.type,
        points,
        balanceAfter: newBalance,
        reason: String(movement.reason || Core.describeTransaction(movement.type)).slice(0, 200),
        reference: String(movement.reference || '').slice(0, 120),
        createdBy: actor,
        createdAt: serverTime()
      });
      const update = {
        points: newBalance,
        lifetimePoints: Number(member.lifetimePoints || 0) + earned,
        lastTransactionId: tRef.id,
        updatedAt: serverTime()
      };
      transaction.update(mRef, update);
      return { skipped: false, id: tRef.id, points, balance: newBalance };
    });
  }

  /**
   * Revisa una factura de Futunet recién saldada y otorga puntos si el cobro que la saldó
   * se hizo hasta el día de vencimiento (según la hora del cobro guardada por el servidor).
   */
  async function awardOnTimeInvoice(options) {
    const settings = await loadSettings(true);
    if (!settings.saved || !settings.enabled || !settings.pointsOnTimeInvoice) return { skipped: true, reason: 'disabled' };
    const { companyCode, invoiceId } = options;
    if (companyCode !== 'FUTUNETSRL') return { skipped: true, reason: 'tenant' };
    const invoiceSnap = await db().collection('futunet_invoices').doc(invoiceId).get();
    if (!invoiceSnap.exists) return { skipped: true, reason: 'missing-invoice' };
    const invoice = invoiceSnap.data();
    if (!invoice.lastPaymentId) return { skipped: true, reason: 'no-payment' };
    const paymentSnap = await db().collection('futunet_payments').doc(invoice.lastPaymentId).get();
    const payment = paymentSnap.exists ? paymentSnap.data() : null;
    if (!payment || payment.invoiceId !== invoiceId || !payment.timestamp) return { skipped: true, reason: 'no-payment' };
    if (!Core.isInvoicePaidOnTime(invoice, payment.timestamp)) return { skipped: true, reason: 'not-on-time' };
    if (!invoice.clientId || invoice.clientId === 'custom') return { skipped: true, reason: 'no-client' };
    const clientSnap = await db().collection('futunet_clients').doc(invoice.clientId).get();
    const loyaltyUid = clientSnap.exists ? clientSnap.data().loyaltyUid : '';
    if (!loyaltyUid) return { skipped: true, reason: 'not-linked' };
    const result = await applyMovement({
      id: Core.invoiceAwardId(companyCode, invoiceId),
      uid: loyaltyUid,
      type: 'ontime_invoice',
      points: settings.pointsOnTimeInvoice,
      reason: `Factura ${invoice.invoiceNumber || invoiceId} pagada a tiempo`,
      reference: invoiceId
    });
    return Object.assign({ clientName: invoice.clientName || '' }, result);
  }

  /** Otorga los puntos de la mensualidad de internet al aprobar el comprobante. */
  async function awardOnTimeInternet(options) {
    const settings = await loadSettings(true);
    if (!settings.saved || !settings.enabled || !settings.pointsOnTimeInternet) return { skipped: true, reason: 'disabled' };
    const period = Core.internetOnTimePeriod(options.submittedAt, options.wasSuspended);
    if (!period) return { skipped: true, reason: 'not-on-time' };
    const member = await getMember(options.uid);
    if (!member) return { skipped: true, reason: 'no-card' };
    return applyMovement({
      id: Core.internetAwardId(options.uid, period),
      uid: options.uid,
      type: 'ontime_internet',
      points: settings.pointsOnTimeInternet,
      reason: `Mensualidad de internet ${period} pagada a tiempo`,
      reference: options.paymentId || ''
    });
  }

  async function registerVisit(uid) {
    const settings = await loadSettings(true);
    if (!settings.saved) throw new Error('Un administrador debe guardar la configuración del programa antes de sumar puntos.');
    if (!settings.enabled || !settings.pointsPerVisit) throw new Error('Los puntos por visita están desactivados.');
    const result = await applyMovement({
      id: Core.visitId(uid, new Date()),
      uid,
      type: 'visit',
      points: settings.pointsPerVisit,
      reason: 'Visita a la tienda'
    });
    if (result.skipped) throw new Error('Este cliente ya recibió los puntos de visita de hoy.');
    return result;
  }

  async function redeem(uid, rewardId) {
    const settings = await loadSettings(true);
    const reward = settings.rewards.find(item => item.id === rewardId);
    if (!reward || !reward.active) throw new Error('Ese premio ya no está disponible.');
    return applyMovement({
      uid,
      type: 'redeem',
      points: -reward.cost,
      reason: `Canje: ${reward.name}`,
      reference: reward.id
    });
  }

  async function adjust(uid, points, reason) {
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 3) throw new Error('Escribe el motivo del ajuste.');
    return applyMovement({ uid, type: 'adjust', points, reason: `Ajuste: ${cleanReason}` });
  }

  /**
   * Vincula la tarjeta con un cliente de facturación para premiar sus pagos a tiempo.
   * Si la tarjeta estaba vinculada a otro cliente, ese vínculo se retira.
   */
  async function linkBillingClient(uid, clientCollection, clientId, companyCode) {
    const member = await getMember(uid);
    if (!member) throw new Error('El cliente no tiene tarjeta de fidelidad.');
    const batch = db().batch();
    if (member.billingClientId && member.billingClientId !== clientId && member.billingCompanyCode === companyCode) {
      const previousRef = db().collection(clientCollection).doc(member.billingClientId);
      const previous = await previousRef.get();
      if (previous.exists && previous.data().loyaltyUid === uid) {
        batch.update(previousRef, { loyaltyUid: '', loyaltyCardNumber: '' });
      }
    }
    batch.update(db().collection(clientCollection).doc(clientId), {
      loyaltyUid: uid,
      loyaltyCardNumber: member.cardNumber
    });
    batch.update(memberRef(uid), {
      billingClientId: clientId,
      billingCompanyCode: companyCode,
      updatedAt: serverTime()
    });
    await batch.commit();
  }

  return {
    core: Core,
    loadSettings,
    saveSettings,
    getMember,
    enroll,
    findMemberByCard,
    listTransactions,
    applyMovement,
    awardOnTimeInvoice,
    awardOnTimeInternet,
    registerVisit,
    redeem,
    adjust,
    linkBillingClient
  };
})();
