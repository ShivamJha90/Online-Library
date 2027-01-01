/*
 * ScholarScroll dual-engine reader
 * --------------------------------
 * Gutendex text/HTML is rendered as sanitized, inert markup. Administrator
 * PDFs are rendered by PDF.js onto canvas. Shared controls handle notes,
 * stable bookmarks, reading preferences, completion tracking, and
 * browser-managed IndexedDB offline storage.
 */
(() => {
  "use strict";

  const Config = window.LibraryConfig;
  if (!Config) throw new Error("LibraryConfig must load before reader.js.");

  const safeHttpsUrl = (value) => {
    try {
      const url = new URL(String(value));
      return url.protocol === "https:" ? url.href : null;
    } catch {
      return null;
    }
  };

  /* The local Python backend may be on the same origin or on a loopback port.
     Loopback HTTP is allowed because the backend serves the text proxy; all
     other cross-origin HTTP stays blocked. */
  const isLoopbackHttp = (url) => url.protocol === "http:"
    && (url.origin === window.location.origin || ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));

  /**
   * Reader documents may be remote HTTPS files or same-origin bundled assets.
   * Relative paths are resolved against the current page, but credentials,
   * javascript: URLs and cross-origin HTTP are rejected.
   */
  const safeDocumentUrl = (value) => {
    try {
      const url = new URL(String(value), window.location.href);
      if (url.protocol === "https:") return url.href;
      if (isLoopbackHttp(url)) return url.href;
      return null;
    } catch {
      return null;
    }
  };

  const escapeHTML = (value = "") => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;"
  })[character]);

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  /* The small ScholarScroll colophon that sits in the page margin of every
     document. It is drawn outside the text flow (page footer or a running-head
     plate above the PDF sheet) so it never covers a line of the book. */
  const BRAND_MARK = `<img class="reader-brand-mark" src="./assets/logo-emblem-96.webp" alt="" width="26" height="26" decoding="async" aria-hidden="true" focusable="false">`;
  const brandColophon = () => {
    const brand = document.createElement("span");
    brand.className = "reader-brand";
    brand.setAttribute("aria-hidden", "true");
    brand.innerHTML = `${BRAND_MARK}<span>ScholarScroll</span>`;
    return brand;
  };

  /**
   * Wait for a paint, but never hang. Chromium can pause
   * requestAnimationFrame for occluded or background tabs, so a timeout is a
   * required fallback for the reader to finish opening in every context.
   */
  const afterNextPaint = () => new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    window.requestAnimationFrame(() => window.requestAnimationFrame(finish));
    window.setTimeout(finish, 150);
  });

  const START_MARKER = /\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i;
  const END_MARKER = /\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i;

  /** Remove the licence wrapper Gutenberg adds around every plain text file. */
  const stripGutenbergWrapper = (text) => {
    let cleaned = String(text || "");
    const start = cleaned.match(START_MARKER);
    if (start) cleaned = cleaned.slice(start.index + start[0].length);
    const end = cleaned.match(END_MARKER);
    if (end) cleaned = cleaned.slice(0, end.index);
    return cleaned.replace(/^\s+/, "").trim();
  };

  const charsetFromMime = (mimeType) => {
    const match = String(mimeType || "").match(/charset\s*=\s*["']?([a-z0-9_-]+)/i);
    return match ? match[1] : "utf-8";
  };

  const decodeBytes = (bytes, mimeType) => {
    try {
      return new TextDecoder(charsetFromMime(mimeType), { fatal: false }).decode(bytes).replace(/\0/g, "");
    } catch {
      return new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/\0/g, "");
    }
  };

  /**
   * Text sources are fetched through the same-origin proxy when the site has
   * one, then through the public reader mirror, and only then directly. The
   * mirror matters because www.gutenberg.org answers most requests with 503
   * and does not send CORS headers at all.
   */
  const textSourceCandidates = (sourceUrl) => {
    const primary = safeDocumentUrl(sourceUrl);
    if (!primary) return [];
    const idMatch = primary.match(/(?:ebooks|cache\/epub|files)\/(\d+)/i);
    const candidates = [];
    if (idMatch) candidates.push(Config.TEXT_MIRROR_TEMPLATE.replace(/\{id\}/g, idMatch[1]));
    candidates.push(primary);
    return [...new Set(candidates)];
  };

  const textTransports = (url) => {
    const host = (() => { try { return new URL(url).hostname; } catch { return ""; } })();
    // Bundled editions live on this origin, so there is nothing to proxy.
    if (url.startsWith(window.location.origin)) return [{ id: "direct", url }];
    const proxyEndpoint = String(Config.TEXT_PROXY_ENDPOINT || "");
    const readerProxy = String(Config.TEXT_PROXY_BASE_URL || "");
    const sameOrigin = proxyEndpoint && /^https?:$/.test(window.location.protocol)
      ? { id: "site", url: `${proxyEndpoint}${encodeURIComponent(url)}` }
      : null;
    const jina = readerProxy ? { id: "mirror-proxy", url: `${readerProxy}${url}` } : null;
    const direct = { id: "direct", url };
    // Archive.org sends CORS headers, so it never needs a proxy first.
    if (host.endsWith("archive.org")) return [direct, sameOrigin, jina].filter(Boolean);
    return [sameOrigin, jina, direct].filter(Boolean);
  };

  const isGzipBytes = (bytes) => {
    if (!bytes || bytes.byteLength < 2) return false;
    const head = new Uint8Array(bytes, 0, 2);
    return head[0] === 0x1f && head[1] === 0x8b;
  };

  /** Bundled Hindi editions are gzipped to keep the repository small. */
  const gunzipBytes = async (bytes) => {
    if (typeof DecompressionStream !== "function") {
      throw new Error("This browser cannot open the compressed bundled edition.");
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).arrayBuffer();
  };

  const fetchWithTimeout = async (url, timeoutMs) => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        headers: { Accept: "text/plain,text/html;q=0.8" },
        credentials: "omit",
        cache: "default",
        referrerPolicy: "no-referrer",
        signal: controller.signal
      });
    } finally {
      window.clearTimeout(timer);
    }
  };

  /** Remove the small header r.jina.ai places above mirrored text. */
  const stripProxyPrelude = (text) => {
    const value = String(text || "");
    if (!/^\s*Title:/i.test(value) || !/URL Source:/i.test(value.slice(0, 800))) return value;
    const marker = value.indexOf("Markdown Content:");
    if (marker >= 0) return value.slice(marker + "Markdown Content:".length).replace(/^\s*\n/, "");
    return value
      .replace(/^\s*Title:[^\n]*\n?/i, "")
      .replace(/^\s*URL Source:[^\n]*\n?/i, "")
      .trim();
  };

  /** A proxy can return HTTP 200 while the book host answered with an error page. */
  const looksLikeBrokenText = (text) => {
    const sample = String(text || "").slice(0, 8000);
    if (/Temporarily Down for Maintenance|Warning: Target URL returned error|Service Unavailable|503 Service/i.test(sample)) return true;
    if (/^\s*<(?:!doctype|html)/i.test(sample) && !/<(?:p|div|pre|h[1-6])[\s>]/i.test(sample)) return true;
    return sample.replace(/\s/g, "").length < 400;
  };

  const textCacheAvailable = () => "caches" in window && /^https?:$/.test(window.location.protocol);

  const textCacheKey = (bookKey) => new URL(
    `/__reader-text/${encodeURIComponent(String(bookKey || "book"))}`,
    window.location.href
  ).href;

  const readCachedText = async (bookKey) => {
    if (!textCacheAvailable()) return null;
    try {
      const cache = await caches.open(Config.TEXT_CACHE_NAME || "scholarscroll-text-v1");
      const hit = await cache.match(textCacheKey(bookKey));
      if (!hit) return null;
      const bytes = await hit.arrayBuffer();
      if (!bytes.byteLength) return null;
      return { bytes, mimeType: hit.headers.get("content-type") || "text/plain; charset=utf-8", cached: true };
    } catch {
      return null;
    }
  };

  const writeCachedText = async (bookKey, result) => {
    if (!textCacheAvailable()) return;
    try {
      const cache = await caches.open(Config.TEXT_CACHE_NAME || "scholarscroll-text-v1");
      await cache.put(textCacheKey(bookKey), new Response(result.bytes.slice(0), {
        headers: { "Content-Type": result.mimeType || "text/plain; charset=utf-8" }
      }));
    } catch {
      /* Browsers refuse cache writes in private mode; the reader still works. */
    }
  };

  /**
   * Editions bundled under assets/text/ open instantly and work offline. The
   * manifest is generated at build time, so deployments without it simply skip
   * straight to the network sources below.
   */
  let bundledTextFiles = null;
  const loadBundledTextManifest = () => {
    if (!bundledTextFiles) {
      bundledTextFiles = fetch(new URL("assets/text/manifest.json", window.location.href), {
        cache: "force-cache",
        credentials: "omit"
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => new Set(Array.isArray(data?.files) ? data.files : []))
        .catch(() => new Set());
    }
    return bundledTextFiles;
  };

  const bundledTextUrl = (book, files) => {
    const key = String(book?.key || "");
    if (!key || !files?.has(key)) return null;
    return new URL(`assets/text/${encodeURIComponent(key)}.txt.gz`, window.location.href).href;
  };

  const pendingTextLoads = new Map();

  const fetchTextAcrossMirrors = async (book, onStatus) => {
    const bundled = bundledTextUrl(book, await loadBundledTextManifest());
    const candidates = [
      ...(bundled ? [bundled] : []),
      ...textSourceCandidates(book.reader?.sourceUrl)
    ];
    if (!candidates.length) throw new Error("The text source URL is invalid.");
    const deadline = Date.now() + 40000;
    let attempt = 0;
    let lastError = null;

    for (const candidate of candidates) {
      for (const transport of textTransports(candidate)) {
        if (Date.now() > deadline) break;
        attempt += 1;
        try {
          onStatus?.(attempt === 1
            ? "Downloading the public-domain text…"
            : "Trying a backup text mirror…");
          const response = await fetchWithTimeout(transport.url, transport.id === "direct" ? 12000 : 15000);
          if (!response.ok) throw new Error(`The text source returned HTTP ${response.status}.`);
          const declared = Number(response.headers.get("content-length")) || 0;
          if (declared > Config.MAX_TEXT_BYTES) throw new Error("This text exceeds the reader size limit.");
          let bytes = await response.arrayBuffer();
          if (!bytes.byteLength || bytes.byteLength > Config.MAX_TEXT_BYTES) throw new Error("The text response has an invalid size.");
          if (isGzipBytes(bytes)) {
            bytes = await gunzipBytes(bytes);
            if (!bytes.byteLength || bytes.byteLength > Config.MAX_TEXT_BYTES) {
              throw new Error("The bundled text exceeds the reader size limit.");
            }
          }

          const mimeType = response.headers.get("content-type") || book.reader?.mimeType || "text/plain";
          const rawText = decodeBytes(bytes, mimeType);
          const cleaned = /html/i.test(mimeType) ? rawText : stripProxyPrelude(rawText);
          if (looksLikeBrokenText(cleaned)) throw new Error("The mirror returned an error page.");
          if (cleaned === rawText) return { bytes, mimeType };
          return { bytes: new TextEncoder().encode(cleaned).buffer, mimeType: "text/plain; charset=utf-8" };
        } catch (error) {
          lastError = error;
        }
      }
    }
    throw new Error(
      lastError?.message && lastError.message !== "Failed to fetch"
        ? lastError.message
        : "The book text could not be downloaded. Check the connection and try again."
    );
  };

  /** Shared by the reader and by hover/tap prefetching in the app shell. */
  const loadTextDocument = (book, onStatus) => {
    const key = String(book.key || "");
    const pending = pendingTextLoads.get(key);
    if (pending) return pending;

    const promise = (async () => {
      const cached = await readCachedText(key);
      if (cached) {
        onStatus?.("Opening the cached copy…");
        return cached;
      }
      onStatus?.("Downloading the public-domain text…");
      const result = await fetchTextAcrossMirrors(book, onStatus);
      await writeCachedText(key, result);
      return result;
    })();

    pendingTextLoads.set(key, promise);
    promise.catch(() => {}).finally(() => {
      window.setTimeout(() => {
        if (pendingTextLoads.get(key) === promise) pendingTextLoads.delete(key);
      }, 20000);
    });
    return promise;
  };

  const createSessionCode = () => {
    const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    const values = new Uint8Array(8);
    try {
      window.crypto.getRandomValues(values);
    } catch {
      for (let index = 0; index < values.length; index += 1) values[index] = Math.floor(Math.random() * 256);
    }
    const code = [...values].map((value) => alphabet[value % alphabet.length]).join("");
    return `SS-${code.slice(0, 4)}-${code.slice(4)}`;
  };

  const ALLOWED_TAGS = new Set([
    "p", "div", "span", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6",
    "em", "strong", "i", "b", "u", "small", "blockquote", "ul", "ol", "li",
    "dl", "dt", "dd", "pre", "code", "sup", "sub", "table", "thead", "tbody",
    "tfoot", "tr", "th", "td", "figure", "figcaption", "section", "article",
    "a", "img"
  ]);

  /**
   * Rebuild untrusted book HTML from a strict allowlist. No attributes survive
   * except safe links and https images, and no event handlers or styles can be
   * introduced by the source document.
   */
  const sanitizeHtmlToFragment = (html) => {
    const parsed = new DOMParser().parseFromString(String(html || ""), "text/html");
    parsed.querySelectorAll("script, style, noscript, iframe, object, embed, svg, math, link, meta, base, form, input, button, textarea, select").forEach((node) => node.remove());
    const fragment = document.createDocumentFragment();

    const copyNode = (node, target) => {
      if (node.nodeType === Node.TEXT_NODE) {
        target.append(document.createTextNode(node.nodeValue || ""));
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const tag = node.tagName.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) {
        [...node.childNodes].forEach((child) => copyNode(child, target));
        return;
      }

      if (tag === "img") {
        const source = safeHttpsUrl(node.getAttribute("src"));
        if (!source) return;
        const image = document.createElement("img");
        image.src = source;
        image.alt = node.getAttribute("alt") || "";
        image.loading = "lazy";
        image.referrerPolicy = "no-referrer";
        target.append(image);
        return;
      }

      const element = document.createElement(tag);
      if (tag === "a") {
        const href = safeHttpsUrl(node.getAttribute("href"));
        if (!href) {
          [...node.childNodes].forEach((child) => copyNode(child, target));
          return;
        }
        element.href = href;
        element.target = "_blank";
        element.rel = "noopener noreferrer nofollow";
        element.title = node.getAttribute("title") || "";
      }
      [...node.childNodes].forEach((child) => copyNode(child, element));
      target.append(element);
    };

    [...(parsed.body?.childNodes || [])].forEach((node) => copyNode(node, fragment));
    return fragment;
  };

  /**
   * Generic browser document cache.
   *
   * ArrayBuffers remain inside IndexedDB rather than triggering an OS-level
   * download. IndexedDB is browser-managed storage, not encrypted DRM; users
   * with local browser control can inspect it. Server authorization is still
   * required for protected production documents.
   */
  class DocumentCacheService {
    constructor() {
      this.databaseName = Config.CACHE_DATABASE_NAME;
      this.storeName = Config.CACHE_STORE_NAME;
      this.databasePromise = null;
    }

    open() {
      if (this.databasePromise) return this.databasePromise;
      if (!window.indexedDB) return Promise.reject(new Error("IndexedDB is unavailable."));

      this.databasePromise = new Promise((resolve, reject) => {
        const request = window.indexedDB.open(this.databaseName, 1);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(this.storeName)) {
            database.createObjectStore(this.storeName, { keyPath: "key" });
          }
        };
        request.onsuccess = () => {
          request.result.onversionchange = () => request.result.close();
          resolve(request.result);
        };
        request.onerror = () => reject(request.error || new Error("Could not open offline storage."));
        request.onblocked = () => reject(new Error("Offline storage is blocked by another tab."));
      }).catch((error) => {
        // Allow a later retry after a transient blocked/quota failure.
        this.databasePromise = null;
        throw error;
      });
      return this.databasePromise;
    }

    async get(key, sourceIdentity = null) {
      const database = await this.open();
      return new Promise((resolve, reject) => {
        const request = database.transaction(this.storeName, "readonly").objectStore(this.storeName).get(key);
        request.onsuccess = () => {
          const record = request.result;
          if (!record || !(record.bytes instanceof ArrayBuffer)) return resolve(null);
          if (sourceIdentity && record.sourceIdentity !== sourceIdentity) return resolve(null);
          resolve(record);
        };
        request.onerror = () => reject(request.error || new Error("Could not read the offline document."));
      });
    }

    async put({ key, sourceIdentity, engine, mimeType, title, bytes }) {
      if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength) throw new Error("Cannot cache an empty document.");
      const database = await this.open();
      return new Promise((resolve, reject) => {
        const transaction = database.transaction(this.storeName, "readwrite");
        transaction.objectStore(this.storeName).put({
          key,
          sourceIdentity,
          engine,
          mimeType,
          title,
          bytes,
          cachedAt: new Date().toISOString()
        });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error || new Error("Could not save the offline document."));
        transaction.onabort = () => reject(transaction.error || new Error("The offline save was cancelled."));
      });
    }

    async delete(key) {
      const database = await this.open();
      return new Promise((resolve, reject) => {
        const transaction = database.transaction(this.storeName, "readwrite");
        transaction.objectStore(this.storeName).delete(key);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error || new Error("Could not remove the offline document."));
      });
    }
  }

  /**
   * Canvas-only PDF.js engine for browser-cached administrator uploads.
   *
   * Pages live in a continuous vertical stack: the current sheet sits in the
   * middle with the previous and next pages above and below it. The stage
   * scrolls natively, so the next page enters while the current one leaves
   * instead of the whole screen snapping to a new canvas. Crossing a boundary
   * rotates the three canvases, so a turn only rasterises one page.
   */
  class PdfCanvasEngine {
    constructor({ viewport, canvas, onLocation, onProgress, getPdfJs, getViewOptions }) {
      this.type = "pdf";
      this.viewport = viewport;
      this.canvas = canvas;
      this.onLocation = onLocation;
      this.onProgress = onProgress;
      this.getPdfJs = getPdfJs;
      this.getViewOptions = getViewOptions;
      this.document = null;
      this.loadingTask = null;
      this.currentPage = 1;
      this.totalPages = 1;
      this.renderSequence = 0;
      this.targetPage = 1;
      this.lastViewSignature = "";
      this.renderActive = false;
      this.resizeFrame = null;
      this.scrollFrame = null;
      this.ignoreScrollUntil = 0;
      this.destroyed = false;
      this.stack = null;
      this.sheets = [];
      this.spread = null;
      this.spreadLeft = null;
      this.spreadRight = null;
      this.spreadFlip = null;
      this.spreadFlipFront = null;
      this.spreadFlipBack = null;
      this.spreadPages = { left: null, right: null };
      this.spreadAnimating = false;
      this.lastSpreadSignature = "";
      this.spreadActive = false;
      this.pageCache = new Map();
      this.pageCacheSignature = "";
      this.cacheRendering = new Set();
      this.pageRenderTasks = new Map();
      this.prefetchTimer = null;
      this.stageObserver = null;
      this.stageObserverTimer = null;
      this.handleScroll = this.handleScroll.bind(this);
    }

    async load(source, record) {
      const bytes = source.bytes || null;
      const pdfjs = await this.getPdfJs();
      const options = { isEvalSupported: false, useSystemFonts: true };
      if (bytes?.byteLength) {
        const signature = String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(5, bytes.byteLength)));
        if (signature !== "%PDF-") throw new Error("The uploaded file is not a valid PDF document.");
        options.data = new Uint8Array(bytes.slice(0));
      } else if (source.url) {
        // Let PDF.js fetch byte ranges. The first page is painted after a few
        // hundred kilobytes instead of waiting for a multi-megabyte file.
        options.url = source.url;
        // Larger byte ranges mean fewer round trips on a high-latency link;
        // the first page usually needs only one or two chunks.
        options.rangeChunkSize = 524288;
        options.disableAutoFetch = true;
        // PDF.js probes the URL with a full GET to read its headers. Disabling
        // streaming makes it abort that body as soon as the origin confirms
        // range support, so a 6 MB PDF never downloads in full just to start.
        options.disableStream = true;
      } else {
        throw new Error("The PDF source is invalid.");
      }
      this.loadingTask = pdfjs.getDocument(options);
      // Show real byte progress while the first pages stream in; PDF.js only
      // requests what the first render needs, so this finishes quickly.
      this.loadingTask.onProgress = ({ loaded, total }) => {
        if (this.destroyed || !this.onProgress) return;
        if (total > 0 && loaded < total) {
          const percent = Math.min(99, Math.round((loaded / total) * 100));
          this.onProgress(`Opening the PDF edition… ${percent}%`);
        } else {
          this.onProgress("Rendering the first page…");
        }
      };
      this.document = await this.loadingTask.promise;
      if (this.destroyed) return;
      this.totalPages = this.document.numPages;
      this.onProgress?.(`Rendering page 1 of ${this.totalPages}…`);
      this.currentPage = Math.min(Math.max(1, Number(record.lastVisitedPage) || 1), this.totalPages);
      this.ensureStack();
      this.ensureSpread();
      this.viewport.addEventListener("scroll", this.handleScroll, { passive: true });
      // The stage is often measured before a column animation, fullscreen
      // change or phone rotation settles. Watching its content box means the
      // spread always re-fits to the page instead of keeping a first-paint size.
      this.observeViewport();
      await this.render(this.currentPage, { instant: true });
      window.requestAnimationFrame(() => this.resize());
    }

    /**
     * Wrap the single shell canvas in a three-sheet stack. Each sheet carries
     * its own colophon plate, so every PDF page has the emblem above it and no
     * mark ever sits on top of the page content.
     */
    ensureStack() {
      if (this.stack) return;
      const parent = this.canvas.parentNode;
      if (!parent) return;
      const stack = document.createElement("div");
      stack.className = "pdf-pages";
      stack.id = "pdf-pages";
      parent.insertBefore(stack, this.canvas);
      const sheets = [0, 1, 2].map(() => {
        const element = document.createElement("section");
        element.className = "pdf-sheet";
        const brand = document.createElement("div");
        brand.className = "reader-pdf-brand";
        brand.setAttribute("aria-hidden", "true");
        brand.innerHTML = `${BRAND_MARK}<span>ScholarScroll</span>`;
        const canvas = document.createElement("canvas");
        canvas.className = "pdf-canvas";
        canvas.tabIndex = -1;
        canvas.hidden = true;
        element.append(brand, canvas);
        stack.append(element);
        return { element, brand, canvas, page: 0 };
      });
      const active = sheets[1];
      const original = this.canvas;
      original.className = "pdf-canvas";
      original.id = "pdf-canvas";
      original.hidden = true;
      active.canvas.replaceWith(original);
      active.canvas = original;
      active.brand.id = "reader-pdf-brand";
      this.stack = stack;
      this.sheets = sheets;
    }

    /**
     * Two-page book view. The normal engine paints a continuous vertical
     * stack, which keeps every PDF page in its original upright orientation.
     * A spread is an explicit choice: only the Landscape layout opens two
     * pages at once. Auto and Portrait always use the straight single page, so
     * a book never opens mirrored or with a blank facing half.
     */
    spreadMode() {
      const options = this.getViewOptions?.() || {};
      return options.layout === "landscape";
    }

    /** The manual angle or, when opted in, the current screen orientation. */
    effectivePdfRotation() {
      const options = this.getViewOptions?.() || {};
      const rotation = Math.round(Number(options.rotation) || 0);
      return ((rotation % 360) + 360) % 360;
    }

    /** A page viewport with the reader's chosen quarter-turn applied. */
    rotatedViewport(page, scale, extraRotation = this.effectivePdfRotation()) {
      const base = page.getViewport({ scale: 1 });
      const rotation = ((base.rotation + extraRotation) % 360 + 360) % 360;
      return page.getViewport({ scale, rotation });
    }

    ensureSpread() {
      if (this.spread) return;
      const parent = this.stack?.parentNode || this.canvas?.parentNode;
      if (!parent) return;
      const spread = document.createElement("div");
      spread.className = "pdf-spread";
      spread.id = "pdf-spread";
      spread.hidden = true;
      spread.innerHTML = `
        <div class="pdf-spread-pages">
          <section class="pdf-spread-page pdf-spread-left" hidden>
            <div class="reader-pdf-brand" aria-hidden="true">${BRAND_MARK}<span>ScholarScroll</span></div>
            <canvas class="pdf-canvas" tabindex="-1" hidden></canvas>
          </section>
          <div class="pdf-spread-spine" aria-hidden="true"></div>
          <section class="pdf-spread-page pdf-spread-right" hidden>
            <div class="reader-pdf-brand" aria-hidden="true">${BRAND_MARK}<span>ScholarScroll</span></div>
            <canvas class="pdf-canvas" tabindex="-1" hidden></canvas>
          </section>
        </div>
        <div class="pdf-spread-flip" hidden aria-hidden="true">
          <div class="pdf-spread-flip-face pdf-spread-flip-front"><canvas class="pdf-canvas"></canvas></div>
          <div class="pdf-spread-flip-face pdf-spread-flip-back"><canvas class="pdf-canvas"></canvas></div>
        </div>
      `;
      parent.insertBefore(spread, this.stack?.nextSibling || this.canvas.nextSibling);
      this.spread = spread;
      this.spreadLeft = spread.querySelector(".pdf-spread-left");
      this.spreadRight = spread.querySelector(".pdf-spread-right");
      this.spreadFlip = spread.querySelector(".pdf-spread-flip");
      this.spreadFlipFront = spread.querySelector(".pdf-spread-flip-front canvas");
      this.spreadFlipBack = spread.querySelector(".pdf-spread-flip-back canvas");
    }

    spreadPairForPage(pageNumber) {
      const total = Math.max(1, this.totalPages);
      const page = clamp(Math.round(Number(pageNumber) || 1), 1, total);
      if (page <= 1) return [null, 1];
      if (page % 2 === 0) return [page, page + 1 <= total ? page + 1 : null];
      return [page - 1, page];
    }

    nextSpreadPair(pair) {
      const right = Number(pair?.right) || 0;
      if (!right || right >= this.totalPages) return null;
      const left = right + 1;
      return [left, left + 1 <= this.totalPages ? left + 1 : null];
    }

    previousSpreadPair(pair) {
      const left = Number(pair?.left) || 0;
      if (!left) return null;
      if (left <= 2) return [null, 1];
      return [left - 2, left - 1];
    }

    spreadPageLayout(page) {
      const options = this.getViewOptions?.() || {};
      const zoom = clamp(Number(options.zoom) || 1, 0.5, 2.5);
      // Measure the real content box. In spread mode the stage drops its
      // padding, but the notes column animation and the first paint can still
      // report a stale width, so read the computed box each time instead of
      // subtracting a hard-coded guess.
      const style = window.getComputedStyle(this.viewport);
      const paddingX = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      const paddingY = (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0);
      const boxWidth = Math.max(0, this.viewport.clientWidth - paddingX);
      const boxHeight = Math.max(0, this.viewport.clientHeight - paddingY);
      // Read the same gap and spine the CSS is using. Measuring by the stage
      // width alone disagreed with a media query based on the window width,
      // which made the spread a few pixels wider than the screen.
      const pages = this.spread?.querySelector(".pdf-spread-pages");
      const pagesStyle = pages ? window.getComputedStyle(pages) : null;
      const numeric = (value, fallback) => (Number.isFinite(Number.parseFloat(value)) ? Number.parseFloat(value) : fallback);
      const gap = numeric(pagesStyle?.columnGap || pagesStyle?.gap, boxWidth <= 760 ? 8 : 18);
      const spineEl = this.spread?.querySelector(".pdf-spread-spine");
      const spine = Math.max(1, Math.round(spineEl?.getBoundingClientRect().width || (boxWidth <= 760 ? 1 : 2)));
      const pageWidth = Math.max(90, (boxWidth - gap * 2 - spine) / 2);
      // Each spread half is a column: the colophon plate sits above the page.
      // Reserve that chrome so the whole column—not just the canvas—fits the
      // stage and the landscape spread never needs to scroll.
      const pageColumn = this.spreadLeft?.hidden ? this.spreadRight : this.spreadLeft;
      const brand = pageColumn?.querySelector(".reader-pdf-brand");
      const columnGap = numeric(pageColumn ? window.getComputedStyle(pageColumn).rowGap : null, 8);
      const columnChrome = (brand?.getBoundingClientRect().height || 34) + columnGap;
      const availableHeight = Math.max(120, boxHeight - columnChrome);
      const base = this.rotatedViewport(page, 1);
      const fitScale = Math.min(pageWidth / base.width, availableHeight / base.height);
      return {
        viewport: this.rotatedViewport(page, fitScale * zoom),
        outputScale: Math.min(window.devicePixelRatio || 1, 2)
      };
    }

    /**
     * Re-fit whenever the reading stage itself changes size. A window resize
     * event is not enough: the notes column, the toolbar and fullscreen all
     * resize the stage without resizing the window, and a phone can report
     * its new orientation late.
     */
    observeViewport() {
      if (this.stageObserver || typeof ResizeObserver === "undefined" || !this.viewport) return;
      this.stageObserver = new ResizeObserver(() => {
        if (this.destroyed) return;
        // A notes-panel or fullscreen animation changes the stage every frame.
        // Repainting each intermediate width rasterises the spread several
        // times and makes the animation stutter, so wait for the size to
        // settle before re-fitting once.
        if (this.stageObserverTimer) window.clearTimeout(this.stageObserverTimer);
        this.stageObserverTimer = window.setTimeout(() => {
          this.stageObserverTimer = null;
          this.resize();
        }, 150);
      });
      this.stageObserver.observe(this.viewport);
    }

    cachedSpreadCanvas(pageNumber) {
      const signature = this.spreadSignature();
      if (this.pageCacheSignature !== signature) {
        this.pageCache.clear();
        this.pageCacheSignature = signature;
      }
      return this.pageCache.get(pageNumber) || null;
    }

    rememberSpreadCanvas(pageNumber, source) {
      const signature = this.spreadSignature();
      if (this.pageCacheSignature !== signature) {
        this.pageCache.clear();
        this.pageCacheSignature = signature;
      }
      const copy = document.createElement("canvas");
      copy.width = source.width;
      copy.height = source.height;
      copy._cssWidth = source.style.width;
      copy._cssHeight = source.style.height;
      copy.getContext("2d", { alpha: false })?.drawImage(source, 0, 0);
      this.pageCache.delete(pageNumber);
      this.pageCache.set(pageNumber, copy);
      // Six pages cover the visible spread plus its two neighbours. Keeping
      // more would hold tens of megabytes of canvases for little benefit.
      while (this.pageCache.size > 6) {
        this.pageCache.delete(this.pageCache.keys().next().value);
      }
    }

    copySpreadCanvas(target, source, pageNumber) {
      if (!target || !source) return false;
      // Resizing a canvas reallocates its backing store and forces a fresh GPU
      // upload, so only do it when the geometry actually changed. Page turns
      // reuse the same canvas at a stable size and just blit new pixels in.
      if (target.width !== source.width) target.width = source.width;
      if (target.height !== source.height) target.height = source.height;
      target.style.width = source.style.width || source._cssWidth || `${source.width}px`;
      target.style.height = source.style.height || source._cssHeight || `${source.height}px`;
      const context = target.getContext("2d", { alpha: false });
      if (!context) return false;
      context.drawImage(source, 0, 0);
      target.setAttribute("aria-label", `PDF page ${pageNumber} of ${this.totalPages}`);
      target.hidden = false;
      return true;
    }

    async paintSpreadCanvas(canvas, pageNumber) {
      if (!canvas) return false;
      if (this.destroyed || !this.document || !pageNumber || pageNumber < 1 || pageNumber > this.totalPages) {
        canvas.hidden = true;
        canvas.removeAttribute("aria-label");
        return false;
      }
      const token = (canvas._paintToken || 0) + 1;
      canvas._paintToken = token;
      try { canvas._renderTask?.cancel(); } catch { /* already complete */ }
      canvas._renderTask = null;
      const cached = this.cachedSpreadCanvas(pageNumber);
      if (cached) {
        if (this.destroyed || token !== canvas._paintToken) return false;
        this.copySpreadCanvas(canvas, cached, pageNumber);
        return true;
      }
      let page;
      try {
        page = await this.document.getPage(pageNumber);
      } catch (error) {
        if (this.destroyed) return false;
        throw error;
      }
      if (this.destroyed || token !== canvas._paintToken) return false;
      // Pin the geometry that produced these pixels. If the stage resizes
      // while PDF.js is rasterising, caching under the newer signature would
      // poison every later turn with an undersized page.
      const layoutSignature = this.spreadSignature();
      const { viewport, outputScale } = this.spreadPageLayout(page);
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("Canvas rendering is unavailable.");
      canvas.width = Math.floor(viewport.width * outputScale);
      canvas.height = Math.floor(viewport.height * outputScale);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      canvas.setAttribute("aria-label", `PDF page ${pageNumber} of ${this.totalPages}`);
      const task = page.render({
        canvasContext: context,
        viewport,
        transform: outputScale === 1 ? null : [outputScale, 0, 0, outputScale, 0, 0]
      });
      canvas._renderTask = task;
      try {
        await task.promise;
      } catch (error) {
        if (error?.name !== "RenderingCancelledException") throw error;
        return false;
      }
      if (this.destroyed || token !== canvas._paintToken) return false;
      canvas._renderTask = null;
      if (this.spreadSignature() === layoutSignature) {
        this.rememberSpreadCanvas(pageNumber, canvas);
      } else {
        // The stage changed mid-render; repaint at the settled size instead of
        // keeping this page at the old fit.
        window.requestAnimationFrame(() => {
          if (!this.destroyed) this.resize();
        });
      }
      canvas.hidden = false;
      return true;
    }

    /**
     * Warm the pages on either side of the current spread so a page turn can
     * lift immediately instead of waiting on a cold PDF raster pass.
     */
    prefetchSpreadNeighbors(pair) {
      if (this.destroyed || this.prefetchTimer || !this.document) return;
      const next = this.nextSpreadPair(pair);
      const previous = this.previousSpreadPair(pair);
      const pages = [...new Set([...(next || []), ...(previous || [])])]
        .filter((page) => page && !this.cachedSpreadCanvas(page));
      if (!pages.length) return;
      const idle = () => new Promise((resolve) => {
        if ("requestIdleCallback" in window) window.requestIdleCallback(() => resolve(), { timeout: 260 });
        else window.setTimeout(resolve, 40);
      });
      const run = async () => {
        this.prefetchTimer = null;
        if (this.destroyed || !this.spreadMode()) return;
        // Rasterising neighbours while a sheet is lifting competes with the
        // canvas blits and shows up as a stutter, so wait for the turn to end.
        if (this.spreadAnimating) {
          this.prefetchTimer = window.setTimeout(run, 240);
          return;
        }
        for (const pageNumber of pages) {
          if (this.destroyed || !this.spreadMode() || this.spreadAnimating) break;
          if (this.cachedSpreadCanvas(pageNumber)) continue;
          if (this.cacheRendering.has(pageNumber)) continue;
          this.cacheRendering.add(pageNumber);
          try {
            const scratch = document.createElement("canvas");
            const task = this.paintSpreadCanvas(scratch, pageNumber);
            this.pageRenderTasks.set(pageNumber, task);
            await task;
          } catch (error) {
            console.warn("PDF neighbour prefetch skipped.", error);
          } finally {
            this.pageRenderTasks.delete(pageNumber);
            this.cacheRendering.delete(pageNumber);
          }
          // Yield between pages so a quick next turn still gets the main
          // thread for its animation.
          await idle();
        }
      };
      // Warm the neighbours after the reader has settled. A reader who turns
      // again immediately still gets a working turn; this pass reschedules.
      this.prefetchTimer = window.setTimeout(run, 320);
    }

    spreadSignature() {
      const options = this.getViewOptions?.() || {};
      return [
        Math.floor(this.viewport.clientWidth),
        Math.floor(this.viewport.clientHeight),
        options.zoom ?? 1,
        options.layout ?? "auto",
        this.effectivePdfRotation(),
        this.spreadMode() ? "spread" : "single"
      ].join(":");
    }

    async renderSpreadPair(pair, { focusPage = null, report = true } = {}) {
      if (!this.document) return false;
      this.ensureSpread();
      if (!this.spread) return false;
      // Switch the stage to its zero-padding spread layout before measuring.
      // The first paint used to run while the single-page padding was still
      // applied, so the fitted pages came out noticeably smaller than the
      // screen and never re-measured afterwards.
      this.spread.hidden = false;
      if (this.stack) this.stack.hidden = true;
      this.viewport.classList.add("is-spread");
      // Remember the geometry this paint was requested for. The stage can
      // resize while PDF.js rasterises; the next resize must still run so the
      // finished spread is refitted instead of being marked current.
      const renderSignature = this.spreadSignature();
      const [left, right] = pair;
      const leftCanvas = this.spreadLeft?.querySelector("canvas");
      const rightCanvas = this.spreadRight?.querySelector("canvas");
      const jobs = [];
      if (left) {
        this.spreadLeft.hidden = false;
        jobs.push(this.paintSpreadCanvas(leftCanvas, left));
      } else {
        this.spreadLeft.hidden = true;
        leftCanvas.hidden = true;
        leftCanvas.removeAttribute("aria-label");
      }
      if (right) {
        this.spreadRight.hidden = false;
        jobs.push(this.paintSpreadCanvas(rightCanvas, right));
      } else {
        this.spreadRight.hidden = true;
        rightCanvas.hidden = true;
        rightCanvas.removeAttribute("aria-label");
      }
      await Promise.all(jobs);
      if (this.destroyed) return false;
      this.spreadPages = { left, right };
      this.currentPage = focusPage && (focusPage === left || focusPage === right)
        ? focusPage
        : (left || right || 1);
      this.targetPage = this.currentPage;
      const settled = this.spreadSignature() === renderSignature;
      this.lastSpreadSignature = renderSignature;
      this.lastViewSignature = settled ? this.viewSignature(this.currentPage) : "";
      if (report) {
        this.reportLocation();
        this.prefetchSpreadNeighbors({ left, right });
      }
      return true;
    }

    async renderSpread(pageNumber, { force = false } = {}) {
      const page = clamp(Math.round(Number(pageNumber) || this.currentPage), 1, this.totalPages);
      const pair = this.spreadPairForPage(page);
      if (
        !force
        && pair[0] === this.spreadPages.left
        && pair[1] === this.spreadPages.right
        && this.spreadSignature() === this.lastSpreadSignature
      ) {
        // The pair is already painted, but the reader may have just switched
        // back from single-page mode. Make sure the spread, not the stack,
        // owns the stage before returning the cached result.
        this.ensureSpread();
        if (this.spread) this.spread.hidden = false;
        if (this.stack) this.stack.hidden = true;
        this.viewport.classList.add("is-spread");
        return true;
      }
      return this.renderSpreadPair(pair, { focusPage: page });
    }

    /**
     * Paint one half of the spread, preferring the warm neighbour cache so a
     * turn never waits on PDF.js. A null page hides that half (the first and
     * last spread only own one side).
     */
    paintSpreadSide(side, pageNumber) {
      const slot = side === "left" ? this.spreadLeft : this.spreadRight;
      const canvas = slot?.querySelector("canvas");
      if (!slot || !canvas) return Promise.resolve(false);
      if (!pageNumber) {
        slot.hidden = true;
        canvas.hidden = true;
        canvas.removeAttribute("aria-label");
        return Promise.resolve(true);
      }
      slot.hidden = false;
      const cached = this.cachedSpreadCanvas(pageNumber);
      if (cached) return Promise.resolve(this.copySpreadCanvas(canvas, cached, pageNumber));
      // A prefetch may already be rasterising this page. Wait for that pass
      // instead of starting a duplicate render and doubling the page-turn
      // cost; the completed canvas lands in the shared page cache.
      const inFlight = this.pageRenderTasks.get(pageNumber);
      if (inFlight) {
        return Promise.resolve(inFlight)
          .catch(() => false)
          .then(() => {
            if (this.destroyed) return false;
            const ready = this.cachedSpreadCanvas(pageNumber);
            if (ready) return this.copySpreadCanvas(canvas, ready, pageNumber);
            return this.paintSpreadCanvas(canvas, pageNumber);
          });
      }
      return this.paintSpreadCanvas(canvas, pageNumber);
    }

    async turnSpread(direction) {
      if (!this.document || this.spreadAnimating) return false;
      const current = { ...this.spreadPages };
      const target = direction > 0 ? this.nextSpreadPair(current) : this.previousSpreadPair(current);
      if (!target) return false;
      const oldPage = direction > 0 ? current.right : current.left;
      if (!oldPage) return false;
      const oldCanvas = (direction > 0 ? this.spreadRight : this.spreadLeft)?.querySelector("canvas");
      if (!oldCanvas) return false;
      this.spreadAnimating = true;
      try {
        // Snapshot the sheet that is about to lift and start the turn in this
        // same frame. The destination pair is painted underneath while the
        // sheet is already moving, so a cold cache never freezes the gesture.
        this.copySpreadCanvas(this.spreadFlipFront, oldCanvas, oldPage);
        if (this.destroyed) return false;
        const flip = this.spreadFlip;
        if (!flip) return false;
        const pageRect = oldCanvas.getBoundingClientRect();
        const spreadRect = this.spread.getBoundingClientRect();
        flip.style.left = `${pageRect.left - spreadRect.left}px`;
        flip.style.top = `${pageRect.top - spreadRect.top}px`;
        flip.style.width = `${pageRect.width}px`;
        flip.style.height = `${pageRect.height}px`;
        flip.style.transformOrigin = direction > 0 ? "left center" : "right center";
        flip.className = `pdf-spread-flip ${direction > 0 ? "is-forward" : "is-backward"}`;
        flip.hidden = false;
        void flip.offsetWidth;
        flip.classList.add("is-turning");

        const revealedSide = direction > 0 ? "right" : "left";
        const coveredSide = direction > 0 ? "left" : "right";
        const pageForSide = (side) => (side === "left" ? target[0] : target[1]);
        const copyBackFace = () => {
          // The reverse of the lifting sheet shows the page that ends up on
          // the half it covers: the new left page going forward, the new right
          // page going back.
          const backCanvas = (direction > 0 ? this.spreadLeft : this.spreadRight)?.querySelector("canvas");
          const backPage = pageForSide(coveredSide);
          if (backCanvas && backPage && !flip.hidden) {
            this.copySpreadCanvas(this.spreadFlipBack, backCanvas, backPage);
          }
        };
        const fillBackFaceFromCache = () => {
          const backPage = pageForSide(coveredSide);
          const cached = backPage ? this.cachedSpreadCanvas(backPage) : null;
          if (!cached) return false;
          this.copySpreadCanvas(this.spreadFlipBack, cached, backPage);
          return true;
        };
        // Prepare the destination under the lifting sheet. The revealed half is
        // needed immediately; the covered half is hidden by the sheet, so it
        // waits one frame and never delays the lift. Both halves normally come
        // from the warm cache, so this is two canvas blits.
        const paintDestination = async () => {
          if (this.destroyed) return false;
          const backPage = pageForSide(coveredSide);
          const backFaceReady = fillBackFaceFromCache();
          const revealed = this.paintSpreadSide(revealedSide, pageForSide(revealedSide));
          const covered = new Promise((resolve) => {
            window.requestAnimationFrame(() => resolve(this.paintSpreadSide(coveredSide, backPage)));
          }).then((painted) => {
            if (painted && !backFaceReady) copyBackFace();
            return painted;
          });
          const [revealedPainted, coveredPainted] = await Promise.all([revealed, covered]);
          return Boolean(revealedPainted || coveredPainted);
        };
        const paintSynchronously = async () => {
          const [leftPainted, rightPainted] = await Promise.all([
            this.paintSpreadSide("left", target[0]),
            this.paintSpreadSide("right", target[1])
          ]);
          copyBackFace();
          return Boolean(leftPainted || rightPainted);
        };
        const paintPromise = new Promise((resolve) => {
          // Reduced-motion users get an instant swap, so paint before the turn
          // ends rather than waiting on a compositor frame that never animates.
          if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
            resolve(paintSynchronously());
            return;
          }
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => resolve(paintDestination()));
          });
        });

        await new Promise((resolve) => {
          let settled = false;
          const onEnd = (event) => {
            if (event.target !== flip || event.propertyName !== "transform") return;
            done();
          };
          const done = () => {
            if (settled) return;
            settled = true;
            flip.removeEventListener("transitionend", onEnd);
            resolve();
          };
          // Match the real CSS duration instead of waiting on a fixed 900 ms
          // fallback. transitionend is the fast path; the timer only covers a
          // cancelled or coalesced transition.
          const rawDuration = window.getComputedStyle(flip).transitionDuration.split(",")[0].trim();
          const duration = (Number.parseFloat(rawDuration) || 0.56) * (rawDuration.endsWith("ms") ? 1 : 1000);
          flip.addEventListener("transitionend", onEnd);
          window.setTimeout(done, duration + 90);
        });
        flip.hidden = true;
        flip.className = "pdf-spread-flip";
        await paintPromise.catch(() => {});
        this.spreadPages = { left: target[0], right: target[1] };
        this.currentPage = direction > 0
          ? (target[0] || target[1] || oldPage)
          : (target[1] || target[0] || oldPage);
        this.targetPage = this.currentPage;
        this.lastSpreadSignature = this.spreadSignature();
        this.lastViewSignature = this.viewSignature(this.currentPage);
        this.reportLocation();
        this.prefetchSpreadNeighbors({ left: target[0], right: target[1] });
        return true;
      } finally {
        this.spreadAnimating = false;
      }
    }

    pageLayout(page) {
      const options = this.getViewOptions?.() || {};
      const zoom = clamp(Number(options.zoom) || 1, 0.5, 2.5);
      const mode = ["auto", "portrait", "landscape"].includes(options.layout) ? options.layout : "auto";
      const widthCap = mode === "portrait" ? 980 : 1600;
      const style = window.getComputedStyle(this.viewport);
      const paddingX = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      const paddingY = (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0);
      const boxWidth = Math.max(200, this.viewport.clientWidth - paddingX);
      const boxHeight = Math.max(200, this.viewport.clientHeight - paddingY);
      const activeSheet = this.sheets?.[1]?.element;
      const brand = activeSheet?.querySelector(".reader-pdf-brand");
      const sheetStyle = activeSheet ? window.getComputedStyle(activeSheet) : null;
      const rowGap = Number.parseFloat(sheetStyle?.rowGap || sheetStyle?.gap) || 8;
      const chrome = (brand?.getBoundingClientRect().height || 30) + rowGap;
      const availableWidth = Math.max(240, Math.min(boxWidth - (window.innerWidth <= 760 ? 4 : 24), widthCap));
      const availableHeight = Math.max(220, boxHeight - chrome - 4);
      const base = this.rotatedViewport(page, 1);
      // Every layout now fits the whole sheet in both directions. The page is
      // letterboxed on whichever axis has spare room instead of being cropped,
      // so the reader always sees the complete original page. Zoom above 100%
      // deliberately overflows and the stage pans natively.
      const fitScale = Math.min(availableHeight / base.height, availableWidth / base.width);
      return {
        mode,
        viewport: this.rotatedViewport(page, fitScale * zoom),
        outputScale: Math.min(window.devicePixelRatio || 1, 2)
      };
    }

    viewSignature(pageNumber, options = this.getViewOptions?.() || {}) {
      return [
        Math.floor(this.viewport.clientWidth),
        Math.floor(this.viewport.clientHeight),
        options.zoom ?? 1,
        options.layout ?? "portrait",
        this.effectivePdfRotation(),
        this.spreadMode() ? "spread" : "single",
        pageNumber
      ].join(":");
    }

    /** Top of a sheet in stage-content coordinates, independent of scrolling. */
    sheetTop(sheet) {
      if (!sheet) return 0;
      return sheet.element.offsetTop;
    }

    /**
     * Rasterise one page into one sheet, cancelling any older paint on it.
     *
     * The reader's place is anchored to the active canvas with offsetTop, so a
     * neighbour that changes height can never drag the page the reader is
     * looking at, even if they keep scrolling while it renders.
     */
    async paint(sheet, pageNumber) {
      if (!sheet || this.destroyed || !this.document) return false;
      const canvas = sheet.canvas;
      const token = (canvas._paintToken || 0) + 1;
      canvas._paintToken = token;
      try { canvas._renderTask?.cancel(); } catch { /* already complete */ }
      canvas._renderTask = null;
      const activeSheet = this.sheets[1];
      const isActive = sheet === activeSheet;
      if (!this.document || pageNumber < 1 || pageNumber > this.totalPages) {
        // Dropping a sheet above the reader shortens the stack; keep the active
        // page where it was on screen.
        const wasVisible = !sheet.element.hidden;
        const anchorCanvas = isActive ? null : this.sheets[1]?.canvas;
        const anchorOffset = anchorCanvas?.isConnected ? anchorCanvas.offsetTop : null;
        sheet.page = 0;
        sheet.element.hidden = true;
        canvas.hidden = true;
        canvas.removeAttribute("aria-label");
        if (wasVisible && anchorOffset != null && anchorCanvas?.isConnected) {
          const delta = anchorCanvas.offsetTop - anchorOffset;
          if (Math.abs(delta) > 0.5) this.viewport.scrollTop += delta;
        }
        return false;
      }

      // A neighbour that already holds a page keeps its box while it is
      // repainted, so the stack never collapses under the reader's thumb.
      const keepBox = !isActive && sheet.page >= 1 && !sheet.element.hidden;
      if (!isActive && !keepBox) {
        sheet.element.hidden = true;
        canvas.hidden = true;
      }
      let page;
      try {
        page = await this.document.getPage(pageNumber);
      } catch (error) {
        if (this.destroyed) return false;
        throw error;
      }
      if (this.destroyed || token !== canvas._paintToken) return false;
      const { viewport, outputScale, mode } = this.pageLayout(page);
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("Canvas rendering is unavailable.");
      canvas.dataset.layout = mode;
      // Measure, resize and reveal in one synchronous block so a concurrent
      // neighbour paint cannot shift the anchor between the two readings.
      const anchorCanvas = isActive ? null : this.sheets[1]?.canvas;
      const anchorOffset = anchorCanvas?.isConnected ? anchorCanvas.offsetTop : null;
      canvas.width = Math.floor(viewport.width * outputScale);
      canvas.height = Math.floor(viewport.height * outputScale);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      canvas.setAttribute("aria-label", `PDF page ${pageNumber} of ${this.totalPages}`);
      if (!isActive) {
        canvas.hidden = false;
        sheet.element.hidden = false;
        if (anchorOffset != null && anchorCanvas?.isConnected) {
          const delta = anchorCanvas.offsetTop - anchorOffset;
          if (Math.abs(delta) > 0.5) this.viewport.scrollTop += delta;
        }
      }
      const task = page.render({
        canvasContext: context,
        viewport,
        transform: outputScale === 1 ? null : [outputScale, 0, 0, outputScale, 0, 0]
      });
      canvas._renderTask = task;
      try {
        await task.promise;
      } catch (error) {
        if (error?.name !== "RenderingCancelledException") throw error;
        return false;
      }
      if (this.destroyed || token !== canvas._paintToken) return false;
      canvas._renderTask = null;
      sheet.page = pageNumber;
      if (isActive) {
        canvas.hidden = false;
        sheet.element.hidden = false;
      }
      return true;
    }

    /** Reading position relative to the active sheet's top, minus stage padding. */
    currentOffset() {
      const sheet = this.sheets[1];
      if (!sheet || sheet.page !== this.currentPage || sheet.element.hidden) return 0;
      const pad = parseFloat(window.getComputedStyle(this.viewport).paddingTop) || 0;
      return this.viewport.scrollTop - (this.sheetTop(sheet) - pad);
    }

    positionAfterRender(sheet, offset, instant) {
      if (!sheet) return;
      const pad = parseFloat(window.getComputedStyle(this.viewport).paddingTop) || 0;
      const target = Math.max(0, this.sheetTop(sheet) - pad + (Number(offset) || 0));
      this.ignoreScrollUntil = performance.now() + (instant ? 220 : 700);
      this.viewport.scrollTo({ top: target, behavior: instant ? "auto" : "smooth" });
    }

    /**
     * Warm the pages above and below the current sheet without competing with
     * the page the reader just opened. A neighbour is only painted while the
     * same render window is still current, so a fast page turn can never be
     * overwritten by an older, deferred paint.
     */
    queueNeighborPaint(sheet, pageNumber, sequence) {
      if (!sheet || !pageNumber) return;
      const run = () => {
        if (this.destroyed || sequence !== this.renderSequence) return;
        this.paint(sheet, pageNumber).catch(() => {});
      };
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(run, { timeout: 420 });
      } else {
        window.setTimeout(run, 80);
      }
    }

    /**
     * Build a fresh three-page window around `page`. The current page paints
     * first so the reader sees it immediately; the neighbours fill in after.
     */
    async render(pageNumber, { instant = false, preserveOffset = null } = {}) {
      if (this.destroyed || !this.document) return;
      const page = clamp(Math.round(Number(pageNumber) || this.currentPage), 1, this.totalPages);
      if (this.spreadMode()) {
        this.spreadActive = true;
        this.ensureSpread();
        if (this.stack) this.stack.hidden = true;
        await this.renderSpread(page);
        return;
      }
      this.spreadActive = false;
      if (this.spread) this.spread.hidden = true;
      if (this.stack) this.stack.hidden = false;
      this.viewport.classList.remove("is-spread");
      const signature = this.viewSignature(page);
      if (signature === this.lastViewSignature && !this.renderActive && this.currentPage === page) return;
      const sequence = ++this.renderSequence;
      this.targetPage = page;
      this.renderActive = true;
      this.ensureStack();
      const offset = preserveOffset ?? (this.currentPage === page ? this.currentOffset() : 0);
      const wanted = [page - 1, page, page + 1];
      const free = this.sheets.slice();
      const assigned = [null, null, null];
      wanted.forEach((wantedPage, index) => {
        const match = free.find((sheet) => sheet.page === wantedPage && !sheet.element.hidden);
        if (!match) return;
        assigned[index] = match;
        free.splice(free.indexOf(match), 1);
      });
      wanted.forEach((_, index) => {
        if (!assigned[index]) assigned[index] = free.shift() || null;
      });
      assigned.forEach((sheet) => { if (sheet) this.stack.append(sheet.element); });
      this.sheets = assigned.filter(Boolean);
      assigned.forEach((sheet) => {
        if (!sheet) return;
        sheet.canvas.removeAttribute("id");
        sheet.brand.removeAttribute("id");
      });
      const activeSheet = assigned[1];
      if (activeSheet) {
        activeSheet.canvas.id = "pdf-canvas";
        activeSheet.brand.id = "reader-pdf-brand";
        this.canvas = activeSheet.canvas;
      }
      // Only the page being positioned is visible while the new window is
      // measured; the neighbours reveal themselves once their pixels exist.
      assigned.forEach((sheet, index) => {
        if (!sheet || index === 1) return;
        sheet.element.hidden = true;
        sheet.canvas.hidden = true;
      });
      let painted = false;
      try {
        painted = await this.paint(activeSheet, page);
        if (!this.destroyed && sequence === this.renderSequence && painted) {
          this.currentPage = page;
          this.lastViewSignature = signature;
          // Show the page the reader asked for as soon as its pixels exist.
          // The previous and next sheets then fill in behind it; waiting for
          // all three made a multi-megabyte PDF feel far slower to open.
          this.positionAfterRender(activeSheet, offset, instant);
          this.reportLocation();
          this.queueNeighborPaint(assigned[0], wanted[0], sequence);
          this.queueNeighborPaint(assigned[2], wanted[2], sequence);
        }
      } finally {
        if (sequence === this.renderSequence) this.renderActive = false;
      }
    }

    /**
     * Rotate the window one page down. The already-painted next sheet becomes
     * current, and the sheet that left the top is repainted below. The scroll
     * position is nudged by the active sheet's movement so the text under the
     * reader does not jump.
     */
    promote() {
      const [prevSheet, currentSheet, nextSheet] = this.sheets;
      if (!prevSheet || !currentSheet || !nextSheet) return false;
      if (nextSheet.page > this.totalPages || nextSheet.page !== currentSheet.page + 1) return false;
      const beforeTop = nextSheet.element.offsetTop;
      this.stack.append(currentSheet.element, nextSheet.element, prevSheet.element);
      this.sheets = [currentSheet, nextSheet, prevSheet];
      currentSheet.canvas.removeAttribute("id");
      currentSheet.brand.removeAttribute("id");
      nextSheet.canvas.id = "pdf-canvas";
      nextSheet.brand.id = "reader-pdf-brand";
      this.canvas = nextSheet.canvas;
      this.currentPage = nextSheet.page;
      this.targetPage = this.currentPage;
      this.lastViewSignature = this.viewSignature(this.currentPage);
      this.paint(prevSheet, this.currentPage + 1).catch(() => {});
      this.viewport.scrollTop += nextSheet.element.offsetTop - beforeTop;
      this.reportLocation();
      return true;
    }

    /** Mirror of promote() for scrolling upwards. */
    demote() {
      const [prevSheet, currentSheet, nextSheet] = this.sheets;
      if (!prevSheet || !currentSheet || !nextSheet) return false;
      if (prevSheet.page < 1 || prevSheet.page !== currentSheet.page - 1) return false;
      const beforeTop = prevSheet.element.offsetTop;
      this.stack.append(nextSheet.element, prevSheet.element, currentSheet.element);
      this.sheets = [nextSheet, prevSheet, currentSheet];
      currentSheet.canvas.removeAttribute("id");
      currentSheet.brand.removeAttribute("id");
      prevSheet.canvas.id = "pdf-canvas";
      prevSheet.brand.id = "reader-pdf-brand";
      this.canvas = prevSheet.canvas;
      this.currentPage = prevSheet.page;
      this.targetPage = this.currentPage;
      this.lastViewSignature = this.viewSignature(this.currentPage);
      this.paint(nextSheet, this.currentPage - 1).catch(() => {});
      this.viewport.scrollTop += prevSheet.element.offsetTop - beforeTop;
      this.reportLocation();
      return true;
    }

    handleScroll() {
      if (this.destroyed || this.spreadMode() || this.scrollFrame) return;
      this.scrollFrame = window.requestAnimationFrame(() => {
        this.scrollFrame = null;
        if (this.destroyed || this.renderActive || performance.now() < this.ignoreScrollUntil) return;
        const band = this.viewport.scrollTop + this.viewport.clientHeight * 0.12;
        let role = -1;
        this.sheets.forEach((sheet, index) => {
          if (role !== -1 || !sheet || sheet.element.hidden) return;
          const top = sheet.element.offsetTop;
          if (top <= band && top + sheet.element.offsetHeight > band) role = index;
        });
        if (role === 2) this.promote();
        else if (role === 0) this.demote();
      });
    }

    reportLocation() {
      this.onLocation({
        page: this.currentPage,
        totalPages: this.totalPages,
        scrollPercent: null,
        engine: this.type
      });
    }

    goTo(pageNumber) {
      if (!this.document) return;
      const page = clamp(Math.round(Number(pageNumber) || this.currentPage), 1, this.totalPages);
      if (this.spreadMode()) {
        this.renderSpread(page, { force: true });
        return;
      }
      const visible = this.sheets.find((sheet) => sheet.page === page && !sheet.element.hidden);
      if (visible) {
        while (this.currentPage < page && this.promote()) { /* rotate down */ }
        while (this.currentPage > page && this.demote()) { /* rotate up */ }
        if (this.currentPage === page) {
          this.positionAfterRender(this.sheets[1], 0, false);
          return;
        }
      }
      this.render(page, { instant: true });
    }

    previous() {
      if (this.spreadMode()) return this.turnSpread(-1);
      this.goTo(this.currentPage - 1);
    }

    next() {
      if (this.spreadMode()) return this.turnSpread(1);
      this.goTo(this.currentPage + 1);
    }

    /** Live pinch preview: scale the painted pages without re-rasterising. */
    setPreviewScale(scale) {
      const target = this.spreadMode() ? this.spread : this.stack;
      if (!target) return;
      const value = clamp(Number(scale) || 1, 0.5, 2.5);
      target.style.transform = value === 1 ? "" : `scale(${value})`;
      target.style.transformOrigin = "center center";
      target.style.willChange = value === 1 ? "" : "transform";
    }

    /**
     * Fullscreen fires a window resize and a fullscreenchange event back to
     * back. Both used to start a fresh PDF raster pass. Coalescing them into a
     * single animation frame, and skipping identical view signatures, keeps the
     * transition responsive.
     */
    resize() {
      if (!this.document) return;
      if (this.resizeFrame) window.cancelAnimationFrame(this.resizeFrame);
      this.resizeFrame = window.requestAnimationFrame(() => {
        this.resizeFrame = null;
        if (this.destroyed || !this.document) return;
        const page = this.targetPage || this.currentPage;
        if (this.viewSignature(page) === this.lastViewSignature && !this.renderActive) return;
        this.render(page, { instant: true, preserveOffset: this.currentOffset() });
      });
    }

    async search(query) {
      const needle = String(query || "").trim().toLowerCase();
      if (!needle || !this.document) return [];
      if (!this.searchTextCache) this.searchTextCache = new Map();
      const matches = [];
      for (let pageNumber = 1; pageNumber <= this.totalPages; pageNumber += 1) {
        if (this.destroyed) return matches;
        let text = this.searchTextCache.get(pageNumber);
        if (text == null) {
          try {
            const page = await this.document.getPage(pageNumber);
            const content = await page.getTextContent();
            text = content.items.map((item) => item.str || "").join(" ").replace(/\s+/g, " ").trim();
          } catch {
            text = "";
          }
          if (this.destroyed) return matches;
          this.searchTextCache.set(pageNumber, text);
        }
        const haystack = text.toLowerCase();
        let index = haystack.indexOf(needle);
        while (index !== -1) {
          const start = Math.max(0, index - 45);
          const end = Math.min(text.length, index + needle.length + 75);
          matches.push({
            page: pageNumber,
            snippet: `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`
          });
          if (matches.length >= 200) return matches;
          index = haystack.indexOf(needle, index + needle.length);
        }
      }
      return matches;
    }

    destroy() {
      this.destroyed = true;
      if (this.resizeFrame) window.cancelAnimationFrame(this.resizeFrame);
      if (this.stageObserverTimer) window.clearTimeout(this.stageObserverTimer);
      if (this.stageObserver) {
        this.stageObserver.disconnect();
        this.stageObserver = null;
      }
      if (this.scrollFrame) window.cancelAnimationFrame(this.scrollFrame);
      this.viewport.removeEventListener("scroll", this.handleScroll);
      this.sheets.forEach((sheet) => {
        try { sheet.canvas._renderTask?.cancel(); } catch { /* already complete */ }
      });
      [this.spreadFlipFront, this.spreadFlipBack].forEach((canvas) => {
        try { canvas?._renderTask?.cancel(); } catch { /* already complete */ }
      });
      if (this.prefetchTimer) {
        try { window.cancelIdleCallback?.(this.prefetchTimer); } catch { /* not idle */ }
        window.clearTimeout(this.prefetchTimer);
      }
      this.pageCache.clear();
      this.pageRenderTasks.clear();
      if (this.spread) this.spread.hidden = true;
      this.loadingTask?.destroy?.();
      this.document?.destroy?.();
      this.loadingTask = null;
      this.document = null;
    }
  }

  /**
   * Protected, page-based renderer for Project Gutenberg and Archive.org text.
   *
   * The whole book used to live in one enormous text block, so a font-size or
   * fullscreen change forced the browser to re-lay out millions of characters
   * (several seconds on large Hindi scans). The text is now split into
   * fixed-size page sheets, and `content-visibility: auto` keeps off-screen
   * pages out of layout, which makes settings changes near-instant. The sheets
   * also give readers an unambiguous page boundary and a page number.
   */
  class ProtectedTextEngine {
    constructor({ viewport, content, onLocation }) {
      this.type = "text";
      this.viewport = viewport;
      this.content = content;
      this.onLocation = onLocation;
      this.pages = [];
      this.pageCount = 1;
      this.totalPages = 1;
      this.currentPage = 1;
      this.reportedPage = 1;
      this.lastPercent = 0;
      this.reportedPercent = 0;
      this.inPageOffset = 0;
      this.chapterCache = null;
      this.scrollFrame = null;
      this.correctTimer = null;
      this.ignoreObserverUntil = 0;
      this.observer = null;
      this.handleScroll = this.handleScroll.bind(this);
      this.handleIntersections = this.handleIntersections.bind(this);
    }

    async load(payload, record) {
      this.content.hidden = false;
      this.buildPages(payload);

      this.viewport.addEventListener("scroll", this.handleScroll, { passive: true });
      // A narrow band near the top of the viewport decides the current page,
      // so a page number only advances once that page is mostly behind you.
      this.observer = new IntersectionObserver(this.handleIntersections, {
        root: this.viewport,
        rootMargin: "-8% 0px -84% 0px",
        threshold: [0, 0.01, 0.5, 1]
      });
      this.pages.forEach((page) => this.observer.observe(page));

      const pageCount = this.pageCount;
      let target = clamp(Math.round(Number(record.lastVisitedPage) || 1), 1, pageCount);
      const savedPercent = clamp(Number(record.lastScrollPercent) || 0, 0, 100);
      // Records written by the old scroll-based reader can point past this
      // edition's page count; fall back to their saved percentage.
      if (savedPercent > 0 && (Number(record.lastVisitedPage) || 1) > pageCount) {
        target = clamp(Math.round((savedPercent / 100) * (pageCount - 1)) + 1, 1, pageCount);
      }
      this.currentPage = target;
      this.reportedPage = target;

      await afterNextPaint();
      this.goTo(target, { instant: true });
      await afterNextPaint();
      this.reportLocation(true);
    }

    /** Fixed page geometry and a character budget that roughly fills a sheet. */
    pageMetrics() {
      const style = getComputedStyle(this.content);
      const fontSize = Number.parseFloat(style.fontSize) || 16;
      const lineHeight = Number.parseFloat(style.lineHeight) || fontSize * 1.95;
      const cardWidth = Math.min(900, Math.max(300, this.viewport.clientWidth - 48));
      const padding = clamp(cardWidth * 0.045, 22, 46);
      const innerWidth = Math.max(200, cardWidth - padding * 2);
      const pageHeight = Math.max(420, this.viewport.clientHeight - 96);
      const bodyHeight = Math.max(240, pageHeight - padding * 2 - 54);
      const charsPerLine = Math.max(20, innerWidth / (fontSize * 0.56));
      const linesPerPage = Math.max(8, Math.floor(bodyHeight / lineHeight));
      return {
        pageHeight,
        charsPerLine,
        linesPerPage,
        // `contain-intrinsic-size` describes the content box, so subtract the
        // sheet padding. Without this, skipped pages are measured 92px too tall
        // and far page jumps drift.
        intrinsicHeight: Math.max(220, pageHeight - padding * 2),
        // 0.92 leaves headroom for paragraph reflow so most sheets stay close
        // to one screen tall.
        budget: Math.round(clamp(charsPerLine * linesPerPage * 0.92, 700, 4500))
      };
    }

    updatePageHeight(metrics = this.pageMetrics()) {
      this.content.style.setProperty("--reader-page-height", `${Math.round(metrics.pageHeight)}px`);
      this.content.style.setProperty("--reader-page-intrinsic", `${Math.round(metrics.intrinsicHeight)}px`);
    }

    buildPages(payload) {
      const metrics = this.pageMetrics();
      this.updatePageHeight(metrics);
      const groups = payload.fragment
        ? this.splitHtmlPages(payload.fragment, metrics.budget)
        : this.splitTextPages(String(payload.text || ""), metrics);

      const root = document.createElement("div");
      root.className = "reader-pages";
      const total = Math.max(1, groups.length);
      const fragment = document.createDocumentFragment();

      groups.forEach((nodes, index) => {
        const section = document.createElement("section");
        section.className = "reader-page";
        section.dataset.page = String(index + 1);
        section.setAttribute("aria-label", `Page ${index + 1} of ${total}`);

        const body = document.createElement("div");
        body.className = "reader-page-body";
        body.append(...nodes);

        const footer = document.createElement("footer");
        footer.className = "reader-page-footer";
        const label = document.createElement("span");
        label.textContent = `Page ${index + 1} of ${total}`;
        footer.append(brandColophon(), label);

        section.append(body, footer);
        fragment.append(section);
        this.pages.push(section);
      });

      root.append(fragment);
      this.content.replaceChildren(root);
      this.pageCount = total;
      this.totalPages = total;
    }

    /**
     * Split plain text into pages of roughly `linesPerPage` visual lines.
     * Counting lines (instead of characters) matters for Hindi OCR scans,
     * whose lines are short and hard-wrapped by the source.
     */
    splitTextPages(text, { charsPerLine, linesPerPage }) {
      const nodes = [];
      const maxLineChars = Math.max(240, Math.floor(charsPerLine * linesPerPage));
      let current = "";
      let currentLines = 0;
      const flush = () => {
        if (current.trim().length) nodes.push(document.createTextNode(current));
        current = "";
        currentLines = 0;
      };
      const addLongLine = (line) => {
        let rest = line.replace(/^\s+/, "");
        while (rest.length > maxLineChars) {
          let cut = rest.lastIndexOf(" ", maxLineChars);
          if (cut < maxLineChars * 0.5) cut = maxLineChars;
          nodes.push(document.createTextNode(rest.slice(0, cut)));
          rest = rest.slice(cut).replace(/^\s+/, "");
        }
        current = rest;
        currentLines = Math.max(1, Math.ceil(rest.length / charsPerLine));
      };

      String(text || "").replace(/\r\n?/g, "\n").split("\n").forEach((line) => {
        if (line.length > maxLineChars) {
          if (current.trim().length) flush();
          addLongLine(line);
          return;
        }
        const visualLines = Math.max(1, Math.ceil(line.length / charsPerLine));
        if (currentLines && currentLines + visualLines > linesPerPage) flush();
        current = current ? `${current}\n${line}` : line;
        currentLines += visualLines;
        if (currentLines >= linesPerPage) flush();
      });
      flush();
      if (!nodes.length) nodes.push(document.createTextNode(""));
      return nodes.map((node) => [node]);
    }

    /** Split sanitised HTML at block boundaries, keeping markup intact. */
    splitHtmlPages(fragment, budget) {
      const groups = [];
      let current = [];
      let length = 0;
      const isBlock = (node) => node.nodeType === Node.ELEMENT_NODE
        && /^(P|DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|LI|UL|OL|DL|DT|DD|BLOCKQUOTE|PRE|H[1-6]|TABLE|FIGURE|FIGCAPTION|HR)$/.test(node.tagName);
      const flush = () => {
        if (current.length) groups.push(current);
        current = [];
        length = 0;
      };

      [...fragment.childNodes].forEach((node) => {
        const nodeLength = (node.textContent || "").length;
        const boundary = isBlock(node) || node.nodeType === Node.TEXT_NODE;
        if (boundary && length && length + nodeLength > budget) flush();
        current.push(node);
        length += nodeLength;
        if (boundary && length >= budget) flush();
      });
      flush();
      if (!groups.length) groups.push([document.createTextNode("")]);
      return groups;
    }

    calculateLocation() {
      const viewportHeight = Math.max(1, this.viewport.clientHeight);
      const maxScroll = Math.max(0, this.viewport.scrollHeight - viewportHeight);
      const scrollPercent = maxScroll ? (this.viewport.scrollTop / maxScroll) * 100 : 100;
      return {
        page: this.currentPage,
        totalPages: this.pageCount,
        scrollPercent,
        engine: this.type
      };
    }

    reportLocation(force = false) {
      const location = this.calculateLocation();
      this.lastPercent = location.scrollPercent;
      this.rememberInPageOffset();
      if (force || location.page !== this.reportedPage || Math.abs(location.scrollPercent - this.reportedPercent) >= 0.5) {
        this.reportedPage = location.page;
        this.reportedPercent = location.scrollPercent;
        this.onLocation(location);
      }
    }

    rememberInPageOffset() {
      const page = this.pages[this.currentPage - 1];
      if (!page) return;
      const rect = page.getBoundingClientRect();
      const stageTop = this.viewport.getBoundingClientRect().top;
      this.inPageOffset = clamp(rect.top - stageTop, -Math.max(0, rect.height - 60), 0);
    }

    handleIntersections(entries) {
      // Programmatic jumps scroll through many pages; let goTo() own the label
      // until the smooth scroll settles instead of flickering page numbers.
      if (performance.now() < this.ignoreObserverUntil) return;
      const stageRect = this.viewport.getBoundingClientRect();
      const bandTop = stageRect.top + stageRect.height * 0.08;
      const bandBottom = stageRect.top + stageRect.height * 0.16;
      let best = null;
      let bestOverlap = 0;
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const overlap = Math.min(entry.boundingClientRect.bottom, bandBottom)
          - Math.max(entry.boundingClientRect.top, bandTop);
        if (overlap > bestOverlap) {
          bestOverlap = overlap;
          best = entry.target;
        }
      });
      if (!best) return;
      const page = Number(best.dataset.page) || 1;
      if (page === this.currentPage) return;
      this.currentPage = page;
      this.inPageOffset = 0;
      this.reportLocation(true);
    }

    handleScroll() {
      if (this.scrollFrame) return;
      this.scrollFrame = window.requestAnimationFrame(() => {
        this.scrollFrame = null;
        this.reportLocation();
      });
    }

    goTo(pageNumber, { instant = false } = {}) {
      const page = clamp(Math.round(Number(pageNumber) || this.currentPage), 1, this.pageCount);
      const target = this.pages[page - 1];
      if (!target) return;
      const previous = this.currentPage;
      const farJump = Math.abs(page - previous) > 3;
      this.currentPage = page;
      this.inPageOffset = 0;
      this.ignoreObserverUntil = performance.now() + (instant || farJump ? 700 : 460);
      const top = target.getBoundingClientRect().top - this.viewport.getBoundingClientRect().top + this.viewport.scrollTop;
      this.viewport.scrollTo({ top: Math.max(0, top), behavior: instant || farJump ? "auto" : "smooth" });
      window.clearTimeout(this.correctTimer);

      // Off-screen sheets are measured from an intrinsic size, so a long jump
      // can land a little short. Nudge towards the sheet until its top is at
      // the viewport top.
      let attempts = 0;
      const settle = () => {
        const delta = target.getBoundingClientRect().top - this.viewport.getBoundingClientRect().top;
        if (Math.abs(delta) > 2 && attempts < 4) {
          this.viewport.scrollTop = Math.max(0, this.viewport.scrollTop + delta);
          attempts += 1;
          this.correctTimer = window.setTimeout(settle, 150);
          return;
        }
        this.ignoreObserverUntil = Math.max(this.ignoreObserverUntil, performance.now() + 60);
        this.reportLocation(true);
      };

      if (instant || farJump) {
        this.reportLocation(true);
        this.correctTimer = window.setTimeout(settle, 80);
      } else {
        this.correctTimer = window.setTimeout(settle, 360);
      }
    }

    goToPercent(percent) {
      const page = clamp(Math.round((clamp(Number(percent) || 0, 0, 100) / 100) * (this.pageCount - 1)) + 1, 1, this.pageCount);
      this.goTo(page);
    }

    getChapters() {
      if (this.chapterCache) return this.chapterCache;
      this.chapterCache = [...this.content.querySelectorAll("h1, h2, h3")]
        .map((heading, index) => {
          const page = heading.closest(".reader-page");
          return {
            index,
            label: heading.textContent.trim().replace(/\s+/g, " "),
            page: Number(page?.dataset.page) || 1
          };
        })
        .filter((chapter) => chapter.label);
      return this.chapterCache;
    }

    scrollToChapter(index) {
      const chapter = this.getChapters()[index];
      if (chapter) this.goTo(chapter.page);
    }

    search(query) {
      const needle = String(query || "").trim().toLowerCase();
      if (!needle) return [];
      const matches = [];
      this.pages.forEach((page, pageIndex) => {
        if (matches.length >= 200) return;
        const text = (page.querySelector(".reader-page-body")?.textContent || "").replace(/\s+/g, " ").trim();
        const haystack = text.toLowerCase();
        let index = haystack.indexOf(needle);
        while (index !== -1) {
          const start = Math.max(0, index - 45);
          const end = Math.min(text.length, index + needle.length + 75);
          matches.push({
            page: pageIndex + 1,
            snippet: `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`
          });
          if (matches.length >= 200) return;
          index = haystack.indexOf(needle, index + needle.length);
        }
      });
      return matches;
    }

    previous() { this.goTo(this.currentPage - 1); }
    next() { this.goTo(this.currentPage + 1); }

    resize() {
      const page = this.currentPage;
      const offset = this.inPageOffset;
      window.requestAnimationFrame(() => {
        this.updatePageHeight();
        const target = this.pages[page - 1];
        if (target) {
          const top = target.getBoundingClientRect().top - this.viewport.getBoundingClientRect().top + this.viewport.scrollTop + offset;
          this.viewport.scrollTop = Math.max(0, top);
        }
        this.reportLocation(true);
      });
    }

    destroy() {
      if (this.scrollFrame) window.cancelAnimationFrame(this.scrollFrame);
      window.clearTimeout(this.correctTimer);
      this.observer?.disconnect();
      this.viewport.removeEventListener("scroll", this.handleScroll);
    }
  }

  class ReaderManager {
    constructor({ container, cache, state, preferences, savePreferences, isComplete, onClose, notify, watermark }) {
      this.container = container;
      this.cache = cache;
      this.state = state;
      this.preferencesApi = preferences;
      this.savePreferences = savePreferences;
      this.isComplete = isComplete;
      this.onClose = onClose;
      this.notify = notify;
      this.watermark = watermark;
      this.engine = null;
      this.book = null;
      this.currentBytes = null;
      this.currentMimeType = null;
      this.currentSourceIdentity = null;
      this.notePage = null;
      this.noteTimer = null;
      this.resizeTimer = null;
      this.resizeSettleTimer = null;
      this.lastLocation = null;
      this.lastSavedAt = 0;
      this.searchMatches = [];
      this.searchIndex = -1;
      this.searchToken = 0;
      this.searchTimer = null;
      this.searchQuery = "";
      this.destroyed = false;
      this.sessionCode = createSessionCode();
      this.watermarkPageKey = "";
      this.gestureCooldownUntil = 0;
      this.wheelAccumulator = 0;
      this.wheelResetTimer = null;
      this.loadingClock = null;
      this.loadingMessage = "";
      this.loadingStartedAt = 0;
      this.toolbarHideTimer = null;
      this.pinch = null;
      this.pinchPreview = 1;
      this.pencilMenuOpen = false;
      this.drawMode = false;
      this.drawings = new Map();
      this.drawStroke = null;
      this.drawSaveTimer = null;
      this.handleResize = this.handleResize.bind(this);
      this.handleKeydown = this.handleKeydown.bind(this);
      this.handleFullscreenChange = this.handleFullscreenChange.bind(this);
    }

    async open(book) {
      this.book = book;
      this.destroyed = false;
      window.clearTimeout(this.searchTimer);
      this.searchToken += 1;
      this.searchMatches = [];
      this.searchIndex = -1;
      this.searchQuery = "";
      document.body.classList.add("reader-mode");
      this.container.innerHTML = this.shell(book);
      // A book can be opened from a scrolled catalog, so reset the document
      // scroll before the fixed reader overlay is painted. Otherwise the
      // toolbar starts above the viewport and looks missing.
      window.scrollTo(0, 0);
      this.bindElements();
      this.loadDrawings();
      this.bindControls();
      this.renderWatermark();
      // Refresh the forensic stamp every minute so a shared screenshot can be
      // tied to a rough time as well as to the signed-in account.
      window.clearInterval(this.watermarkTimer);
      this.watermarkTimer = window.setInterval(() => this.renderWatermark(), 60000);
      this.startLoadingClock();
      this.applyPreferences();
      this.scheduleToolbarHide();
      // The notes column is an explicit choice on phones: it starts closed and
      // only the pencil button can open it. On a wide screen it starts open.
      this.setNotesClosed(this.isNarrowReader());
      if (this.zoomRangeSetting) this.zoomRangeSetting.hidden = book.reader?.engine !== "pdf";

      try {
        const source = await this.loadSource(book);
        if (this.destroyed) return;
        this.currentBytes = source.bytes ? source.bytes.slice(0) : null;
        this.currentMimeType = source.mimeType;
        this.currentSourceIdentity = source.sourceIdentity;
        if (this.offlineInput) {
          this.offlineInput.checked = source.cached;
          this.offlineInput.disabled = book.source === "custom";
        }
        if (this.offlineStatus) {
          this.offlineStatus.textContent = book.source === "custom"
            ? "Administrator PDF stored in IndexedDB"
            : source.cached ? "Loaded from this device" : "Online reader session";
        }

        const record = this.state.getRecord(book.key);
        const completed = Boolean(this.isComplete?.(book.key));
        if (completed) {
          this.completeButton.disabled = true;
          this.completeButton.querySelector("span").textContent = "Completed";
        }

        if (book.reader.engine === "pdf") {
          this.engineLabel.textContent = "PDF.js Canvas";
          this.locationLabel.textContent = "Page";
          this.pageBookmarkLabel.textContent = "Bookmark page";
          this.chaptersSection.hidden = true;
          this.engine = new PdfCanvasEngine({
            viewport: this.viewport,
            canvas: this.canvas,
            onLocation: (location) => this.handleLocation(location),
            onProgress: (message) => this.setLoading(message),
            getPdfJs: () => this.waitForPdfJs(),
            getViewOptions: () => {
              const preferences = this.preferencesApi();
              return {
                zoom: preferences.pdfZoom,
                layout: this.effectivePdfLayout(),
                rotation: this.effectivePdfRotation()
              };
            }
          });
          await this.engine.load(source, record);
          this.warmPdfCache(source, book);
        } else {
          this.engineLabel.textContent = "Protected Text";
          this.locationLabel.textContent = "Page";
          this.pageBookmarkLabel.textContent = "Bookmark position";
          const content = this.prepareTextContent(source.bytes, source.mimeType);
          this.engine = new ProtectedTextEngine({
            viewport: this.viewport,
            content: this.textSurface,
            onLocation: (location) => this.handleLocation(location)
          });
          await this.engine.load(content, record);
          this.buildChapters();
        }
        if (!this.destroyed) {
          this.loading.hidden = true;
          this.stopLoadingClock();
          this.applyPreferences();
        }
      } catch (error) {
        if (this.destroyed || error?.name === "AbortError") return;
        console.error("Reader failed to open.", error);
        this.showError(error.message || "The digital edition could not be opened.");
      }
    }

    shell(book) {
      const engineName = book.reader?.engine === "pdf" ? "PDF.js Canvas" : "Protected Text";
      return `
        <section class="reader-shell" id="reader-root" aria-label="Read-only e-reader">
          <header class="reader-toolbar">
            <div class="reader-book-identity">
              <button class="reader-icon-button" id="reader-exit" type="button" aria-label="Close reader">←</button>
              <div><span>Read-Only Mode · <b id="reader-engine-label">${engineName}</b></span><strong>${escapeHTML(book.title)}</strong><small>${escapeHTML(book.category || "Reader edition")}${book.pages ? ` · ${Number(book.pages)} pages` : ""}</small></div>
            </div>
            <div class="reader-pagination" aria-label="Reader navigation">
              <button class="reader-icon-button" id="reader-previous" type="button" aria-label="Previous page">‹</button>
              <label id="reader-location-label" for="reader-page-input">Page</label>
              <input id="reader-page-input" type="number" min="1" value="1" inputmode="numeric" aria-label="Reader page number">
              <span id="reader-page-total">/ —</span>
              <button class="reader-icon-button" id="reader-next" type="button" aria-label="Next page">›</button>
            </div>
            <div class="reader-toolbar-actions">
              <button class="reader-icon-button" id="reader-search-toggle" type="button" aria-controls="reader-search-panel" aria-expanded="false" aria-label="Search inside book" title="Search inside (Ctrl+F)"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m16.2 16.2 4.1 4.1"></path></svg></button>
              <button class="reader-tool-button" id="reader-page-bookmark" type="button" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4V3Z"></path></svg><span id="reader-page-bookmark-label">Bookmark page</span></button>
              <button class="reader-tool-button reader-complete" id="reader-complete" type="button" aria-label="Mark book complete"><b aria-hidden="true">✓</b><span>Mark complete</span></button>
              <div class="reader-zoom-controls" role="group" aria-label="Zoom controls">
                <button class="reader-zoom-button" type="button" data-reader-zoom="out" aria-label="Zoom out">−</button>
                <button class="reader-zoom-value" type="button" data-reader-zoom="reset" aria-label="Reset zoom"><span data-reader-zoom-label>100%</span></button>
                <button class="reader-zoom-button" type="button" data-reader-zoom="in" aria-label="Zoom in">+</button>
              </div>
              <button class="reader-icon-button" id="reader-rotate" type="button" aria-label="Rotate page 90 degrees" title="Rotate page (R)">⟳</button>
              <button class="reader-icon-button" id="reader-theme-toggle" type="button" aria-label="Switch to dark reading theme" title="Toggle light and dark reading theme">☾</button>
              <button class="reader-icon-button" id="reader-fullscreen" type="button" aria-label="Enter full screen" aria-pressed="false" title="Toggle full screen (F)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"></path></svg></button>
              <button class="reader-icon-button" id="reader-settings-toggle" type="button" aria-controls="reader-settings" aria-expanded="false" aria-label="Reading appearance settings">Aa</button>
              <button class="reader-icon-button notes-toggle" id="reader-notes-toggle" type="button" aria-controls="reader-notes" aria-expanded="false" aria-label="Toggle notes sidebar">✎</button>
            </div>
            <div class="reader-settings-popover" id="reader-settings" hidden>
              <div class="reader-setting"><span>Text size</span><div class="reader-setting-buttons"><button type="button" data-reader-font="down" aria-label="Decrease text size">A−</button><button type="button" data-reader-font="up" aria-label="Increase text size">A+</button></div></div>
              <div class="reader-setting"><span>Zoom</span><div class="reader-setting-buttons"><button type="button" data-reader-zoom="out" aria-label="Zoom out">−</button><button type="button" data-reader-zoom="reset" aria-label="Reset zoom"><span data-reader-zoom-label>100%</span></button><button type="button" data-reader-zoom="in" aria-label="Zoom in">+</button></div></div>
              <div class="reader-setting"><span>Theme</span><div class="reader-setting-buttons"><button type="button" data-reader-theme="paper">Light</button><button type="button" data-reader-theme="sepia">Sepia</button><button type="button" data-reader-theme="night">Dark</button></div></div>
              <div class="reader-setting"><span>Page view</span><div class="reader-setting-buttons"><button type="button" data-reader-layout="auto">Single</button><button type="button" data-reader-layout="portrait">Portrait</button><button type="button" data-reader-layout="landscape">Spread</button></div></div>
              <div class="reader-setting"><span>Rotate page</span><div class="reader-setting-buttons"><button type="button" data-reader-rotate="-90" aria-label="Rotate page left" title="Rotate page left">↺</button><button type="button" data-reader-rotate="0">Upright</button><button type="button" data-reader-rotate="90" aria-label="Rotate page right" title="Rotate page right">↻</button><button type="button" data-reader-auto-rotate aria-label="Follow device orientation" title="Follow device orientation">Device</button></div></div>
              <label class="reader-setting" data-reader-pdf-setting><span>Page size</span><div class="reader-setting-slider"><input id="reader-zoom-range" type="range" min="50" max="250" step="10" value="100" aria-label="Page size"><output data-reader-zoom-label>100%</output></div></label>
              <label class="reader-setting"><span>Line spacing</span><select id="reader-line-height"><option value="1.6">Compact</option><option value="1.95">Comfortable</option><option value="2.2">Relaxed</option></select></label>
              <div class="reader-setting reader-setting-note">
                <span>Protection</span>
                <small id="reader-watermark-code">Loading your watermark…</small>
              </div>
            </div>
            <div class="reader-progress-track" aria-hidden="true"><div class="reader-progress-fill" id="reader-progress-fill"></div></div>
          </header>
          <div class="reader-search-panel" id="reader-search-panel" role="search" aria-label="Search inside this book" hidden>
            <div class="reader-search-row">
              <input id="reader-search-input" type="search" placeholder="Search inside this book" aria-label="Search inside this book" autocomplete="off" spellcheck="false">
              <span class="reader-search-status" id="reader-search-status" role="status">Type to search</span>
              <button type="button" id="reader-search-prev" aria-label="Previous match" title="Previous match" disabled>↑</button>
              <button type="button" id="reader-search-next" aria-label="Next match" title="Next match" disabled>↓</button>
              <button type="button" id="reader-search-close" aria-label="Close search" title="Close search">×</button>
            </div>
            <p class="reader-search-snippet" id="reader-search-snippet" hidden></p>
          </div>
          <div class="reader-pencil-menu" id="reader-pencil-menu" role="menu" aria-label="Pencil tools" hidden>
            <button type="button" role="menuitem" data-pencil-action="notes"><span aria-hidden="true">✎</span><span><strong>Make notes</strong><small>Write beside the page</small></span></button>
            <button type="button" role="menuitem" data-pencil-action="draw"><span aria-hidden="true">✐</span><span><strong>Draw</strong><small>Write or sketch on the page</small></span></button>
          </div>
          <button class="reader-floating-pencil" id="reader-floating-notes" type="button" aria-label="Open pencil tools" aria-haspopup="menu" aria-controls="reader-pencil-menu" aria-expanded="false">✎</button>
          <div class="reader-draw-toolbar" id="reader-draw-toolbar" role="toolbar" aria-label="Drawing tools" hidden>
            <span class="reader-draw-status" id="reader-draw-status">Drawing on page 1</span>
            <button type="button" data-draw-action="undo">Undo</button>
            <button type="button" data-draw-action="clear">Clear</button>
            <button type="button" data-draw-action="done" class="is-primary">Done</button>
          </div>
          <div class="reader-watermark" id="reader-watermark" aria-hidden="true" hidden></div>
          <div class="reader-workspace">
            <main class="reader-stage" id="reader-stage">
              <div class="reader-loading" id="reader-loading" role="status"><span class="reader-spinner" aria-hidden="true"></span><p id="reader-loading-text">Checking browser storage…</p></div>
              <canvas id="pdf-canvas" tabindex="0" hidden aria-label="PDF page canvas"></canvas>
              <article class="text-reader-content" id="text-reader-content" tabindex="0" hidden aria-label="Protected book text"></article>
              <canvas id="reader-draw-layer" class="reader-draw-layer" aria-label="Freehand drawing layer" hidden></canvas>
              <p class="reader-security-note">Protected in-app view · every page is watermarked to your account · scroll to read, swipe sideways to turn pages</p>
            </main>
            <aside class="reader-notes" id="reader-notes" aria-label="Page notes">
              <header><div><span>Reading notes</span><h2 id="reader-note-title">Notes</h2></div><span class="reader-note-status" id="reader-note-status">No note here</span></header>
              <label class="sr-only" for="reader-note">Notes for the current page</label>
              <textarea id="reader-note" maxlength="10000" placeholder="Write a private note for this page…"></textarea>
              <section class="reader-chapters" id="reader-chapters-section" hidden><h3>Chapters</h3><div id="reader-chapters"></div></section>
              <section class="reader-saved-pages"><h3>Bookmarked positions</h3><div id="reader-bookmarked-pages"><span class="reader-empty-meta">No bookmarks yet.</span></div></section>
              <footer><span id="reader-offline-status">Checking offline availability…</span><button class="reader-export-button" id="reader-export-notes" type="button">Export notes (.md)</button><small>Notes and progress use localStorage. Offline document bytes use IndexedDB.</small></footer>
            </aside>
          </div>
        </section>
      `;
    }

    /**
     * Faint, per-account forensic watermark. A screenshot cannot be blocked,
     * but the account, the minute and the per-session code make a shared copy
     * traceable to one reader session and one page.
     */
    renderWatermark(location = this.lastLocation) {
      const layer = this.root?.querySelector("#reader-watermark");
      if (!layer) return;
      const account = String(this.watermark?.() || "").trim();
      if (!account) {
        layer.hidden = true;
        return;
      }
      const page = Number(location?.page) || 0;
      const total = Number(location?.totalPages) || 0;
      const details = [this.sessionCode];
      if (page && total) details.push(`p.${page}/${total}`);
      const text = `${account} · ${details.join(" · ")}`;
      const codeField = this.root?.querySelector("#reader-watermark-code");
      if (codeField) codeField.textContent = `${account} · ${this.sessionCode}`;
      this.watermarkPageKey = page && total ? `${page}/${total}` : "";
      layer.hidden = false;
      const tile = `<span>${escapeHTML(text)}</span>`;
      layer.innerHTML = Array.from({ length: 24 }, () => tile).join("");
    }

    bindElements() {
      this.root = document.querySelector("#reader-root");
      this.viewport = document.querySelector("#reader-stage");
      this.canvas = document.querySelector("#pdf-canvas");
      this.notesPanel = document.querySelector("#reader-notes");
      this.textSurface = document.querySelector("#text-reader-content");
      this.loading = document.querySelector("#reader-loading");
      this.loadingText = document.querySelector("#reader-loading-text");
      this.previousButton = document.querySelector("#reader-previous");
      this.nextButton = document.querySelector("#reader-next");
      this.pageInput = document.querySelector("#reader-page-input");
      this.pageTotal = document.querySelector("#reader-page-total");
      this.locationLabel = document.querySelector("#reader-location-label");
      this.engineLabel = document.querySelector("#reader-engine-label");
      this.searchToggle = document.querySelector("#reader-search-toggle");
      this.searchPanel = document.querySelector("#reader-search-panel");
      this.searchInput = document.querySelector("#reader-search-input");
      this.searchStatus = document.querySelector("#reader-search-status");
      this.searchSnippet = document.querySelector("#reader-search-snippet");
      this.searchPrev = document.querySelector("#reader-search-prev");
      this.searchNext = document.querySelector("#reader-search-next");
      this.searchClose = document.querySelector("#reader-search-close");
      this.exportNotesButton = document.querySelector("#reader-export-notes");
      this.pageBookmark = document.querySelector("#reader-page-bookmark");
      this.pageBookmarkLabel = document.querySelector("#reader-page-bookmark-label");
      this.completeButton = document.querySelector("#reader-complete");
      this.noteInput = document.querySelector("#reader-note");
      this.noteTitle = document.querySelector("#reader-note-title");
      this.noteStatus = document.querySelector("#reader-note-status");
      this.savedPages = document.querySelector("#reader-bookmarked-pages");
      this.offlineInput = document.querySelector("#reader-offline");
      this.offlineStatus = document.querySelector("#reader-offline-status");
      this.notesToggle = document.querySelector("#reader-notes-toggle");
      this.settingsToggle = document.querySelector("#reader-settings-toggle");
      this.settingsPanel = document.querySelector("#reader-settings");
      this.themeToggle = document.querySelector("#reader-theme-toggle");
      this.rotateButton = document.querySelector("#reader-rotate");
      this.fullscreenToggle = document.querySelector("#reader-fullscreen");
      this.floatingPencil = document.querySelector("#reader-floating-notes");
      this.pencilMenu = document.querySelector("#reader-pencil-menu");
      this.drawToolbar = document.querySelector("#reader-draw-toolbar");
      this.drawStatus = document.querySelector("#reader-draw-status");
      this.drawLayer = document.querySelector("#reader-draw-layer");
      this.zoomRange = document.querySelector("#reader-zoom-range");
      this.zoomRangeSetting = this.zoomRange?.closest("[data-reader-pdf-setting]") || null;
      this.zoomLabels = [...document.querySelectorAll("[data-reader-zoom-label]")];
      this.progressFill = document.querySelector("#reader-progress-fill");
      this.chaptersSection = document.querySelector("#reader-chapters-section");
      this.chaptersList = document.querySelector("#reader-chapters");
      this.lineHeightInput = document.querySelector("#reader-line-height");
    }

    isNarrowReader() {
      return Boolean(window.matchMedia?.("(max-width: 900px), (max-height: 560px)").matches);
    }

    /**
     * Keep the notes column under explicit control. Marking it inert when
     * closed also stops the browser from scrolling an off-screen textarea into
     * view after a page jump, which made the panel look as if it opened itself.
     */
    setNotesClosed(closed) {
      if (!this.root) return;
      this.root.classList.toggle("notes-closed", closed);
      this.notesToggle?.setAttribute("aria-expanded", String(!closed));
      if (this.notesPanel) {
        if (closed) this.notesPanel.setAttribute("inert", "");
        else this.notesPanel.removeAttribute("inert");
      }
      if (closed && this.notesPanel?.contains(document.activeElement)) {
        this.notesToggle?.focus({ preventScroll: true });
      }
    }

    closeNotesForJump() {
      if (this.isNarrowReader()) this.setNotesClosed(true);
    }

    bindControls() {
      document.querySelector("#reader-exit").addEventListener("click", () => this.onClose());
      this.previousButton.addEventListener("click", () => this.changeLocation("previous"));
      this.nextButton.addEventListener("click", () => this.changeLocation("next"));
      this.pageInput.addEventListener("change", () => this.goTo(this.pageInput.value));
      this.pageInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          this.goTo(this.pageInput.value);
        }
      });
      this.pageBookmark.addEventListener("click", () => this.toggleBookmark());
      this.completeButton.addEventListener("click", () => this.markComplete());
      this.searchToggle?.addEventListener("click", () => {
        if (this.searchPanel?.hidden) this.openSearch();
        else this.closeSearch();
      });
      this.searchClose?.addEventListener("click", () => this.closeSearch());
      this.searchPrev?.addEventListener("click", () => this.stepSearch(-1));
      this.searchNext?.addEventListener("click", () => this.stepSearch(1));
      this.searchInput?.addEventListener("input", () => this.scheduleSearch());
      this.searchInput?.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          const value = this.searchInput.value.trim();
          if (this.searchMatches.length && value.toLowerCase() === this.searchQuery) {
            this.stepSearch(event.shiftKey ? -1 : 1);
          } else {
            this.runSearch(value);
          }
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          this.closeSearch();
        }
      });
      this.exportNotesButton?.addEventListener("click", () => this.exportNotesMarkdown());
      this.noteInput.addEventListener("input", () => this.scheduleNoteSave());
      this.noteInput.addEventListener("blur", () => this.saveNoteNow());
      this.savedPages.addEventListener("click", (event) => {
        const bookmark = event.target.closest("[data-reader-bookmark]");
        if (bookmark) this.goToBookmark(Number(bookmark.dataset.readerBookmark));
      });
      this.chaptersList.addEventListener("click", (event) => {
        const chapter = event.target.closest("[data-reader-chapter]");
        if (chapter) {
          this.closeNotesForJump();
          this.engine?.scrollToChapter?.(Number(chapter.dataset.readerChapter));
        }
      });
      this.offlineInput?.addEventListener("change", () => this.toggleOffline(this.offlineInput.checked));
      this.notesToggle.addEventListener("click", () => {
        this.setNotesClosed(!this.root.classList.contains("notes-closed"));
      });
      this.settingsToggle.addEventListener("click", () => {
        const opening = this.settingsPanel.hidden;
        this.settingsPanel.hidden = !opening;
        this.settingsToggle.setAttribute("aria-expanded", String(opening));
      });
      this.settingsPanel.addEventListener("click", (event) => {
        const font = event.target.closest("[data-reader-font]");
        if (font) this.changePreference("fontSize", this.preferencesApi().fontSize + (font.dataset.readerFont === "up" ? 0.1 : -0.1));
        const theme = event.target.closest("[data-reader-theme]");
        if (theme) this.changePreference("theme", theme.dataset.readerTheme);
        const layout = event.target.closest("[data-reader-layout]");
        if (layout) this.changePreference("layout", layout.dataset.readerLayout);
        const rotate = event.target.closest("[data-reader-rotate]");
        if (rotate) this.rotatePdf(Number(rotate.dataset.readerRotate));
        const autoRotate = event.target.closest("[data-reader-auto-rotate]");
        if (autoRotate) this.setAutoRotate(!this.preferencesApi().autoRotate);
      });
      document.querySelectorAll("[data-reader-zoom]").forEach((button) => {
        button.addEventListener("click", () => this.changeZoom(button.dataset.readerZoom));
      });
      this.rotateButton?.addEventListener("click", () => this.rotatePdf(90));
      this.themeToggle.addEventListener("click", () => this.toggleTheme());
      this.fullscreenToggle.addEventListener("click", () => this.toggleFullscreen());
      this.handleOrientationChange = () => {
        if (!this.destroyed && this.preferencesApi().autoRotate) this.handleResize();
      };
      window.screen?.orientation?.addEventListener?.("change", this.handleOrientationChange);
      document.addEventListener("fullscreenchange", this.handleFullscreenChange);
      this.lineHeightInput.addEventListener("change", () => this.changePreference("lineHeight", Number(this.lineHeightInput.value)));
      this.floatingPencil?.addEventListener("click", (event) => {
        event.stopPropagation();
        this.togglePencilMenu();
      });
      this.pencilMenu?.addEventListener("click", (event) => {
        const action = event.target.closest("[data-pencil-action]")?.dataset.pencilAction;
        if (!action) return;
        this.closePencilMenu();
        if (action === "notes") {
          this.setDrawMode(false);
          this.setNotesClosed(false);
        } else if (action === "draw") {
          this.setDrawMode(true);
        }
      });
      this.drawToolbar?.addEventListener("click", (event) => {
        const action = event.target.closest("[data-draw-action]")?.dataset.drawAction;
        if (!action) return;
        if (action === "undo") this.undoDrawing();
        else if (action === "clear") this.clearDrawing();
        else if (action === "done") this.setDrawMode(false);
      });
      this.bindDrawing();
      document.addEventListener("pointerdown", (event) => {
        if (!this.pencilMenuOpen) return;
        if (this.pencilMenu?.contains(event.target) || this.floatingPencil?.contains(event.target)) return;
        this.closePencilMenu();
      });
      this.zoomRange?.addEventListener("input", () => {
        this.changePreference("pdfZoom", Number(this.zoomRange.value) / 100);
      });
      // The toolbar hides after two seconds of inactivity in every layout.
      // Moving the pointer or a finger to the top edge brings it back, and a
      // tap on the stage toggles it without needing the exit logo.
      this.handleReaderPointerMove = (event) => {
        if (!this.root || this.destroyed) return;
        const point = event.touches?.[0] || event;
        const y = Number(point.clientY);
        if (Number.isFinite(y) && y <= 96) {
          this.setToolbarHidden(false);
        }
        this.scheduleToolbarHide();
      };
      window.addEventListener("pointermove", this.handleReaderPointerMove, { passive: true });
      window.addEventListener("touchstart", this.handleReaderPointerMove, { passive: true });
      this.root.querySelector(".reader-toolbar")?.addEventListener("pointerdown", () => {
        this.setToolbarHidden(false);
        this.scheduleToolbarHide();
      });
      this.root.querySelector(".reader-toolbar")?.addEventListener("pointerup", () => this.scheduleToolbarHide());
      this.viewport?.addEventListener("click", (event) => this.handleStageTap(event));

      // Both display engines block context menus and copy events. HTML is
      // rebuilt from an allowlist; it never passes through innerHTML.
      this.viewport.addEventListener("contextmenu", (event) => event.preventDefault());
      this.viewport.addEventListener("copy", (event) => event.preventDefault());
      this.viewport.addEventListener("dragstart", (event) => event.preventDefault());
      this.bindPageGestures();
      window.addEventListener("resize", this.handleResize);
      window.addEventListener("keydown", this.handleKeydown);
    }

    /* ---------------------------------------------------------------------
       Pencil tools: a small menu above the corner pencil offers "Make notes"
       and "Draw". Drawing paints freehand ink on a transparent canvas that
       floats over the current page, stores strokes per page and keeps them on
       this device so a sketch survives closing the reader.
       --------------------------------------------------------------------- */
    togglePencilMenu(force) {
      const open = typeof force === "boolean" ? force : !this.pencilMenuOpen;
      this.pencilMenuOpen = open;
      if (this.pencilMenu) this.pencilMenu.hidden = !open;
      this.floatingPencil?.setAttribute("aria-expanded", String(open));
    }

    closePencilMenu() {
      this.togglePencilMenu(false);
    }

    drawingPage() {
      return Number(this.lastLocation?.page) || Number(this.notePage) || 1;
    }

    drawingStorageKey() {
      return `scholarscroll-drawing-v1:${this.book?.key || "book"}`;
    }

    loadDrawings() {
      try {
        const raw = window.localStorage.getItem(this.drawingStorageKey());
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return;
        this.drawings = new Map(Object.entries(parsed));
      } catch {
        this.drawings = new Map();
      }
    }

    saveDrawings() {
      try {
        const plain = {};
        for (const [page, strokes] of this.drawings) {
          if (Array.isArray(strokes) && strokes.length) plain[page] = strokes;
        }
        window.localStorage.setItem(this.drawingStorageKey(), JSON.stringify(plain));
      } catch {
        /* Private-mode quota failures are harmless; the ink stays on screen. */
      }
    }

    updateDrawStatus() {
      if (this.drawStatus) this.drawStatus.textContent = `Drawing on page ${this.drawingPage()}`;
    }

    resizeDrawLayer() {
      if (!this.drawLayer || !this.viewport) return;
      const rect = this.viewport.getBoundingClientRect();
      this.drawLayer.style.left = `${rect.left}px`;
      this.drawLayer.style.top = `${rect.top}px`;
      this.drawLayer.style.width = `${rect.width}px`;
      this.drawLayer.style.height = `${rect.height}px`;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      this.drawLayer.width = Math.max(1, Math.round(rect.width * ratio));
      this.drawLayer.height = Math.max(1, Math.round(rect.height * ratio));
      const context = this.drawLayer.getContext("2d");
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.lineCap = "round";
      context.lineJoin = "round";
      context.lineWidth = 2.4;
      context.strokeStyle = "#d94848";
      this.drawContext = context;
      this.redrawDrawing();
    }

    redrawDrawing() {
      if (!this.drawContext || !this.drawLayer) return;
      const width = this.drawLayer.clientWidth || this.drawLayer.getBoundingClientRect().width;
      const height = this.drawLayer.clientHeight || this.drawLayer.getBoundingClientRect().height;
      const context = this.drawContext;
      context.clearRect(0, 0, width, height);
      context.lineWidth = 2.4;
      context.strokeStyle = "#d94848";
      const strokes = this.drawings.get(String(this.drawingPage())) || [];
      for (const stroke of strokes) {
        if (!Array.isArray(stroke) || stroke.length < 2) continue;
        context.beginPath();
        stroke.forEach((point, index) => {
          const x = point.x * width;
          const y = point.y * height;
          if (index === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.stroke();
      }
    }

    setDrawMode(active) {
      if (!this.drawLayer || !this.drawToolbar) return;
      const next = Boolean(active);
      this.drawMode = next;
      this.root?.classList.toggle("is-drawing", next);
      this.drawLayer.hidden = !next;
      this.drawToolbar.hidden = !next;
      this.floatingPencil?.classList.toggle("is-active", next);
      this.floatingPencil?.setAttribute("aria-expanded", String(next));
      this.closePencilMenu();
      if (next) {
        this.setNotesClosed(true);
        this.setToolbarHidden(false);
        window.clearTimeout(this.toolbarHideTimer);
        this.updateDrawStatus();
        this.resizeDrawLayer();
        this.drawLayer.focus?.({ preventScroll: true });
      } else {
        this.drawStroke = null;
        this.saveDrawings();
        this.updateDrawStatus();
      }
    }

    bindDrawing() {
      const layer = this.drawLayer;
      if (!layer) return;
      const pointFor = (event) => {
        const rect = layer.getBoundingClientRect();
        if (!rect.width || !rect.height) return { x: 0, y: 0 };
        return {
          x: clamp((event.clientX - rect.left) / rect.width, 0, 1),
          y: clamp((event.clientY - rect.top) / rect.height, 0, 1)
        };
      };
      const paintSegment = (from, to) => {
        const context = this.drawContext;
        if (!context) return;
        const rect = layer.getBoundingClientRect();
        context.beginPath();
        context.moveTo(from.x * rect.width, from.y * rect.height);
        context.lineTo(to.x * rect.width, to.y * rect.height);
        context.stroke();
      };
      layer.addEventListener("pointerdown", (event) => {
        if (!this.drawMode) return;
        event.preventDefault();
        event.stopPropagation();
        layer.setPointerCapture?.(event.pointerId);
        const point = pointFor(event);
        this.drawStroke = [point];
        this.drawStrokePage = this.drawingPage();
      });
      layer.addEventListener("pointermove", (event) => {
        if (!this.drawMode || !this.drawStroke) return;
        event.preventDefault();
        event.stopPropagation();
        const point = pointFor(event);
        const previous = this.drawStroke[this.drawStroke.length - 1];
        this.drawStroke.push(point);
        paintSegment(previous, point);
      });
      const finish = (event) => {
        if (!this.drawStroke) return;
        event?.preventDefault?.();
        const stroke = this.drawStroke;
        this.drawStroke = null;
        const page = this.drawStrokePage || this.drawingPage();
        if (stroke.length < 2) return;
        const key = String(page);
        const strokes = this.drawings.get(key) || [];
        strokes.push(stroke);
        this.drawings.set(key, strokes);
        this.saveDrawings();
        this.redrawDrawing();
      };
      layer.addEventListener("pointerup", finish);
      layer.addEventListener("pointercancel", finish);
      layer.addEventListener("pointerleave", (event) => {
        if (event.buttons === 0) finish(event);
      });
    }

    undoDrawing() {
      const key = String(this.drawingPage());
      const strokes = this.drawings.get(key) || [];
      if (!strokes.length) return;
      strokes.pop();
      if (strokes.length) this.drawings.set(key, strokes);
      else this.drawings.delete(key);
      this.redrawDrawing();
      this.saveDrawings();
    }

    clearDrawing() {
      this.drawings.delete(String(this.drawingPage()));
      this.redrawDrawing();
      this.saveDrawings();
    }

    /**
     * Page turning by touch and trackpad. Vertical panning and wheel scrolling
     * stay native so pages flow into one another; horizontal swipes or
     * sideways scrolling always change the page.
     */
    bindPageGestures() {
      const stage = this.viewport;
      let touch = null;

      stage.addEventListener("touchstart", (event) => {
        if (this.drawMode) return;
        if (event.touches.length === 2) {
          touch = null;
          if (this.book?.reader?.engine === "pdf") {
            const [a, b] = event.touches;
            this.pinch = {
              distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
              zoom: Number(this.preferencesApi().pdfZoom) || 1
            };
            this.pinchPreview = this.pinch.zoom;
          }
          return;
        }
        if (event.touches.length !== 1) {
          touch = null;
          this.pinch = null;
          return;
        }
        const point = event.touches[0];
        touch = { x: point.clientX, y: point.clientY };
      }, { passive: true });

      stage.addEventListener("touchmove", (event) => {
        if (this.drawMode) return;
        if (!this.pinch || event.touches.length !== 2) return;
        event.preventDefault();
        const [a, b] = event.touches;
        const distance = Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
        const next = clamp(this.pinch.zoom * (distance / this.pinch.distance), 0.5, 2.5);
        this.pinchPreview = next;
        this.engine?.setPreviewScale?.(next / this.pinch.zoom);
      }, { passive: false });

      stage.addEventListener("touchend", (event) => {
        if (this.drawMode) return;
        if (this.pinch) {
          if (event.touches.length < 2) {
            const next = Math.round(this.pinchPreview * 10) / 10;
            this.pinch = null;
            this.engine?.setPreviewScale?.(1);
            if (Math.abs(next - (Number(this.preferencesApi().pdfZoom) || 1)) >= 0.1) {
              this.changePreference("pdfZoom", next);
            }
          }
          return;
        }
        if (!touch) return;
        const point = event.changedTouches[0];
        const started = touch;
        touch = null;
        this.handlePageGesture(point.clientX - started.x, point.clientY - started.y);
      }, { passive: true });

      stage.addEventListener("wheel", (event) => this.handleWheelNavigation(event), { passive: false });
    }

    handlePageGesture(dx, dy) {
      if (performance.now() < this.gestureCooldownUntil) return;
      const horizontallyScrollable = this.viewport.scrollWidth > this.viewport.clientWidth + 4;
      const horizontal = Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.2;
      if (horizontal && !horizontallyScrollable) this.turnPage(dx < 0 ? 1 : -1);
    }

    handleWheelNavigation(event) {
      if (this.drawMode) {
        event.preventDefault();
        return;
      }
      if (event.ctrlKey) return;
      const horizontallyScrollable = this.viewport.scrollWidth > this.viewport.clientWidth + 4;
      const verticallyScrollable = this.viewport.scrollHeight > this.viewport.clientHeight + 8;
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.15;
      const shifted = event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX);

      // A landscape spread has no vertical page stack to scroll, so an
      // ordinary wheel turns the book instead of doing nothing. When the
      // reader has zoomed in, the wheel keeps its normal panning job.
      if (this.spreadMode() && !horizontal && !shifted && !verticallyScrollable) {
        event.preventDefault();
        if (performance.now() < this.gestureCooldownUntil) return;
        window.clearTimeout(this.wheelResetTimer);
        this.wheelAccumulator += event.deltaY;
        this.wheelResetTimer = window.setTimeout(() => { this.wheelAccumulator = 0; }, 260);
        if (Math.abs(this.wheelAccumulator) < 52) return;
        const direction = this.wheelAccumulator > 0 ? 1 : -1;
        this.wheelAccumulator = 0;
        this.turnPage(direction);
        return;
      }

      if ((horizontal || shifted) && !horizontallyScrollable) {
        event.preventDefault();
        if (performance.now() < this.gestureCooldownUntil) return;
        window.clearTimeout(this.wheelResetTimer);
        this.wheelAccumulator += shifted ? event.deltaY : event.deltaX;
        this.wheelResetTimer = window.setTimeout(() => { this.wheelAccumulator = 0; }, 260);
        if (Math.abs(this.wheelAccumulator) < 52) return;
        const direction = this.wheelAccumulator > 0 ? 1 : -1;
        this.wheelAccumulator = 0;
        this.turnPage(direction);
      }
    }

    turnPage(direction) {
      if (performance.now() < this.gestureCooldownUntil) return;
      this.gestureCooldownUntil = performance.now() + 420;
      this.changeLocation(direction > 0 ? "next" : "previous");
    }

    applyPreferences() {
      const preferences = this.preferencesApi();
      const theme = ["paper", "sepia", "night"].includes(preferences.theme) ? preferences.theme : "paper";
      const layout = ["auto", "portrait", "landscape"].includes(preferences.layout) ? preferences.layout : "auto";
      const fontSize = clamp(Number(preferences.fontSize) || 1, 0.8, 2);
      const lineHeight = clamp(Number(preferences.lineHeight) || 1.95, 1.4, 2.4);
      this.root.dataset.readerTheme = theme;
      this.root.dataset.readerLayout = layout;
      // A zoomed PDF may be wider than the stage, so it needs native
      // horizontal panning; everything else turns pages on a sideways swipe.
      const pdfZoomed = this.book?.reader?.engine === "pdf" && (Number(preferences.pdfZoom) || 1) > 1;
      if (this.viewport) this.viewport.style.touchAction = pdfZoomed ? "pan-x pan-y" : "pan-y";
      this.root.style.setProperty("--reader-font-scale", String(fontSize));
      this.root.style.setProperty("--reader-line-height", String(lineHeight));
      this.lineHeightInput.value = String(lineHeight);
      if (this.zoomRange) {
        const pdfZoom = clamp(Number(preferences.pdfZoom) || 1, 0.5, 2.5);
        this.zoomRange.value = String(Math.round(pdfZoom * 100));
      }
      this.settingsPanel.querySelectorAll("[data-reader-theme]").forEach((button) => {
        button.classList.toggle("active", button.dataset.readerTheme === theme);
        button.setAttribute("aria-pressed", String(button.dataset.readerTheme === theme));
      });
      this.settingsPanel.querySelectorAll("[data-reader-layout]").forEach((button) => {
        button.classList.toggle("active", button.dataset.readerLayout === layout);
        button.setAttribute("aria-pressed", String(button.dataset.readerLayout === layout));
      });
      const rotation = this.effectivePdfRotation();
      const autoRotate = Boolean(preferences.autoRotate);
      this.settingsPanel.querySelectorAll("[data-reader-rotate]").forEach((button) => {
        const active = !autoRotate && Number(button.dataset.readerRotate) === rotation;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      const autoRotateButton = this.settingsPanel.querySelector("[data-reader-auto-rotate]");
      if (autoRotateButton) {
        autoRotateButton.classList.toggle("active", autoRotate);
        autoRotateButton.setAttribute("aria-pressed", String(autoRotate));
      }
      if (this.rotateButton) {
        this.rotateButton.setAttribute("title", `Rotate page (R) · ${rotation}°`);
        this.rotateButton.setAttribute("aria-label", `Rotate page 90 degrees. Current rotation ${rotation} degrees.`);
      }
      this.updateZoomLabels();
      this.updateThemeToggle(theme);
      if (this.engine) this.engine.resize?.();
    }

    /**
     * "Auto" fits the page to the reading width, so a phone held sideways uses
     * the landscape screen and a desktop page grows with the window. Explicit
     * Portrait caps the width, Landscape fits the whole page at once.
     */
    effectivePdfLayout() {
      const preference = this.preferencesApi().layout;
      return ["auto", "portrait", "landscape"].includes(preference) ? preference : "auto";
    }

    /**
     * Fixed upright by default. A reader can quarter-turn the page manually,
     * or opt into following the device: the screen orientation angle is read
     * each time the reader re-fits, so a locked device keeps its current
     * orientation and an unlocked one follows the rotation.
     */
    effectivePdfRotation() {
      const preferences = this.preferencesApi();
      if (preferences.autoRotate) {
        const angle = Number(window.screen?.orientation?.angle);
        if ([0, 90, 180, 270].includes(angle)) return angle;
      }
      const rotation = Number(preferences.rotation);
      return [0, 90, 180, 270].includes(rotation) ? rotation : 0;
    }

    updateZoomLabels() {
      const preferences = this.preferencesApi();
      const isPdf = this.book?.reader?.engine === "pdf";
      const value = isPdf ? Number(preferences.pdfZoom) || 1 : Number(preferences.fontSize) || 1;
      const label = `${Math.round(value * 100)}%`;
      this.zoomLabels.forEach((element) => { element.textContent = label; });
    }

    updateThemeToggle(theme) {
      const dark = theme === "night";
      this.themeToggle.textContent = dark ? "☀" : "☾";
      this.themeToggle.setAttribute("aria-label", dark ? "Switch to light reading theme" : "Switch to dark reading theme");
      this.themeToggle.setAttribute("aria-pressed", String(dark));
    }

    changeZoom(action) {
      const isPdf = this.book?.reader?.engine === "pdf";
      const key = isPdf ? "pdfZoom" : "fontSize";
      const minimum = isPdf ? 0.5 : 0.8;
      const maximum = isPdf ? 2.5 : 2;
      const current = Number(this.preferencesApi()[key]) || 1;
      const next = action === "reset"
        ? 1
        : Math.round(clamp(current + (action === "in" ? 0.1 : -0.1), minimum, maximum) * 10) / 10;
      this.changePreference(key, next);
    }

    toggleTheme() {
      const current = this.preferencesApi().theme;
      this.changePreference("theme", current === "night" ? "paper" : "night");
    }

    /** Quarter-turn the page by hand; this always releases device following. */
    rotatePdf(delta) {
      const preferences = this.preferencesApi();
      const rotation = Math.round(Number(delta) || 0);
      const next = rotation === 0
        ? 0
        : ((this.effectivePdfRotation() + rotation) % 360 + 360) % 360;
      this.savePreferences({ ...preferences, rotation: next, autoRotate: false });
      this.applyPreferences();
    }

    setAutoRotate(enabled) {
      const preferences = this.preferencesApi();
      this.savePreferences({ ...preferences, autoRotate: Boolean(enabled) });
      this.applyPreferences();
    }

    /**
     * Full screen expands the reader shell itself, so the toolbar and notes stay
     * available. The Fullscreen API needs a user gesture, which the toolbar
     * button and the F shortcut both provide.
     */
    async toggleFullscreen() {
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen?.();
          return;
        }
        if (typeof this.root.requestFullscreen !== "function") {
          this.notify("Full screen is not supported in this browser.", "warning");
          return;
        }
        await this.root.requestFullscreen({ navigationUI: "hide" });
      } catch (error) {
        console.warn("Full screen request failed.", error);
        this.notify("Full screen could not be opened in this browser.", "warning");
      }
    }

    handleFullscreenChange() {
      const active = document.fullscreenElement === this.root;
      this.root.classList.toggle("is-fullscreen", active);
      this.fullscreenToggle.setAttribute("aria-pressed", String(active));
      this.fullscreenToggle.setAttribute("aria-label", active ? "Exit full screen" : "Enter full screen");
      this.fullscreenToggle.setAttribute("title", active ? "Exit full screen (F)" : "Toggle full screen (F)");
      window.clearTimeout(this.toolbarHideTimer);
      this.setToolbarHidden(false);
      this.scheduleToolbarHide();
      this.engine?.resize?.();
    }

    /** The toolbar is chrome, not a fixture: every layout hides it when idle. */
    setToolbarHidden(hidden) {
      if (!this.root) return;
      const next = Boolean(hidden);
      this.root.classList.toggle("toolbar-hidden", next);
      if (!next) {
        this.root.classList.remove("toolbar-peek");
      }
      this.settingsToggle?.setAttribute("aria-expanded", String(!this.settingsPanel?.hidden));
    }

    toolbarBusy() {
      // Do not steal the bar while the reader is actively using one of its
      // panels, drawing, or has focus inside a toolbar control.
      if (this.drawMode) return true;
      if (this.pencilMenuOpen) return true;
      if (this.settingsPanel && !this.settingsPanel.hidden) return true;
      if (this.searchPanel && !this.searchPanel.hidden) return true;
      const active = document.activeElement;
      if (active && this.root?.querySelector(".reader-toolbar")?.contains(active)) {
        const typing = active.matches?.("input, textarea, select");
        if (typing) return true;
      }
      return false;
    }

    scheduleToolbarHide() {
      window.clearTimeout(this.toolbarHideTimer);
      if (!this.root) return;
      this.toolbarHideTimer = window.setTimeout(() => {
        if (!this.root || this.destroyed || this.toolbarBusy()) {
          if (this.root && !this.destroyed) this.scheduleToolbarHide();
          return;
        }
        this.setToolbarHidden(true);
      }, 2000);
    }

    /**
     * A tap on the reading stage toggles the bar: the first tap dismisses it,
     * the next brings it back. A tap near the top edge always reveals it.
     */
    handleStageTap(event) {
      if (this.drawMode) return;
      if (event.target.closest?.("a, button, input, select, textarea, .reader-notes, .reader-settings-popover")) return;
      this.revealToolbarFromTap(event);
    }

    revealToolbarFromTap(event) {
      const point = event.changedTouches?.[0] || event.touches?.[0] || event;
      const y = Number(point.clientY);
      const atEdge = Number.isFinite(y) && y <= 96;
      if (this.root?.classList.contains("toolbar-hidden")) {
        this.setToolbarHidden(false);
      } else if (!atEdge) {
        window.clearTimeout(this.toolbarHideTimer);
        this.setToolbarHidden(true);
        return;
      }
      this.scheduleToolbarHide();
    }

    changePreference(key, value) {
      const previous = this.preferencesApi();
      const next = { ...previous, [key]: value };
      if (key === "fontSize") next.fontSize = Math.round(clamp(Number(value) || 1, 0.8, 2) * 10) / 10;
      if (key === "pdfZoom") {
        next.pdfZoom = Math.round(clamp(Number(value) || 1, 0.5, 2.5) * 10) / 10;
        // Remember that the reader deliberately chose a page size; otherwise
        // landscape keeps resetting to a whole-page fit.
        next.zoomExplicit = true;
      }
      if (key === "lineHeight") next.lineHeight = Math.round(clamp(Number(value) || 1.95, 1.4, 2.4) * 100) / 100;
      if (key === "rotation") {
        const angle = Math.round(Number(value) || 0);
        next.rotation = [0, 90, 180, 270].includes(angle) ? angle : 0;
        next.autoRotate = false;
      }
      if (key === "autoRotate") next.autoRotate = Boolean(value);
      if (key === "layout") {
        next.layout = ["auto", "portrait", "landscape"].includes(value) ? value : "auto";
        // Remember that the reader made a deliberate choice, so a future
        // default change never overrides it.
        next.layoutExplicit = next.layout !== "auto";
        // Entering landscape opens as a whole-page spread, not at a stray
        // slider value left over from another layout.
        if (next.layout === "landscape" && previous.layout !== "landscape" && !previous.zoomExplicit) {
          next.pdfZoom = 1;
        }
      }
      this.savePreferences(next);
      this.applyPreferences();
    }

    buildChapters() {
      const chapters = this.engine?.getChapters?.() || [];
      this.chaptersSection.hidden = chapters.length < 2;
      this.chaptersList.innerHTML = chapters.map((chapter) => `<button type="button" class="reader-chapter" data-reader-chapter="${chapter.index}">${escapeHTML(chapter.label)}</button>`).join("");
    }

    getSourceIdentity(book) {
      if (book.source === "custom") return `custom:${book.key}`;
      return safeDocumentUrl(book.reader?.sourceUrl);
    }

    async loadSource(book) {
      if (!book.reader?.engine) throw new Error("This book has no readable digital format.");
      const identity = this.getSourceIdentity(book);
      if (!identity) throw new Error("The reader source is invalid.");

      let cached = null;
      try {
        cached = await this.cache.get(book.key, identity);
      } catch (error) {
        console.warn("Offline cache lookup failed.", error);
      }
      if (cached) return { ...cached, cached: true };
      if (book.source === "custom") throw new Error("The uploaded PDF is missing from IndexedDB.");

      if (book.reader.engine === "pdf") {
        this.setLoading("Opening the PDF edition…");
        const sourceUrl = safeDocumentUrl(book.reader.sourceUrl);
        if (!sourceUrl) throw new Error("The PDF source URL is invalid.");
        return {
          key: book.key,
          sourceIdentity: identity,
          engine: "pdf",
          mimeType: book.reader.mimeType || "application/pdf",
          title: book.title,
          url: sourceUrl,
          bytes: null,
          cached: false
        };
      }

      const fetched = await loadTextDocument(book, (message) => this.setLoading(message));
      return {
        key: book.key,
        sourceIdentity: identity,
        engine: "text",
        mimeType: fetched.mimeType,
        title: book.title,
        bytes: fetched.bytes,
        cached: Boolean(fetched.cached)
      };
    }

    async fetchDocumentResource(sourceUrl, expectedMimeType) {
      const url = safeDocumentUrl(sourceUrl);
      if (!url) throw new Error("The PDF source URL is invalid.");
      this.abortController = new AbortController();
      const response = await fetch(url, {
        credentials: "omit",
        cache: "default",
        referrerPolicy: "no-referrer",
        signal: this.abortController.signal
      });
      if (!response.ok) throw new Error(`PDF server returned HTTP ${response.status}.`);
      const declaredSize = Number(response.headers.get("content-length")) || 0;
      if (declaredSize > Config.MAX_PDF_BYTES) throw new Error("This PDF exceeds the reader size limit.");
      const bytes = await response.arrayBuffer();
      if (!bytes.byteLength || bytes.byteLength > Config.MAX_PDF_BYTES) throw new Error("The PDF response has an invalid size.");
      return { bytes, mimeType: response.headers.get("content-type") || expectedMimeType || "application/pdf" };
    }

    prepareTextContent(bytes, mimeType) {
      const decoded = stripGutenbergWrapper(decodeBytes(bytes, mimeType));
      if (!String(mimeType).toLowerCase().includes("html")) return { text: decoded };
      return { fragment: sanitizeHtmlToFragment(decoded) };
    }

    waitForPdfJs() {
      if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
      if (!this.pdfJsPromise) {
        const sdkUrl = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.4.299/build/pdf.min.mjs";
        const workerUrl = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.4.299/build/pdf.worker.min.mjs";
        let timer;
        const timeout = new Promise((resolve, reject) => {
          timer = window.setTimeout(
            () => reject(new Error("PDF.js did not load. Check the network connection.")),
            15000
          );
        });
        // PDF.js is only fetched when a PDF edition is opened, keeping the
        // parser and worker off the homepage critical path.
        this.pdfJsPromise = Promise.race([import(sdkUrl), timeout])
          .then((pdfjsLib) => {
            window.clearTimeout(timer);
            pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
            window.pdfjsLib = pdfjsLib;
            window.dispatchEvent(new Event("pdfjs-ready"));
            return pdfjsLib;
          })
          .catch((error) => {
            window.clearTimeout(timer);
            this.pdfJsPromise = null;
            throw error instanceof Error
              ? error
              : new Error("PDF.js did not load. Check the network connection.");
          });
      }
      return this.pdfJsPromise;
    }

    handleLocation(location) {
      if (this.destroyed) return;
      const pageChanged = this.notePage !== location.page;
      if (pageChanged) this.saveNoteNow();
      this.lastLocation = location;
      if (this.drawMode) {
        this.updateDrawStatus();
        this.redrawDrawing();
      }
      this.pageInput.value = String(location.page);
      this.pageInput.max = String(location.totalPages);
      this.pageTotal.textContent = `/ ${location.totalPages}`;
      this.previousButton.disabled = location.page <= 1;
      this.nextButton.disabled = location.page >= location.totalPages;
      const percent = location.engine === "text"
        ? clamp(Number(location.scrollPercent) || 0, 0, 100)
        : Math.min(100, (location.page / Math.max(1, location.totalPages)) * 100);
      if (this.progressFill) this.progressFill.style.width = `${percent}%`;
      this.progressFill?.parentElement?.setAttribute("aria-valuenow", String(Math.round(percent)));

      // Persisting on every 0.5% scroll tick caused visible jank. Save at most
      // once a second, plus immediately on page changes and at the extremes.
      const now = Date.now();
      if (pageChanged || now - this.lastSavedAt >= 1000 || percent === 0 || percent === 100) {
        this.lastSavedAt = now;
        this.state.saveLocation(this.book, location);
      }
      if (pageChanged) this.loadPageMetadata(location.page, location.engine);
      const pageKey = `${location.page}/${location.totalPages}`;
      if (pageKey !== this.watermarkPageKey) this.renderWatermark(location);
    }

    loadPageMetadata(page, engine) {
      const record = this.state.getRecord(this.book.key);
      const bookmarks = record.bookmarks || [];
      const currentPercent = Number(this.lastLocation?.scrollPercent);
      const current = bookmarks.find((bookmark) => (
        engine === "text"
          ? Number.isFinite(currentPercent) && Number.isFinite(bookmark.percent) && Math.abs(bookmark.percent - currentPercent) < 0.8
          : bookmark.page === page && !Number.isFinite(bookmark.percent)
      ));
      this.notePage = page;
      this.pageBookmark.classList.toggle("active", Boolean(current));
      this.pageBookmark.setAttribute("aria-pressed", String(Boolean(current)));
      this.pageBookmarkLabel.textContent = current ? "Position saved" : "Bookmark position";
      this.noteTitle.textContent = `${engine === "text" ? "Text notes" : "PDF notes"} · Page ${page}`;
      this.noteInput.value = record.notes[page] || "";
      this.noteStatus.textContent = this.noteInput.value ? "Saved locally" : "No note here";
      this.savedPages.innerHTML = bookmarks.length
        ? bookmarks.map((bookmark, index) => {
          const label = Number.isFinite(bookmark.percent) ? `${Math.round(bookmark.percent)}%` : `Page ${bookmark.page}`;
          const active = current === bookmark ? "active" : "";
          return `<button class="reader-page-chip ${active}" type="button" data-reader-bookmark="${index}">${escapeHTML(label)}</button>`;
        }).join("")
        : '<span class="reader-empty-meta">No bookmarks yet.</span>';
    }

    changeLocation(direction) {
      this.saveNoteNow();
      this.closeNotesForJump();
      if (direction === "first" || direction === "last") {
        const total = Number(this.engine?.totalPages) || Number(this.lastLocation?.totalPages) || 1;
        if (direction === "first") this.engine?.goTo?.(1);
        else this.engine?.goTo?.(total);
        return;
      }
      this.engine?.[direction]?.();
    }

    goTo(page) {
      this.saveNoteNow();
      this.closeNotesForJump();
      this.engine?.goTo(page);
    }

    goToBookmark(index) {
      const record = this.state.getRecord(this.book.key);
      const bookmark = record.bookmarks?.[index];
      if (!bookmark) return;
      this.saveNoteNow();
      this.closeNotesForJump();
      if (this.engine?.type === "text" && Number.isFinite(bookmark.percent)) this.engine.goToPercent(bookmark.percent);
      else this.engine?.goTo(bookmark.page);
    }

    toggleBookmark() {
      if (!this.notePage) return;
      const percent = this.engine?.type === "text" ? this.lastLocation?.scrollPercent : null;
      const added = this.state.toggleBookmark(this.book.key, this.notePage, percent);
      this.loadPageMetadata(this.notePage, this.engine.type);
      this.notify(added ? "Reading position bookmarked." : "Bookmark removed.", "success");
    }

    scheduleNoteSave() {
      window.clearTimeout(this.noteTimer);
      this.noteStatus.textContent = "Unsaved changes";
      this.noteTimer = window.setTimeout(() => this.saveNoteNow(), 500);
    }

    saveNoteNow() {
      if (!this.notePage || !this.noteInput) return;
      window.clearTimeout(this.noteTimer);
      this.state.saveNote(this.book.key, this.notePage, this.noteInput.value);
      this.noteStatus.textContent = this.noteInput.value.trim() ? "Saved locally" : "No note here";
    }

    openSearch() {
      if (!this.searchPanel) return;
      this.setToolbarHidden(false);
      this.searchPanel.hidden = false;
      this.searchToggle?.setAttribute("aria-expanded", "true");
      this.searchInput?.focus();
      this.searchInput?.select();
    }

    closeSearch() {
      if (!this.searchPanel) return;
      this.searchPanel.hidden = true;
      this.searchToggle?.setAttribute("aria-expanded", "false");
      window.clearTimeout(this.searchTimer);
      this.searchToken += 1;
      this.searchMatches = [];
      this.searchIndex = -1;
      this.searchQuery = "";
      if (this.searchSnippet) {
        this.searchSnippet.hidden = true;
        this.searchSnippet.textContent = "";
      }
      if (this.searchStatus) this.searchStatus.textContent = "Type to search";
      if (this.searchPrev) this.searchPrev.disabled = true;
      if (this.searchNext) this.searchNext.disabled = true;
    }

    scheduleSearch() {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => this.runSearch(this.searchInput?.value || ""), 350);
    }

    async runSearch(query) {
      const value = String(query || "").trim();
      window.clearTimeout(this.searchTimer);
      const token = ++this.searchToken;
      this.searchQuery = value.toLowerCase();
      this.searchMatches = [];
      this.searchIndex = -1;
      if (this.searchSnippet) {
        this.searchSnippet.hidden = true;
        this.searchSnippet.textContent = "";
      }
      if (this.searchPrev) this.searchPrev.disabled = true;
      if (this.searchNext) this.searchNext.disabled = true;
      if (!value) {
        if (this.searchStatus) this.searchStatus.textContent = "Type to search";
        return;
      }
      if (!this.engine?.search) {
        if (this.searchStatus) this.searchStatus.textContent = "Search unavailable";
        return;
      }
      if (this.searchStatus) this.searchStatus.textContent = "Searching…";
      let matches = [];
      try {
        matches = await this.engine.search(value);
      } catch {
        matches = [];
      }
      if (token !== this.searchToken || this.destroyed) return;
      this.searchMatches = Array.isArray(matches) ? matches : [];
      if (!this.searchMatches.length) {
        if (this.searchStatus) this.searchStatus.textContent = "No matches";
        return;
      }
      this.searchIndex = 0;
      this.showSearchMatch();
    }

    showSearchMatch() {
      const match = this.searchMatches[this.searchIndex];
      if (!match) return;
      if (this.searchStatus) this.searchStatus.textContent = `${this.searchIndex + 1} of ${this.searchMatches.length}`;
      if (this.searchSnippet) {
        this.searchSnippet.textContent = match.snippet || "";
        this.searchSnippet.hidden = !match.snippet;
      }
      if (this.searchPrev) this.searchPrev.disabled = this.searchMatches.length <= 1;
      if (this.searchNext) this.searchNext.disabled = this.searchMatches.length <= 1;
      this.saveNoteNow();
      this.closeNotesForJump();
      if (this.engine?.type === "text") this.engine.goTo(match.page);
      else this.engine?.goTo?.(match.page);
    }

    stepSearch(delta) {
      if (!this.searchMatches.length) return;
      this.searchIndex = (this.searchIndex + delta + this.searchMatches.length) % this.searchMatches.length;
      this.showSearchMatch();
    }

    exportNotesMarkdown() {
      if (!this.book) return;
      this.saveNoteNow();
      const record = this.state.getRecord(this.book.key);
      const notes = Object.entries(record.notes || {})
        .map(([page, text]) => ({ page: Number(page) || 1, text: String(text || "").trim() }))
        .filter((note) => note.text)
        .sort((left, right) => left.page - right.page);
      const bookmarks = (record.bookmarks || []).slice().sort((left, right) => left.page - right.page);
      const lines = [`# Notes — ${this.book.title}`, "", `Exported ${new Date().toLocaleString()}`, ""];
      if (notes.length) {
        lines.push("## Page notes", "");
        notes.forEach((note) => lines.push(`### Page ${note.page}`, "", note.text, ""));
      } else {
        lines.push("_No page notes saved yet._", "");
      }
      if (bookmarks.length) {
        lines.push("## Bookmarks", "");
        bookmarks.forEach((bookmark) => {
          const percent = bookmark.percent !== null && Number.isFinite(Number(bookmark.percent))
            ? ` (${Math.round(Number(bookmark.percent))}%)`
            : "";
          lines.push(`- Page ${bookmark.page}${percent}`);
        });
        lines.push("");
      }
      const slug = String(this.book.title || "book")
        .replace(/[^\w\s-]/g, " ")
        .trim()
        .replace(/\s+/g, "-")
        .toLowerCase()
        .slice(0, 60) || "book";
      const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${slug}-notes.md`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
      this.notify("Notes and bookmarks exported as Markdown.", "success");
    }

    markComplete() {
      const result = this.state.markComplete(this.book);
      this.completeButton.disabled = true;
      this.completeButton.querySelector("span").textContent = "Completed";
      if (result.isNewAchievement) {
        this.notify("Certificate unlocked — your certificate QR code is ready.", "success", 6500);
      } else if (result.newBadges?.length) {
        this.notify(`${result.newBadges[0].title} badge unlocked.`, "success", 6500);
      } else {
        this.notify(`${this.book.title} marked complete.`, "success", 3600);
      }
    }

    async toggleOffline(enabled) {
      if (this.destroyed || this.book.source === "custom") return;
      if (this.offlineInput) this.offlineInput.disabled = true;
      try {
        if (enabled) {
          // PDFs open through PDF.js range requests, so the full file may not
          // be in memory yet. Download it once, only when asked to go offline.
          if (!this.currentBytes && this.book.reader.engine === "pdf") {
            this.offlineStatus.textContent = "Downloading the full PDF…";
            const fetched = await this.fetchDocumentResource(this.book.reader.sourceUrl, this.book.reader.mimeType);
            this.currentBytes = fetched.bytes;
            this.currentMimeType = fetched.mimeType;
          }
          if (!this.currentBytes) return;
          this.offlineStatus.textContent = "Saving in IndexedDB…";
          await this.cache.put({
            key: this.book.key,
            sourceIdentity: this.getSourceIdentity(this.book),
            engine: this.book.reader.engine,
            mimeType: this.currentMimeType,
            title: this.book.title,
            bytes: this.currentBytes.slice(0)
          });
          this.offlineStatus.textContent = "Available without a network";
          this.notify(`${this.book.title} is available offline.`, "success");
        } else {
          this.offlineStatus.textContent = "Removing offline copy…";
          await this.cache.delete(this.book.key);
          this.offlineStatus.textContent = "Online reader session";
          this.notify("Offline copy removed from this browser.", "info");
        }
      } catch (error) {
        if (this.offlineInput) this.offlineInput.checked = !enabled;
        this.offlineStatus.textContent = "Offline storage failed";
        this.notify(error.message || "Could not update offline availability.", "error");
      } finally {
        if (this.offlineInput) this.offlineInput.disabled = false;
      }
    }

    /**
     * Once the first page is on screen, quietly cache the complete PDF so the
     * next open is instant. Large files are left to PDF.js range requests so a
     * slow connection is never forced to download a whole book in the
     * background.
     */
    warmPdfCache(source, book) {
      if (book.source === "custom" || source.cached || source.bytes || book.reader?.engine !== "pdf") return;
      if (navigator.connection?.saveData) return;
      const run = async () => {
        if (this.destroyed) return;
        try {
          const head = await fetch(source.url, {
            method: "HEAD",
            credentials: "omit",
            cache: "no-store",
            referrerPolicy: "no-referrer"
          });
          const size = Number(head.headers.get("content-length")) || 0;
          if (size > 15 * 1024 * 1024) return;
          const fetched = await this.fetchDocumentResource(source.url, source.mimeType);
          if (this.destroyed || fetched.bytes.byteLength > 15 * 1024 * 1024) return;
          await this.cache.put({
            key: book.key,
            sourceIdentity: this.getSourceIdentity(book),
            engine: "pdf",
            mimeType: fetched.mimeType,
            title: book.title,
            bytes: fetched.bytes.slice(0)
          });
          if (!this.destroyed && this.offlineInput) {
            this.offlineInput.checked = true;
            this.offlineStatus.textContent = "Available without a network";
          }
        } catch (error) {
          console.warn("PDF background cache skipped.", error);
        }
      };
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(run, { timeout: 9000 });
      } else {
        window.setTimeout(run, 3500);
      }
    }

    handleResize() {
      window.clearTimeout(this.resizeTimer);
      this.resizeTimer = window.setTimeout(() => {
        // A phone rotated to landscape has no room for the notes column.
        if (this.isNarrowReader()) this.setNotesClosed(true);
        this.saveNoteNow();
        this.engine?.resize?.();
        if (this.engine?.type === "text") this.buildChapters();
        if (this.drawMode) this.resizeDrawLayer();
        // The notes column animates over 180 ms, so the first measurement can
        // still see the old stage width. Measure once more after it settles so
        // a rotated PDF fills the screen instead of keeping a half-width page.
        window.clearTimeout(this.resizeSettleTimer);
        this.resizeSettleTimer = window.setTimeout(() => {
          if (this.destroyed) return;
          this.engine?.resize?.();
          if (this.engine?.type === "text") this.buildChapters();
          if (this.drawMode) this.resizeDrawLayer();
        }, 240);
      }, 180);
    }

    handleKeydown(event) {
      const tag = event.target?.tagName?.toLowerCase();
      if (["input", "textarea", "select"].includes(tag)) return;
      const isPdf = this.engine?.type === "pdf";
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        this.openSearch();
        return;
      }
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        this.openSearch();
        return;
      }
      if (event.key === "Escape" && this.searchPanel && !this.searchPanel.hidden) {
        event.preventDefault();
        this.closeSearch();
        return;
      }
      if (event.key === "ArrowLeft") this.changeLocation("previous");
      if (event.key === "ArrowRight") this.changeLocation("next");
      if (event.key === "PageDown" || (isPdf && event.key === "ArrowDown")) {
        event.preventDefault();
        this.changeLocation("next");
      }
      if (event.key === "PageUp" || (isPdf && event.key === "ArrowUp")) {
        event.preventDefault();
        this.changeLocation("previous");
      }
      if (event.key === "Home") {
        event.preventDefault();
        this.changeLocation("first");
      }
      if (event.key === "End") {
        event.preventDefault();
        this.changeLocation("last");
      }
      if (event.key === "f" || event.key === "F") {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        this.toggleFullscreen();
      }
      if (isPdf && (event.key === "r" || event.key === "R")) {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        this.rotatePdf(event.shiftKey ? -90 : 90);
      }
      if (event.key === "Escape") {
        if (this.drawMode) {
          event.preventDefault();
          this.setDrawMode(false);
          return;
        }
        if (this.pencilMenuOpen) {
          event.preventDefault();
          this.closePencilMenu();
          return;
        }
        if (!this.settingsPanel.hidden) {
          this.settingsPanel.hidden = true;
          this.settingsToggle.setAttribute("aria-expanded", "false");
        }
      }
    }

    setLoading(message) {
      if (!this.loading) return;
      this.loading.hidden = false;
      this.loading.classList.remove("error");
      this.loadingMessage = message;
      if (!this.loadingStartedAt) this.loadingStartedAt = Date.now();
      this.loadingText.textContent = this.loadingLabel();
    }

    loadingLabel() {
      if (!this.loadingStartedAt) return this.loadingMessage;
      const seconds = Math.floor((Date.now() - this.loadingStartedAt) / 1000);
      if (seconds < 2) return this.loadingMessage;
      const note = seconds >= 6 ? " · first read saves a cached copy" : "";
      return `${this.loadingMessage} ${seconds}s${note}`;
    }

    startLoadingClock() {
      this.loadingStartedAt = Date.now();
      this.loadingMessage = this.loadingText?.textContent?.trim() || "Preparing the reader…";
      window.clearInterval(this.loadingClock);
      this.loadingClock = window.setInterval(() => {
        if (!this.loading || this.loading.hidden || this.loading.classList.contains("error")) return;
        this.loadingText.textContent = this.loadingLabel();
      }, 500);
    }

    stopLoadingClock() {
      window.clearInterval(this.loadingClock);
      this.loadingClock = null;
      this.loadingStartedAt = 0;
    }

    showError(message) {
      this.stopLoadingClock();
      this.loading.hidden = false;
      this.loading.classList.add("error");
      this.loading.querySelector(".reader-spinner").hidden = true;
      this.loadingText.textContent = message;
    }

    destroy() {
      if (this.destroyed) return;
      this.saveNoteNow();
      if (this.lastLocation && this.book) this.state.saveLocation(this.book, this.lastLocation);
      this.destroyed = true;
      window.clearTimeout(this.noteTimer);
      window.clearTimeout(this.searchTimer);
      this.searchToken += 1;
      window.clearTimeout(this.resizeTimer);
      window.clearTimeout(this.resizeSettleTimer);
      window.clearTimeout(this.wheelResetTimer);
      window.clearInterval(this.watermarkTimer);
      window.clearTimeout(this.toolbarHideTimer);
      this.stopLoadingClock();
      window.removeEventListener("resize", this.handleResize);
      window.removeEventListener("keydown", this.handleKeydown);
      if (this.handleReaderPointerMove) {
        window.removeEventListener("pointermove", this.handleReaderPointerMove);
        window.removeEventListener("touchstart", this.handleReaderPointerMove);
      }
      document.removeEventListener("fullscreenchange", this.handleFullscreenChange);
      if (this.handleOrientationChange) window.screen?.orientation?.removeEventListener?.("change", this.handleOrientationChange);
      if (document.fullscreenElement === this.root) Promise.resolve(document.exitFullscreen?.()).catch(() => {});
      this.abortController?.abort();
      this.engine?.destroy?.();
      this.currentBytes = null;
    }
  }

  window.LibraryReaders = Object.freeze({
    DocumentCacheService,
    ReaderManager,
    /* Warm the text cache before the click so the reader opens instantly. */
    prefetchText: (book) => {
      if (!book?.reader || book.reader.engine !== "text") return Promise.resolve(null);
      return loadTextDocument(book).catch(() => null);
    }
  });
})();
