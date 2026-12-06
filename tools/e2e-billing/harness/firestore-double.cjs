'use strict';

const FIELD_VALUE_TAG = Symbol('FirestoreFieldValue');
const SERVER_TIMESTAMP = Symbol('serverTimestamp');
const DELETE_FIELD = Symbol('deleteField');
const INCREMENT_KIND = Symbol('increment');

function isDateLike(val) {
  return val instanceof Date || Object.prototype.toString.call(val) === '[object Date]';
}

function isPlainObject(val) {
  if (!val || typeof val !== 'object') return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

class FirestoreTimestamp {
  constructor(seconds, nanoseconds = 0) {
    this.seconds = Math.floor(Number(seconds) || 0);
    this.nanoseconds = Math.floor(Number(nanoseconds) || 0);
  }

  toDate() {
    return new Date(this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6));
  }

  toMillis() {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }

  valueOf() {
    return this.toMillis();
  }

  isEqual(other) {
    return Boolean(other && other.seconds === this.seconds && other.nanoseconds === this.nanoseconds);
  }

  static fromMillis(ms) {
    const num = Number(ms) || 0;
    const seconds = Math.floor(num / 1000);
    const nanoseconds = Math.floor((num - seconds * 1000) * 1e6);
    return new FirestoreTimestamp(seconds, nanoseconds);
  }

  static fromDate(date) {
    return FirestoreTimestamp.fromMillis(date.getTime());
  }
}

function createFieldValue(clock) {
  return {
    serverTimestamp() {
      return { [FIELD_VALUE_TAG]: SERVER_TIMESTAMP };
    },
    increment(delta) {
      return { [FIELD_VALUE_TAG]: INCREMENT_KIND, delta: Number(delta) || 0 };
    },
    delete() {
      return { [FIELD_VALUE_TAG]: DELETE_FIELD };
    },
    _clock: clock
  };
}

function cloneStoredValue(val) {
  if (val === null || val === undefined || typeof val !== 'object') {
    return val;
  }
  if (val[FIELD_VALUE_TAG]) {
    return { ...val };
  }
  if (val instanceof FirestoreTimestamp || (typeof val.toMillis === 'function' && typeof val.seconds === 'number')) {
    return new FirestoreTimestamp(val.seconds, val.nanoseconds || 0);
  }
  if (isDateLike(val)) {
    return FirestoreTimestamp.fromMillis(val.getTime());
  }
  if (Array.isArray(val)) {
    return val.map(item => cloneStoredValue(item));
  }
  const out = {};
  for (const key of Object.keys(val)) {
    out[key] = cloneStoredValue(val[key]);
  }
  return out;
}

function getFieldByPath(obj, fieldPath) {
  if (!obj || typeof obj !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, fieldPath)) return obj[fieldPath];
  const parts = String(fieldPath).split('.');
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

function setFieldByPath(obj, fieldPath, value) {
  const parts = String(fieldPath).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (!cur[key] || typeof cur[key] !== 'object' || Array.isArray(cur[key])) {
      cur[key] = {};
    }
    cur = cur[key];
  }
  cur[parts[parts.length - 1]] = value;
}

function deleteFieldByPath(obj, fieldPath) {
  const parts = String(fieldPath).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (!cur[key] || typeof cur[key] !== 'object') return;
    cur = cur[key];
  }
  delete cur[parts[parts.length - 1]];
}

function resolvePayloadValue(val, existingVal, clock) {
  if (val && typeof val === 'object' && val[FIELD_VALUE_TAG]) {
    const kind = val[FIELD_VALUE_TAG];
    if (kind === SERVER_TIMESTAMP) {
      return FirestoreTimestamp.fromMillis(clock ? clock.now() : Date.now());
    }
    if (kind === INCREMENT_KIND) {
      const base = Number(existingVal || 0);
      return Math.round((base + val.delta) * 1e9) / 1e9;
    }
    if (kind === DELETE_FIELD) {
      return DELETE_FIELD;
    }
  }
  if (val === null || val === undefined || typeof val !== 'object') {
    return val;
  }
  if (val instanceof FirestoreTimestamp || (typeof val.toMillis === 'function' && typeof val.seconds === 'number')) {
    return new FirestoreTimestamp(val.seconds, val.nanoseconds || 0);
  }
  if (isDateLike(val)) {
    return FirestoreTimestamp.fromMillis(val.getTime());
  }
  if (Array.isArray(val)) {
    return val.map(item => resolvePayloadValue(item, undefined, clock));
  }
  const out = {};
  for (const key of Object.keys(val)) {
    const resolved = resolvePayloadValue(
      val[key],
      existingVal && typeof existingVal === 'object' ? existingVal[key] : undefined,
      clock
    );
    if (resolved !== DELETE_FIELD) {
      out[key] = resolved;
    }
  }
  return out;
}

function applyDocumentWrite(existingDoc, incoming, { merge = false, isUpdate = false, clock = null } = {}) {
  const base = (merge || isUpdate) && existingDoc ? cloneStoredValue(existingDoc) : {};
  const source = incoming && typeof incoming === 'object' ? incoming : {};

  for (const key of Object.keys(source)) {
    const rawVal = source[key];
    if (isUpdate && key.includes('.')) {
      const currentVal = getFieldByPath(base, key);
      const resolved = resolvePayloadValue(rawVal, currentVal, clock);
      if (resolved === DELETE_FIELD) {
        deleteFieldByPath(base, key);
      } else {
        setFieldByPath(base, key, resolved);
      }
    } else {
      const currentVal = base[key];
      if (
        merge &&
        !isUpdate &&
        isPlainObject(rawVal) &&
        !rawVal[FIELD_VALUE_TAG] &&
        isPlainObject(currentVal)
      ) {
        base[key] = applyDocumentWrite(currentVal, rawVal, { merge: true, isUpdate: false, clock });
      } else {
        const resolved = resolvePayloadValue(rawVal, currentVal, clock);
        if (resolved === DELETE_FIELD) {
          delete base[key];
        } else {
          base[key] = resolved;
        }
      }
    }
  }

  return base;
}

function normalizeComparable(val) {
  if (val === undefined) return { rank: 0, value: null };
  if (val === null) return { rank: 1, value: null };
  if (typeof val === 'boolean') return { rank: 2, value: val ? 1 : 0 };
  if (typeof val === 'number') return { rank: 3, value: val };
  if (val instanceof FirestoreTimestamp || (typeof val.toMillis === 'function' && typeof val.seconds === 'number')) {
    return { rank: 4, value: val.toMillis() };
  }
  if (isDateLike(val)) return { rank: 4, value: val.getTime() };
  if (typeof val === 'string') return { rank: 5, value: val };
  return { rank: 6, value: String(val) };
}

function compareValues(a, b) {
  const na = normalizeComparable(a);
  const nb = normalizeComparable(b);
  if (na.rank !== nb.rank) return na.rank - nb.rank;
  if (na.value === nb.value) return 0;
  if (na.value === null) return 0;
  if (typeof na.value === 'string') {
    return na.value < nb.value ? -1 : 1;
  }
  return na.value < nb.value ? -1 : 1;
}

function matchesWhere(docData, docId, { field, op, value }) {
  const actual = field === '__name__' ? docId : getFieldByPath(docData, field);
  switch (op) {
    case '==':
      return actual !== undefined && compareValues(actual, value) === 0;
    case '!=':
      return actual !== undefined && compareValues(actual, value) !== 0;
    case '<':
      return actual !== undefined && actual !== null && compareValues(actual, value) < 0;
    case '<=':
      return actual !== undefined && actual !== null && compareValues(actual, value) <= 0;
    case '>':
      return actual !== undefined && actual !== null && compareValues(actual, value) > 0;
    case '>=':
      return actual !== undefined && actual !== null && compareValues(actual, value) >= 0;
    case 'in':
      return Array.isArray(value) && actual !== undefined && value.some(v => compareValues(actual, v) === 0);
    case 'array-contains':
      return Array.isArray(actual) && actual.some(item => compareValues(item, value) === 0);
    case 'array-contains-any':
      return Array.isArray(actual) && Array.isArray(value) &&
        actual.some(item => value.some(v => compareValues(item, v) === 0));
    default:
      throw new Error(`Unsupported Firestore where operator: ${op}`);
  }
}

function createFirestoreDouble(options = {}) {
  const clock = options.clock || null;
  const collections = new Map();
  const docVersions = new Map(); // "collName/docId" -> integer version
  const listeners = new Map(); // collectionName -> Set<Function>
  const injectedReadErrors = new Map(); // collectionName -> Error
  const injectedWriteErrors = new Map(); // collectionName -> Error
  let autoIdSeq = 1;

  function docVersionKey(collName, docId) {
    return `${collName}/${docId}`;
  }

  function getDocVersion(collName, docId) {
    return docVersions.get(docVersionKey(collName, docId)) || 0;
  }

  function bumpDocVersion(collName, docId) {
    const key = docVersionKey(collName, docId);
    docVersions.set(key, (docVersions.get(key) || 0) + 1);
  }

  function nextAutoId() {
    const id = `doc_${String(autoIdSeq).padStart(6, '0')}`;
    autoIdSeq += 1;
    return id;
  }

  function ensureCollectionMap(name, store = collections) {
    if (!store.has(name)) {
      store.set(name, new Map());
    }
    return store.get(name);
  }

  function cloneStore(sourceStore = collections) {
    const cloned = new Map();
    for (const [collName, docsMap] of sourceStore.entries()) {
      const inner = new Map();
      for (const [docId, docData] of docsMap.entries()) {
        inner.set(docId, cloneStoredValue(docData));
      }
      cloned.set(collName, inner);
    }
    return cloned;
  }

  function notifyCollectionListeners(collNames) {
    const uniqueNames = Array.from(new Set(collNames));
    for (const collName of uniqueNames) {
      const set = listeners.get(collName);
      if (!set || set.size === 0) continue;
      for (const listener of Array.from(set)) {
        try {
          listener();
        } catch (_) {
          // Ignore listener internal error
        }
      }
    }
  }

  function makeDocSnapshot(collName, docId, rawData) {
    const exists = rawData !== undefined;
    return {
      id: docId,
      exists,
      ref: makeDocRef(collName, docId),
      data() {
        return exists ? cloneStoredValue(rawData) : undefined;
      }
    };
  }

  function makeDocRef(collName, docId) {
    const resolvedId = docId || nextAutoId();
    return {
      id: resolvedId,
      path: `${collName}/${resolvedId}`,
      collectionName: collName,
      async get() {
        if (injectedReadErrors.has(collName)) {
          throw injectedReadErrors.get(collName);
        }
        const coll = collections.get(collName);
        const raw = coll ? coll.get(resolvedId) : undefined;
        return makeDocSnapshot(collName, resolvedId, raw);
      },
      async set(data, setOptions = {}) {
        if (injectedWriteErrors.has(collName)) {
          throw injectedWriteErrors.get(collName);
        }
        const coll = ensureCollectionMap(collName);
        const existing = coll.get(resolvedId);
        const nextDoc = applyDocumentWrite(existing, data, {
          merge: Boolean(setOptions && setOptions.merge),
          isUpdate: false,
          clock
        });
        coll.set(resolvedId, nextDoc);
        bumpDocVersion(collName, resolvedId);
        notifyCollectionListeners([collName]);
      },
      async update(data) {
        if (injectedWriteErrors.has(collName)) {
          throw injectedWriteErrors.get(collName);
        }
        const coll = collections.get(collName);
        if (!coll || !coll.has(resolvedId)) {
          throw new Error(`No document to update: ${collName}/${resolvedId}`);
        }
        const existing = coll.get(resolvedId);
        const nextDoc = applyDocumentWrite(existing, data, {
          merge: true,
          isUpdate: true,
          clock
        });
        coll.set(resolvedId, nextDoc);
        bumpDocVersion(collName, resolvedId);
        notifyCollectionListeners([collName]);
      },
      async delete() {
        if (injectedWriteErrors.has(collName)) {
          throw injectedWriteErrors.get(collName);
        }
        const coll = collections.get(collName);
        if (coll) {
          const existed = coll.has(resolvedId);
          coll.delete(resolvedId);
          if (existed) bumpDocVersion(collName, resolvedId);
          notifyCollectionListeners([collName]);
        }
      },
      onSnapshot(onNext, onError) {
        const emit = () => {
          try {
            if (injectedReadErrors.has(collName)) {
              if (typeof onError === 'function') onError(injectedReadErrors.get(collName));
              return;
            }
            const coll = collections.get(collName);
            const raw = coll ? coll.get(resolvedId) : undefined;
            onNext(makeDocSnapshot(collName, resolvedId, raw));
          } catch (err) {
            if (typeof onError === 'function') onError(err);
          }
        };
        if (!listeners.has(collName)) listeners.set(collName, new Set());
        listeners.get(collName).add(emit);
        Promise.resolve().then(() => {
          if (listeners.get(collName)?.has(emit)) emit();
        });
        return () => {
          listeners.get(collName)?.delete(emit);
        };
      }
    };
  }

  function evaluateQuery(collName, state) {
    const coll = collections.get(collName);
    let entries = coll ? Array.from(coll.entries()) : [];

    for (const clause of state.wheres) {
      entries = entries.filter(([docId, data]) => matchesWhere(data, docId, clause));
    }

    if (state.orderBys.length > 0) {
      entries.sort((a, b) => {
        for (const ord of state.orderBys) {
          const valA = ord.field === '__name__' ? a[0] : getFieldByPath(a[1], ord.field);
          const valB = ord.field === '__name__' ? b[0] : getFieldByPath(b[1], ord.field);
          const cmp = compareValues(valA, valB);
          if (cmp !== 0) {
            return ord.direction === 'desc' ? -cmp : cmp;
          }
        }
        return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0);
      });
    }

    if (state.startAfterArgs !== null) {
      const args = state.startAfterArgs;
      if (args.length === 1 && args[0] && typeof args[0].data === 'function' && args[0].id) {
        const cursorSnap = args[0];
        const idx = entries.findIndex(([docId]) => docId === cursorSnap.id);
        if (idx >= 0) {
          entries = entries.slice(idx + 1);
        } else if (state.orderBys.length > 0) {
          const cursorData = cursorSnap.data() || {};
          entries = entries.filter(([docId, docData]) => {
            for (const ord of state.orderBys) {
              const va = ord.field === '__name__' ? docId : getFieldByPath(docData, ord.field);
              const vb = ord.field === '__name__' ? cursorSnap.id : getFieldByPath(cursorData, ord.field);
              const cmp = compareValues(va, vb);
              if (cmp !== 0) return ord.direction === 'desc' ? cmp < 0 : cmp > 0;
            }
            return docId > cursorSnap.id;
          });
        }
      } else if (state.orderBys.length > 0) {
        entries = entries.filter(([docId, docData]) => {
          for (let i = 0; i < Math.min(args.length, state.orderBys.length); i += 1) {
            const ord = state.orderBys[i];
            const va = ord.field === '__name__' ? docId : getFieldByPath(docData, ord.field);
            const vb = args[i];
            const cmp = compareValues(va, vb);
            if (cmp !== 0) return ord.direction === 'desc' ? cmp < 0 : cmp > 0;
          }
          return false;
        });
      }
    }

    if (typeof state.limitCount === 'number' && state.limitCount >= 0) {
      entries = entries.slice(0, state.limitCount);
    }

    const docs = entries.map(([docId, rawData]) => makeDocSnapshot(collName, docId, rawData));
    return {
      docs,
      empty: docs.length === 0,
      size: docs.length,
      forEach(cb) {
        docs.forEach(cb);
      }
    };
  }

  function makeQuery(collName, state = { wheres: [], orderBys: [], limitCount: null, startAfterArgs: null }) {
    return {
      where(field, op, value) {
        return makeQuery(collName, {
          ...state,
          wheres: state.wheres.concat([{ field, op, value }])
        });
      },
      orderBy(field, direction = 'asc') {
        return makeQuery(collName, {
          ...state,
          orderBys: state.orderBys.concat([{ field, direction: String(direction).toLowerCase() === 'desc' ? 'desc' : 'asc' }])
        });
      },
      limit(n) {
        return makeQuery(collName, {
          ...state,
          limitCount: Number(n)
        });
      },
      startAfter(...args) {
        return makeQuery(collName, {
          ...state,
          startAfterArgs: args
        });
      },
      async get() {
        if (injectedReadErrors.has(collName)) {
          throw injectedReadErrors.get(collName);
        }
        return evaluateQuery(collName, state);
      },
      onSnapshot(onNext, onError) {
        const emit = () => {
          try {
            if (injectedReadErrors.has(collName)) {
              if (typeof onError === 'function') onError(injectedReadErrors.get(collName));
              return;
            }
            onNext(evaluateQuery(collName, state));
          } catch (err) {
            if (typeof onError === 'function') onError(err);
          }
        };
        if (!listeners.has(collName)) listeners.set(collName, new Set());
        listeners.get(collName).add(emit);
        Promise.resolve().then(() => {
          if (listeners.get(collName)?.has(emit)) emit();
        });
        return () => {
          listeners.get(collName)?.delete(emit);
        };
      }
    };
  }

  function makeCollectionRef(collName) {
    const queryBase = makeQuery(collName);
    return {
      ...queryBase,
      id: collName,
      path: collName,
      doc(id) {
        return makeDocRef(collName, id);
      },
      async add(data) {
        const ref = makeDocRef(collName, nextAutoId());
        await ref.set(data);
        return ref;
      }
    };
  }

  function applyOpsToStaging(ops) {
    const staging = cloneStore(collections);
    const touchedCollections = new Set();

    for (const op of ops) {
      const { type, docRef, data, setOptions } = op;
      const collName = docRef.collectionName;
      const docId = docRef.id;
      if (injectedWriteErrors.has(collName)) {
        throw injectedWriteErrors.get(collName);
      }
      touchedCollections.add(collName);

      if (type === 'set') {
        const coll = ensureCollectionMap(collName, staging);
        const existing = coll.get(docId);
        coll.set(
          docId,
          applyDocumentWrite(existing, data, {
            merge: Boolean(setOptions && setOptions.merge),
            isUpdate: false,
            clock
          })
        );
      } else if (type === 'update') {
        const coll = staging.get(collName);
        if (!coll || !coll.has(docId)) {
          throw new Error(`No document to update: ${collName}/${docId}`);
        }
        const existing = coll.get(docId);
        coll.set(
          docId,
          applyDocumentWrite(existing, data, {
            merge: true,
            isUpdate: true,
            clock
          })
        );
      } else if (type === 'delete') {
        const coll = staging.get(collName);
        if (coll) coll.delete(docId);
      }
    }

    return { staging, touchedCollections };
  }

  const db = {
    collection(name) {
      return makeCollectionRef(name);
    },
    async runTransaction(updateFunction) {
      const maxAttempts = 5;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const pendingOps = [];
        const readVersions = new Map();
        const tx = {
          async get(docRef) {
            const key = docVersionKey(docRef.collectionName, docRef.id);
            const verBefore = getDocVersion(docRef.collectionName, docRef.id);
            const snap = await docRef.get();
            if (!readVersions.has(key)) {
              readVersions.set(key, verBefore);
            }
            return snap;
          },
          set(docRef, data, setOptions = {}) {
            pendingOps.push({ type: 'set', docRef, data, setOptions });
            return tx;
          },
          update(docRef, data) {
            pendingOps.push({ type: 'update', docRef, data });
            return tx;
          },
          delete(docRef) {
            pendingOps.push({ type: 'delete', docRef });
            return tx;
          }
        };

        const result = await updateFunction(tx);
        let hasConflict = false;
        for (const [key, readVer] of readVersions.entries()) {
          if ((docVersions.get(key) || 0) !== readVer) {
            hasConflict = true;
            break;
          }
        }
        if (hasConflict) {
          if (attempt < maxAttempts) {
            await Promise.resolve();
            continue;
          }
          const err = new Error('Transaction failed due to concurrent modification.');
          err.code = 'aborted';
          throw err;
        }

        const { staging, touchedCollections } = applyOpsToStaging(pendingOps);
        collections.clear();
        for (const [k, v] of staging.entries()) {
          collections.set(k, v);
        }
        for (const op of pendingOps) {
          bumpDocVersion(op.docRef.collectionName, op.docRef.id);
        }
        notifyCollectionListeners(touchedCollections);
        return result;
      }
    },
    batch() {
      const pendingOps = [];
      const b = {
        set(docRef, data, setOptions = {}) {
          pendingOps.push({ type: 'set', docRef, data, setOptions });
          return b;
        },
        update(docRef, data) {
          pendingOps.push({ type: 'update', docRef, data });
          return b;
        },
        delete(docRef) {
          pendingOps.push({ type: 'delete', docRef });
          return b;
        },
        async commit() {
          const { staging, touchedCollections } = applyOpsToStaging(pendingOps);
          collections.clear();
          for (const [k, v] of staging.entries()) {
            collections.set(k, v);
          }
          for (const op of pendingOps) {
            bumpDocVersion(op.docRef.collectionName, op.docRef.id);
          }
          notifyCollectionListeners(touchedCollections);
        }
      };
      return b;
    }
  };

  function seed(collName, docId, data) {
    const coll = ensureCollectionMap(collName);
    coll.set(
      docId,
      applyDocumentWrite(undefined, data, { merge: false, isUpdate: false, clock })
    );
    bumpDocVersion(collName, docId);
  }

  function seedMany(dataByCollection) {
    if (!dataByCollection || typeof dataByCollection !== 'object') return;
    for (const [collName, docs] of Object.entries(dataByCollection)) {
      if (Array.isArray(docs)) {
        docs.forEach((doc, idx) => {
          const docId = doc && doc.id ? String(doc.id) : `seed_${idx + 1}`;
          const copy = { ...doc };
          delete copy.id;
          seed(collName, docId, copy);
        });
      } else if (docs && typeof docs === 'object') {
        for (const [docId, docData] of Object.entries(docs)) {
          seed(collName, docId, docData);
        }
      }
    }
  }

  function getDocSync(collName, docId) {
    const coll = collections.get(collName);
    if (!coll || !coll.has(docId)) return null;
    return { id: docId, ...cloneStoredValue(coll.get(docId)) };
  }

  function dumpCollection(collName) {
    const coll = collections.get(collName);
    if (!coll) return [];
    const out = [];
    for (const [docId, data] of coll.entries()) {
      out.push({ id: docId, ...cloneStoredValue(data) });
    }
    return out;
  }

  function dumpAll() {
    const out = {};
    for (const collName of collections.keys()) {
      out[collName] = dumpCollection(collName);
    }
    return out;
  }

  function clear() {
    collections.clear();
    docVersions.clear();
    listeners.clear();
    injectedReadErrors.clear();
    injectedWriteErrors.clear();
  }

  if (options.initialData) {
    seedMany(options.initialData);
  }

  let currentAuthUser = options.authUser !== undefined ? options.authUser : null;
  let signOutCount = 0;

  const firebaseNamespace = {
    firestore: Object.assign(
      function () { return db; },
      {
        Timestamp: FirestoreTimestamp,
        FieldValue: createFieldValue(clock)
      }
    ),
    auth: function () {
      return {
        get currentUser() {
          return currentAuthUser;
        },
        async signOut() {
          signOutCount += 1;
          currentAuthUser = null;
        }
      };
    }
  };

  return {
    db,
    firebase: firebaseNamespace,
    Timestamp: FirestoreTimestamp,
    FieldValue: firebaseNamespace.firestore.FieldValue,
    seed,
    seedMany,
    getDocSync,
    dumpCollection,
    dumpAll,
    clear,
    setAuthUser(nextUser) {
      currentAuthUser = nextUser;
    },
    getSignOutCount() {
      return signOutCount;
    },
    setReadError(collName, err) {
      if (err) injectedReadErrors.set(collName, err);
      else injectedReadErrors.delete(collName);
    },
    setWriteError(collName, err) {
      if (err) injectedWriteErrors.set(collName, err);
      else injectedWriteErrors.delete(collName);
    }
  };
}

module.exports = {
  FirestoreTimestamp,
  createFirestoreDouble
};
