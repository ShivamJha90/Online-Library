/*
 * Gutendex API client
 * -------------------
 * All remote catalog concerns live in this module: URL construction, request
 * cancellation, response validation, and normalization into one UI-safe shape.
 */
(() => {
  "use strict";

  const Config = window.LibraryConfig;
  if (!Config) throw new Error("LibraryConfig must load before api.js.");

  class LibraryApiError extends Error {
    constructor(message, status = null) {
      super(message);
      this.name = "LibraryApiError";
      this.status = status;
    }
  }

  const httpsUrl = (value) => {
    try {
      const url = new URL(String(value));
      return url.protocol === "https:" ? url.href : null;
    } catch {
      return null;
    }
  };

  const creatorNames = (rawBook) => (Array.isArray(rawBook.authors) ? rawBook.authors : [])
    .map((entry) => {
      const parts = String(entry?.name || "").split(",").map((part) => part.trim()).filter(Boolean);
      return parts.length === 2 ? `${parts[1]} ${parts[0]}` : parts.join(" ");
    })
    .filter((name) => name.length >= 2);

  // ScholarScroll presents works without exposing creator identity. Live
  // Gutendex records carry author names in several fields, so scrub them from
  // every visible string before the book reaches the interface.
  const scrubIdentity = (value, names) => {
    let text = String(value || "");
    for (const name of names) {
      const variants = new Set([name]);
      const tokens = name.split(/\s+/).filter((token) => token.length >= 3
        && !/^(?:the|and|for|with|von|van|der|den|del|della|de|la|le|dr|mr|mrs|ms|sir|lady|jr|sr|ii|iii)$/i.test(token));
      if (tokens.length > 1) variants.add(tokens[tokens.length - 1]);
      for (const variant of variants) {
        const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        text = text.replace(new RegExp(`\\b${escaped}(?:['’]s)?\\b`, "gi"), " ");
      }
    }
    return text
      .replace(/\s+([,;:.!?])/g, "$1")
      .replace(/\s{2,}/g, " ")
      .replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, "")
      .trim();
  };

  const selectFormat = (formats, prefix) => Object.entries(formats || {})
    .filter(([mime, url]) => mime.toLowerCase().startsWith(prefix) && httpsUrl(url))
    .sort(([firstMime], [secondMime]) => {
      const firstUtf8 = firstMime.toLowerCase().includes("utf-8") ? 0 : 1;
      const secondUtf8 = secondMime.toLowerCase().includes("utf-8") ? 0 : 1;
      return firstUtf8 - secondUtf8;
    })[0] || null;

  class GutendexClient {
    constructor(baseUrl = Config.GUTENDEX_BASE_URL) {
      this.baseUrl = baseUrl;
    }

    async request(parameters = {}, signal = null) {
      const url = new URL(this.baseUrl);
      Object.entries(parameters).forEach(([key, value]) => {
        if (value !== null && value !== undefined && value !== "") url.searchParams.set(key, String(value));
      });

      // Gutendex is a public service and can stall or briefly drop a
      // connection. Two attempts with a short pause recover from most
      // transient failures without making the reader wait too long.
      const attempts = 2;
      let lastError = null;
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        try {
          return await this.fetchPage(url, signal);
        } catch (error) {
          lastError = error;
          if (error?.name === "AbortError" || signal?.aborted) throw error;
          const retryable = !error.status || error.status >= 500 || error.status === 429;
          if (!retryable || attempt === attempts - 1) throw error;
          await this.pause(700, signal);
        }
      }
      throw lastError;
    }

    pause(milliseconds, signal) {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(signal.reason || new DOMException("Aborted", "AbortError"));
          return;
        }
        const finish = () => {
          window.clearTimeout(timer);
          signal?.removeEventListener("abort", abort);
          resolve();
        };
        const abort = () => {
          window.clearTimeout(timer);
          reject(signal.reason || new DOMException("Aborted", "AbortError"));
        };
        const timer = window.setTimeout(finish, milliseconds);
        signal?.addEventListener("abort", abort, { once: true });
      });
    }

    async fetchPage(url, signal) {
      // A local controller combines caller cancellation with a hard timeout so
      // loading indicators always resolve to data or an error state.
      const requestController = new AbortController();
      let timedOut = false;
      const forwardAbort = () => requestController.abort(signal?.reason);
      if (signal?.aborted) forwardAbort();
      else signal?.addEventListener("abort", forwardAbort, { once: true });
      const timeout = window.setTimeout(() => {
        timedOut = true;
        requestController.abort();
      }, 7000);

      let response;
      try {
        response = await fetch(url, {
          method: "GET",
          headers: { Accept: "application/json" },
          credentials: "omit",
          signal: requestController.signal
        });
      } catch (error) {
        if (timedOut) throw new LibraryApiError("The live library is taking longer than usual. Showing saved books while it reconnects.");
        if (signal?.aborted || error.name === "AbortError") throw error;
        throw new LibraryApiError("The live library could not be reached. Check your connection.");
      } finally {
        window.clearTimeout(timeout);
        signal?.removeEventListener("abort", forwardAbort);
      }

      if (!response.ok) {
        throw new LibraryApiError(`The live library returned HTTP ${response.status}.`, response.status);
      }

      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new LibraryApiError("The live library returned an unreadable response.", response.status);
      }
      if (!payload || !Array.isArray(payload.results)) {
        throw new LibraryApiError("The live library returned an unexpected data shape.", response.status);
      }

      return {
        count: Number(payload.count) || 0,
        next: payload.next || null,
        previous: payload.previous || null,
        books: payload.results.map((book) => this.normalizeBook(book))
      };
    }

    popular(signal) {
      return this.request({ sort: "popular" }, signal);
    }

    newest(signal) {
      return this.request({ sort: "descending" }, signal);
    }

    search(query, page = 1, signal = null, options = {}) {
      const parameters = { search: String(query).trim() };
      if (Number(page) > 1) parameters.page = Number(page);
      if (options.language) parameters.languages = String(options.language).trim();
      if (options.sort && options.sort !== "relevance") parameters.sort = String(options.sort).trim();
      return this.request(parameters, signal);
    }

    // Browse the catalog without a search term. Gutendex accepts language and
    // sort parameters on their own, which lets the filter bar work as a real
    // browsing control instead of only refining an existing query.
    browse(options = {}, signal = null) {
      const parameters = {};
      const language = String(options.language || "").trim();
      const sort = String(options.sort || "").trim();
      if (language) parameters.languages = language;
      if (sort && sort !== "relevance") parameters.sort = sort;
      if (Number(options.page) > 1) parameters.page = Number(options.page);
      return this.request(parameters, signal);
    }

    byIds(ids, signal = null) {
      const normalizedIds = [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
      if (!normalizedIds.length) return Promise.resolve({ count: 0, next: null, previous: null, books: [] });
      return this.request({ ids: normalizedIds.join(",") }, signal);
    }

    normalizeBook(rawBook) {
      const formats = rawBook.formats || {};
      const plainText = selectFormat(formats, "text/plain");
      const htmlText = selectFormat(formats, "text/html");
      const selectedReader = plainText || htmlText;
      const names = creatorNames(rawBook);
      const shelf = scrubIdentity(rawBook.bookshelves?.[0]?.replace(/^Category:\s*/i, ""), names);
      const subject = scrubIdentity(rawBook.subjects?.[0]?.split(" -- ")[0], names);
      const rawSummary = rawBook.summaries?.[0]
        ?.replace(/\s*\(This is an automatically generated summary\.\)\s*$/i, "");
      const summary = scrubIdentity(rawSummary, names)
        || "A public-domain title available through Project Gutenberg.";
      // Gutendex occasionally exposes raw MARC subfield markers ($b, $c) in
      // titles. Strip them so cards and generated covers read naturally.
      const title = scrubIdentity(String(rawBook.title || "Untitled")
        .replace(/\s*\$(?:[a-z])\s*/gi, " ")
        .replace(/\s*[;,]\s*$/, ""), names)
        .replace(/\s+/g, " ")
        .trim() || "Untitled";

      return {
        key: `gutenberg-${rawBook.id}`,
        id: Number(rawBook.id),
        source: "gutendex",
        title,
        category: shelf || subject || "Public-domain literature",
        subjects: Array.isArray(rawBook.subjects)
          ? rawBook.subjects.map((item) => scrubIdentity(item, names)).filter(Boolean).slice(0, 8)
          : [],
        languages: Array.isArray(rawBook.languages) ? rawBook.languages : [],
        summary,
        coverUrl: "",
        sourceUrl: `https://www.gutenberg.org/ebooks/${rawBook.id}`,
        downloadCount: Number(rawBook.download_count) || 0,
        copyright: Boolean(rawBook.copyright),
        reader: selectedReader ? {
          engine: "text",
          sourceUrl: httpsUrl(selectedReader[1]),
          mimeType: selectedReader[0]
        } : null
      };
    }

    coverFallbackUrl(id) {
      const bookId = Number(id);
      return Number.isInteger(bookId) && bookId > 0
        ? `https://gutenberg.pglaf.org/cache/epub/${bookId}/pg${bookId}.cover.medium.jpg`
        : null;
    }
  }

  window.LibraryApi = Object.freeze({ GutendexClient, LibraryApiError });
})();
