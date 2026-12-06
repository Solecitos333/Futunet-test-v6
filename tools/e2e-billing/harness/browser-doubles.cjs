'use strict';

const nodeCrypto = require('node:crypto');
const util = require('node:util');

function createAbortError(message = 'The operation was aborted.') {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function createBrowserDoubles(options = {}) {
  const win = options.win;
  const clock = options.clock || null;
  const virtualConsole = options.virtualConsole || null;

  const fetchCalls = [];
  const fetchQueue = [];
  const fetchRoutes = [];
  let customFetchHandler = typeof options.fetchHandler === 'function' ? options.fetchHandler : null;

  const downloads = [];
  const prints = [];
  const pdfs = [];
  const charts = [];
  const openedUrls = [];
  const copiedTexts = [];
  const navigations = [];
  const reloads = [];
  const nativeAlerts = [];
  const nativeConfirms = [];
  const nativePrompts = [];
  const consoleErrors = [];

  let pdfError = null;
  let clipboardShouldFail = false;

  // Track timers/intervals/animationFrames for deterministic teardown
  const activeTimeouts = new Set();
  const activeIntervals = new Set();
  const activeRafs = new Set();
  const origSetTimeout = win.setTimeout.bind(win);
  const origClearTimeout = win.clearTimeout.bind(win);
  const origSetInterval = win.setInterval.bind(win);
  const origClearInterval = win.clearInterval.bind(win);

  win.setTimeout = function (fn, delay, ...args) {
    const id = origSetTimeout(() => {
      activeTimeouts.delete(id);
      if (typeof fn === 'function') fn(...args);
    }, delay);
    activeTimeouts.add(id);
    return id;
  };
  win.clearTimeout = function (id) {
    activeTimeouts.delete(id);
    return origClearTimeout(id);
  };
  win.setInterval = function (fn, delay, ...args) {
    const id = origSetInterval(fn, delay, ...args);
    activeIntervals.add(id);
    return id;
  };
  win.clearInterval = function (id) {
    activeIntervals.delete(id);
    return origClearInterval(id);
  };

  win.requestAnimationFrame = function (cb) {
    const id = win.setTimeout(() => {
      activeRafs.delete(id);
      cb(clock ? clock.now() : Date.now());
    }, 0);
    activeRafs.add(id);
    return id;
  };
  win.cancelAnimationFrame = function (id) {
    activeRafs.delete(id);
    win.clearTimeout(id);
  };

  // Override window.Date with FakeClock if provided
  if (clock) {
    win.Date = clock.createWindowDateConstructor(win.Date);
  }

  // Ensure AbortController & crypto.getRandomValues exist on window
  if (typeof win.AbortController !== 'function' && typeof globalThis.AbortController === 'function') {
    win.AbortController = globalThis.AbortController;
    win.AbortSignal = globalThis.AbortSignal;
  }
  if (!win.crypto || typeof win.crypto.getRandomValues !== 'function') {
    win.crypto = {
      getRandomValues(typedArray) {
        return nodeCrypto.randomFillSync(typedArray);
      }
    };
  }

  // Console error capture
  const origConsoleError = win.console && win.console.error ? win.console.error.bind(win.console) : console.error;
  if (win.console) {
    win.console.error = function (...args) {
      consoleErrors.push(args.map(a => (a instanceof Error ? a.message : String(a))).join(' '));
      return origConsoleError(...args);
    };
  }
  if (virtualConsole) {
    virtualConsole.on('jsdomError', err => {
      const msg = err && err.message ? err.message : String(err);
      if (/Not implemented: navigation/i.test(msg)) return;
      consoleErrors.push(msg);
    });
  }

  // Fetch stub with AbortSignal support
  function normalizeHeaders(raw) {
    const out = {};
    if (!raw) return out;
    if (typeof raw.forEach === 'function') {
      raw.forEach((v, k) => { out[String(k)] = String(v); });
      return out;
    }
    for (const [k, v] of Object.entries(raw)) {
      out[k] = String(v);
    }
    return out;
  }

  function buildFetchResponse(spec) {
    const status = spec && typeof spec.status === 'number' ? spec.status : 200;
    const ok = spec && typeof spec.ok === 'boolean' ? spec.ok : (status >= 200 && status < 300);
    const headersObj = normalizeHeaders(spec && spec.headers);
    const hasJson = spec && Object.prototype.hasOwnProperty.call(spec, 'json');
    const rawBody = spec && typeof spec.text === 'string'
      ? spec.text
      : (hasJson ? JSON.stringify(spec.json) : '');

    return {
      ok,
      status,
      statusText: spec && spec.statusText ? spec.statusText : String(status),
      headers: {
        get(name) {
          const target = String(name || '').toLowerCase();
          for (const [k, v] of Object.entries(headersObj)) {
            if (k.toLowerCase() === target) return v;
          }
          return null;
        }
      },
      async json() {
        if (spec && spec.invalidJson) {
          throw new SyntaxError('Unexpected token in JSON');
        }
        if (hasJson && typeof spec.text !== 'string') {
          return JSON.parse(JSON.stringify(spec.json));
        }
        return JSON.parse(rawBody);
      },
      async text() {
        return rawBody;
      }
    };
  }

  async function fetchDouble(url, init = {}) {
    const urlStr = String(url);
    const method = (init && init.method ? String(init.method) : 'GET').toUpperCase();
    const headers = normalizeHeaders(init && init.headers);
    const signal = init && init.signal ? init.signal : null;
    const callRecord = {
      url: urlStr,
      method,
      headers,
      body: init && init.body !== undefined ? init.body : undefined,
      aborted: false,
      timestamp: clock ? clock.now() : Date.now()
    };
    fetchCalls.push(callRecord);

    if (signal && signal.aborted) {
      callRecord.aborted = true;
      throw createAbortError();
    }

    let spec = null;
    if (fetchQueue.length > 0) {
      spec = fetchQueue.shift();
    } else if (customFetchHandler) {
      spec = await customFetchHandler(urlStr, init, callRecord);
    } else {
      const matched = fetchRoutes.find(r => (r.pattern instanceof RegExp ? r.pattern.test(urlStr) : urlStr.includes(r.pattern)));
      if (matched) {
        spec = typeof matched.handler === 'function' ? await matched.handler(urlStr, init, callRecord) : matched.handler;
      }
    }

    if (!spec) {
      spec = { status: 404, json: { detail: `Unmocked fetch route: ${urlStr}` } };
    }

    if (signal && signal.aborted) {
      callRecord.aborted = true;
      throw createAbortError();
    }

    const delayMs = Number(spec.delayMs || 0);
    if (delayMs > 0 || spec.hang) {
      await new Promise((resolve, reject) => {
        let settled = false;
        let timerId = null;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          if (timerId !== null) win.clearTimeout(timerId);
          callRecord.aborted = true;
          reject(createAbortError());
        };
        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
        }
        if (!spec.hang) {
          timerId = win.setTimeout(() => {
            if (settled) return;
            settled = true;
            if (signal) signal.removeEventListener('abort', onAbort);
            resolve();
          }, delayMs);
        }
      });
    }

    if (signal && signal.aborted) {
      callRecord.aborted = true;
      throw createAbortError();
    }

    if (spec.throwError) {
      throw (spec.throwError instanceof Error ? spec.throwError : new Error(String(spec.throwError)));
    }

    return buildFetchResponse(spec);
  }

  win.fetch = fetchDouble;

  // Blob + URL.createObjectURL + <a download> capture
  const blobStore = new Map();
  const revokedBlobUrls = [];
  let blobSeq = 1;

  function partsToBuffer(parts) {
    const chunks = [];
    for (const part of (parts || [])) {
      if (typeof part === 'string') {
        chunks.push(Buffer.from(part, 'utf8'));
      } else if (ArrayBuffer.isView(part)) {
        chunks.push(Buffer.from(part.buffer, part.byteOffset, part.byteLength));
      } else if (util.types.isAnyArrayBuffer(part)) {
        chunks.push(Buffer.from(part));
      } else if (part && Buffer.isBuffer(part._rawBuffer)) {
        chunks.push(part._rawBuffer);
      } else if (part !== undefined && part !== null) {
        chunks.push(Buffer.from(String(part), 'utf8'));
      }
    }
    return Buffer.concat(chunks);
  }

  class CapturedBlob {
    constructor(parts = [], blobOptions = {}) {
      this._parts = Array.isArray(parts) ? parts : [parts];
      this.type = (blobOptions && blobOptions.type) ? String(blobOptions.type) : '';
      this._rawBuffer = partsToBuffer(this._parts);
      this.size = this._rawBuffer.length;
    }

    async text() {
      return this._rawBuffer.toString('utf8');
    }

    async arrayBuffer() {
      return this._rawBuffer.buffer.slice(
        this._rawBuffer.byteOffset,
        this._rawBuffer.byteOffset + this._rawBuffer.byteLength
      );
    }
  }

  win.Blob = CapturedBlob;
  if (!win.URL) win.URL = {};
  win.URL.createObjectURL = function (blob) {
    const url = `blob:https://futunet.test/${blobSeq}`;
    blobSeq += 1;
    const rawBuffer = blob && Buffer.isBuffer(blob._rawBuffer)
      ? blob._rawBuffer
      : Buffer.from(String(blob || ''), 'utf8');
    const rawText = rawBuffer.toString('utf8');
    const text = rawText.charCodeAt(0) === 0xFEFF ? rawText.slice(1) : rawText;
    blobStore.set(url, {
      mimeType: (blob && blob.type) || '',
      rawBuffer,
      rawText,
      text
    });
    return url;
  };
  win.URL.revokeObjectURL = function (url) {
    revokedBlobUrls.push(String(url));
  };

  if (win.HTMLAnchorElement && win.HTMLAnchorElement.prototype) {
    const origAnchorClick = win.HTMLAnchorElement.prototype.click;
    win.HTMLAnchorElement.prototype.click = function () {
      const hrefAttr = this.getAttribute('href') || '';
      const downloadAttr = this.getAttribute('download');
      const isBlob = hrefAttr.startsWith('blob:');
      if (downloadAttr !== null || isBlob) {
        const stored = blobStore.get(hrefAttr) || { mimeType: '', rawBuffer: Buffer.alloc(0), rawText: '', text: '' };
        downloads.push({
          filename: downloadAttr || this.download || '',
          href: hrefAttr,
          mimeType: stored.mimeType,
          rawBuffer: stored.rawBuffer,
          rawText: stored.rawText,
          text: stored.text
        });
        return;
      }
      if (hrefAttr) {
        openedUrls.push({
          source: 'anchor',
          url: hrefAttr,
          target: this.getAttribute('target') || '',
          rel: this.getAttribute('rel') || ''
        });
        return;
      }
      return origAnchorClick.apply(this, arguments);
    };
  }

  // window.open spy
  win.open = function (url, target = '_self', features = '') {
    openedUrls.push({
      source: 'window.open',
      url: String(url || ''),
      target: String(target || ''),
      features: String(features || '')
    });
    return { closed: false, focus() {}, close() {} };
  };

  // window.print spy
  win.print = function () {
    const printArea = win.document.getElementById('invoice-print-area');
    const kitchenArea = win.document.getElementById('kitchen-ticket-print');
    const zReportEl = win.document.querySelector('#z-report-print, #cash-z-report, .printable-z-report, [data-z-report], #modal-cash-close');
    prints.push({
      timestamp: clock ? clock.now() : Date.now(),
      bodyClasses: Array.from(win.document.body.classList),
      printAreaClasses: printArea ? Array.from(printArea.classList) : [],
      invoiceNumber: win.document.getElementById('view-invoice-number')?.textContent || '',
      invoiceHtml: printArea ? printArea.innerHTML : '',
      invoiceText: printArea ? printArea.textContent : '',
      kitchenHtml: kitchenArea ? kitchenArea.innerHTML : '',
      zReportText: zReportEl ? zReportEl.textContent : '',
      bodyText: win.document.body ? win.document.body.textContent : ''
    });
  };

  // html2pdf fluent spy
  win.html2pdf = function () {
    const state = { opt: null, element: null };
    const builder = {
      set(opt) {
        state.opt = opt;
        return builder;
      },
      from(element) {
        state.element = element;
        return builder;
      },
      async save() {
        if (pdfError) {
          throw (pdfError instanceof Error ? pdfError : new Error(String(pdfError)));
        }
        pdfs.push({
          opt: state.opt || {},
          filename: state.opt && state.opt.filename ? state.opt.filename : '',
          html: state.element ? state.element.innerHTML : '',
          text: state.element ? state.element.textContent : ''
        });
      }
    };
    return builder;
  };

  // Clipboard & execCommand spy
  try {
    Object.defineProperty(win.navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText(text) {
          if (clipboardShouldFail) throw new Error('Clipboard denied');
          copiedTexts.push(String(text));
        }
      }
    });
  } catch (_) {
    // Fallback if non-configurable
  }
  win.document.execCommand = function (cmd) {
    if (cmd === 'copy') {
      const active = win.document.activeElement;
      if (active && typeof active.value === 'string') {
        copiedTexts.push(active.value);
      }
      return !clipboardShouldFail;
    }
    return false;
  };

  // Chart.js stub
  win.Chart = function (ctx, config) {
    const instance = {
      ctx,
      config,
      destroyed: false,
      destroy() {
        instance.destroyed = true;
      },
      update() {}
    };
    charts.push(instance);
    return instance;
  };

  // lucide stub
  win.lucide = {
    createIcons() {}
  };

  // Scrolling & AudioContext stubs
  win.scrollTo = function () {};
  if (win.HTMLElement && win.HTMLElement.prototype) {
    win.HTMLElement.prototype.scrollIntoView = function () {};
  }
  if (win.HTMLImageElement && win.HTMLImageElement.prototype) {
    try {
      Object.defineProperty(win.HTMLImageElement.prototype, 'complete', {
        configurable: true,
        get() { return true; }
      });
      Object.defineProperty(win.HTMLImageElement.prototype, 'naturalWidth', {
        configurable: true,
        get() { return 120; }
      });
      Object.defineProperty(win.HTMLImageElement.prototype, 'naturalHeight', {
        configurable: true,
        get() { return 40; }
      });
    } catch (_) {
      // Ignore if non-configurable
    }
  }
  win.AudioContext = function () {
    return {
      currentTime: 0,
      destination: {},
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime() {} },
          connect() {},
          start() {},
          stop() {}
        };
      },
      createGain() {
        return {
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {}
        };
      }
    };
  };
  win.webkitAudioContext = win.AudioContext;

  // Native alert/confirm/prompt spies
  let nativeConfirmVal = options.confirmResponse !== undefined ? options.confirmResponse : true;
  let nativePromptVal = options.promptResponse !== undefined ? options.promptResponse : null;
  win.alert = function (msg) {
    nativeAlerts.push(String(msg));
  };
  win.confirm = function (msg) {
    nativeConfirms.push(String(msg));
    return typeof nativeConfirmVal === 'function' ? nativeConfirmVal(msg) : Boolean(nativeConfirmVal);
  };
  win.prompt = function (msg, def) {
    nativePrompts.push({ message: String(msg), defaultValue: def });
    return typeof nativePromptVal === 'function' ? nativePromptVal(msg, def) : nativePromptVal;
  };

  // Location spy (used via window proxy so JSDOM non-configurable location never blocks redirects/reloads)
  const realLocation = win.location;
  const locationSpy = {
    get href() {
      return navigations.length ? navigations[navigations.length - 1] : realLocation.href;
    },
    set href(val) {
      const target = String(val);
      navigations.push(target);
      if (/^(mailto:|tel:|https?:)/i.test(target)) {
        openedUrls.push({ source: 'location.href', url: target, target: '_self', rel: '' });
      }
    },
    get origin() { return realLocation.origin; },
    get pathname() { return realLocation.pathname; },
    get search() { return realLocation.search; },
    get hash() { return realLocation.hash; },
    get protocol() { return realLocation.protocol; },
    get host() { return realLocation.host; },
    get hostname() { return realLocation.hostname; },
    reload() {
      reloads.push(clock ? clock.now() : Date.now());
    },
    assign(val) {
      navigations.push(String(val));
    },
    replace(val) {
      navigations.push(String(val));
    },
    toString() {
      return this.href;
    }
  };

  const windowProxy = new Proxy(win, {
    get(target, prop) {
      if (prop === 'location') return locationSpy;
      if (prop === 'window' || prop === 'self' || prop === 'globalThis') return windowProxy;
      const val = target[prop];
      return typeof val === 'function' ? val.bind(target) : val;
    },
    set(target, prop, value) {
      if (prop === 'location') {
        locationSpy.href = value;
        return true;
      }
      target[prop] = value;
      return true;
    },
    has(target, prop) {
      return prop in target;
    }
  });

  function cleanup() {
    for (const id of Array.from(activeTimeouts)) origClearTimeout(id);
    for (const id of Array.from(activeIntervals)) origClearInterval(id);
    activeTimeouts.clear();
    activeIntervals.clear();
    activeRafs.clear();
  }

  return {
    windowProxy,
    locationSpy,
    setFetchHandler(fn) {
      customFetchHandler = fn;
    },
    enqueueFetchResponse(spec) {
      fetchQueue.push(spec);
    },
    setFetchRoute(pattern, handler) {
      fetchRoutes.push({ pattern, handler });
    },
    clearFetchRoutes() {
      fetchRoutes.length = 0;
      fetchQueue.length = 0;
      customFetchHandler = null;
    },
    setPdfError(err) {
      pdfError = err;
    },
    setClipboardShouldFail(flag) {
      clipboardShouldFail = Boolean(flag);
    },
    setNativeConfirm(val) {
      nativeConfirmVal = val;
    },
    setNativePrompt(val) {
      nativePromptVal = val;
    },
    fetchCalls: () => fetchCalls.slice(),
    clearFetchCalls: () => { fetchCalls.length = 0; },
    downloads: () => downloads.slice(),
    clearDownloads: () => { downloads.length = 0; },
    revokedBlobUrls: () => revokedBlobUrls.slice(),
    prints: () => prints.slice(),
    pdfs: () => pdfs.slice(),
    charts: () => charts.slice(),
    openedUrls: () => openedUrls.slice(),
    copiedTexts: () => copiedTexts.slice(),
    navigations: () => navigations.slice(),
    reloads: () => reloads.slice(),
    consoleErrors: () => consoleErrors.slice(),
    cleanup
  };
}

module.exports = {
  createBrowserDoubles,
  createAbortError
};
