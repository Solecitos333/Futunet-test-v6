// Datos desechables para tools/loyalty-preview.html; solo se conecta a los emuladores locales.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8088';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9098';
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const app = initializeApp({ projectId: 'demo-futunet-support' });

function localDate(offsetDays) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

(async () => {
  const db = getFirestore();
  const accounts = [
    ['loyaltycustomer', 'cliente@loyalty.test', 'María Fernández', { role: 'user', roles: [] }],
    ['loyaltystaff', 'caja@loyalty.test', 'Caja Futunet', { role: 'futunetsrl_admin', roles: [], companyCode: 'FUTUNETSRL' }]
  ];
  for (const [uid, email, displayName, profile] of accounts) {
    try { await getAuth().createUser({ uid, email, password: 'local-preview-only', emailVerified: true, displayName }); }
    catch (e) { if (e.code !== 'auth/uid-already-exists') throw e; }
    await db.collection('users').doc(uid).set({ ...profile, displayName, email, status: 'active' });
  }
  // Cliente de facturación y una factura a crédito ya saldada antes del vencimiento.
  await db.collection('futunet_clients').doc('cliente-maria').set({
    name: 'María Fernández', rnc: '00112345678', phone: '809-555-0101', email: 'cliente@loyalty.test', address: 'Santiago'
  });
  await db.collection('futunet_payments').doc('cobro-demo').set({
    invoiceId: 'factura-demo', amount: 2500, method: 'Transferencia', companyCode: 'FUTUNETSRL', timestamp: new Date()
  });
  await db.collection('futunet_invoices').doc('factura-demo').set({
    docType: 'invoice', status: 'paid', invoiceNumber: 'FAC-0001', clientId: 'cliente-maria', clientName: 'María Fernández',
    date: localDate(-10), dueDate: localDate(5), netTotal: 2500, paidAmount: 2500, companyCode: 'FUTUNETSRL', lastPaymentId: 'cobro-demo'
  });
  console.log('Cuentas ficticias de fidelidad preparadas en los emuladores locales.');
  await deleteApp(app);
})().catch(error => { console.error(error); process.exitCode = 1; });
