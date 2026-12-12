const { before, after, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, getDoc, getDocs, collection, query, where, orderBy, setDoc, updateDoc, deleteDoc, writeBatch, runTransaction, serverTimestamp, Timestamp } = require('firebase/firestore');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../js/loyalty-core.js');

let env;
let serial = 0;
const autoId = () => String(++serial).padStart(20, 'L');

const profiles = {
  operator: { role: 'futunetsrl_operator', roles: [], companyCode: 'FUTUNETSRL' },
  futadmin: { role: 'futunetsrl_admin', roles: [], companyCode: 'FUTUNETSRL' },
  creaticos: { role: 'creaticos_operator', roles: [], companyCode: 'CREATICOS' },
  customer: { role: 'user', roles: [] },
  other: { role: 'user', roles: [] },
  unverified: { role: 'user', roles: [] },
  admin: { role: 'admin', roles: [] },
  creaticosadmin: { role: 'admin', roles: [], companyCode: 'CREATICOS' },
  creaticoseditor: { role: 'editor', roles: [], companyCode: 'CREATICOS' },
  superadmin: { role: 'superadmin', roles: [] }
};

const dbFor = uid => env.authenticatedContext(uid, { email: uid + '@test.local', email_verified: uid !== 'unverified' }).firestore();

const TODAY = C.visitId('x').slice('visit_x_'.length); // día de negocio actual en RD
const TODAY_ID = uid => C.visitId(uid);
const DAY_MS = 86400000;

async function seed(path, data) {
  await env.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), ...path), data));
}

async function seedProfiles() {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all(Object.entries(profiles).map(([uid, data]) => setDoc(doc(db, 'users', uid), data)));
    await setDoc(doc(db, 'loyalty_settings', 'program'), { ...C.normalizeSettings({}), updatedAt: Timestamp.now(), updatedBy: 'futadmin' });
  });
}

// Factura a crédito de Futunet saldada por el cobro `paymentId` en la fecha indicada.
async function seedPaidInvoice({ invoiceId = 'abc123', clientId = 'c1', linkedUid = 'customer', paidAt = new Date(), dueDate = TODAY, date = '2026-01-01' } = {}) {
  await seed(['futunet_clients', clientId], { name: 'Cliente', rnc: '', phone: '', email: '', address: '', loyaltyUid: linkedUid });
  await seed(['futunet_payments', 'p-' + invoiceId], { invoiceId, amount: 100, timestamp: Timestamp.fromDate(paidAt) });
  await seed(['futunet_invoices', invoiceId], { docType: 'invoice', status: 'paid', date, dueDate, clientId, lastPaymentId: 'p-' + invoiceId });
}

async function seedVoucher({ voucherId = 'v1', uid = 'customer', status = 'approved', at = new Date() } = {}) {
  await seed(['internet_payments', voucherId], { userId: uid, status, amount: 1500, timestamp: Timestamp.fromDate(at) });
}

function enroll(db, uid, cardNumber, memberOverrides = {}, cardOverrides = {}) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'loyalty_members', uid), {
    uid, displayName: uid, email: uid + '@test.local', cardNumber,
    points: 0, lifetimePoints: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    ...memberOverrides
  });
  batch.set(doc(db, 'loyalty_cards', cardNumber), { uid, createdAt: serverTimestamp(), ...cardOverrides });
  return batch.commit();
}

function movement(db, actorUid, { id, uid, type, points, reference = '' }) {
  const mRef = doc(db, 'loyalty_members', uid);
  const tRef = doc(db, 'loyalty_transactions', id);
  return runTransaction(db, async tx => {
    const snap = await tx.get(mRef);
    const member = snap.data();
    const balanceAfter = Number(member.points || 0) + points;
    const earned = points > 0 ? points : 0;
    tx.set(tRef, {
      uid, type, points, balanceAfter,
      reason: type, reference,
      createdBy: actorUid, createdAt: serverTimestamp()
    });
    tx.update(mRef, {
      points: balanceAfter,
      lifetimePoints: Number(member.lifetimePoints || 0) + earned,
      lastTransactionId: id,
      updatedAt: serverTimestamp()
    });
  });
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-futunet-support',
    firestore: { host: '127.0.0.1', port: 8088, rules: fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8') }
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await seedProfiles();
});

after(async () => { if (env) await env.cleanup(); });

test('1. cliente activa su propia tarjeta con saldo 0 y puede leer miembro y tarjeta', async () => {
  const db = dbFor('customer');
  await assertSucceeds(enroll(db, 'customer', 'FTN-ABCD-2345'));
  const memberSnap = await assertSucceeds(getDoc(doc(db, 'loyalty_members', 'customer')));
  assert.equal(memberSnap.data().points, 0);
  const cardSnap = await assertSucceeds(getDoc(doc(db, 'loyalty_cards', 'FTN-ABCD-2345')));
  assert.equal(cardSnap.data().uid, 'customer');
});

test('2. activación rechaza saldo inicial, suplantación, usuario sin verificar y formato de tarjeta inválido', async () => {
  await assertFails(enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345', { points: 100 }));
  await assertFails(enroll(dbFor('customer'), 'other', 'FTN-ABCD-2345'));
  await assertFails(enroll(dbFor('unverified'), 'unverified', 'FTN-BCDE-2345'));
  await assertFails(enroll(dbFor('customer'), 'customer', 'FTN-01IO-ABCD'));
  await assertFails(enroll(dbFor('customer'), 'customer', 'INVALID-CARD'));
});

test('3. rechaza segunda tarjeta para el mismo cliente y reutilización de tarjeta por otro usuario', async () => {
  await assertSucceeds(enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345'));
  await assertFails(enroll(dbFor('customer'), 'customer', 'FTN-WXYZ-6789'));
  await assertFails(enroll(dbFor('other'), 'other', 'FTN-ABCD-2345'));
});

test('4. cliente no puede modificar sus propios puntos ni crear movimientos para sí mismo', async () => {
  const db = dbFor('customer');
  await enroll(db, 'customer', 'FTN-ABCD-2345');
  await assertFails(updateDoc(doc(db, 'loyalty_members', 'customer'), { points: 500, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, 'loyalty_transactions', autoId()), {
    uid: 'customer', type: 'redeem', points: -10, balanceAfter: 0,
    reason: 'self', reference: '', createdBy: 'customer', createdAt: serverTimestamp()
  }));
  await assertFails(movement(db, 'customer', { id: TODAY_ID('customer'), uid: 'customer', type: 'visit', points: 10 }));
});

test('5. otro usuario no puede leer miembro ni transacciones ajenas; operador sí puede leer', async () => {
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  const txId = TODAY_ID('customer');
  await movement(dbFor('operator'), 'operator', { id: txId, uid: 'customer', type: 'visit', points: 10 });
  await assertFails(getDoc(doc(dbFor('other'), 'loyalty_members', 'customer')));
  await assertFails(getDoc(doc(dbFor('other'), 'loyalty_transactions', txId)));
  await assertSucceeds(getDoc(doc(dbFor('operator'), 'loyalty_members', 'customer')));
  await assertSucceeds(getDoc(doc(dbFor('operator'), 'loyalty_transactions', txId)));
});

test('6. operador registra visita con ID determinista; repetir ID falla; visita con ID aleatorio falla', async () => {
  const op = dbFor('operator');
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  const vId = TODAY_ID('customer');
  assert.equal(vId, 'visit_customer_' + TODAY);
  await assertSucceeds(movement(op, 'operator', { id: vId, uid: 'customer', type: 'visit', points: 10 }));
  await assertFails(movement(op, 'operator', { id: vId, uid: 'customer', type: 'visit', points: 10 }));
  await assertFails(movement(op, 'operator', { id: autoId(), uid: 'customer', type: 'visit', points: 10 }));
  // Otro día (para sumar varias visitas hoy) o puntos distintos a los configurados: rechazado.
  await assertFails(movement(op, 'operator', { id: C.visitId('customer', new Date(Date.now() - DAY_MS)), uid: 'customer', type: 'visit', points: 10 }));
  await assertFails(movement(op, 'operator', { id: C.visitId('customer', new Date(Date.now() + DAY_MS)), uid: 'customer', type: 'visit', points: 10 }));
});

test('6b. visitas: puntos distintos a la configuración, programa desactivado o sin configurar fallan', async () => {
  const op = dbFor('operator');
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  await assertFails(movement(op, 'operator', { id: TODAY_ID('customer'), uid: 'customer', type: 'visit', points: 500 }));
  await seed(['loyalty_settings', 'program'], { ...C.normalizeSettings({ enabled: false }), updatedAt: Timestamp.now(), updatedBy: 'futadmin' });
  await assertFails(movement(op, 'operator', { id: TODAY_ID('customer'), uid: 'customer', type: 'visit', points: 10 }));
  await env.withSecurityRulesDisabled(async context => deleteDoc(doc(context.firestore(), 'loyalty_settings', 'program')));
  await assertFails(movement(op, 'operator', { id: TODAY_ID('customer'), uid: 'customer', type: 'visit', points: 10 }));
});

test('7. operador acredita mensualidad de internet y factura a tiempo con origen verificable', async () => {
  const op = dbFor('operator');
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  const voucherAt = new Date(Date.UTC(2026, 11, 10, 15));
  await seedVoucher({ at: voucherAt });
  await seedPaidInvoice();
  const netId = C.internetAwardId('customer', C.internetOnTimePeriod(voucherAt, false));
  const invId = C.invoiceAwardId('FUTUNETSRL', 'abc123');
  assert.equal(netId, 'net_customer_2026-12');
  assert.equal(invId, 'inv_FUTUNETSRL_abc123');
  await assertSucceeds(movement(op, 'operator', { id: netId, uid: 'customer', type: 'ontime_internet', points: 100, reference: 'v1' }));
  await assertSucceeds(movement(op, 'operator', { id: invId, uid: 'customer', type: 'ontime_invoice', points: 100, reference: 'abc123' }));
  const snap = await getDoc(doc(op, 'loyalty_members', 'customer'));
  assert.equal(snap.data().points, 200);
  assert.equal(snap.data().lifetimePoints, 200);
});

test('7b. premios sin origen válido fallan: factura inexistente, tardía, de otro cliente o comprobante ajeno', async () => {
  const op = dbFor('operator');
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  const award = (invoiceId) => movement(op, 'operator', { id: C.invoiceAwardId('FUTUNETSRL', invoiceId), uid: 'customer', type: 'ontime_invoice', points: 100, reference: invoiceId });
  await assertFails(award('noexiste'));
  await seedPaidInvoice({ invoiceId: 'tarde', dueDate: '2026-01-05', date: '2026-01-01', paidAt: new Date(Date.UTC(2026, 0, 6, 15)) });
  await assertFails(award('tarde'));
  await seedPaidInvoice({ invoiceId: 'ajena', clientId: 'c2', linkedUid: 'other' });
  await assertFails(award('ajena'));
  await seedPaidInvoice({ invoiceId: 'contado', date: TODAY, dueDate: TODAY });
  await assertFails(award('contado'));
  // Pagada el día del vencimiento a las 23:30 en RD (03:30Z del día siguiente): sí cuenta.
  await seedPaidInvoice({ invoiceId: 'justo', dueDate: '2026-03-10', date: '2026-03-01', paidAt: new Date(Date.UTC(2026, 2, 11, 3, 30)) });
  await assertSucceeds(award('justo'));
  // Referencia que no coincide con el ID del premio.
  await seedPaidInvoice({ invoiceId: 'otra' });
  await assertFails(movement(op, 'operator', { id: C.invoiceAwardId('FUTUNETSRL', 'inventada'), uid: 'customer', type: 'ontime_invoice', points: 100, reference: 'otra' }));

  const voucherAt = new Date(Date.UTC(2026, 10, 20, 15));
  await seedVoucher({ voucherId: 'vpend', status: 'pending', at: voucherAt });
  await seedVoucher({ voucherId: 'votro', uid: 'other', at: voucherAt });
  await seedVoucher({ voucherId: 'vnov', at: voucherAt });
  const net = (voucherId, period) => movement(op, 'operator', { id: C.internetAwardId('customer', period), uid: 'customer', type: 'ontime_internet', points: 100, reference: voucherId });
  await assertFails(net('vpend', '2026-11'));
  await assertFails(net('votro', '2026-11'));
  await assertFails(net('vnov', '2026-12'), 'el mes del premio debe ser el del comprobante');
  await assertSucceeds(net('vnov', '2026-11'));
});

test('8. canje con puntos negativos e ID de 20 caracteres funciona si hay saldo; saldo negativo falla', async () => {
  const op = dbFor('operator');
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  await seedVoucher({ at: new Date(Date.UTC(2026, 11, 10, 15)) });
  await movement(op, 'operator', { id: C.internetAwardId('customer', '2026-12'), uid: 'customer', type: 'ontime_internet', points: 100, reference: 'v1' });
  await assertSucceeds(movement(op, 'operator', { id: autoId(), uid: 'customer', type: 'redeem', points: -60, reference: 'premio' }));
  const snap = await getDoc(doc(op, 'loyalty_members', 'customer'));
  assert.equal(snap.data().points, 40);
  assert.equal(snap.data().lifetimePoints, 100);
  await assertFails(movement(op, 'operator', { id: autoId(), uid: 'customer', type: 'redeem', points: -50, reference: 'premio' }));
  await assertFails(movement(op, 'operator', { id: autoId(), uid: 'customer', type: 'redeem', points: -10 }), 'canje sin premio de referencia');
});

test('9. rechaza lote manual con delta de puntos o lifetimePoints inconsistente con la transacción', async () => {
  const op = dbFor('operator');
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');

  const tx1 = TODAY_ID('customer');
  const badDelta = writeBatch(op);
  badDelta.set(doc(op, 'loyalty_transactions', tx1), {
    uid: 'customer', type: 'visit', points: 10, balanceAfter: 50,
    reason: 'visit', reference: '', createdBy: 'operator', createdAt: serverTimestamp()
  });
  badDelta.update(doc(op, 'loyalty_members', 'customer'), {
    points: 50, lifetimePoints: 10, lastTransactionId: tx1, updatedAt: serverTimestamp()
  });
  await assertFails(badDelta.commit());

  const tx2 = TODAY_ID('customer');
  const badLifetime = writeBatch(op);
  badLifetime.set(doc(op, 'loyalty_transactions', tx2), {
    uid: 'customer', type: 'visit', points: 10, balanceAfter: 10,
    reason: 'visit', reference: '', createdBy: 'operator', createdAt: serverTimestamp()
  });
  badLifetime.update(doc(op, 'loyalty_members', 'customer'), {
    points: 10, lifetimePoints: 25, lastTransactionId: tx2, updatedAt: serverTimestamp()
  });
  await assertFails(badLifetime.commit());
});

test('10. ajuste manual falla para operador y funciona para futadmin', async () => {
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  await assertFails(movement(dbFor('operator'), 'operator', { id: autoId(), uid: 'customer', type: 'adjust', points: 25 }));
  await assertSucceeds(movement(dbFor('futadmin'), 'futadmin', { id: autoId(), uid: 'customer', type: 'adjust', points: 25 }));
});

test('11. operador de otra empresa (creaticos) no puede aplicar movimientos de fidelidad', async () => {
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  await assertFails(movement(dbFor('creaticos'), 'creaticos', {
    id: TODAY_ID('customer'), uid: 'customer', type: 'visit', points: 10
  }));
});

test('11b. admin o editor de otra empresa no ve ni configura la fidelidad de Futunet', async () => {
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  for (const uid of ['creaticosadmin', 'creaticoseditor']) {
    await assertFails(getDoc(doc(dbFor(uid), 'loyalty_members', 'customer')));
    await assertFails(getDoc(doc(dbFor(uid), 'loyalty_cards', 'FTN-ABCD-2345')));
    await assertFails(movement(dbFor(uid), uid, { id: TODAY_ID('customer'), uid: 'customer', type: 'visit', points: 10 }));
  }
  await assertFails(setDoc(doc(dbFor('creaticosadmin'), 'loyalty_settings', 'program'), { ...C.normalizeSettings({}), updatedAt: serverTimestamp(), updatedBy: 'creaticosadmin' }));
  // El personal de plataforma (sin empresa) sí opera.
  await assertSucceeds(getDoc(doc(dbFor('admin'), 'loyalty_members', 'customer')));
  await assertSucceeds(movement(dbFor('admin'), 'admin', { id: TODAY_ID('customer'), uid: 'customer', type: 'visit', points: 10 }));
});

test('12. las transacciones son inmutables incluso para futadmin', async () => {
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  const txId = TODAY_ID('customer');
  await movement(dbFor('operator'), 'operator', { id: txId, uid: 'customer', type: 'visit', points: 10 });
  await assertFails(updateDoc(doc(dbFor('futadmin'), 'loyalty_transactions', txId), { points: 999 }));
  await assertFails(deleteDoc(doc(dbFor('futadmin'), 'loyalty_transactions', txId)));
});

test('13. operador vincula cliente de facturación; cliente no puede; campos extra fallan', async () => {
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  await assertSucceeds(updateDoc(doc(dbFor('operator'), 'loyalty_members', 'customer'), {
    billingClientId: 'c1', billingCompanyCode: 'FUTUNETSRL', updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(dbFor('customer'), 'loyalty_members', 'customer'), {
    billingClientId: 'c2', billingCompanyCode: 'FUTUNETSRL', updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(dbFor('operator'), 'loyalty_members', 'customer'), {
    billingClientId: 'c3', billingCompanyCode: 'FUTUNETSRL', points: 999, updatedAt: serverTimestamp()
  }));
});

test('14. loyalty_settings/program: lectura autenticada; solo admin escribe; otro ID falla', async () => {
  const valid = { ...C.normalizeSettings({}), updatedAt: serverTimestamp(), updatedBy: 'futadmin' };
  await assertSucceeds(setDoc(doc(dbFor('futadmin'), 'loyalty_settings', 'program'), valid));
  await assertSucceeds(getDoc(doc(dbFor('customer'), 'loyalty_settings', 'program')));
  await assertFails(setDoc(doc(dbFor('operator'), 'loyalty_settings', 'program'), {
    ...C.normalizeSettings({}), updatedAt: serverTimestamp(), updatedBy: 'operator'
  }));
  await assertFails(setDoc(doc(dbFor('futadmin'), 'loyalty_settings', 'other'), valid));
});

test('15. consulta de transacciones por uid propio funciona; consultar uid ajeno falla', async () => {
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  await enroll(dbFor('other'), 'other', 'FTN-WXYZ-6789');
  await movement(dbFor('operator'), 'operator', { id: TODAY_ID('customer'), uid: 'customer', type: 'visit', points: 10 });
  await movement(dbFor('operator'), 'operator', { id: TODAY_ID('other'), uid: 'other', type: 'visit', points: 10 });

  const ownQuery = query(collection(dbFor('customer'), 'loyalty_transactions'), where('uid', '==', 'customer'), orderBy('createdAt', 'desc'));
  const otherQuery = query(collection(dbFor('customer'), 'loyalty_transactions'), where('uid', '==', 'other'), orderBy('createdAt', 'desc'));
  const snap = await assertSucceeds(getDocs(ownQuery));
  assert.equal(snap.size, 1);
  await assertFails(getDocs(otherQuery));
});

test('16. flujo real: el personal comprueba movimientos y tarjetas inexistentes sin error de permisos', async () => {
  const op = dbFor('operator');
  await enroll(dbFor('customer'), 'customer', 'FTN-ABCD-2345');
  const missingCard = await assertSucceeds(getDoc(doc(op, 'loyalty_cards', 'FTN-ZZZZ-9999')));
  assert.equal(missingCard.exists(), false);
  await assertSucceeds(getDoc(doc(op, 'loyalty_cards', 'FTN-ABCD-2345')));
  await assertFails(getDoc(doc(dbFor('other'), 'loyalty_cards', 'FTN-ABCD-2345')));
  // Igual que applyMovement en js/loyalty-service.js: lee miembro y movimiento antes de escribir.
  const id = TODAY_ID('customer');
  const mRef = doc(op, 'loyalty_members', 'customer');
  const tRef = doc(op, 'loyalty_transactions', id);
  await assertSucceeds(runTransaction(op, async tx => {
    const member = (await tx.get(mRef)).data();
    const existing = await tx.get(tRef);
    assert.equal(existing.exists(), false);
    tx.set(tRef, { uid: 'customer', type: 'visit', points: 10, balanceAfter: member.points + 10, reason: 'Visita', reference: '', createdBy: 'operator', createdAt: serverTimestamp() });
    tx.update(mRef, { points: member.points + 10, lifetimePoints: member.lifetimePoints + 10, lastTransactionId: id, updatedAt: serverTimestamp() });
  }));
});
