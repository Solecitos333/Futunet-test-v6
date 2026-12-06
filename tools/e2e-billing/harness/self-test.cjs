'use strict';

const assert = require('node:assert/strict');
const { FakeClock } = require('./fake-clock.cjs');
const { createFirestoreDouble, FirestoreTimestamp } = require('./firestore-double.cjs');
const { createBillingEnvironment } = require('./billing-env.cjs');
const { runFullCspAudit } = require('./csp-checks.cjs');

function getSelfTests(executeTestCases) {
  return [
    {
      id: 'ST-01',
      tier: 'self-test',
      feature: 'F0',
      name: 'Firestore FieldValue.serverTimestamp(), increment(), delete(), and Timestamp methods',
      async run() {
        const clock = new FakeClock('2026-11-15T15:30:00.000Z');
        const fsDouble = createFirestoreDouble({ clock });
        const ref = fsDouble.db.collection('creaticos_cash_sessions').doc('sess-1');
        await ref.set({
          openedAt: fsDouble.FieldValue.serverTimestamp(),
          salesCash: 100,
          legacySecret: 'abc'
        });
        await ref.update({
          salesCash: fsDouble.FieldValue.increment(55.5),
          legacySecret: fsDouble.FieldValue.delete()
        });
        const snap = await ref.get();
        const data = snap.data();
        assert.ok(data.openedAt instanceof FirestoreTimestamp);
        assert.equal(data.openedAt.seconds, Math.floor(clock.now() / 1000));
        assert.equal(data.openedAt.toDate().toISOString(), '2026-11-15T15:30:00.000Z');
        assert.equal(data.salesCash, 155.5);
        assert.equal('legacySecret' in data, false);
      }
    },
    {
      id: 'ST-02',
      tier: 'self-test',
      feature: 'F0',
      name: 'Firestore runTransaction rollback on thrown error leaves zero partial writes',
      async run() {
        const fsDouble = createFirestoreDouble();
        await fsDouble.db.collection('creaticos_settings').doc('general').set({ nextInvoiceNum: 1001 });
        await assert.rejects(async () => {
          await fsDouble.db.runTransaction(async tx => {
            const settingsRef = fsDouble.db.collection('creaticos_settings').doc('general');
            await tx.get(settingsRef);
            tx.update(settingsRef, { nextInvoiceNum: 1002 });
            tx.set(fsDouble.db.collection('creaticos_invoices').doc('inv-fail'), { total: 500 });
            throw new Error('Simulated mid-transaction failure');
          });
        }, /Simulated mid-transaction failure/);

        const settingsSnap = await fsDouble.db.collection('creaticos_settings').doc('general').get();
        assert.equal(settingsSnap.data().nextInvoiceNum, 1001);
        const invSnap = await fsDouble.db.collection('creaticos_invoices').doc('inv-fail').get();
        assert.equal(invSnap.exists, false);

        // Concurrent runTransaction optimistic concurrency (OCC) retry: 1001 -> 1003
        await Promise.all([
          fsDouble.db.runTransaction(async tx => {
            const ref = fsDouble.db.collection('creaticos_settings').doc('general');
            const snap = await tx.get(ref);
            await new Promise(resolve => setTimeout(resolve, 10));
            tx.update(ref, { nextInvoiceNum: snap.data().nextInvoiceNum + 1 });
          }),
          fsDouble.db.runTransaction(async tx => {
            const ref = fsDouble.db.collection('creaticos_settings').doc('general');
            const snap = await tx.get(ref);
            await new Promise(resolve => setTimeout(resolve, 10));
            tx.update(ref, { nextInvoiceNum: snap.data().nextInvoiceNum + 1 });
          })
        ]);
        const afterConcurrent = await fsDouble.db.collection('creaticos_settings').doc('general').get();
        assert.equal(afterConcurrent.data().nextInvoiceNum, 1003);
      }
    },
    {
      id: 'ST-03',
      tier: 'self-test',
      feature: 'F0',
      name: 'Firestore batch() commit is atomic and rejects missing update targets cleanly',
      async run() {
        const fsDouble = createFirestoreDouble();
        const batchOk = fsDouble.db.batch();
        batchOk.set(fsDouble.db.collection('creaticos_invoices').doc('inv-1'), { status: 'draft' });
        batchOk.set(fsDouble.db.collection('public_quote_links').doc('tok-1'), { active: true });
        await batchOk.commit();
        assert.equal((await fsDouble.db.collection('creaticos_invoices').doc('inv-1').get()).exists, true);
        assert.equal((await fsDouble.db.collection('public_quote_links').doc('tok-1').get()).exists, true);

        const batchFail = fsDouble.db.batch();
        batchFail.set(fsDouble.db.collection('creaticos_invoices').doc('inv-2'), { status: 'draft' });
        batchFail.update(fsDouble.db.collection('creaticos_invoices').doc('missing-doc'), { status: 'sent' });
        await assert.rejects(() => batchFail.commit(), /No document to update/);
        assert.equal((await fsDouble.db.collection('creaticos_invoices').doc('inv-2').get()).exists, false);
      }
    },
    {
      id: 'ST-04',
      tier: 'self-test',
      feature: 'F0',
      name: 'Firestore query where(in, >=, <=), orderBy, limit, startAfter pagination, and onSnapshot',
      async run() {
        const fsDouble = createFirestoreDouble();
        const coll = fsDouble.db.collection('creaticos_invoices');
        await coll.doc('a').set({ date: '2026-11-01', total: 100, tag: 'x' });
        await coll.doc('b').set({ date: '2026-11-05', total: 200, tag: 'y' });
        await coll.doc('c').set({ date: '2026-11-10', total: 300, tag: 'x' });
        await coll.doc('d').set({ date: '2026-11-15', total: 400, tag: 'z' });

        const rangeSnap = await coll
          .where('date', '>=', '2026-11-02')
          .where('date', '<=', '2026-11-12')
          .orderBy('date', 'asc')
          .get();
        assert.deepEqual(rangeSnap.docs.map(d => d.id), ['b', 'c']);

        const inSnap = await coll.where('tag', 'in', ['x', 'z']).orderBy('total', 'desc').get();
        assert.deepEqual(inSnap.docs.map(d => d.id), ['d', 'c', 'a']);

        const page1 = await coll.orderBy('date', 'asc').limit(2).get();
        assert.deepEqual(page1.docs.map(d => d.id), ['a', 'b']);
        const page2 = await coll.orderBy('date', 'asc').startAfter(page1.docs[1]).limit(2).get();
        assert.deepEqual(page2.docs.map(d => d.id), ['c', 'd']);

        const snapshots = [];
        const unsub = coll.where('tag', '==', 'x').onSnapshot(snap => {
          snapshots.push(snap.docs.map(d => d.id).sort());
        });
        await Promise.resolve();
        await coll.doc('e').set({ date: '2026-11-20', total: 500, tag: 'x' });
        unsub();
        await coll.doc('f').set({ date: '2026-11-21', total: 600, tag: 'x' });
        assert.equal(snapshots.length, 2);
        assert.deepEqual(snapshots[0], ['a', 'c']);
        assert.deepEqual(snapshots[1], ['a', 'c', 'e']);

        // startAfter(cursorSnap) deleted-cursor tie-break on shared orderBy value
        const tieColl = fsDouble.db.collection('creaticos_tie_items');
        await tieColl.doc('t1').set({ grp: 'same', v: 1 });
        await tieColl.doc('t2').set({ grp: 'same', v: 2 });
        await tieColl.doc('t3').set({ grp: 'same', v: 3 });
        const tiePage1 = await tieColl.orderBy('grp', 'asc').limit(2).get();
        assert.deepEqual(tiePage1.docs.map(d => d.id), ['t1', 't2']);
        await tieColl.doc('t2').delete();
        const tiePage2 = await tieColl.orderBy('grp', 'asc').startAfter(tiePage1.docs[1]).limit(2).get();
        assert.deepEqual(tiePage2.docs.map(d => d.id), ['t3']);

        // docRef.onSnapshot error injection
        let docErr = null;
        fsDouble.setReadError('creaticos_invoices', new Error('Simulated doc read error'));
        const unsubDoc = coll.doc('a').onSnapshot(
          () => {},
          err => { docErr = err; }
        );
        await Promise.resolve();
        unsubDoc();
        fsDouble.setReadError('creaticos_invoices', null);
        assert.match(docErr && docErr.message ? docErr.message : '', /Simulated doc read error/);
      }
    },
    {
      id: 'ST-05',
      tier: 'self-test',
      feature: 'F0',
      name: 'Browser doubles: fetch headers + AbortController.abort(), Blob download BOM, html2pdf & print spies',
      async run() {
        const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
        try {
          env.doubles.setFetchRoute('/api/rnc/consulta', async (url, init) => {
            if (url.includes('hang=1')) {
              return { hang: true };
            }
            return { status: 200, json: { ok: true, rnc: '132702077' } };
          });

          const res = await env.win.fetch('https://futunet-backend.onrender.com/api/rnc/consulta?rnc=132702077', {
            headers: { Authorization: 'Bearer tok', 'X-Company-Code': 'CREATICOS' }
          });
          assert.equal(res.status, 200);
          assert.deepEqual(await res.json(), { ok: true, rnc: '132702077' });
          assert.equal(env.fetchCalls()[0].headers.Authorization, 'Bearer tok');
          assert.equal(env.fetchCalls()[0].headers['X-Company-Code'], 'CREATICOS');

          const controller = new env.win.AbortController();
          const pending = env.win.fetch('https://futunet-backend.onrender.com/api/rnc/consulta?hang=1', {
            signal: controller.signal
          });
          controller.abort();
          await assert.rejects(() => pending, err => err && err.name === 'AbortError');
          assert.equal(env.fetchCalls()[1].aborted, true);

          // Blob + createObjectURL + <a download> cross-realm BOM & ArrayBuffer handling
          const bomBytes = new env.win.Uint8Array([0xEF, 0xBB, 0xBF]);
          const ab = new env.win.ArrayBuffer(3);
          new env.win.Uint8Array(ab).set([65, 44, 66]); // "A,B"
          const blob = new env.win.Blob([bomBytes, ab, '\n1,2'], { type: 'text/csv;charset=utf-8;' });
          const blobUrl = env.win.URL.createObjectURL(blob);
          const link = env.win.document.createElement('a');
          link.setAttribute('href', blobUrl);
          link.setAttribute('download', 'test.csv');
          env.win.document.body.appendChild(link);
          link.click();
          link.remove();

          const dls = env.downloads();
          assert.equal(dls.length, 1);
          assert.equal(dls[0].filename, 'test.csv');
          assert.equal(dls[0].text, 'A,B\n1,2');
          assert.equal(dls[0].rawText.charCodeAt(0), 0xFEFF);

          // Real app downloadCSV() preserves UTF-8 BOM without "239,187,191" stringification
          env.dbSeed('creaticos_clients', 'cli-bom', { name: 'Cliente BOM', rnc: '131789452' });
          await env.win.ERPBilling.init(Object.assign({}, env.userData, { uid: env.user.uid, email: env.user.email }));
          env.win.ERPBilling.exportClientsToCSV();
          const allDls = env.downloads();
          const csvDl = allDls[allDls.length - 1];
          assert.equal(csvDl.rawText.charCodeAt(0), 0xFEFF);
          assert.equal(csvDl.text.startsWith('Nombre,RNC/Cédula'), true);

          // html2pdf & window.print spies
          const el = env.win.document.createElement('div');
          el.textContent = 'Factura PDF Demo';
          await env.win.html2pdf().set({ filename: 'demo.pdf' }).from(el).save();
          assert.equal(env.pdfs().length, 1);
          assert.equal(env.pdfs()[0].filename, 'demo.pdf');
          env.win.print();
          assert.equal(env.prints().length, 1);
        } finally {
          env.close();
        }
      }
    },
    {
      id: 'ST-06',
      tier: 'self-test',
      feature: 'F0',
      name: 'FakeClock deterministic localDate & localStorage strict isolation across environments',
      async run() {
        const envA = await createBillingEnvironment({
          companyCode: 'CREATICOS',
          clockTime: '2026-11-20T14:00:00.000Z'
        });
        const envB = await createBillingEnvironment({
          companyCode: 'FUTUNETSRL',
          clockTime: '2026-12-05T14:00:00.000Z'
        });
        try {
          assert.strictEqual(envA.core, envA.win.ERPBillingCore);
          assert.strictEqual(envB.core, envB.win.ERPBillingCore);
          assert.notStrictEqual(envA.core, envB.core);
          // Zero-arg calls must read each environment's FakeClock rather than Node's system Date
          assert.equal(envA.win.ERPBillingCore.toLocalDateInput(), '2026-11-20');
          assert.equal(envB.win.ERPBillingCore.toLocalDateInput(), '2026-12-05');
          envA.clock.advanceDays(3);
          assert.equal(envA.win.ERPBillingCore.toLocalDateInput(), '2026-11-23');
          assert.equal(envA.win.ERPBillingCore.isOverdue('2026-11-22', 100), true);
          assert.equal(envA.win.ERPBillingCore.isOverdue('2026-11-23', 100), false);

          envA.win.localStorage.setItem('isolation_probe', 'only_A');
          assert.equal(envB.win.localStorage.getItem('isolation_probe'), null);
        } finally {
          envA.close();
          envB.close();
        }
      }
    },
    {
      id: 'ST-07',
      tier: 'self-test',
      feature: 'F0',
      name: 'Real DOM [data-erp-click] event delegation through js/billing-events.js on facturacion.html',
      async run() {
        const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
        try {
          const newBtn = env.win.document.querySelector('[data-erp-click*="openNewInvoiceForm"]');
          assert.ok(newBtn, 'facturacion.html must expose [data-erp-click*="openNewInvoiceForm"]');
          env.click(newBtn);
          await env.flushPromises();
          assert.equal(env.$('subtab-invoices-form').classList.contains('is-active'), true);
          assert.equal(env.$('invoice-form-title').textContent.trim(), 'Crear Nueva Factura');

          const csp = runFullCspAudit();
          assert.equal(csp.srcHtml.exists, true);
        } finally {
          env.close();
        }
      }
    },
    {
      id: 'ST-08',
      tier: 'self-test',
      feature: 'F0',
      name: 'Negative-assertion failure detection: runner catches failing assertions accurately',
      async run() {
        const probeSummary = await executeTestCases([
          {
            id: 'PROBE-FAIL',
            tier: 'probe',
            feature: 'F0',
            name: 'Deliberately failing negative-assertion probe',
            async run() {
              assert.equal(2 + 2, 5, 'Intentional negative probe mismatch');
            }
          }
        ]);
        assert.equal(probeSummary.total, 1);
        assert.equal(probeSummary.passed, 0);
        assert.equal(probeSummary.failed, 1);
        assert.equal(probeSummary.results[0].status, 'fail');
        assert.match(probeSummary.results[0].error, /Intentional negative probe mismatch/);
      }
    }
  ];
}

module.exports = {
  getSelfTests
};
