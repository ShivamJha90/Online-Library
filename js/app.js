/*
 * ScholarScroll application controller
 * ------------------------------------
 * Owns authentication, local state, SPA routing, live Gutendex UI state, and
 * coordination with the independent reader and API modules.
 */
(() => {
  "use strict";

  const Config = window.LibraryConfig;
  const ApiModule = window.LibraryApi;
  const ReaderModule = window.LibraryReaders;
  const BackendModule = window.BackendModule || null;
  if (!Config || !ApiModule || !ReaderModule) throw new Error("ScholarScroll modules loaded in the wrong order.");

  const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" };
  const escapeHTML = (value = "") => String(value).replace(/[&<>"']/g, (character) => ENTITIES[character]);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const normalizeText = (value) => String(value ?? "").trim().replace(/\s+/g, " ");
  const pluralize = (count, singular, plural = `${singular}s`) => count === 1 ? singular : plural;
  const createId = (prefix) => `${prefix}-${window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;

  /**
   * Delay an expensive callback until input has been quiet for `delay` ms.
   * Every keystroke clears the previous timer, so rapid typing produces one
   * Gutendex request instead of one request per character.
   */
  const debounce = (callback, delay = 300) => {
    let timeoutId;
    const debounced = function (...args) {
      const context = this;
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(() => callback.apply(context, args), delay);
    };
    debounced.cancel = () => {
      window.clearTimeout(timeoutId);
      timeoutId = null;
    };
    return debounced;
  };

  const safeUrl = (value) => {
    try {
      const url = new URL(String(value));
      return url.protocol === "https:" ? url.href : "";
    } catch {
      return "";
    }
  };

  // Bundled academic editions ship alongside the site, so their digital URLs
  // are relative asset paths. Accept those (and fully-qualified https links)
  // while still rejecting javascript:, data: and protocol-relative URLs.
  const safeMediaUrl = (value) => {
    const raw = String(value ?? "").trim();
    if (!raw) return "";
    const absolute = safeUrl(raw);
    if (absolute) return absolute;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//")) return "";
    try {
      const url = new URL(raw, window.location.href);
      if (url.origin !== window.location.origin) return "";
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  };

  // Deterministic hue for generated fallback covers, so a book keeps the same
  // jacket every time it appears without needing a remote image at all.
  const coverHue = (seed = "book") => {
    const text = String(seed);
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) {
      hash = (hash * 31 + text.charCodeAt(index)) % 360;
    }
    return hash;
  };

  // Only locally generated, identity-free SVG jackets may be shown. Remote
  // Gutenberg/OpenLibrary/Archive artwork and legacy JPG covers can carry
  // creator names and portraits, so they fall back to the generated plate.
  const CLEAN_COVER_PATTERN = /^assets\/(?:library|premium|academic)\/covers\/[A-Za-z0-9._-]+\.svg$/;
  const cleanCoverUrl = (value) => {
    const raw = String(value || "").trim();
    return CLEAN_COVER_PATTERN.test(raw) ? raw : "";
  };
  const scrubNameList = (text, names) => {
    let output = String(text || "");
    for (const name of names) {
      if (!name || name.length < 2) continue;
      const variants = new Set([name]);
      const tokens = name.split(/\s+/).filter((token) => token.length >= 3
        && !/^(?:the|and|for|with|von|van|der|den|del|della|de|la|le|dr|mr|mrs|ms|sir|lady|jr|sr|ii|iii)$/i.test(token));
      if (tokens.length > 1) variants.add(tokens[tokens.length - 1]);
      for (const variant of variants) {
        const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        output = output.replace(new RegExp(`\\b${escaped}(?:['’]s)?\\b`, "gi"), " ");
      }
    }
    return output.replace(/\s+([,;:.!?])/g, "$1").replace(/\s{2,}/g, " ").replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, "").trim();
  };

  /**
   * Remove creator identity and remote artwork from any book record, including
   * legacy localStorage snapshots and server responses, before it is rendered.
   */
  const identitySafeBook = (book) => {
    if (!book || typeof book !== "object") return book;
    const names = new Set();
    [book.author, ...(Array.isArray(book.authors) ? book.authors : [])].forEach((name) => {
      const clean = String(name || "").trim();
      if (clean.length >= 2) names.add(clean);
    });
    const next = { ...book };
    delete next.author;
    delete next.authors;
    const list = [...names];
    if (list.length) {
      for (const field of ["title", "subtitle", "summary", "category"]) {
        if (typeof next[field] === "string") {
          const cleaned = scrubNameList(next[field], list);
          if (field === "title") next.title = cleaned || "Untitled";
          else if (field === "summary") next.summary = cleaned || "A public-domain title available through ScholarScroll.";
          else next[field] = cleaned;
        }
      }
      if (Array.isArray(next.subjects)) {
        next.subjects = next.subjects.map((subject) => scrubNameList(subject, list)).filter(Boolean);
      }
    }
    next.coverUrl = cleanCoverUrl(next.coverUrl);
    return next;
  };

  /**
   * Normalize an optional public base URL used by certificate QR codes. A phone
   * cannot open 127.0.0.1, so a LAN or hosted URL is the only way a scan can
   * reach the verification page. Empty or unsafe values fall back to the
   * readable text summary.
   */
  const normalizeShareBase = (value) => {
    const raw = String(value || "").trim();
    if (!raw) return "";
    try {
      const url = new URL(raw);
      if (!["http:", "https:"].includes(url.protocol)) return "";
      url.hash = "";
      url.search = "";
      return url.href.replace(/\/$/, "");
    } catch {
      return "";
    }
  };

  const dateValue = (value) => {
    const timestamp = new Date(value).getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  };

  const formatDate = (value) => {
    const timestamp = dateValue(value);
    if (timestamp === null) return "Not available";
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(timestamp);
  };

  const compactNumber = (value) => new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(Number(value) || 0);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const dayKey = (value = new Date()) => Config.dayKey(value);
  const dayToUtc = (key) => {
    const match = String(key || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
  };
  const formatDateTime = (value) => {
    const timestamp = dateValue(value);
    if (timestamp === null) return "Not available";
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(timestamp);
  };
  const daysUntil = (value) => {
    const timestamp = dateValue(value);
    if (timestamp === null) return 0;
    return Math.max(0, Math.ceil((timestamp - Date.now()) / Config.DAY_IN_MS));
  };
  const base64UrlEncode = (value) => {
    const bytes = new TextEncoder().encode(String(value));
    let binary = "";
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  };
  const base64UrlDecode = (value) => {
    const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = window.atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  };
  const streakTitle = (days) => {
    if (days === 1) return "First Day Reader";
    if (days === 7) return "Seven-Day Streak";
    if (days === 30) return "One-Month Streak";
    if (days === 180) return "Six-Month Streak";
    if (days === 365) return "One-Year Streak";
    return `${days}-Day Streak`;
  };
  const streakShort = (days) => {
    if (days === 1) return "1 day";
    if (days === 7) return "7 days";
    if (days === 30) return "1 month";
    if (days === 180) return "6 months";
    if (days === 365) return "1 year";
    return `${days} days`;
  };
  const formatBytes = (bytes) => {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
    return `${(value / (1024 ** index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
  };
  const rewardCodeFor = (seed) => {
    let hash = 0;
    const source = String(seed || Date.now());
    for (let index = 0; index < source.length; index += 1) {
      hash = ((hash << 5) - hash + source.charCodeAt(index)) | 0;
    }
    return `SCHOLAR-${Math.abs(hash).toString(36).toUpperCase().padStart(6, "0").slice(0, 6)}`;
  };

  const LIBRARY_TYPE_OPTIONS = [
    ["college", "College library"],
    ["school", "School library"],
    ["public", "Public library"],
    ["private", "Private library"]
  ];
  const LIBRARY_TYPE_LABELS = Object.fromEntries(LIBRARY_TYPE_OPTIONS);
  const normalizeLibraryType = (value) => {
    const text = String(value ?? "").trim().toLowerCase();
    return LIBRARY_TYPE_OPTIONS.some(([key]) => key === text) ? text : "";
  };
  const normalizeUserLibraryFields = (source = {}) => ({
    libraryType: normalizeLibraryType(source.libraryType ?? source.library_type),
    libraryName: normalizeText(source.libraryName ?? source.library_name).slice(0, 120),
    libraryCode: String(source.libraryCode ?? source.library_code ?? "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 30),
    libraryContact: normalizeText(source.libraryContact ?? source.library_contact).slice(0, 120),
    libraryLocation: normalizeText(source.libraryLocation ?? source.library_location).slice(0, 120)
  });
  const validateUserLibraryFields = (source = {}) => {
    const values = normalizeUserLibraryFields(source);
    if (!LIBRARY_TYPE_LABELS[values.libraryType]) {
      return { ok: false, error: "Choose a library type: college, school, public or private.", values };
    }
    if (values.libraryName.length < 2) {
      return { ok: false, error: "Enter the library or institution name.", values };
    }
    if (values.libraryCode.length < 2 || !/^[A-Z0-9-]{2,30}$/.test(values.libraryCode)) {
      return { ok: false, error: "Enter a connect code of 2-30 letters, digits or dashes.", values };
    }
    if (values.libraryContact && values.libraryContact.includes("@") && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.libraryContact)) {
      return { ok: false, error: "Enter a valid library contact email or phone.", values };
    }
    return { ok: true, values };
  };

  /**
   * Inline stat-card icons. They live in the markup instead of CSS `content`
   * because a missing or mis-encoded font glyph renders as a bare "?".
   */
  const STAT_ICONS = {
    book: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
    streak: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    best: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
    calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
    award: '<path d="m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526"/><circle cx="12" cy="8" r="6"/>'
  };

  /** Persistent application state. Remote catalog data is recorded only after interaction. */
  class LibraryStateStore {
    constructor(config) {
      this.config = config;
      this.state = this.load();
    }

    load() {
      try {
        const current = window.localStorage.getItem(this.config.STATE_KEY);
        if (current) {
          const normalized = this.mergeLegacyRewardClaims(this.normalize(JSON.parse(current)));
          window.localStorage.setItem(this.config.STATE_KEY, JSON.stringify(normalized));
          return normalized;
        }

        for (const legacyKey of this.config.LEGACY_STATE_KEYS) {
          const legacy = window.localStorage.getItem(legacyKey);
          if (legacy) {
            const parsed = JSON.parse(legacy);
            const migrated = this.mergeLegacyRewardClaims(
              this.normalize([5, 6, 7].includes(parsed?.schemaVersion) ? parsed : this.migrateLegacy(parsed))
            );
            window.localStorage.setItem(this.config.STATE_KEY, JSON.stringify(migrated));
            return migrated;
          }
        }
      } catch (error) {
        console.warn("ScholarScroll could not restore local state.", error);
        this.persistenceAvailable = false;
        return this.config.createInitialState();
      }

      const initial = this.config.createInitialState();
      this.persistenceAvailable = true;
      try {
        window.localStorage.setItem(this.config.STATE_KEY, JSON.stringify(initial));
      } catch {
        this.persistenceAvailable = false;
      }
      return initial;
    }

    /* Earlier builds kept redemptions in a separate localStorage key. Fold any
       surviving claims into state so reset and export behave predictably. */
    mergeLegacyRewardClaims(state) {
      try {
        const raw = window.localStorage.getItem("scholarscroll-reward-claims-v1");
        if (!raw) return state;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return state;
        Object.entries(parsed).forEach(([certificateId, claim]) => {
          if (!claim || typeof claim !== "object") return;
          if (!state.rewardClaims[certificateId]) {
            state.rewardClaims[certificateId] = {
              certificateId,
              userId: claim.userId || "student-maya",
              code: claim.code,
              claimedAt: claim.claimedAt || null,
              redeemedAt: claim.redeemedAt || null,
              bookKey: claim.bookKey || null
            };
          }
        });
        window.localStorage.removeItem("scholarscroll-reward-claims-v1");
      } catch {
        /* A malformed legacy value must not block startup. */
      }
      return state;
    }

    normalize(candidate) {
      if (!candidate || typeof candidate !== "object") return this.config.createInitialState();
      if (candidate.schemaVersion !== this.config.SCHEMA_VERSION) {
        if (candidate.schemaVersion === 5) candidate = this.upgradeV5(candidate);
        else if (![6, 7].includes(candidate.schemaVersion)) return this.config.createInitialState();
      }
      const initial = this.config.createInitialState();
      const localAccounts = (Array.isArray(candidate.localAccounts) ? candidate.localAccounts : [])
        .filter((account) => account && account.id && account.email && account.passwordHash)
        .map((account) => ({
          id: String(account.id),
          name: String(account.name || "ScholarScroll reader").slice(0, 80),
          email: String(account.email).trim().toLowerCase().slice(0, 160),
          role: ["admin", "owner"].includes(account.role) ? "admin" : "student",
          owner: Boolean(account.owner || account.role === "owner"),
          initials: String(account.initials || "").slice(0, 2).toUpperCase() || "SS",
          passwordHash: String(account.passwordHash),
          securityQuestion: String(account.securityQuestion || "What is your favourite book?").slice(0, 160),
          securityAnswerHash: String(account.securityAnswerHash || ""),
          recoveryPassword: String(account.recoveryPassword || ""),
          ...normalizeUserLibraryFields(account),
          createdAt: account.createdAt || null,
          local: true
        }));
      // Register device-created accounts before the per-user ledgers below are
      // rebuilt, otherwise their reading history would be dropped on reload.
      localAccounts.forEach((account) => {
        if (!this.config.users.some((user) => user.id === account.id || user.email.toLowerCase() === account.email)) {
          this.config.users.push({ ...account });
        }
      });
      const validUser = this.config.users.some((user) => user.id === candidate.session?.currentUserId);
      const demoUserId = "student-maya";
      this.persistenceAvailable = true;
      const normalized = {
        schemaVersion: this.config.SCHEMA_VERSION,
        session: {
          currentUserId: validUser ? candidate.session.currentUserId : null,
          authenticatedAt: validUser ? candidate.session.authenticatedAt || null : null
        },
        localAccounts,
        authRecovery: candidate.authRecovery && typeof candidate.authRecovery === "object"
          ? clone(candidate.authRecovery)
          : {},
        catalogRecords: candidate.catalogRecords && typeof candidate.catalogRecords === "object" ? clone(candidate.catalogRecords) : {},
        customBooks: Array.isArray(candidate.customBooks) ? candidate.customBooks.map((book) => ({ ...book })) : [],
        readingActivity: {},
        readingDays: {},
        readingGoals: {},
        readerState: this.normalizeReaderState(candidate.readerState),
        savedBooks: this.normalizePerUserObject(candidate.savedBooks, initial.savedBooks),
        savedBookRecords: {},
        achievements: Array.isArray(candidate.achievements) ? candidate.achievements.map((item) => ({ ...item })) : [],
        badges: Array.isArray(candidate.badges) ? candidate.badges.filter((badge) => badge && badge.userId && badge.days).map((badge) => ({ ...badge })) : [],
        premiumAccess: this.normalizePremiumAccess(candidate.premiumAccess, candidate.premiumUnlocks, initial.premiumAccess),
        orders: Array.isArray(candidate.orders)
          ? candidate.orders.filter((order) => order && order.userId && order.planId).map((order) => ({ ...order }))
          : [],
        deviceSessions: this.normalizeDeviceSessions(candidate.deviceSessions, initial.deviceSessions),
        rewardClaims: candidate.rewardClaims && typeof candidate.rewardClaims === "object" ? clone(candidate.rewardClaims) : {},
        academicBooks: Array.isArray(candidate.academicBooks)
          ? candidate.academicBooks.filter((book) => book && book.key && book.title).map((book) => ({ ...book }))
          : [],
        academicCounts: candidate.academicCounts && typeof candidate.academicCounts === "object"
          ? Object.fromEntries(Object.entries(candidate.academicCounts).map(([key, value]) => [key, Math.max(0, Number(value) || 0)]))
          : {},
        academicMembers: Array.isArray(candidate.academicMembers)
          ? candidate.academicMembers
            .filter((member) => member && member.userId && member.libraryCode)
            .map((member) => ({
              ...member,
              erpId: member.userId === demoUserId ? "" : member.erpId,
              role: ["school", "college", "public"].includes(member.role) ? member.role : "college",
              remindersEnabled: member.remindersEnabled !== false,
              verified: Boolean(member.verified),
              status: ["active", "removed", "suspended"].includes(member.status) ? member.status : "active"
            }))
          : (initial.academicMembers || []).map((member) => ({ ...member })),
        academicResources: Array.isArray(candidate.academicResources)
          ? candidate.academicResources
            .filter((resource) => resource && resource.id && resource.title && resource.url)
            .map((resource) => ({ ...resource }))
          : (initial.academicResources || []).map((resource) => ({ ...resource })),
        academicReminders: Array.isArray(candidate.academicReminders)
          ? candidate.academicReminders
            .filter((reminder) => reminder && reminder.id && reminder.key)
            .slice(-400)
            .map((reminder) => ({ ...reminder }))
          : [],
        academicLoans: Array.isArray(candidate.academicLoans)
          ? candidate.academicLoans
            .filter((loan) => loan && loan.id && loan.bookKey && loan.userId)
            .map((loan) => ({
              ...loan,
              erpId: loan.userId === demoUserId ? "" : loan.erpId,
              status: ["requested", "active", "returned", "rejected", "cancelled"].includes(loan.status) ? loan.status : "requested"
            }))
          : [],
        libraryProfile: this.normalizeLibraryProfile(candidate.libraryProfile, initial.libraryProfile),
        preferences: {
          searchQuery: String(candidate.preferences?.searchQuery || ""),
          shareBaseUrl: normalizeShareBase(candidate.preferences?.shareBaseUrl),
          reader: {
            fontSize: clamp(Number(candidate.preferences?.reader?.fontSize) || 1, 0.8, 2),
            theme: ["paper", "sepia", "night"].includes(candidate.preferences?.reader?.theme) ? candidate.preferences.reader.theme : "paper",
            lineHeight: clamp(Number(candidate.preferences?.reader?.lineHeight) || 1.95, 1.4, 2.4),
            pdfZoom: clamp(Number(candidate.preferences?.reader?.pdfZoom) || 1, 0.5, 2.5),
            zoomExplicit: Boolean(candidate.preferences?.reader?.zoomExplicit),
            layout: ["auto", "portrait", "landscape"].includes(candidate.preferences?.reader?.layout)
              ? candidate.preferences.reader.layout
              : "auto",
            layoutExplicit: Boolean(candidate.preferences?.reader?.layoutExplicit),
            rotation: [0, 90, 180, 270].includes(Number(candidate.preferences?.reader?.rotation))
              ? Number(candidate.preferences.reader.rotation)
              : 0,
            autoRotate: Boolean(candidate.preferences?.reader?.autoRotate)
          }
        }
      };

      this.config.users.forEach((user) => {
        normalized.readingActivity[user.id] = this.normalizeActivity(candidate.readingActivity?.[user.id]);
        const storedDays = Array.isArray(candidate.readingDays?.[user.id]) ? candidate.readingDays[user.id] : null;
        const days = storedDays
          ? storedDays.filter((day) => dayToUtc(day) !== null)
          : this.daysFromActivity(normalized.readingActivity[user.id]);
        normalized.readingDays[user.id] = [...new Set(days)].sort();
        normalized.readingGoals[user.id] = this.normalizeReadingGoal(candidate.readingGoals?.[user.id]);

        normalized.savedBookRecords[user.id] = {};
        (normalized.savedBooks[user.id] || []).forEach((key) => {
          const snapshot = candidate.savedBookRecords?.[user.id]?.[key] || normalized.catalogRecords[key] || normalized.readingActivity[user.id]?.[key]?.book;
          if (snapshot) normalized.savedBookRecords[user.id][key] = clone(snapshot);
        });
      });
      return normalized;
    }

    normalizeReadingGoal(value) {
      if (!value || typeof value !== "object") return null;
      const year = Math.round(Number(value.year));
      const target = Math.round(Number(value.target));
      if (!Number.isFinite(year) || year < 2000 || year > 2100) return null;
      if (!Number.isFinite(target) || target < 1) return null;
      return { year, target: clamp(target, 1, 1000) };
    }

    normalizeActivity(value) {
      const activity = {};
      if (!value || typeof value !== "object") return activity;
      Object.entries(value).forEach(([key, entry]) => {
        if (!entry || typeof entry !== "object") return;
        activity[key] = {
          ...entry,
          progress: Number.isFinite(Number(entry.progress)) ? clamp(Number(entry.progress), 0, 100) : (entry.completedAt ? 100 : 0),
          book: entry.book && typeof entry.book === "object" ? clone(entry.book) : null
        };
      });
      return activity;
    }

    normalizeReaderState(value) {
      const state = {};
      if (!value || typeof value !== "object") return state;
      Object.entries(value).forEach(([userId, books]) => {
        if (!books || typeof books !== "object") return;
        state[userId] = {};
        Object.entries(books).forEach(([bookKey, record]) => {
          if (!record || typeof record !== "object") return;
          state[userId][bookKey] = {
            engine: record.engine || null,
            lastVisitedPage: Math.max(1, Number(record.lastVisitedPage) || 1),
            lastScrollPercent: clamp(Number(record.lastScrollPercent) || 0, 0, 100),
            bookmarks: (Array.isArray(record.bookmarks) ? record.bookmarks : [])
              .map((bookmark) => {
                if (typeof bookmark === "number") return { page: Math.max(1, bookmark), percent: null, createdAt: null };
                if (!bookmark || typeof bookmark !== "object") return null;
                const percent = Number(bookmark.percent);
                return {
                  page: Math.max(1, Number.parseInt(bookmark.page, 10) || 1),
                  percent: Number.isFinite(percent) ? clamp(percent, 0, 100) : null,
                  createdAt: bookmark.createdAt || null
                };
              })
              .filter(Boolean),
            notes: record.notes && typeof record.notes === "object" ? { ...record.notes } : {}
          };
        });
      });
      return state;
    }

    upgradeV5(candidate) {
      const initial = this.config.createInitialState();
      const upgraded = {
        schemaVersion: this.config.SCHEMA_VERSION,
        session: candidate.session || initial.session,
        catalogRecords: candidate.catalogRecords || {},
        customBooks: Array.isArray(candidate.customBooks) ? candidate.customBooks : [],
        readingActivity: {},
        readingDays: {},
        readerState: candidate.readerState || {},
        savedBooks: candidate.savedBooks || {},
        savedBookRecords: {},
        achievements: Array.isArray(candidate.achievements) ? candidate.achievements : [],
        badges: [],
        preferences: {
          searchQuery: String(candidate.preferences?.searchQuery || ""),
          shareBaseUrl: normalizeShareBase(candidate.preferences?.shareBaseUrl),
          reader: initial.preferences.reader
        }
      };
      this.config.users.forEach((user) => {
        const activity = candidate.readingActivity?.[user.id] || {};
        upgraded.readingActivity[user.id] = {};
        const days = new Set();
        Object.entries(activity).forEach(([key, entry]) => {
          if (!entry || typeof entry !== "object") return;
          const snapshot = candidate.catalogRecords?.[key]
            || initial.readingActivity[user.id]?.[key]?.book
            || null;
          upgraded.readingActivity[user.id][key] = {
            ...entry,
            progress: entry.completedAt ? 100 : Number(entry.progress) || 0,
            book: snapshot ? clone(snapshot) : null
          };
          [entry.startedAt, entry.lastReadAt, entry.completedAt].forEach((value) => {
            const day = dayKey(value);
            if (day) days.add(day);
          });
        });
        upgraded.readingDays[user.id] = [...days].sort();
        upgraded.savedBookRecords[user.id] = {};
        (candidate.savedBooks?.[user.id] || []).forEach((key) => {
          const snapshot = candidate.catalogRecords?.[key];
          if (snapshot) upgraded.savedBookRecords[user.id][key] = clone(snapshot);
        });
      });
      return upgraded;
    }

    daysFromActivity(activity) {
      const days = new Set();
      Object.values(activity || {}).forEach((entry) => {
        [entry.startedAt, entry.lastReadAt, entry.completedAt].forEach((value) => {
          const day = dayKey(value);
          if (day) days.add(day);
        });
      });
      return [...days];
    }

    normalizePerUserObject(value, fallback) {
      const normalized = {};
      this.config.users.forEach((user) => {
        const candidate = value?.[user.id];
        // savedBooks is a per-user list of book keys. Accounts created after
        // the initial seed have no fallback entry, so default them to [].
        const source = Array.isArray(candidate)
          ? candidate
          : (Array.isArray(fallback[user.id]) ? fallback[user.id] : []);
        normalized[user.id] = source
          .filter((key) => typeof key === "string" && key)
          .map((key) => key);
      });
      return normalized;
    }

    normalizePremiumAccess(value, legacyUnlocks, fallback) {
      const normalized = {};
      this.config.users.forEach((user) => {
        const candidate = value?.[user.id] || {};
        const monthlyUntil = dateValue(candidate.monthlyUntil) !== null ? candidate.monthlyUntil : null;
        const books = {};
        if (candidate.books && typeof candidate.books === "object") {
          Object.entries(candidate.books).forEach(([key, record]) => {
            if (!key || !record || typeof record !== "object") return;
            const expiresAt = dateValue(record.expiresAt) !== null ? record.expiresAt : null;
            const lifetime = Boolean(record.lifetime) || !expiresAt;
            books[key] = {
              ...record,
              lifetime,
              expiresAt: lifetime ? null : expiresAt
            };
          });
        }
        // Earlier local builds used voucher unlocks. Preserve them as lifetime
        // single-title access so no reader loses a book they already opened.
        Object.keys(legacyUnlocks?.[user.id] || {}).forEach((key) => {
          if (!books[key]) {
            books[key] = {
              lifetime: true,
              purchasedAt: legacyUnlocks[user.id][key]?.unlockedAt || null,
              migrated: true
            };
          }
        });
        normalized[user.id] = {
          monthlyUntil,
          lifetimeAll: Boolean(candidate.lifetimeAll),
          books
        };
      });
      return normalized;
    }

    normalizeLibraryProfile(value, fallback) {
      const source = value && typeof value === "object" ? value : fallback || {};
      const defaults = window.LibraryAcademic?.defaultProfile || fallback || {};
      // An unsaved profile still carries the built-in defaults. Use the
      // current defaults for it, and keep a librarian's saved policy as-is.
      const customized = Boolean(source.updatedAt);
      const pattern = String(
        (customized && source.erpPattern) || defaults.erpPattern || "^[A-Za-z0-9-]{4,24}$"
      );
      let validPattern = true;
      try { new RegExp(pattern); } catch { validPattern = false; }
      const normaliseCode = window.LibraryAcademic?.normalizeCode || ((value) => String(value || "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 30));
      return {
        name: String(source.name || defaults.name || "Academic Library").slice(0, 120),
        kind: String(source.kind || defaults.kind || "College library").slice(0, 60),
        code: normaliseCode(source.code || defaults.code || "LIB-01") || "LIB-01",
        erpPattern: validPattern ? pattern : defaults.erpPattern,
        erpHint: String((customized && source.erpHint) || defaults.erpHint || "Your institution ERP ID").slice(0, 120),
        defaultLoanDays: Math.max(1, Math.min(90, Number(source.defaultLoanDays) || Number(defaults.defaultLoanDays) || 14)),
        finePerDay: Math.max(0, Math.min(100, Number(source.finePerDay) || Number(defaults.finePerDay) || 0)),
        contactEmail: String(source.contactEmail || defaults.contactEmail || "").slice(0, 160),
        maxLoans: Math.max(1, Math.min(20, Number(source.maxLoans) || Number(defaults.maxLoans) || 4)),
        reminderDaysBefore: Math.max(1, Math.min(7, Number(source.reminderDaysBefore) || Number(defaults.reminderDaysBefore) || 2)),
        updatedAt: source.updatedAt || null
      };
    }

    normalizeDeviceSessions(value, fallback) {
      const normalized = {};
      this.config.users.forEach((user) => {
        const list = Array.isArray(value?.[user.id]) ? value[user.id] : fallback?.[user.id] || [];
        normalized[user.id] = list
          .filter((session) => session && session.deviceId)
          .map((session) => ({
            id: String(session.id || createId("device")),
            deviceId: String(session.deviceId),
            label: String(session.label || "Unknown device"),
            createdAt: session.createdAt || null,
            lastSeenAt: session.lastSeenAt || null,
            active: session.active !== false,
            revokedAt: session.revokedAt || null
          }));
      });
      return normalized;
    }

    migrateLegacy(legacy) {
      const state = this.config.createInitialState();
      state.preferences.searchQuery = String(legacy?.preferences?.searchQuery || "");

      // A static dashboard session is intentionally signed out during upgrade
      // so the new public/authenticated route boundary is explicit.
      state.session = { currentUserId: null, authenticatedAt: null };
      const legacyMap = {
        "book-pride-prejudice": "gutenberg-1342",
        "book-frankenstein": "gutenberg-84",
        "book-time-machine": "gutenberg-35"
      };
      const oldReader = legacy?.readerState?.["student-maya"] || {};
      Object.entries(oldReader).forEach(([oldKey, record]) => {
        const newKey = legacyMap[oldKey];
        if (!newKey) return;
        state.readerState["student-maya"] ||= {};
        state.readerState["student-maya"][newKey] = {
          engine: "text",
          lastVisitedPage: Math.max(1, Number(record.lastVisitedPage) || 1),
          lastScrollPercent: 0,
          bookmarks: (Array.isArray(record.bookmarks) ? record.bookmarks : [])
            .filter((page) => Number.isFinite(Number(page)))
            .map((page) => ({ page: Math.max(1, Number(page)), percent: null, createdAt: null })),
          notes: record.notes && typeof record.notes === "object" ? { ...record.notes } : {}
        };
      });
      return state;
    }

    save() {
      try {
        window.localStorage.setItem(this.config.STATE_KEY, JSON.stringify(this.state));
        this.persistenceAvailable = true;
      } catch (error) {
        console.warn("ScholarScroll state is temporary because localStorage failed.", error);
        this.persistenceAvailable = false;
      }
    }

    /** Search typing updates state continuously; persist after a short pause. */
    scheduleSave() {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = window.setTimeout(() => this.save(), 400);
    }

    flush() {
      window.clearTimeout(this.saveTimer);
      this.save();
    }

    /** A per-reader slice of local state that the server vault mirrors. */
    readerDataSnapshot(userId = this.currentUser?.id) {
      if (!userId || this.isOwnerId(userId)) return null;
      const state = this.state;
      const achievements = (state.achievements || []).filter((item) => item.userId === userId);
      const certificateIds = new Set(achievements.map((item) => item.certificateId || item.id).filter(Boolean));
      return {
        version: 1,
        userId,
        readingActivity: clone(state.readingActivity?.[userId] || {}),
        readingDays: [...(state.readingDays?.[userId] || [])],
        readingGoal: clone(state.readingGoals?.[userId] || null),
        readerState: clone(state.readerState?.[userId] || {}),
        savedBooks: [...(state.savedBooks?.[userId] || [])],
        savedBookRecords: clone(state.savedBookRecords?.[userId] || {}),
        achievements: clone(achievements),
        badges: clone((state.badges || []).filter((badge) => badge.userId === userId)),
        rewardClaims: clone(Object.fromEntries(
          Object.entries(state.rewardClaims || {}).filter(([certificateId]) => certificateIds.has(certificateId))
        )),
        orders: clone((state.orders || []).filter((order) => order.userId === userId)),
        academicMember: clone((state.academicMembers || []).find((member) => member.userId === userId) || null),
        academicLoans: clone((state.academicLoans || []).filter((loan) => loan.userId === userId)),
        preferences: clone(state.preferences?.reader || {})
      };
    }

    /**
     * Merge a server snapshot without replacing local work. The browser remains
     * the source of truth for anything it already knows; the server fills gaps
     * after a reinstall, a second device or a cleared profile.
     */
    mergeReaderData(userId, data) {
      if (!userId || this.isOwnerId(userId) || !data || typeof data !== "object") return false;
      let changed = false;
      this.commit((state) => {
        const activity = data.readingActivity && typeof data.readingActivity === "object" ? data.readingActivity : {};
        state.readingActivity[userId] ||= {};
        Object.entries(activity).forEach(([key, entry]) => {
          if (!entry || typeof entry !== "object") return;
          if (!state.readingActivity[userId][key]) {
            state.readingActivity[userId][key] = clone(entry);
            changed = true;
          }
        });
        const days = Array.isArray(data.readingDays) ? data.readingDays.filter(Boolean) : [];
        state.readingDays[userId] ||= [];
        const mergedDays = [...new Set([...state.readingDays[userId], ...days])].sort();
        if (mergedDays.length !== state.readingDays[userId].length) {
          state.readingDays[userId] = mergedDays;
          changed = true;
        }
        const remoteGoal = this.normalizeReadingGoal(data.readingGoal);
        state.readingGoals ||= {};
        const localGoal = state.readingGoals[userId];
        if (remoteGoal && (!localGoal || localGoal.year < remoteGoal.year)) {
          state.readingGoals[userId] = remoteGoal;
          changed = true;
        }
        const readerState = data.readerState && typeof data.readerState === "object" ? data.readerState : {};
        state.readerState[userId] ||= {};
        Object.entries(readerState).forEach(([key, record]) => {
          if (!record || typeof record !== "object") return;
          if (!state.readerState[userId][key]) {
            state.readerState[userId][key] = clone(record);
            changed = true;
          }
        });
        const saved = Array.isArray(data.savedBooks) ? data.savedBooks.filter(Boolean) : [];
        state.savedBooks[userId] ||= [];
        const mergedSaved = [...new Set([...state.savedBooks[userId], ...saved])];
        if (mergedSaved.length !== state.savedBooks[userId].length) {
          state.savedBooks[userId] = mergedSaved;
          changed = true;
        }
        const records = data.savedBookRecords && typeof data.savedBookRecords === "object" ? data.savedBookRecords : {};
        state.savedBookRecords[userId] ||= {};
        Object.entries(records).forEach(([key, book]) => {
          if (!book || typeof book !== "object") return;
          if (!state.savedBookRecords[userId][key]) {
            state.savedBookRecords[userId][key] = clone(book);
            changed = true;
          }
        });
        const achievements = Array.isArray(data.achievements) ? data.achievements : [];
        achievements.forEach((item) => {
          if (!item) return;
          const id = item.certificateId || item.id;
          const exists = state.achievements.some((entry) => (
            (entry.certificateId || entry.id) === id
          ));
          if (!exists) {
            state.achievements.push(clone(item));
            changed = true;
          }
        });
        const badges = Array.isArray(data.badges) ? data.badges : [];
        badges.forEach((badge) => {
          if (!badge) return;
          const exists = state.badges.some((entry) => (
            entry.id === badge.id || (entry.userId === badge.userId && Number(entry.days) === Number(badge.days))
          ));
          if (!exists) {
            state.badges.push(clone(badge));
            changed = true;
          }
        });
        const claims = data.rewardClaims && typeof data.rewardClaims === "object" ? data.rewardClaims : {};
        Object.entries(claims).forEach(([certificateId, claim]) => {
          if (!claim || state.rewardClaims[certificateId]) return;
          state.rewardClaims[certificateId] = clone(claim);
          changed = true;
        });
        const orders = Array.isArray(data.orders) ? data.orders : [];
        orders.forEach((order) => {
          if (!order?.id || state.orders.some((entry) => entry.id === order.id)) return;
          state.orders.push(clone(order));
          changed = true;
        });
      });
      return changed;
    }

    commit(mutator) {
      const draft = clone(this.state);
      const result = mutator(draft);
      this.state = draft;
      this.save();
      if (this.state.session?.currentUserId) {
        window.dispatchEvent(new CustomEvent("scholarscroll:state-commit"));
      }
      return result;
    }

    reload() {
      try {
        const raw = window.localStorage.getItem(this.config.STATE_KEY);
        if (!raw) return false;
        this.state = this.normalize(JSON.parse(raw));
        return true;
      } catch {
        return false;
      }
    }

    reset() {
      this.state = this.config.createInitialState();
      this.save();
    }

    get currentUser() {
      return this.config.users.find((user) => user.id === this.state.session.currentUserId) || null;
    }

    /** True only for the flagged owner account; librarians are not owners. */
    isOwnerId(userId = this.currentUser?.id) {
      if (!userId) return false;
      const user = this.config.users.find((candidate) => candidate.id === userId)
        || (this.currentUser?.id === userId ? this.currentUser : null);
      return Boolean(user && (user.owner === true || user.role === "owner"));
    }

    setSession(userId) {
      this.commit((state) => {
        state.session.currentUserId = userId;
        state.session.authenticatedAt = userId ? new Date().toISOString() : null;
      });
    }

    /** Persist a device-created account so it survives a reload. */
    addLocalAccount(account) {
      const clean = {
        id: String(account.id),
        name: String(account.name),
        email: String(account.email).trim().toLowerCase(),
        role: ["admin", "owner"].includes(account.role) ? "admin" : "student",
        owner: Boolean(account.owner || account.role === "owner"),
        initials: String(account.initials || "").slice(0, 2).toUpperCase() || "SS",
        passwordHash: String(account.passwordHash),
        securityQuestion: String(account.securityQuestion || ""),
        securityAnswerHash: String(account.securityAnswerHash || ""),
        recoveryPassword: String(account.recoveryPassword || ""),
        ...normalizeUserLibraryFields(account),
        createdAt: account.createdAt || new Date().toISOString(),
        local: true
      };
      this.commit((state) => {
        state.localAccounts = (state.localAccounts || []).filter((item) => (
          item.id !== clean.id && String(item.email).toLowerCase() !== clean.email
        ));
        state.localAccounts.push(clean);
      });
      return clean;
    }

    /** Save an administrator's library profile on both local and server accounts. */
    saveUserLibrary(userId, fields = {}) {
      if (!userId) return null;
      const values = normalizeUserLibraryFields(fields);
      const user = this.config.users.find((candidate) => candidate.id === userId) || null;
      if (user) Object.assign(user, values);
      this.commit((state) => {
        const account = (state.localAccounts || []).find((item) => item.id === userId);
        if (account) Object.assign(account, values);
      });
      return user;
    }

    authRecoveryFor(email) {
      const key = String(email || "").trim().toLowerCase();
      if (!key) return {};
      return this.state.authRecovery?.[key] || {};
    }

    updateAuthRecovery(email, updater) {
      const key = String(email || "").trim().toLowerCase();
      if (!key) return {};
      let result = {};
      this.commit((state) => {
        state.authRecovery ||= {};
        const next = { ...(state.authRecovery[key] || {}) };
        result = updater(next) || next;
        state.authRecovery[key] = next;
      });
      return result;
    }

    clearAuthRecovery(email) {
      const key = String(email || "").trim().toLowerCase();
      if (!key) return;
      this.commit((state) => {
        if (state.authRecovery) delete state.authRecovery[key];
      });
    }

    accountLockedUntil(email) {
      const value = Number(this.authRecoveryFor(email).lockedUntil) || 0;
      return value > Date.now() ? value : 0;
    }

    setSearchQuery(query) {
      this.state.preferences.searchQuery = String(query || "");
      this.scheduleSave();
    }

    rememberBooks(books) {
      if (!books.length) return;
      this.commit((state) => {
        books.filter((book) => ["gutendex", "hindi"].includes(book.source)).forEach((book) => {
          state.catalogRecords[book.key] = clone(book);
        });
      });
    }

    /**
     * Refresh stored reading and saved-book snapshots from the bundled
     * catalogue so older entries pick up corrected titles, authors and file
     * paths instead of holding on to a stale copy forever.
     */
    refreshBookSnapshots(books) {
      if (!books.length) return;
      const byKey = new Map(books.map((book) => [book.key, book]));
      this.commit((state) => {
        Object.values(state.readingActivity || {}).forEach((activity) => {
          Object.entries(activity || {}).forEach(([key, entry]) => {
            const current = byKey.get(key);
            if (current && entry?.book) entry.book = clone(current);
          });
        });
        Object.values(state.savedBookRecords || {}).forEach((records) => {
          Object.keys(records || {}).forEach((key) => {
            const current = byKey.get(key);
            if (current) records[key] = clone(current);
          });
        });
      });
    }

    /**
     * Register a server account in the local user list and make sure every
     * per-user ledger exists. Server accounts are cached by backend.js so this
     * also works after a reload.
     */
    ensureUser(user) {
      if (!user?.id) return null;
      let existing = this.config.users.find((candidate) => candidate.id === user.id);
      if (!existing) {
        existing = {
          id: String(user.id),
          name: String(user.name || "ScholarScroll reader"),
          email: String(user.email || ""),
          role: ["admin", "owner"].includes(user.role) ? "admin" : "student",
          owner: Boolean(user.owner || user.role === "owner"),
          initials: String(user.initials || "").slice(0, 2).toUpperCase() || "SS",
          securityQuestion: user.securityQuestion || "",
          securityAnswerHash: user.securityAnswerHash || "",
          recoveryPassword: user.recoveryPassword || "",
          ...normalizeUserLibraryFields(user),
          server: true
        };
        this.config.users.push(existing);
      } else {
        existing.name = user.name || existing.name;
        existing.email = user.email || existing.email;
        existing.role = ["admin", "owner"].includes(user.role) ? "admin" : existing.role;
        existing.owner = Boolean(user.owner || user.role === "owner");
        existing.initials = user.initials || existing.initials;
        if (user.securityQuestion) existing.securityQuestion = user.securityQuestion;
        if (user.securityAnswerHash) existing.securityAnswerHash = user.securityAnswerHash;
        if (user.recoveryPassword) existing.recoveryPassword = user.recoveryPassword;
        if (user.server) existing.server = true;
        if (["libraryType", "libraryName", "libraryCode", "libraryContact", "libraryLocation", "library_type", "library_name", "library_code", "library_contact", "library_location"].some((key) => key in user)) {
          Object.assign(existing, normalizeUserLibraryFields(user));
        }
      }
      this.commit((state) => {
        state.readingActivity[user.id] ||= {};
        state.readingDays[user.id] ||= [];
        state.savedBooks[user.id] ||= [];
        state.savedBookRecords[user.id] ||= {};
        state.premiumAccess[user.id] ||= { monthlyUntil: null, lifetimeAll: false, books: {} };
        state.deviceSessions[user.id] ||= [];
      });
      return existing;
    }

    /**
     * Mirror authoritative server data into the local state that the existing
     * UI already renders. Only keys present in the payload are replaced.
     */
    applyServerSnapshot(payload) {
      if (!payload?.user?.id) return;
      const user = this.ensureUser(payload.user);
      if (!user) return;
      this.commit((state) => {
        if (payload.entitlements) {
          state.premiumAccess[user.id] = {
            monthlyUntil: payload.entitlements.monthlyUntil || null,
            lifetimeAll: Boolean(payload.entitlements.lifetimeAll),
            books: clone(payload.entitlements.books || {})
          };
        }
        if (Array.isArray(payload.devices)) {
          state.deviceSessions[user.id] = payload.devices
            .filter((session) => session && session.deviceId)
            .map((session) => ({
              id: String(session.id || createId("device")),
              deviceId: String(session.deviceId),
              label: String(session.label || "Unknown device"),
              createdAt: session.createdAt || null,
              lastSeenAt: session.lastSeenAt || null,
              active: session.active !== false,
              revokedAt: session.revokedAt || null
            }));
        }
        if (Array.isArray(payload.vouchers)) {
          payload.vouchers.forEach((voucher) => {
            const certificateId = voucher.certificateId;
            if (!certificateId) return;
            const achievement = state.achievements.find(
              (item) => (item.certificateId || item.id) === certificateId
            );
            if (achievement) {
              achievement.discountPercent = voucher.discountPercent;
              achievement.rewardCode = voucher.code;
              achievement.rewardExpiresAt = voucher.expiresAt;
            }
            state.rewardClaims[certificateId] = {
              certificateId,
              userId: voucher.userId || user.id,
              code: voucher.code,
              discountPercent: voucher.discountPercent,
              claimedAt: voucher.issuedAt || null,
              redeemedAt: voucher.redeemedAt || null,
              planId: voucher.planId || null,
              bookKey: voucher.bookKey || null,
              orderId: voucher.orderId || null
            };
          });
        }
        if (Array.isArray(payload.orders)) {
          payload.orders.forEach((order) => {
            if (!order?.id) return;
            const existing = state.orders.find((item) => item.id === order.id);
            if (existing) Object.assign(existing, order);
            else state.orders.unshift(order);
          });
        }
      });
    }

    getBook(key) {
      return this.getBookFromState(this.state, key);
    }

    getBookFromState(state, key) {
      const direct = state.catalogRecords[key] || state.customBooks.find((book) => book.key === key);
      if (direct) return identitySafeBook(direct);
      for (const user of this.config.users) {
        const snapshot = state.readingActivity?.[user.id]?.[key]?.book
          || state.savedBookRecords?.[user.id]?.[key];
        if (snapshot) return identitySafeBook(snapshot);
      }
      return null;
    }

    snapshot(book) {
      return book && typeof book === "object" ? clone(identitySafeBook(book)) : null;
    }

    addCustomBook(book) {
      this.commit((state) => {
        state.customBooks.unshift(clone(book));
      });
    }

    removeCustomBook(bookKey) {
      this.commit((state) => {
        state.customBooks = state.customBooks.filter((book) => book.key !== bookKey);
        this.config.users.forEach((user) => {
          state.savedBooks[user.id] = (state.savedBooks[user.id] || []).filter((key) => key !== bookKey);
          delete state.savedBookRecords?.[user.id]?.[bookKey];
          delete state.readingActivity?.[user.id]?.[bookKey];
          delete state.readerState?.[user.id]?.[bookKey];
        });
      });
    }

    /* ---------------------------------------------------------------- *
     * Academic circulation
     * ---------------------------------------------------------------- */

    academicProfile() {
      const defaults = window.LibraryAcademic?.defaultProfile || {};
      return { ...defaults, ...(this.state.libraryProfile || {}) };
    }

    academicCatalog() {
      return [...new Map([
        ...(window.LibraryAcademic?.books || []),
        ...(this.state.academicBooks || [])
      ].map((book) => [book.key, identitySafeBook(book)])).values()];
    }

    academicBook(bookKey) {
      return this.academicCatalog().find((book) => book.key === bookKey) || null;
    }

    academicBooks() {
      return this.academicCatalog();
    }

    academicLoansFor(bookKey) {
      return (this.state.academicLoans || []).filter((loan) => loan.bookKey === bookKey);
    }

    academicLoansByUser(userId = this.currentUser?.id) {
      return (this.state.academicLoans || []).filter((loan) => loan.userId === userId);
    }

    /**
     * Availability combines the local ledger with the aggregate copy counts a
     * server returns to student accounts. A student never needs every other
     * reader's loan record; a single issued count is enough for the badge.
     */
    academicAvailability(book) {
      if (!book) return { total: 0, issued: 0, available: 0, state: "out" };
      const counts = this.state.academicCounts || {};
      const issued = Number(counts[book.key]);
      const loans = Number.isFinite(issued) ? [] : (this.state.academicLoans || []);
      return window.LibraryAcademic?.availability(book, loans, this.academicProfile(), Number.isFinite(issued) ? issued : null)
        || { total: 0, issued: 0, available: 0, state: "out" };
    }

    requestAcademicLoan(book, values, userId = this.currentUser?.id) {
      if (!book || !userId || this.isOwnerId(userId)) return null;
      const now = new Date();
      const profile = this.academicProfile();
      const member = this.academicMemberFor(userId);
      const loan = {
        id: createId("academic-loan"),
        bookKey: book.key,
        bookTitle: book.title,
        userId,
        memberId: member?.id || null,
        libraryCode: values.libraryCode || member?.libraryCode || profile.code,
        studentName: values.studentName,
        erpId: values.erpId,
        email: values.email,
        purpose: values.purpose,
        format: values.format === "digital" && ["digital", "both"].includes(book.format) ? "digital" : "physical",
        pickupDate: values.pickupDate,
        requestedDays: Math.max(1, Number(values.durationDays) || Number(book.loanDays) || profile.defaultLoanDays),
        dueAt: null,
        returnedAt: null,
        status: "requested",
        finePerDay: Number(book.finePerDay ?? profile.finePerDay) || 0,
        createdAt: now.toISOString(),
        approvedAt: null,
        renewals: 0,
        source: this.backend?.available ? "server" : "local"
      };
      this.commit((state) => {
        state.academicLoans.unshift(loan);
      });
      return loan;
    }

    approveAcademicLoan(loanId) {
      let approved = null;
      this.commit((state) => {
        const loan = state.academicLoans.find((item) => item.id === loanId);
        if (!loan) return;
        const profile = this.academicProfile();
        const book = this.academicBook(loan.bookKey);
        const days = Math.max(1, Number(loan.requestedDays) || Number(book?.loanDays) || profile.defaultLoanDays);
        const now = new Date();
        loan.status = "active";
        loan.approvedAt = now.toISOString();
        loan.dueAt = new Date(now.getTime() + days * 86400000).toISOString();
        approved = loan;
      });
      if (approved) {
        this.recordAcademicReminders(
          this.academicReminderQueue().filter((reminder) => reminder.loanId === loanId)
        );
      }
      return approved;
    }

    renewAcademicLoan(loanId) {
      let renewed = null;
      this.commit((state) => {
        const loan = state.academicLoans.find((item) => item.id === loanId);
        if (!loan || loan.status !== "active") return;
        const book = this.academicBook(loan.bookKey);
        const days = Math.max(1, Number(loan.requestedDays) || Number(book?.loanDays) || this.academicProfile().defaultLoanDays);
        const base = new Date(loan.dueAt || Date.now());
        loan.dueAt = new Date(Math.max(base.getTime(), Date.now()) + days * 86400000).toISOString();
        loan.renewals = Number(loan.renewals || 0) + 1;
        renewed = loan;
      });
      return renewed;
    }

    returnAcademicLoan(loanId) {
      let returned = null;
      this.commit((state) => {
        const loan = state.academicLoans.find((item) => item.id === loanId);
        if (!loan || loan.status !== "active") return;
        loan.status = "returned";
        loan.returnedAt = new Date().toISOString();
        returned = loan;
      });
      return returned;
    }

    setAcademicLoanStatus(loanId, status) {
      if (!["cancelled", "rejected"].includes(status)) return null;
      let changed = null;
      this.commit((state) => {
        const loan = state.academicLoans.find((item) => item.id === loanId);
        if (!loan || !["requested", "active"].includes(loan.status)) return;
        loan.status = status;
        loan.closedAt = new Date().toISOString();
        changed = loan;
      });
      return changed;
    }

    publishAcademicBook(book) {
      if (!book?.key) return null;
      this.commit((state) => {
        state.academicBooks = [clone(book), ...(state.academicBooks || []).filter((item) => item.key !== book.key)];
      });
      return book;
    }

    removeAcademicBook(bookKey) {
      const active = this.academicLoansFor(bookKey).filter((loan) => ["requested", "active"].includes(loan.status));
      if (active.length) return { ok: false, reason: "This title still has open requests or issues." };
      this.commit((state) => {
        state.academicBooks = (state.academicBooks || []).filter((book) => book.key !== bookKey);
        state.academicCounts && delete state.academicCounts[bookKey];
      });
      return { ok: true };
    }

    saveAcademicProfile(values) {
      const previous = this.academicProfile();
      const next = this.normalizeLibraryProfile({ ...previous, ...values, updatedAt: new Date().toISOString() }, previous);
      const codeChanged = next.code !== previous.code;
      this.commit((state) => {
        state.libraryProfile = next;
        if (!codeChanged) return;
        // Rotating the join code must not strand readers who already connected
        // or hide the resources this library published under the old code.
        state.academicMembers = (state.academicMembers || []).map((member) =>
          member.status === "active" ? { ...member, libraryCode: next.code } : member
        );
        state.academicResources = (state.academicResources || []).map((resource) => ({
          ...resource,
          libraryCode: next.code
        }));
        state.academicLoans = (state.academicLoans || []).map((loan) =>
          ["requested", "active"].includes(loan.status) ? { ...loan, libraryCode: next.code } : loan
        );
      });
      return next;
    }

    /* ---- academic membership, roster and code-gated resources --------- */

    academicMemberFor(userId = this.currentUser?.id) {
      if (!userId) return null;
      return (this.state.academicMembers || []).find(
        (member) => member.userId === userId && member.status !== "removed"
      ) || null;
    }

    academicMembers() {
      return this.state.academicMembers || [];
    }

    academicActiveMembers() {
      return this.academicMembers().filter((member) => member.status !== "removed" && member.status !== "suspended");
    }

    joinAcademicLibrary(values, userId = this.currentUser?.id) {
      if (!values?.libraryCode || this.isOwnerId(userId)) return null;
      let joined = null;
      const now = new Date().toISOString();
      this.commit((state) => {
        state.academicMembers ||= [];
        const existing = state.academicMembers.find((member) => member.userId === userId);
        const member = {
          id: existing?.id || createId("academic-member"),
          userId,
          libraryCode: values.libraryCode,
          name: values.studentName,
          email: values.email,
          role: values.role,
          className: values.className || "",
          section: values.section || "",
          branch: values.branch || "",
          erpId: values.erpId || "",
          cardNumber: values.cardNumber || "",
          remindersEnabled: values.remindersEnabled !== false,
          verified: existing && existing.status !== "removed" ? Boolean(existing.verified) : false,
          status: "active",
          joinedAt: existing?.joinedAt || now,
          lastAccessAt: now
        };
        state.academicMembers = [member, ...state.academicMembers.filter((item) => item.userId !== userId)];
        joined = member;
      });
      return joined;
    }

    leaveAcademicLibrary(userId = this.currentUser?.id) {
      let removed = null;
      this.commit((state) => {
        const member = (state.academicMembers || []).find((item) => item.userId === userId);
        if (!member) return;
        member.status = "removed";
        member.verified = false;
        member.leftAt = new Date().toISOString();
        removed = member;
      });
      return removed;
    }

    /** Update the desk's "last access" column, at most once a minute. */
    touchAcademicMember(userId = this.currentUser?.id) {
      if (!userId || this.isOwnerId(userId)) return null;
      const member = this.academicMemberFor(userId);
      if (!member) return null;
      const last = member.lastAccessAt ? new Date(member.lastAccessAt).getTime() : 0;
      if (Number.isFinite(last) && Date.now() - last < 60000) return member;
      const stamp = new Date().toISOString();
      this.commit((state) => {
        const target = (state.academicMembers || []).find((item) => item.userId === userId);
        if (target) target.lastAccessAt = stamp;
      });
      return { ...member, lastAccessAt: stamp };
    }

    setAcademicReminders(enabled, userId = this.currentUser?.id) {
      let member = null;
      this.commit((state) => {
        const target = (state.academicMembers || []).find((item) => item.userId === userId);
        if (!target) return;
        target.remindersEnabled = Boolean(enabled);
        target.reminderUpdatedAt = new Date().toISOString();
        member = target;
      });
      return member;
    }

    verifyAcademicMember(userId, verified = true) {
      let member = null;
      this.commit((state) => {
        const target = (state.academicMembers || []).find((item) => item.userId === userId);
        if (!target) return;
        target.verified = Boolean(verified);
        target.verifiedAt = new Date().toISOString();
        member = target;
      });
      return member;
    }

    removeAcademicMember(userId) {
      return this.leaveAcademicLibrary(userId);
    }

    academicResourcesFor(libraryCode = this.academicProfile().code) {
      const code = window.LibraryAcademic?.normalizeCode?.(libraryCode) || String(libraryCode || "").toUpperCase();
      if (!code) return [];
      return (this.state.academicResources || [])
        .filter((resource) => resource && resource.libraryCode === code)
        .sort((left, right) => String(right.addedAt || "").localeCompare(String(left.addedAt || "")));
    }

    publishAcademicResource(resource, libraryCode = this.academicProfile().code) {
      if (!resource?.title || !resource.url) return null;
      const record = {
        ...resource,
        id: resource.id || createId("academic-resource"),
        libraryCode: window.LibraryAcademic?.normalizeCode?.(libraryCode) || String(libraryCode || "").toUpperCase(),
        addedAt: resource.addedAt || new Date().toISOString()
      };
      this.commit((state) => {
        state.academicResources = [record, ...(state.academicResources || []).filter((item) => item.id !== record.id)];
      });
      return record;
    }

    removeAcademicResource(id) {
      this.commit((state) => {
        state.academicResources = (state.academicResources || []).filter((item) => item.id !== id);
      });
      return { ok: true, id };
    }

    academicReminderQueue(now = new Date()) {
      const data = window.LibraryAcademic;
      if (!data?.reminderCandidates) return [];
      return data.reminderCandidates({
        loans: this.state.academicLoans || [],
        members: this.state.academicMembers || [],
        profile: this.academicProfile(),
        now
      });
    }

    recordAcademicReminders(reminders = [], status = "simulated") {
      if (!reminders.length) return [];
      const changed = [];
      const stamp = new Date().toISOString();
      this.commit((state) => {
        state.academicReminders ||= [];
        const byKey = new Map(state.academicReminders.map((item) => [item.key, item]));
        reminders.forEach((item) => {
          if (!item || !item.key) return;
          const existing = byKey.get(item.key);
          // A queued note stays queued when the reader visits repeatedly; when
          // the desk sends, the same record is updated rather than duplicated.
          if (existing && status === "queued") return;
          const record = {
            ...(existing || {}),
            ...item,
            id: existing?.id || item.id || createId("academic-reminder"),
            status,
            sentAt: stamp
          };
          byKey.set(item.key, record);
          changed.push(record);
        });
        state.academicReminders = [...byKey.values()]
          .sort((left, right) => String(right.sentAt || "").localeCompare(String(left.sentAt || "")))
          .slice(0, 400);
      });
      return changed;
    }

    /** Mark every queued note as delivered (or simulated) in one pass. */
    flushAcademicReminders(status = "simulated") {
      const stamp = new Date().toISOString();
      const members = new Map((this.state.academicMembers || []).map((member) => [member.userId, member]));
      const loans = new Map((this.state.academicLoans || []).map((loan) => [loan.id, loan]));
      const queued = (this.state.academicReminders || []).filter((item) => item.status === "queued");
      const deliver = [];
      const stale = [];
      queued.forEach((item) => {
        const member = members.get(item.userId);
        const loan = loans.get(item.loanId);
        // Respect a reader who has switched reminders off, disconnected, or
        // already returned the copy after the note was queued.
        const valid = Boolean(
          member &&
          member.status !== "removed" &&
          member.remindersEnabled !== false &&
          loan &&
          loan.status === "active" &&
          !loan.returnedAt
        );
        (valid ? deliver : stale).push(item);
      });
      if (!deliver.length && !stale.length) return [];
      const deliverKeys = new Set(deliver.map((item) => item.key));
      const staleKeys = new Set(stale.map((item) => item.key));
      const changed = deliver.map((item) => ({ ...item, status, sentAt: stamp }));
      this.commit((state) => {
        state.academicReminders = (state.academicReminders || []).map((item) => {
          if (deliverKeys.has(item.key)) return { ...item, status, sentAt: stamp };
          // A note whose loan closed or whose reader opted out is no longer
          // pending; mark it so the outbox does not show it as queued forever.
          if (staleKeys.has(item.key)) return { ...item, status: "skipped", sentAt: stamp };
          return item;
        });
      });
      return changed;
    }

    markReadingDay(state, userId, value = new Date()) {
      const key = dayKey(value);
      if (!key) return;
      state.readingDays[userId] ||= [];
      if (!state.readingDays[userId].includes(key)) {
        state.readingDays[userId].push(key);
        state.readingDays[userId].sort();
      }
    }

    touchReading(book) {
      const userId = this.currentUser?.id;
      if (!userId) return { newBadges: [] };
      if (this.isOwnerId(userId)) return { newBadges: [] };
      const now = new Date().toISOString();
      let newBadges = [];
      this.commit((state) => {
        if (book.source === "gutendex") state.catalogRecords[book.key] = clone(book);
        state.readingActivity[userId] ||= {};
        const activity = state.readingActivity[userId][book.key] || {
          source: book.source,
          sourceId: book.id,
          startedAt: now,
          completedAt: null
        };
        activity.lastReadAt = now;
        activity.book = this.snapshot(book);
        state.readingActivity[userId][book.key] = activity;
        this.markReadingDay(state, userId, now);
        newBadges = this.awardStreakBadges(state, userId, now);
      });
      return { newBadges };
    }

    previousBooks(userId = this.currentUser?.id) {
      const activity = this.state.readingActivity[userId] || {};
      return Object.entries(activity)
        .map(([key, entry]) => ({ book: this.getBook(key) || entry.book, activity: entry }))
        .filter((item) => item.book)
        .sort((a, b) => dateValue(b.activity.lastReadAt) - dateValue(a.activity.lastReadAt));
    }

    getReaderRecord(bookKey, userId = this.currentUser?.id) {
      const record = this.state.readerState?.[userId]?.[bookKey];
      return record
        ? clone(record)
        : { engine: null, lastVisitedPage: 1, lastScrollPercent: 0, bookmarks: [], notes: {} };
    }

    ensureReaderRecord(state, userId, bookKey, engine = null) {
      state.readerState[userId] ||= {};
      state.readerState[userId][bookKey] ||= {
        engine,
        lastVisitedPage: 1,
        lastScrollPercent: 0,
        bookmarks: [],
        notes: {}
      };
      return state.readerState[userId][bookKey];
    }

    saveReaderLocation(book, location) {
      const userId = this.currentUser.id;
      if (this.isOwnerId(userId)) return { newBadges: [] };
      let newBadges = [];
      this.commit((state) => {
        const record = this.ensureReaderRecord(state, userId, book.key, location.engine);
        record.engine = location.engine;
        record.lastVisitedPage = Math.max(1, Number(location.page) || 1);
        if (Number.isFinite(location.scrollPercent)) {
          record.lastScrollPercent = clamp(location.scrollPercent, 0, 100);
        }
        state.readingActivity[userId] ||= {};
        const activity = state.readingActivity[userId][book.key] || {
          source: book.source,
          sourceId: book.id,
          startedAt: new Date().toISOString(),
          completedAt: null
        };
        activity.lastReadAt = new Date().toISOString();
        activity.book = this.snapshot(book);
        // A completed book must never regress to a lower percentage when the
        // reader saves a scroll position afterwards.
        activity.progress = activity.completedAt
          ? 100
          : location.engine === "text"
            ? Math.round(location.scrollPercent || 0)
            : Math.min(99, Math.round((location.page / Math.max(1, location.totalPages)) * 100));
        state.readingActivity[userId][book.key] = activity;
        this.markReadingDay(state, userId, activity.lastReadAt);
        newBadges = this.awardStreakBadges(state, userId, activity.lastReadAt);
      });
      return { newBadges };
    }

    toggleReaderBookmark(bookKey, page, percent = null) {
      const userId = this.currentUser.id;
      if (this.isOwnerId(userId)) return false;
      const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
      const percentValue = Number.isFinite(Number(percent)) ? clamp(Number(percent), 0, 100) : null;
      let added = false;
      this.commit((state) => {
        const record = this.ensureReaderRecord(state, userId, bookKey);
        const index = record.bookmarks.findIndex((bookmark) => (
          percentValue !== null && bookmark.percent !== null
            ? Math.abs(bookmark.percent - percentValue) < 0.8
            : bookmark.page === pageNumber && bookmark.percent === null
        ));
        if (index >= 0) {
          record.bookmarks.splice(index, 1);
        } else {
          record.bookmarks.push({ page: pageNumber, percent: percentValue, createdAt: new Date().toISOString() });
          added = true;
        }
      });
      return added;
    }

    saveReaderNote(bookKey, page, text) {
      const userId = this.currentUser.id;
      if (this.isOwnerId(userId)) return;
      const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
      const note = String(text || "").slice(0, 10000);
      this.commit((state) => {
        const record = this.ensureReaderRecord(state, userId, bookKey);
        if (note.trim()) record.notes[pageNumber] = note;
        else delete record.notes[pageNumber];
      });
    }

    savedKeys(userId = this.currentUser?.id) {
      return Array.isArray(this.state.savedBooks[userId]) ? this.state.savedBooks[userId] : [];
    }

    savedBookList(userId = this.currentUser?.id) {
      return this.savedKeys(userId)
        .map((key) => this.getBook(key) || this.state.savedBookRecords?.[userId]?.[key])
        .filter(Boolean);
    }

    isSaved(bookKey) {
      return this.savedKeys().includes(bookKey);
    }

    toggleSaved(book) {
      const userId = this.currentUser.id;
      if (this.isOwnerId(userId)) return this.isSaved(book.key);
      const wasSaved = this.isSaved(book.key);
      this.commit((state) => {
        if (book.source === "gutendex") state.catalogRecords[book.key] = clone(book);
        state.savedBooks[userId] ||= [];
        state.savedBooks[userId] = wasSaved
          ? state.savedBooks[userId].filter((key) => key !== book.key)
          : [...state.savedBooks[userId], book.key];
        state.savedBookRecords[userId] ||= {};
        if (wasSaved) delete state.savedBookRecords[userId][book.key];
        else state.savedBookRecords[userId][book.key] = clone(book);
      });
      return !wasSaved;
    }

    isComplete(bookKey, userId = this.currentUser?.id) {
      return Boolean(this.state.readingActivity?.[userId]?.[bookKey]?.completedAt);
    }

    getActivity(bookKey, userId = this.currentUser?.id) {
      return clone(this.state.readingActivity?.[userId]?.[bookKey] || null);
    }

    getReaderPreferences() {
      const stored = clone(this.state.preferences.reader || {});
      // Older builds stored "portrait" as the implicit default. Treat that as
      // Auto until the reader explicitly picks a layout.
      if (!stored.layout || (stored.layout === "portrait" && !stored.layoutExplicit)) {
        stored.layout = "auto";
      }
      // Landscape always opens as a whole-page spread. Older builds stored a
      // zoom slider value even though the reader had not deliberately chosen
      // one, which made the spread open small; only an explicit zoom wins.
      if (stored.layout === "landscape" && !stored.zoomExplicit) {
        stored.pdfZoom = 1;
      }
      return {
        fontSize: 1,
        theme: "paper",
        lineHeight: 1.95,
        pdfZoom: 1,
        zoomExplicit: false,
        layout: "auto",
        layoutExplicit: false,
        rotation: 0,
        autoRotate: false,
        ...stored
      };
    }

    saveReaderPreferences(preferences) {
      this.commit((state) => {
        state.preferences.reader = {
          fontSize: clamp(Number(preferences.fontSize) || 1, 0.8, 2),
          theme: ["paper", "sepia", "night"].includes(preferences.theme) ? preferences.theme : "paper",
          lineHeight: clamp(Number(preferences.lineHeight) || 1.95, 1.4, 2.4),
          pdfZoom: clamp(Number(preferences.pdfZoom) || 1, 0.5, 2.5),
          zoomExplicit: Boolean(preferences.zoomExplicit),
          layout: ["auto", "portrait", "landscape"].includes(preferences.layout) ? preferences.layout : "auto",
          layoutExplicit: Boolean(preferences.layoutExplicit),
          rotation: [0, 90, 180, 270].includes(Number(preferences.rotation)) ? Number(preferences.rotation) : 0,
          autoRotate: Boolean(preferences.autoRotate)
        };
      });
    }

    saveShareBaseUrl(value) {
      const normalized = normalizeShareBase(value);
      this.commit((state) => {
        state.preferences.shareBaseUrl = normalized;
      });
      return normalized;
    }

    computeStreak(days = []) {
      const valid = [...new Set(days.filter((day) => dayToUtc(day) !== null))].sort();
      const shift = (key, delta) => {
        const timestamp = dayToUtc(key);
        if (timestamp === null) return null;
        const date = new Date(timestamp + (delta * this.config.DAY_IN_MS));
        return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
      };

      let best = 0;
      let run = 0;
      let previous = null;
      valid.forEach((day) => {
        if (previous && dayToUtc(day) - dayToUtc(previous) === this.config.DAY_IN_MS) run += 1;
        else run = 1;
        best = Math.max(best, run);
        previous = day;
      });

      const set = new Set(valid);
      const today = dayKey(new Date());
      const yesterday = shift(today, -1);
      let cursor = set.has(today) ? today : set.has(yesterday) ? yesterday : null;
      let current = 0;
      while (cursor && set.has(cursor)) {
        current += 1;
        cursor = shift(cursor, -1);
      }
      return { current, best, total: valid.length, readToday: set.has(today) };
    }

    streakStats(userId = this.currentUser?.id) {
      const stats = this.computeStreak(this.state.readingDays?.[userId] || []);
      const badges = this.badges(userId);
      const next = this.config.STREAK_MILESTONES.find((milestone) => milestone > stats.current) || null;
      return { ...stats, badges, next };
    }

    currentReadingGoal(userId = this.currentUser?.id, year = new Date().getFullYear()) {
      const stored = this.state.readingGoals?.[userId];
      if (!stored || stored.year !== year) return { year, target: 0, active: false };
      return { year: stored.year, target: stored.target, active: true };
    }

    completedBooksInYear(year = new Date().getFullYear(), userId = this.currentUser?.id) {
      const activity = this.state.readingActivity?.[userId] || {};
      return Object.entries(activity)
        .map(([key, entry]) => ({ key, book: this.getBook(key) || entry.book, activity: entry }))
        .filter((item) => {
          if (!item.activity.completedAt) return false;
          const date = new Date(item.activity.completedAt);
          return !Number.isNaN(date.getTime()) && date.getFullYear() === Number(year);
        })
        .sort((left, right) => dateValue(right.activity.completedAt) - dateValue(left.activity.completedAt));
    }

    setReadingGoal(target, year = new Date().getFullYear()) {
      const userId = this.currentUser?.id;
      if (!userId || this.isOwnerId(userId)) return null;
      const value = Math.round(Number(target));
      if (!Number.isFinite(value) || value < 1 || value > 1000) return null;
      const goal = { year: Number(year), target: value };
      this.commit((state) => {
        state.readingGoals ||= {};
        state.readingGoals[userId] = goal;
      });
      return goal;
    }

    readingCountsByDay(userId = this.currentUser?.id) {
      const counts = {};
      (this.state.readingDays?.[userId] || []).forEach((day) => {
        if (day) counts[day] = Math.max(counts[day] || 0, 1);
      });
      Object.values(this.state.readingActivity?.[userId] || {}).forEach((entry) => {
        [entry.startedAt, entry.lastReadAt, entry.completedAt].forEach((value) => {
          const day = dayKey(value);
          if (day) counts[day] = (counts[day] || 0) + 1;
        });
      });
      return counts;
    }

    badges(userId = this.currentUser?.id) {
      return (this.state.badges || [])
        .filter((badge) => badge.userId === userId)
        .sort((a, b) => Number(a.days) - Number(b.days));
    }

    awardStreakBadges(state, userId, now = new Date().toISOString()) {
      const stats = this.computeStreak(state.readingDays?.[userId] || []);
      const unlocked = [];
      this.config.STREAK_MILESTONES.forEach((days) => {
        const exists = (state.badges || []).some((badge) => badge.userId === userId && Number(badge.days) === days);
        if (!exists && stats.current >= days) {
          state.badges.push({
            id: createId("badge"),
            userId,
            type: "streak",
            days,
            title: streakTitle(days),
            unlockedAt: now
          });
          unlocked.push(state.badges[state.badges.length - 1]);
        }
      });
      return unlocked;
    }

    syncBadges(userId = this.currentUser?.id) {
      if (!userId || this.isOwnerId(userId)) return [];
      let unlocked = [];
      this.commit((state) => {
        unlocked = this.awardStreakBadges(state, userId);
      });
      return unlocked;
    }

    markComplete(book) {
      const userId = this.currentUser.id;
      if (this.isOwnerId(userId)) return { isNewAchievement: false, certificate: null, newBadges: [] };
      const now = new Date().toISOString();
      let isNewAchievement = false;
      let certificate = null;
      let newBadges = [];
      this.commit((state) => {
        if (book.source === "gutendex") state.catalogRecords[book.key] = clone(book);
        state.readingActivity[userId] ||= {};
        const activity = state.readingActivity[userId][book.key] || {
          source: book.source,
          sourceId: book.id,
          startedAt: now
        };
        activity.lastReadAt = now;
        activity.completedAt ||= now;
        activity.progress = 100;
        activity.book = this.snapshot(book);
        state.readingActivity[userId][book.key] = activity;
        this.markReadingDay(state, userId, now);
        newBadges = this.awardStreakBadges(state, userId, now);

        const existing = state.achievements.find((item) => item.userId === userId && item.type === "avid-reader");
        const cutoff = Date.now() - (this.config.AVID_READER_WINDOW_DAYS * this.config.DAY_IN_MS);
        const qualifying = Object.entries(state.readingActivity[userId]).filter(([, entry]) => {
          const completedAt = dateValue(entry.completedAt);
          return completedAt !== null && completedAt >= cutoff;
        });
        if (!existing && qualifying.length >= this.config.AVID_READER_TARGET) {
          const certificateId = createId("certificate");
          const evidenceBookKeys = qualifying.map(([key]) => key);
          const percents = this.config.VOUCHER_PERCENTS;
          const discountPercent = percents[Math.floor(Math.random() * percents.length)];
          const record = {
            id: certificateId,
            certificateId,
            userId,
            type: "avid-reader",
            unlockedAt: now,
            evidenceBookKeys,
            rewardCode: rewardCodeFor(certificateId),
            rewardExpiresAt: new Date(Date.now() + (this.config.VOUCHER_VALID_DAYS * this.config.DAY_IN_MS)).toISOString(),
            discountPercent,
            bookSnapshots: evidenceBookKeys
              .map((key) => this.getBookFromState(state, key) || state.readingActivity[userId][key]?.book)
              .filter(Boolean)
              .map((item) => ({ key: item.key, title: item.title }))
          };
          state.achievements.push(record);
          certificate = record;
          isNewAchievement = true;
        }
      });
      return { isNewAchievement, certificate, newBadges };
    }

    challenge(userId = this.currentUser?.id) {
      const cutoff = Date.now() - (this.config.AVID_READER_WINDOW_DAYS * this.config.DAY_IN_MS);
      const activities = this.state.readingActivity[userId] || {};
      const completed = Object.entries(activities)
        .filter(([, entry]) => {
          const timestamp = dateValue(entry.completedAt);
          return timestamp !== null && timestamp >= cutoff;
        });
      const stored = this.state.achievements.find((item) => item.userId === userId && item.type === "avid-reader") || null;
      const achievement = stored
        ? {
          ...stored,
          certificateId: stored.certificateId || stored.id,
          rewardCode: stored.rewardCode || rewardCodeFor(stored.id),
          rewardExpiresAt: stored.rewardExpiresAt || new Date((dateValue(stored.unlockedAt) || Date.now()) + (this.config.VOUCHER_VALID_DAYS * this.config.DAY_IN_MS)).toISOString(),
          discountPercent: stored.discountPercent || this.discountForCertificate(stored.certificateId || stored.id),
          bookSnapshots: stored.bookSnapshots || (stored.evidenceBookKeys || [])
            .map((key) => this.getBook(key))
            .filter(Boolean)
            .map((item) => ({ key: item.key, title: item.title }))
        }
        : null;
      return { count: completed.length, achievement };
    }

    premiumBook(bookKey) {
      return this.config.PREMIUM_BOOKS.find((book) => book.key === bookKey) || null;
    }

    premiumAccessFor(userId = this.currentUser?.id) {
      const stored = userId ? this.state.premiumAccess?.[userId] : null;
      return stored && typeof stored === "object"
        ? stored
        : { monthlyUntil: null, lifetimeAll: false, books: {} };
    }

    bookAccessActive(record, now = Date.now()) {
      if (!record || typeof record !== "object") return false;
      if (record.lifetime || !record.expiresAt) return true;
      const expires = dateValue(record.expiresAt);
      return expires !== null && expires > now;
    }

    activeBookKeys(access, now = Date.now()) {
      return Object.entries(access?.books || {})
        .filter(([, record]) => this.bookAccessActive(record, now))
        .map(([key]) => key);
    }

    premiumAccessStatus(userId = this.currentUser?.id) {
      if (this.isOwnerId(userId)) {
        return {
          active: true,
          ownerReview: true,
          lifetimeAll: false,
          monthlyActive: false,
          monthlyUntil: null,
          bookKeys: [],
          label: "Owner review access"
        };
      }
      const access = this.premiumAccessFor(userId);
      const now = Date.now();
      const monthlyUntilValue = dateValue(access.monthlyUntil);
      const monthlyActive = monthlyUntilValue !== null && monthlyUntilValue > now;
      const bookKeys = this.activeBookKeys(access, now);
      const activeBooks = bookKeys.map((key) => access.books[key]);
      const lifetimeBookCount = activeBooks.filter((record) => record.lifetime || !record.expiresAt).length;
      const active = Boolean(access.lifetimeAll) || monthlyActive || bookKeys.length > 0;
      let label = "No premium access yet";
      if (access.lifetimeAll) label = "Lifetime all-access";
      else if (monthlyActive) label = `Complete Premium · until ${formatDate(access.monthlyUntil)}`;
      else if (bookKeys.length) {
        if (lifetimeBookCount === bookKeys.length) {
          label = `${bookKeys.length} lifetime ${pluralize(bookKeys.length, "book")}`;
        } else {
          const latest = Math.max(...activeBooks.map((record) => dateValue(record.expiresAt) || 0));
          label = `${bookKeys.length} book ${pluralize(bookKeys.length, "pass", "passes")} · until ${formatDate(new Date(latest).toISOString())}`;
        }
      }
      return {
        active,
        lifetimeAll: Boolean(access.lifetimeAll),
        monthlyActive,
        monthlyUntil: monthlyActive ? access.monthlyUntil : null,
        bookKeys,
        label
      };
    }

    hasPremiumAccess(bookKey, userId = this.currentUser?.id) {
      if (!userId) return false;
      const book = this.premiumBook(bookKey) || this.getBook(bookKey);
      if (!book) return false;
      if (!book.premium || this.isOwnerId(userId)) return true;
      const access = this.premiumAccessFor(userId);
      if (access.lifetimeAll) return true;
      const monthlyUntilValue = dateValue(access.monthlyUntil);
      if (monthlyUntilValue !== null && monthlyUntilValue > Date.now()) return true;
      return this.bookAccessActive(access.books?.[bookKey]);
    }

    /* Compatibility aliases used by older UI code. */
    premiumUnlocked(userId, bookKey) {
      return this.hasPremiumAccess(bookKey, userId);
    }

    premiumUnlockCount(userId = this.currentUser?.id) {
      return this.activeBookKeys(this.premiumAccessFor(userId)).length;
    }

    planById(planId) {
      return this.config.PREMIUM_PLANS.find((plan) => plan.id === planId) || null;
    }

    /** Deterministic fallback so certificates created before discounts existed
        still receive one of the supported percentages. */
    discountForCertificate(certificateId) {
      const percents = this.config.VOUCHER_PERCENTS;
      let hash = 0;
      const source = String(certificateId || "");
      for (let index = 0; index < source.length; index += 1) {
        hash = ((hash << 5) - hash + source.charCodeAt(index)) | 0;
      }
      return percents[Math.abs(hash) % percents.length];
    }

    /** Keep legacy voucher rows on the current 5-30% card. */
    normalizeVoucherPercent(value, certificateId) {
      const percent = Number(value);
      return this.config.VOUCHER_PERCENTS.includes(percent)
        ? percent
        : this.discountForCertificate(certificateId);
    }

    singleVoucherCode(value) {
      if (value === null || value === undefined) return { ok: true, code: "" };
      if (Array.isArray(value) || typeof value === "object") {
        return {
          ok: false,
          code: "voucher_multiple",
          error: "Only one voucher can be applied per order."
        };
      }
      const raw = String(value).trim();
      if (!raw) return { ok: true, code: "" };
      const tokens = raw.split(/[\s,;]+/).filter(Boolean);
      if (tokens.length !== 1) {
        return {
          ok: false,
          code: "voucher_multiple",
          error: "Only one voucher can be applied per order."
        };
      }
      return { ok: true, code: tokens[0] };
    }

    singleVoucherFromPayload(payload) {
      if (!payload || typeof payload !== "object") return { ok: true, code: "" };
      const fields = [
        "voucherCode",
        "voucherCodes",
        "vouchers",
        "couponCode",
        "couponCodes",
        "discountCode",
        "discountCodes"
      ];
      let found = "";
      for (const field of fields) {
        if (!Object.prototype.hasOwnProperty.call(payload, field)) continue;
        const parsed = this.singleVoucherCode(payload[field]);
        if (!parsed.ok) return parsed;
        if (!parsed.code) continue;
        if (found) {
          return {
            ok: false,
            code: "voucher_multiple",
            error: "Only one voucher can be applied per order."
          };
        }
        found = parsed.code;
      }
      return { ok: true, code: found };
    }

    /**
     * Resolve the discount voucher attached to a certificate. The voucher is
     * bound to the recipient's account and registered email address.
     */
    voucherForCertificate(achievement) {
      if (!achievement) return null;
      const certificateId = achievement.certificateId || achievement.id;
      const claim = this.state.rewardClaims?.[certificateId] || null;
      const code = claim?.code || achievement.rewardCode || rewardCodeFor(certificateId);
      const expiresAt = achievement.rewardExpiresAt || claim?.rewardExpiresAt || null;
      const redeemedAt = claim?.redeemedAt || null;
      const owner = this.config.users.find((user) => user.id === achievement.userId) || null;
      const percent = this.normalizeVoucherPercent(
        achievement.discountPercent ?? claim?.discountPercent,
        certificateId
      );
      return {
        certificateId,
        code,
        expiresAt,
        redeemedAt,
        discountPercent: percent,
        email: owner?.email || "",
        planId: claim?.planId || null,
        bookKey: claim?.bookKey || null,
        expired: dateValue(expiresAt) !== null && dateValue(expiresAt) < Date.now(),
        redeemed: Boolean(redeemedAt)
      };
    }

    availableVouchers(userId = this.currentUser?.id) {
      if (!userId) return [];
      return (this.state.achievements || [])
        .filter((achievement) => achievement.userId === userId && achievement.type === "avid-reader")
        .map((achievement) => this.voucherForCertificate(achievement))
        .filter((voucher) => voucher && !voucher.redeemed && !voucher.expired);
    }

    findCertificateByVoucher(code, userId = this.currentUser?.id) {
      const normalized = String(code || "").trim().toUpperCase();
      if (!normalized || !userId) return null;
      const owned = (this.state.achievements || []).filter((achievement) => achievement.userId === userId);
      const direct = owned.find((achievement) => String(achievement.rewardCode || "").toUpperCase() === normalized);
      if (direct) return direct;
      const legacyClaim = Object.values(this.state.rewardClaims || {})
        .find((claim) => claim?.userId === userId && String(claim.code || "").toUpperCase() === normalized);
      if (!legacyClaim) return null;
      return owned.find((achievement) => (achievement.certificateId || achievement.id) === legacyClaim.certificateId) || null;
    }

    /**
     * Validate a voucher for checkout. Vouchers are single-use, expire after
     * one week and only work for the account and email they were issued to.
     */
    validateVoucherForCheckout(code, userId = this.currentUser?.id) {
      if (!userId) return { ok: false, error: "Sign in to use a voucher." };
      const parsed = this.singleVoucherCode(code);
      if (!parsed.ok) return parsed;
      const normalized = parsed.code.toUpperCase();
      if (!normalized) return { ok: false, error: "Enter a voucher code first." };
      const user = this.currentUser;
      const achievement = this.findCertificateByVoucher(normalized, userId);
      if (!achievement) {
        return { ok: false, error: "That voucher code is not registered to this account." };
      }
      const voucher = this.voucherForCertificate(achievement);
      if (voucher.redeemed) return { ok: false, error: "This voucher has already been used." };
      if (voucher.expired) return { ok: false, error: `This voucher expired on ${formatDate(voucher.expiresAt)}.` };
      if (voucher.email && user && voucher.email.toLowerCase() !== user.email.toLowerCase()) {
        return { ok: false, error: "This voucher belongs to a different registered email address." };
      }
      return { ok: true, voucher, percent: voucher.discountPercent };
    }

    /** Build an order quote without mutating state. */
    quotePlan(planId, options = {}, userId = this.currentUser?.id) {
      if (!userId) return { ok: false, error: "Sign in to buy premium access." };
      if (this.isOwnerId(userId)) {
        return {
          ok: false,
          code: "owner_review_read_only",
          error: "Owner review access is free and does not create orders or vouchers."
        };
      }
      const plan = this.planById(planId);
      if (!plan) return { ok: false, error: "Choose a valid premium plan." };
      const now = Date.now();
      const access = this.premiumAccessFor(userId);
      if (access.lifetimeAll) {
        return { ok: false, code: "already_owned", error: "You already have lifetime all-access." };
      }
      let book = null;
      if (plan.scope === "book") {
        book = this.premiumBook(options.bookKey);
        if (!book || !book.reader) return { ok: false, error: "Choose a readable premium book first." };
        const existing = access.books?.[book.key];
        if (existing && (existing.lifetime || !existing.expiresAt)) {
          return { ok: false, code: "already_owned", error: "You already have lifetime access to this book." };
        }
      }
      const monthlyUntilValue = dateValue(access.monthlyUntil);
      if (monthlyUntilValue !== null && monthlyUntilValue > now) {
        const until = formatDate(access.monthlyUntil);
        return {
          ok: false,
          code: "access_active",
          error: `Complete Premium is active until ${until}. You already have access to every premium book; you can choose another plan or use a voucher after it expires.`
        };
      }
      if (plan.scope === "book") {
        const existing = access.books?.[book.key];
        if (existing) {
          const expires = dateValue(existing.expiresAt);
          if (expires === null || expires > now) {
            const until = expires !== null ? formatDate(existing.expiresAt) : "the end of the pass";
            return {
              ok: false,
              code: "book_pass_active",
              error: `Your 2-week pass for this book is active until ${until}. You can buy it again or use another voucher after it expires.`
            };
          }
        }
      }
      let percent = 0;
      let voucher = null;
      const voucherInput = this.singleVoucherFromPayload(options);
      if (!voucherInput.ok) return voucherInput;
      if (voucherInput.code) {
        const validation = this.validateVoucherForCheckout(voucherInput.code, userId);
        if (!validation.ok) return validation;
        percent = validation.percent;
        voucher = validation.voucher;
      }
      const listPrice = plan.price;
      const total = Math.max(0, Math.round(listPrice * (100 - percent) / 100));
      return { ok: true, plan, book, listPrice, percent, discount: listPrice - total, total, voucher };
    }

    purchasePlan(planId, options = {}, userId = this.currentUser?.id) {
      if (this.isOwnerId(userId)) {
        return {
          ok: false,
          code: "owner_review_read_only",
          error: "Owner review access is free and does not create orders or vouchers."
        };
      }
      const quote = this.quotePlan(planId, options, userId);
      if (!quote.ok) return quote;
      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      const orderId = createId("order");
      this.commit((state) => {
        state.premiumAccess[userId] ||= { monthlyUntil: null, lifetimeAll: false, books: {} };
        const access = state.premiumAccess[userId];
        access.books ||= {};
        if (quote.plan.scope === "all") {
          // No stacking: an active Complete Premium window was rejected by
          // quotePlan, so a fresh purchase always starts now.
          access.monthlyUntil = new Date(nowMs + quote.plan.durationDays * this.config.DAY_IN_MS).toISOString();
        } else if (quote.book) {
          // Same for a single-book pass: the previous active pass expired.
          access.books[quote.book.key] = {
            lifetime: false,
            expiresAt: new Date(nowMs + quote.plan.durationDays * this.config.DAY_IN_MS).toISOString(),
            plan: "single",
            purchasedAt: now,
            pricePaid: quote.total
          };
          if (quote.book.source === "gutendex") state.catalogRecords[quote.book.key] = clone(quote.book);
        }
        state.orders.unshift({
          id: orderId,
          userId,
          planId: quote.plan.id,
          bookKey: quote.book?.key || null,
          listPrice: quote.listPrice,
          discountPercent: quote.percent,
          amount: quote.total,
          voucherCode: quote.voucher?.code || null,
          status: "demo-paid",
          createdAt: now
        });
        if (quote.voucher) {
          const certificateId = quote.voucher.certificateId;
          const existing = state.rewardClaims[certificateId] || {};
          state.rewardClaims[certificateId] = {
            ...existing,
            certificateId,
            userId,
            code: quote.voucher.code,
            discountPercent: quote.voucher.discountPercent,
            claimedAt: existing.claimedAt || now,
            redeemedAt: now,
            planId: quote.plan.id,
            bookKey: quote.book?.key || null,
            orderId
          };
        }
      });
      return { ok: true, ...quote, orderId };
    }

    /* ---- Local device sessions (two-device limit) ---------------------- */

    deviceId() {
      if (this.localDeviceId) return this.localDeviceId;
      try {
        let id = window.localStorage.getItem("scholarscroll-device-id");
        if (!id) {
          id = createId("device-client");
          window.localStorage.setItem("scholarscroll-device-id", id);
        }
        this.localDeviceId = id;
      } catch {
        this.localDeviceId = this.localDeviceId || createId("device-client");
      }
      return this.localDeviceId;
    }

    deviceLabel() {
      const ua = navigator.userAgent || "";
      const browser = /Edg\//.test(ua) ? "Edge"
        : /OPR\//.test(ua) ? "Opera"
          : /Firefox\//.test(ua) ? "Firefox"
            : /Chrome\//.test(ua) ? "Chrome"
              : /Safari\//.test(ua) ? "Safari"
                : "Browser";
      const platform = /Android/.test(ua) ? "Android"
        : /iPhone|iPad|iPod/.test(ua) ? "iOS"
          : /Windows/.test(ua) ? "Windows"
            : /Mac OS X/.test(ua) ? "macOS"
              : /Linux/.test(ua) ? "Linux"
                : "device";
      return `${browser} on ${platform}`;
    }

    /**
     * Register this browser as a session for the account. The third active
     * device evicts the least recently used one.
     */
    registerDeviceSession(userId = this.currentUser?.id) {
      if (!userId) return { deviceId: null, revoked: [] };
      const deviceId = this.deviceId();
      const label = this.deviceLabel();
      const now = new Date().toISOString();
      const revoked = [];
      this.commit((state) => {
        const list = state.deviceSessions[userId] ||= [];
        let current = list.find((session) => session.deviceId === deviceId);
        if (!current) {
          current = { id: createId("device"), deviceId, label, createdAt: now };
          list.unshift(current);
        }
        current.label = label;
        current.lastSeenAt = now;
        current.active = true;
        current.revokedAt = null;
        const others = list
          .filter((session) => session !== current)
          .sort((first, second) => dateValue(second.lastSeenAt) - dateValue(first.lastSeenAt));
        const ordered = [current, ...others];
        while (ordered.length > this.config.MAX_DEVICES) {
          const removed = ordered.pop();
          removed.active = false;
          removed.revokedAt = now;
          revoked.push({ ...removed });
        }
        state.deviceSessions[userId] = ordered;
      });
      return { deviceId, revoked };
    }

    activeDeviceSessions(userId = this.currentUser?.id) {
      return (this.state.deviceSessions?.[userId] || []).filter((session) => session.active);
    }

    currentDeviceSession(userId = this.currentUser?.id) {
      if (!userId) return null;
      return (this.state.deviceSessions?.[userId] || [])
        .find((session) => session.deviceId === this.deviceId()) || null;
    }

    deviceSessionIsActive(userId = this.currentUser?.id) {
      const session = this.currentDeviceSession(userId);
      return Boolean(session && session.active);
    }

    revokeDeviceSession(sessionId, userId = this.currentUser?.id) {
      const current = this.currentDeviceSession(userId);
      if (!userId || current?.id === sessionId) {
        return { ok: false, error: "You cannot disconnect the device you are using." };
      }
      let revoked = false;
      this.commit((state) => {
        const session = (state.deviceSessions[userId] || []).find((item) => item.id === sessionId);
        if (session && session.active) {
          session.active = false;
          session.revokedAt = new Date().toISOString();
          revoked = true;
        }
      });
      return revoked ? { ok: true } : { ok: false, error: "That device session was already inactive." };
    }

    deactivateCurrentDevice(userId = this.currentUser?.id) {
      if (!userId) return;
      const deviceId = this.deviceId();
      this.commit((state) => {
        const session = (state.deviceSessions[userId] || []).find((item) => item.deviceId === deviceId);
        if (session) {
          session.active = false;
          session.revokedAt = new Date().toISOString();
        }
      });
    }
  }

  const AUTH_LOCK_MESSAGE = "Error! So many invalid attempts to login to your account. The user have to wait for a day to retry logging in or can directly ask for the librarian (if is connected to any library) to share them the password.";
  const AUTH_LOCK_MS = 24 * 60 * 60 * 1000;
  const AUTH_MAX_FAILURES = 5;
  const AUTH_QUESTIONS = [
    "What is your favourite colour?",
    "What is your favourite book?",
    "What is your favourite city?",
    "What is your favourite food?",
    "What was the name of your first pet?",
    "What is your favourite teacher's name?"
  ];

  const normalizeSecurityAnswer = (value) => String(value || "").trim().toLowerCase().replace(/\s+/g, " ");

  /** Demo-only client authentication boundary. */
  class AuthenticationService {
    constructor(store) {
      this.store = store;
    }

    async hash(value) {
      if (!window.crypto?.subtle) throw new Error("Secure browser hashing is unavailable.");
      const bytes = new TextEncoder().encode(String(value));
      const digest = await window.crypto.subtle.digest("SHA-256", bytes);
      return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    }

    async hashAnswer(value) {
      return this.hash(normalizeSecurityAnswer(value));
    }

    findAccount(email) {
      const key = String(email || "").trim().toLowerCase();
      if (!key) return null;
      return Config.users.find((candidate) => String(candidate.email || "").toLowerCase() === key) || null;
    }

    accountLocked(email) {
      return this.store.accountLockedUntil(email) > 0;
    }

    async registerLocal({ name, email, password, role = "student", securityQuestion, securityAnswer, libraryType, libraryName, libraryCode, libraryContact, libraryLocation }) {
      const cleanName = String(name || "").trim();
      const cleanEmail = String(email || "").trim().toLowerCase();
      if (cleanName.length < 2) throw new Error("Enter your name.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) throw new Error("Enter a valid email address.");
      if (String(password || "").length < 8) throw new Error("Use a password of at least 8 characters.");
      if (!securityQuestion || !normalizeSecurityAnswer(securityAnswer)) {
        throw new Error("Choose a security question and save your answer.");
      }
      if (this.findAccount(cleanEmail)) throw new Error("An account already exists for this email.");
      const accountRole = role === "admin" ? "admin" : "student";
      let library = normalizeUserLibraryFields({});
      if (accountRole === "admin") {
        const checked = validateUserLibraryFields({ libraryType, libraryName, libraryCode, libraryContact, libraryLocation });
        if (!checked.ok) throw new Error(checked.error);
        library = checked.values;
      }
      const initials = cleanName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "SS";
      const account = {
        id: `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: cleanName,
        email: cleanEmail,
        role: accountRole,
        initials,
        passwordHash: await this.hash(password),
        securityQuestion: String(securityQuestion),
        securityAnswerHash: await this.hashAnswer(securityAnswer),
        recoveryPassword: String(password),
        ...library,
        createdAt: new Date().toISOString(),
        local: true
      };
      Config.users.push({ ...account });
      this.store.ensureUser(account);
      this.store.addLocalAccount(account);
      return Config.users.find((user) => user.id === account.id) || account;
    }

    async verifySecurityAnswer(user, answer) {
      if (!user?.securityAnswerHash) return false;
      return (await this.hashAnswer(answer)) === user.securityAnswerHash;
    }

    async signIn(email, password) {
      const key = String(email || "").trim().toLowerCase();
      if (this.accountLocked(key)) throw new Error(AUTH_LOCK_MESSAGE);
      const user = this.findAccount(key);
      const passwordHash = await this.hash(password);
      if (!user || passwordHash !== user.passwordHash) {
        const attempts = Number(this.store.authRecoveryFor(key).failedAttempts) || 0;
        this.store.updateAuthRecovery(key, (record) => {
          record.failedAttempts = attempts + 1;
          if (record.failedAttempts >= AUTH_MAX_FAILURES) record.lockedUntil = Date.now() + AUTH_LOCK_MS;
        });
        if (attempts + 1 >= AUTH_MAX_FAILURES) throw new Error(AUTH_LOCK_MESSAGE);
        throw new Error("The email or password is incorrect.");
      }
      this.store.clearAuthRecovery(key);
      this.store.setSession(user.id);
      return user;
    }

    signOut() {
      this.store.setSession(null);
    }
  }

  class HashRouter {
    constructor(onRoute) {
      this.onRoute = onRoute;
      this.resolve = this.resolve.bind(this);
    }

    start(defaultRoute) {
      window.addEventListener("hashchange", this.resolve);
      if (!window.location.hash) this.navigate(defaultRoute, true);
      else this.resolve();
    }

    current() {
      return this.parse().path;
    }

    query() {
      return this.parse().params;
    }

    parse() {
      const raw = window.location.hash.replace(/^#\/?/, "").trim();
      const [path, queryString] = raw.split("?");
      return { path: path || "store", params: new URLSearchParams(queryString || "") };
    }

    navigate(route, replace = false, params = null) {
      const query = params && [...params.keys()].length ? `?${params.toString()}` : "";
      const hash = `#${route}${query}`;
      if (window.location.hash === hash) this.resolve();
      else if (replace && window.history?.replaceState) {
        window.history.replaceState(null, "", hash);
        this.resolve();
      } else window.location.hash = hash;
    }

    resolve() {
      this.onRoute(this.current());
    }
  }

  class ModalController {
    constructor(dialog, content) {
      this.dialog = dialog;
      this.content = content;
      this.lastFocus = null;
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) this.close();
      });
      dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        this.close();
      });
    }

    open(markup, focusSelector = null) {
      this.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.content.innerHTML = markup;
      if (typeof this.dialog.showModal === "function") {
        if (!this.dialog.open) this.dialog.showModal();
      } else this.dialog.setAttribute("open", "");
      window.requestAnimationFrame(() => (focusSelector ? this.dialog.querySelector(focusSelector) : this.dialog.querySelector("button, input"))?.focus());
    }

    close(force = false) {
      if (!force && Date.now() < (this.closeGuardUntil || 0)) return;
      this.closeGuardUntil = 0;
      if (typeof this.dialog.close === "function" && this.dialog.open) this.dialog.close();
      else this.dialog.removeAttribute("open");
      this.content.innerHTML = "";
      if (typeof this.onClose === "function") this.onClose();
      if (this.lastFocus?.isConnected) {
        this.lastFocus.focus({ preventScroll: true });
        this.lastFocus = null;
      }
    }
  }

  class ToastController {
    constructor(region) { this.region = region; }

    show(message, type = "info", duration = 3000) {
      const text = String(message || "").trim();
      if (!this.region || !text) return;
      // Routine reader actions used to stack several notices at once. Keep one
      // calm notice, never repeat the same sentence, and let the newest message
      // replace older ones instead of building a wall of pop-ups.
      const existing = [...this.region.querySelectorAll(".toast")];
      if (existing.some((toast) => toast.querySelector(".toast-message")?.textContent === text)) return;
      // One notice at a time: a new message replaces the old one instead of
      // stacking, so routine actions never build a wall of pop-ups.
      existing.forEach((toast) => toast.remove());
      const toast = document.createElement("div");
      const icons = { success: "✓", error: "!", warning: "!", info: "i" };
      toast.className = `toast toast-${type}`;
      toast.setAttribute("role", type === "error" ? "alert" : "status");
      toast.innerHTML = `<span class="toast-icon">${icons[type] || "i"}</span><span class="toast-message"></span><button class="toast-dismiss" type="button" aria-label="Dismiss">×</button>`;
      toast.querySelector(".toast-message").textContent = text;
      const remove = () => {
        if (!toast.isConnected) return;
        toast.classList.add("is-leaving");
        window.setTimeout(() => toast.remove(), 160);
      };
      toast.querySelector("button").addEventListener("click", remove);
      this.region.append(toast);
      window.setTimeout(remove, Math.min(Math.max(Number(duration) || 3000, 1400), 6000));
    }
  }

  class ScholarScrollApp {
    constructor() {
      this.store = new LibraryStateStore(Config);
      this.auth = new AuthenticationService(this.store);
      this.api = new ApiModule.GutendexClient();
      this.backend = BackendModule ? new BackendModule.BackendClient() : null;
      this.backendSyncAt = 0;
      this.backendSyncTimer = null;
      this.readerDataSyncAt = 0;
      this.readerDataSyncTimer = null;
      this.lastReaderDataJson = "";
      this.owner = {
        loading: false,
        error: null,
        overview: null,
        users: [],
        query: "",
        recordLoadingFor: null,
        record: null
      };
      this.hindiCategory = "all";
      // null = not checked yet; true = bundled PDFs are deployed on this
      // origin; false = they were excluded (Vercel) and need the backend.
      this.premiumAssetsReady = null;
      this.premiumAssetCheck = null;
      this.cache = new ReaderModule.DocumentCacheService();
      this.router = new HashRouter((route) => this.renderRoute(route));
      this.modal = new ModalController(document.querySelector("#app-dialog"), document.querySelector("#dialog-content"));
      this.modal.onClose = () => this.stopAuthTimers();
      this.toast = new ToastController(document.querySelector("#toast-region"));
      this.recoveryEmail = "";
      this.recoveryMode = "local";
      this.recoveryServerOtp = null;
      this.recoveryTimer = null;
      this.passwordRevealTimer = null;
      this.revealedPassword = "";
      this.reader = null;
      // Password visibility is a deliberate reader choice: once shown it
      // stays shown across both auth forms and reloads until it is hidden
      // again with the eye button.
      this.passwordVisible = (() => {
        try { return sessionStorage.getItem("scholarscroll-password-visible") === "1"; } catch { return false; }
      })();
      this.readerReturnRoute = "catalog";
      this.pendingReadKey = null;
      this.pendingCheckout = null;
      this.searchController = null;
      this.browseController = null;
      this.debouncedApiSearch = debounce((query) => this.runSearch(query), 300);
      this.autocompleteItems = [];
      this.autocompleteIndex = -1;
      this.searchHasFocus = false;
      this.bookIndex = new Map();
      this.adminStatus = "";
      this.catalogCacheKey = "scholarscroll-catalog-cache-v1";
      this.catalogRetryTimer = null;
      this.catalogRetryCount = 0;
      this.catalogFallbackNotified = false;
      this.pendingTrackScroll = false;
      this.savedFilter = "all";
      this.bundledEditionKeys = new Set();
      this.installPrompt = null;
      this.swRegistration = null;
      this.catalog = {
        popular: [],
        newest: [],
        searchResults: [],
        totalCount: 0,
        searchCount: 0,
        searchPage: 1,
        searchHasMore: false,
        searchLanguage: "",
        searchSort: "relevance",
        availability: "",
        readingTrack: "",
        lastQuery: "",
        browseResults: [],
        browseCount: 0,
        browsePage: 1,
        browseHasMore: false,
        browseLoading: false,
        browseLoadingMore: false,
        browseError: null,
        browseNotice: "",
        browseLanguage: "",
        loadingPopular: true,
        loadingNewest: true,
        loadingSearch: false,
        loadingMore: false,
        popularError: null,
        newestError: null,
        searchError: null,
        loadingShelves: false,
        offlineNotice: "",
        cachedAt: null
      };
      this.academic = {
        query: "",
        subject: "all",
        availableOnly: false,
        publishedStatus: "",
        server: null
      };
      this.academicData = window.LibraryAcademic || null;

      this.elements = {
        routeView: document.querySelector("#route-view"),
        main: document.querySelector("#main-content"),
        routeAnnouncer: document.querySelector("#route-announcer"),
        search: document.querySelector("#global-search"),
        authControl: document.querySelector("#auth-control"),
        storageDot: document.querySelector("#storage-dot"),
        apiStatusDot: document.querySelector("#api-status-dot"),
        backendStatusDot: document.querySelector("#backend-status-dot"),
        networkBanner: document.querySelector("#network-banner"),
        footerYear: document.querySelector("#footer-year")
      };

      this.routes = {
        store: { title: "ScholarScroll · Live Public Library", description: "Search Project Gutenberg classics, read securely in the browser, and keep notes and progress.", public: true, sidebar: null, header: "store", render: () => this.renderStorefront() },
        catalog: { title: "Live Catalog · ScholarScroll", description: "Browse and search the live Project Gutenberg catalog through Gutendex.", public: true, sidebar: "catalog", header: "catalog", render: () => this.renderCatalog() },
        academic: { title: "Academic Library · ScholarScroll", description: "Course textbooks for CSE, cyber security, data science, AI, ML, IoT, mathematics and physics with real shelf availability, issue periods and a librarian-managed circulation desk.", public: true, sidebar: "academic", header: "academic", render: () => this.renderAcademic() },
        "academic-desk": { title: "Librarian Desk · ScholarScroll", description: "Publish academic books, approve issue requests, record returns and manage overdue fines.", auth: true, role: "admin", sidebar: "academic", header: "academic", render: () => this.renderAcademicDesk() },
        premium: { title: "Premium Books · ScholarScroll", description: "A curated members' shelf of public-domain classics and supplied reader editions with a 2-week single-book pass, 1-month Complete Premium or 1-year Complete Premium.", public: true, sidebar: "premium", header: "premium", render: () => this.renderPremium() },
        hindi: { title: "हिंदी पुस्तकालय · ScholarScroll", description: "हिंदी साहित्य, भगवद्गीता, रामायण, महाभारत, पुराण, नीति, भक्ति, आयुर्वेद, योग, इतिहास, विज्ञान और नाटक का मुफ़्त संग्रह।", public: true, sidebar: "hindi", header: "hindi", render: () => this.renderHindi() },
        dashboard: { title: "My Library · ScholarScroll", description: "Your reading history, streak badges, certificates and recommendations.", auth: true, role: "student", sidebar: "dashboard", header: "dashboard", render: () => this.renderDashboard() },
        bookmarks: { title: "Saved Books · ScholarScroll", description: "Your personal saved-book collection.", auth: true, sidebar: "bookmarks", header: null, render: () => this.renderBookmarks() },
        settings: { title: "Settings · ScholarScroll", description: "Profile, reader preferences and local data controls.", auth: true, sidebar: "settings", header: null, render: () => this.renderSettings() },
        admin: { title: "Library Administration · ScholarScroll", description: "Upload browser-stored PDF documents. The owner account also sees every reader's central vault.", auth: true, role: "admin", sidebar: "dashboard", header: "dashboard", render: () => this.renderAdmin() },
        about: { title: "About · ScholarScroll", description: "How ScholarScroll works, where the books come from, and what the demo does.", public: true, sidebar: null, header: null, render: () => this.renderAbout() },
        sources: { title: "Sources & Licensing · ScholarScroll", description: "Project Gutenberg, Gutendex and public-domain attribution.", public: true, sidebar: null, header: null, render: () => this.renderSources() },
        privacy: { title: "Privacy · ScholarScroll", description: "What ScholarScroll stores locally and what leaves your browser.", public: true, sidebar: null, header: null, render: () => this.renderPrivacy() },
        accessibility: { title: "Accessibility · ScholarScroll", description: "Accessibility commitments and known limitations.", public: true, sidebar: null, header: null, render: () => this.renderAccessibility() }
      };
    }

    init() {
      this.applyUiTheme();
      this.setupAutocomplete();
      const freeEditions = Config.CATALOG_EXTRA_BOOKS || [];
      const academicBooks = this.academicData?.books || [];
      const bundledCatalog = [
        ...freeEditions,
        ...academicBooks,
        ...(this.store.state.academicBooks || []),
        ...Config.PREMIUM_BOOKS,
        ...(Config.HINDI_BOOKS || []),
        ...Object.values(Config.LANGUAGE_SHELVES || {}).flatMap((shelf) => shelf.books || [])
      ];
      this.indexBooks(bundledCatalog);
      this.bundledEditionKeys = new Set([
        ...bundledCatalog.map((book) => book.key),
        ...(this.store.state.customBooks || []).map((book) => book.key)
      ]);
      this.store.rememberBooks([
        ...freeEditions,
        ...academicBooks,
        ...(this.store.state.academicBooks || []),
        ...Config.PREMIUM_BOOKS,
        ...(Config.HINDI_BOOKS || [])
      ]);
      this.store.refreshBookSnapshots(bundledCatalog);
      this.elements.search.value = this.store.state.preferences.searchQuery;
      if (this.elements.footerYear) this.elements.footerYear.textContent = String(new Date().getFullYear());
      document.addEventListener("click", (event) => this.handleClick(event));
      document.addEventListener("submit", (event) => this.handleSubmit(event));
      document.addEventListener("input", (event) => this.handleSearchInput(event));
      document.addEventListener("change", (event) => this.handleChange(event));
      document.addEventListener("keydown", (event) => this.handleKeyboard(event));
      document.addEventListener("error", (event) => this.handleImageError(event), true);
      document.addEventListener("load", (event) => this.handleImageLoad(event), true);
      // Warm the text cache as soon as a reader link is hovered or pressed, so
      // the click opens the first page instead of waiting on the network.
      document.addEventListener("pointerover", (event) => this.prefetchReadable(event), { passive: true });
      document.addEventListener("pointerdown", (event) => this.prefetchReadable(event), { passive: true });
      document.addEventListener("focusin", (event) => this.prefetchReadable(event));
      // Physical-feeling jacket tilt on hover-capable pointers.
      document.addEventListener("pointermove", (event) => this.tiltBookCover(event), { passive: true });
      document.addEventListener("pointerout", (event) => this.resetBookCover(event), { passive: true });
      window.addEventListener("storage", (event) => this.handleStorageChange(event));
      window.addEventListener("online", () => {
        this.updateNetworkState(true);
        this.retryCatalogIfNeeded();
        this.checkBackend(true);
      });
      window.addEventListener("scholarscroll:backend", (event) => {
        this.updateBackendState(Boolean(event.detail?.available));
      });
      // Reading progress, notes and saved books are mirrored to the server for
      // server-backed accounts, so an owner can audit the central vault.
      window.addEventListener("scholarscroll:state-commit", () => this.scheduleReaderDataSync());
      window.addEventListener("offline", () => this.updateNetworkState(false));
      window.addEventListener("pagehide", () => {
        this.store.flush();
        this.syncReaderData(true);
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          this.store.flush();
          this.syncReaderData(true);
          return;
        }
        this.ensureDeviceSession();
        this.retryCatalogIfNeeded();
      });
      window.addEventListener("focus", () => {
        this.ensureDeviceSession();
      });
      this.initDockAutoHide();
      window.addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        this.installPrompt = event;
        this.updateInstallButton();
      });
      window.addEventListener("appinstalled", () => {
        this.installPrompt = null;
        this.updateInstallButton();
      });
      this.updateInstallButton();
      window.addEventListener("unhandledrejection", (event) => {
        console.error("Unhandled ScholarScroll promise rejection.", event.reason);
      });

      this.renderChrome();
      this.updateNetworkState(navigator.onLine);
      this.initContentProtection();
      // Paint books immediately: saved results when available, otherwise the
      // bundled starter shelf. Live results replace them as soon as they land.
      if (!this.loadCatalogCache()) this.applyStarterShelf();
      const user = this.store.currentUser;
      this.router.start(window.location.hash ? this.router.current() : user ? this.homeRouteFor(user) : "store");
      if (user) {
        this.ensureDeviceSession();
        const badges = this.store.syncBadges();
        if (badges.length) this.announceBadges(badges);
        this.hydrateUserRecords();
      }
      this.loadLiveShelves();
      this.initBackend();
      this.detectPremiumAssets();
      this.registerServiceWorker();
    }

    /* ---- Optional Python/SQLite backend ------------------------------ */

    async initBackend() {
      if (!this.backend) {
        this.updateBackendState(false);
        return;
      }
      const health = await this.backend.probe();
      this.updateBackendState(Boolean(health));
      if (!health) return;
      if (!this.backend.hasToken()) {
        this.syncAcademicState();
        return;
      }
      try {
        const payload = await this.backend.me();
        const serverUser = payload?.user;
        if (!serverUser) return;
        if (this.store.currentUser && this.store.currentUser.id !== serverUser.id) {
          // A token from a different account must not silently replace a
          // deliberate local session.
          this.backend.setToken("");
          return;
        }
        if (!this.store.currentUser) {
          this.store.ensureUser(serverUser);
          this.store.setSession(serverUser.id);
        }
        this.applyServerSnapshot(payload);
        this.renderChrome();
        this.refreshView();
        this.scheduleBackendSync(true);
        this.syncCertificates();
        this.syncAcademicState();
        this.hydrateReaderDataFromServer();
      } catch (error) {
        if (error?.status === 401) this.backend.setToken("");
        console.warn("ScholarScroll backend session could not be restored.", error);
      }
    }

    async syncAcademicState() {
      if (!this.backend?.available) return null;
      try {
        const payload = await this.backend.academicState();
        if (!payload) return null;
        const signedIn = payload.role && payload.role !== "guest";
        this.store.commit((state) => {
          state.libraryProfile = this.store.normalizeLibraryProfile(payload.profile, state.libraryProfile);
          if (Array.isArray(payload.books)) {
            state.academicBooks = payload.books.filter((book) => book && book.key && book.title).map((book) => ({ ...book }));
          }
          if (Array.isArray(payload.loans)) {
            const serverIds = new Set(payload.loans.map((loan) => loan.id));
            const offline = (state.academicLoans || []).filter((loan) => loan.source === "local" && !serverIds.has(loan.id));
            state.academicLoans = [...payload.loans, ...offline];
          }
          if (payload.counts && typeof payload.counts === "object") {
            state.academicCounts = Object.fromEntries(
              Object.entries(payload.counts).map(([key, value]) => [key, Math.max(0, Number(value) || 0)])
            );
          }
          if (!signedIn) return;
          if (["admin", "owner"].includes(payload.role) && Array.isArray(payload.members)) {
            state.academicMembers = payload.members
              .filter((member) => member && member.userId && member.libraryCode)
              .map((member) => ({ ...member, verified: Boolean(member.verified) }));
          } else if (payload.member && payload.member.userId) {
            const member = { ...payload.member, verified: Boolean(payload.member.verified) };
            state.academicMembers = [member, ...(state.academicMembers || []).filter((item) => item.userId !== member.userId)];
          } else if ("member" in payload) {
            // The server is authoritative: a signed-in reader without a member
            // record is not connected, even if an older local copy exists.
            const currentId = this.store.currentUser?.id;
            state.academicMembers = (state.academicMembers || []).filter((item) => item.userId !== currentId);
          }
          if (Array.isArray(payload.resources)) {
            state.academicResources = payload.resources
              .filter((resource) => resource && resource.id && resource.title && resource.url)
              .map((resource) => ({ ...resource }));
          }
          if (Array.isArray(payload.reminders)) {
            const serverIds = new Set(payload.reminders.map((reminder) => reminder.id));
            const localOnly = (state.academicReminders || []).filter(
              (reminder) => String(reminder.id).startsWith("academic-reminder") && !serverIds.has(reminder.id)
            );
            state.academicReminders = [...payload.reminders, ...localOnly]
              .sort((left, right) => String(right.sentAt || "").localeCompare(String(left.sentAt || "")))
              .slice(0, 400);
          }
        });
        if (Array.isArray(payload.books) && payload.books.length) this.indexBooks(payload.books);
        if (["academic", "academic-desk", "settings"].includes(this.router.current())) this.refreshView();
        return payload;
      } catch (error) {
        if (error?.status === 401) this.backend.setToken("");
        console.warn("Academic records could not be refreshed from the library server.", error);
        return null;
      }
    }

    async checkBackend(force = false) {
      if (!this.backend) return null;
      const health = await this.backend.probe(force);
      this.updateBackendState(Boolean(health));
      if (force && this.router.current() === "settings") this.refreshView();
      if (health && this.store.currentUser?.server) this.hydrateReaderDataFromServer();
      if (health && this.router.current() === "admin" && this.isOwnerUser()) this.loadOwnerConsole();
      return health;
    }

    openPremiumBackendHelp() {
      this.toast.show(
        "PDF reader editions are served by the Python backend. Open Settings → Backend and connect a server, then reopen the premium shelf.",
        "warning",
        7500
      );
      if (this.store.currentUser) this.router.navigate("settings");
      else this.openLogin();
    }

    updateBackendState(available) {
      const active = Boolean(available && this.backend?.available);
      this.hindiSource = active ? "server" : "direct";
      if (this.elements.backendStatusDot) {
        this.elements.backendStatusDot.classList.toggle("is-online", active);
        this.elements.backendStatusDot.classList.toggle("is-offline", !active);
        this.elements.backendStatusDot.dataset.tooltip = active ? "Library server connected" : "Local demo mode";
        this.elements.backendStatusDot.setAttribute("aria-label", active ? "Library server connected" : "Local demo mode");
      }
      document.body.classList.toggle("backend-online", active);
      // Premium PDF availability depends on whether a backend is connected.
      if (this.router.current() === "premium") this.refreshView();
      // The owner vault re-renders once the server probe finishes.
      if (active && this.router.current() === "admin" && this.isOwnerUser()) {
        this.loadOwnerConsole();
      }
    }

    backendLabel() {
      return this.backend?.available ? "Library server" : "Local demo mode";
    }

    /**
     * Premium reader PDFs live in assets/premium/. They are intentionally not
     * part of the static Vercel deployment, so the front end checks for a small
     * manifest on its own origin. When the manifest is missing the cards point
     * readers at the backend instead of opening a guaranteed 404.
     */
    async detectPremiumAssets() {
      if (this.premiumAssetCheck) return this.premiumAssetCheck;
      this.premiumAssetCheck = (async () => {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 3000);
        try {
          const response = await fetch("assets/premium/manifest.json", {
            cache: "no-store",
            signal: controller.signal
          });
          // The static Vercel deployment rewrites this path to a small
          // {"available": false} file because the PDF folder is excluded.
          const manifest = await response.json().catch(() => ({}));
          this.premiumAssetsReady = Boolean(
            response.ok && manifest.available !== false && (!Array.isArray(manifest.files) || manifest.files.length > 0)
          );
        } catch {
          this.premiumAssetsReady = false;
        } finally {
          window.clearTimeout(timer);
        }
        if (this.router.current() === "premium") this.refreshView();
        return this.premiumAssetsReady;
      })();
      return this.premiumAssetCheck;
    }

    premiumEditionNeedsBackend(book) {
      if (!book?.premium || book.reader?.engine !== "pdf") return false;
      if (!/^assets\/premium\//.test(String(book.reader.sourceUrl || ""))) return false;
      if (this.backend?.available || this.premiumAssetsReady) return false;
      // While the manifest check is still running, keep the optimistic state
      // so local static users never see a false "backend required" flash.
      return this.premiumAssetsReady === false;
    }

    prepareReaderBook(book) {
      if (!book?.reader) return book;
      let prepared = book;
      if (book.hindi && this.backend?.available) {
        const textUrl = this.backend.hindiTextUrl(book.key);
        if (textUrl) prepared = { ...prepared, reader: { ...prepared.reader, sourceUrl: textUrl } };
      }
      // A separately hosted front end cannot resolve repository-relative PDFs;
      // route them through the backend origin when one is connected. Custom
      // uploads have no sourceUrl and read from IndexedDB, so leave them alone.
      const pdfSource = String(prepared.reader.sourceUrl || "");
      if (
        prepared.reader.engine === "pdf" &&
        pdfSource &&
        this.backend?.available &&
        !/^(https?:|blob:|data:)/i.test(pdfSource)
      ) {
        const asset = this.backend.assetUrl(pdfSource);
        if (asset) prepared = { ...prepared, reader: { ...prepared.reader, sourceUrl: asset } };
      }
      return prepared;
    }

    /* Thin app-level wrappers around the store's server-mirroring helpers. */
    ensureUser(user) {
      return this.store.ensureUser(user);
    }

    applyServerSnapshot(payload) {
      return this.store.applyServerSnapshot(payload);
    }

    async syncCertificates() {
      const user = this.store.currentUser;
      if (!user || this.isOwnerUser(user) || !this.backend?.available || !this.backend.hasToken()) return;
      const certificates = (this.store.state.achievements || [])
        .filter((item) => item.userId === user.id && item.type === "avid-reader")
        .map((item) => item.certificateId || item.id)
        .filter(Boolean);
      for (const certificateId of certificates) {
        try {
          const result = await this.backend.issueVoucher(certificateId);
          if (result?.vouchers) this.applyServerSnapshot({ user, vouchers: result.vouchers });
        } catch (error) {
          if (error?.status === 401) return;
          console.warn("Certificate voucher could not be synced.", error);
        }
      }
    }

    async syncCertificate(certificate) {
      if (!certificate || this.isOwnerUser(this.store.currentUser) || !this.backend?.available || !this.backend.hasToken()) return;
      const certificateId = certificate.certificateId || certificate.id;
      if (!certificateId) return;
      try {
        const result = await this.backend.issueVoucher(certificateId);
        if (result?.vouchers) this.applyServerSnapshot({ user: this.store.currentUser, vouchers: result.vouchers });
        if (["settings", "premium", "dashboard"].includes(this.router.current())) this.refreshView();
      } catch (error) {
        if (error?.status !== 401) console.warn("Certificate voucher could not be issued.", error);
      }
    }

    /**
     * Server-backed accounts mirror their reading snapshot to SQLite. Typing in
     * search also commits state, so this is debounced and compared against the
     * last successful payload instead of writing on every keystroke.
     */
    scheduleReaderDataSync(force = false) {
      if (!this.backend?.available || !this.backend.hasToken()) return;
      const user = this.store.currentUser;
      if (!user?.server || this.isOwnerUser(user)) return;
      window.clearTimeout(this.readerDataSyncTimer);
      if (force) {
        this.syncReaderData();
        return;
      }
      this.readerDataSyncTimer = window.setTimeout(() => this.syncReaderData(), 2500);
    }

    async syncReaderData() {
      const user = this.store.currentUser;
      if (!user?.server || this.isOwnerUser(user) || !this.backend?.available || !this.backend.hasToken()) return null;
      const snapshot = this.store.readerDataSnapshot(user.id);
      if (!snapshot) return null;
      let json = "";
      try { json = JSON.stringify(snapshot); } catch { return null; }
      if (json === this.lastReaderDataJson) return null;
      const byteSize = new TextEncoder().encode(json).length;
      if (byteSize > 900 * 1024) {
        if (!this.readerDataTooLargeNotified) {
          this.readerDataTooLargeNotified = true;
          this.toast.show("This reading profile is too large to mirror to the server; it remains safe on this device.", "warning", 6500);
        }
        return null;
      }
      try {
        await this.backend.saveReaderData(snapshot);
        this.lastReaderDataJson = json;
        this.readerDataSyncAt = Date.now();
        return true;
      } catch (error) {
        if (error?.status !== 401) console.warn("Reading snapshot could not be mirrored to the server.", error);
        return null;
      }
    }

    async hydrateReaderDataFromServer() {
      const user = this.store.currentUser;
      if (!user?.server || this.isOwnerUser(user) || !this.backend?.available || !this.backend.hasToken()) return null;
      try {
        const result = await this.backend.readerData();
        if (!result?.data) return result;
        const changed = this.store.mergeReaderData(user.id, result.data);
        if (changed) {
          this.hydrateUserRecords();
          if (["dashboard", "bookmarks", "settings"].includes(this.router.current())) this.refreshView();
          this.scheduleReaderDataSync();
        }
        return result;
      } catch (error) {
        if (error?.status !== 401) console.warn("Reading snapshot could not be restored from the server.", error);
        return null;
      }
    }

    scheduleBackendSync(force = false) {
      if (!this.backend?.available || !this.backend.hasToken() || !this.store.currentUser) return;
      const now = Date.now();
      if (!force && now - this.backendSyncAt < 30000) return;
      this.backendSyncAt = now;
      const user = this.store.currentUser;
      this.backend.heartbeat().then((payload) => {
        this.applyServerSnapshot({ ...payload, user });
        if (["settings", "premium", "dashboard"].includes(this.router.current())) this.refreshView();
      }).catch((error) => {
        if (error?.status !== 401) return;
        this.backend.setToken("");
        this.reader?.destroy();
        this.reader = null;
        document.body.classList.remove("reader-mode");
        this.auth.signOut();
        this.renderChrome();
        this.router.navigate("store");
        this.toast.show(
          `This device was disconnected because ${user.name.split(" ")[0]}'s account is active on ${Config.MAX_DEVICES} other devices.`,
          "error",
          9000
        );
      });
    }

    registerServiceWorker() {
      if (!("serviceWorker" in navigator) || !/^https?:$/.test(window.location.protocol)) return;
      const hadController = Boolean(navigator.serviceWorker.controller);
      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        // A new worker taking over means newer JS/CSS is available. Reload once
        // so an update is never half-applied, but never interrupt an open book.
        if (!hadController || refreshing || document.body.classList.contains("reader-mode")) return;
        refreshing = true;
        window.location.reload();
      });
      const watchRegistration = (registration) => {
        this.swRegistration = registration;
        if (registration.waiting) this.showUpdateBanner();
      };
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js")
          .then((registration) => {
            watchRegistration(registration);
            registration.addEventListener("updatefound", () => {
              const worker = registration.installing;
              if (!worker) return;
              worker.addEventListener("statechange", () => {
                if (worker.state === "installed" && navigator.serviceWorker.controller) {
                  this.showUpdateBanner();
                }
              });
            });
          })
          .catch((error) => {
            console.warn("ScholarScroll offline worker could not register.", error);
          });
      });
      navigator.serviceWorker.ready?.then(watchRegistration).catch(() => {});
    }

    showUpdateBanner() {
      const banner = document.querySelector("#update-banner");
      if (banner) banner.hidden = false;
    }

    applyUpdate() {
      if (document.body.classList.contains("reader-mode")) {
        this.toast.show("Close the reader before applying the update.", "info", 4200);
        return;
      }
      const banner = document.querySelector("#update-banner");
      if (banner) banner.hidden = true;
      const waiting = this.swRegistration?.waiting;
      if (waiting) waiting.postMessage({ type: "SKIP_WAITING" });
      else window.location.reload();
    }

    dismissUpdate() {
      const banner = document.querySelector("#update-banner");
      if (banner) banner.hidden = true;
    }

    updateInstallButton() {
      const button = document.querySelector("#pwa-install");
      if (!button) return;
      const standalone = Boolean(
        window.matchMedia?.("(display-mode: standalone)")?.matches
        || window.navigator.standalone === true
      );
      button.hidden = !this.installPrompt || standalone;
    }

    async installPwa() {
      if (!this.installPrompt) {
        this.toast.show("Use your browser's Install or Add to Home Screen option to install ScholarScroll.", "info", 5200);
        return;
      }
      const prompt = this.installPrompt;
      this.installPrompt = null;
      this.updateInstallButton();
      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice?.outcome === "accepted") this.toast.show("ScholarScroll installed.", "success");
      } catch {
        this.toast.show("The install prompt could not be opened.", "error");
      }
    }

    /**
     * Best-effort content protection. A static site cannot stop an operating
     * system screenshot tool, but it can warn on capture shortcuts, block the
     * browser print dialog, and stop copy/cut from the reader.
     */
    initContentProtection() {
      // PrintScreen reaches the page on keydown in some browsers and only on
      // keyup in others, so both events are watched. Windows puts the capture
      // on the clipboard before any script runs, which is why the watermark -
      // not a blocked image - is the real deterrent.
      const captureAttempt = (event) => {
        const key = String(event.key || "").toLowerCase();
        const captureKey = event.key === "PrintScreen" || event.code === "PrintScreen" || key === "snapshot";
        const snippingCombo = event.shiftKey && (event.metaKey || event.ctrlKey) && key === "s";
        const printCombo = (event.ctrlKey || event.metaKey) && key === "p";
        const saveCombo = (event.ctrlKey || event.metaKey) && key === "s";
        if (!captureKey && !snippingCombo && !printCombo && !saveCombo) return;
        // keydown and keyup both fire for one press; warn once per attempt.
        const now = Date.now();
        if (now - (this.lastCaptureWarning || 0) < 900) return;
        this.lastCaptureWarning = now;
        event.preventDefault();
        if (document.body.classList.contains("reader-mode")) {
          // Overwriting the clipboard only works in browsers that deliver the
          // key event and grant clipboard write access; failure is harmless.
          try {
            navigator.clipboard
              ?.writeText("ScholarScroll protected view: screen capture is traceable to the signed-in account.")
              .catch(() => {});
          } catch {
            /* clipboard access is optional */
          }
        }
      };
      document.addEventListener("keydown", captureAttempt, true);
      document.addEventListener("keyup", captureAttempt, true);

      const blockClipboard = (event) => {
        if (!document.body.classList.contains("reader-mode")) return;
        event.preventDefault();
        if (event.clipboardData) event.clipboardData.setData("text/plain", "");
      };
      document.addEventListener("copy", blockClipboard);
      document.addEventListener("cut", blockClipboard);

      document.addEventListener("contextmenu", (event) => {
        if (!document.body.classList.contains("reader-mode")) return;
        event.preventDefault();
      });

    }

    updateNetworkState(online = navigator.onLine) {
      if (!this.elements.networkBanner) return;
      this.elements.networkBanner.hidden = online;
      this.elements.networkBanner.textContent = online
        ? ""
        : "You are offline. Cached books and the app shell remain available; live catalog search needs a connection.";
    }

    setupAutocomplete() {
      const searchBar = this.elements.search.closest(".global-search");
      if (!searchBar || searchBar.parentElement?.classList.contains("search-combobox")) return;

      const slot = searchBar.closest(".search-slot");
      const toggle = slot?.querySelector(".global-search-toggle");

      const wrapper = document.createElement("div");
      wrapper.className = "search-combobox";
      searchBar.parentElement.insertBefore(wrapper, searchBar);
      wrapper.append(searchBar);

      // The header keeps a compact search icon so the navigation sections get
      // the room. Opening the icon reveals the full field and its suggestions.
      const setOpen = (open) => {
        slot?.classList.toggle("is-open", open);
        toggle?.setAttribute("aria-expanded", String(open));
        if (open) {
          window.setTimeout(() => searchBar.querySelector("input")?.focus(), 30);
        } else if (document.activeElement === this.elements.search) {
          this.elements.search.blur();
        }
      };
      this.openSearch = () => setOpen(true);
      this.closeSearch = () => setOpen(false);
      toggle?.addEventListener("click", () => setOpen(true));
      this.elements.search.addEventListener("focus", () => setOpen(true));
      this.elements.search.addEventListener("blur", () => {
        window.setTimeout(() => {
          if (!this.elements.search.value.trim()) setOpen(false);
        }, 160);
      });
      this.elements.search.addEventListener("keydown", (event) => {
        if (event.key === "Escape") setOpen(false);
      });
      document.addEventListener("pointerdown", (event) => {
        if (!slot?.contains(event.target)) setOpen(false);
      });

      const suggestions = document.createElement("ul");
      suggestions.className = "search-suggestions";
      suggestions.id = "search-suggestions";
      suggestions.setAttribute("role", "listbox");
      suggestions.setAttribute("aria-label", "Predictive book suggestions");
      suggestions.hidden = true;
      wrapper.append(suggestions);

      this.elements.suggestions = suggestions;
      this.elements.search.setAttribute("role", "combobox");
      this.elements.search.setAttribute("aria-autocomplete", "list");
      this.elements.search.setAttribute("aria-controls", suggestions.id);
      this.elements.search.setAttribute("aria-expanded", "false");

      this.elements.search.addEventListener("focus", () => {
        this.searchHasFocus = true;
        this.updateAutocomplete(this.elements.search.value);
      });
      this.elements.search.addEventListener("blur", () => {
        window.setTimeout(() => {
          this.searchHasFocus = false;
          this.closeAutocomplete();
        }, 100);
      });
      this.elements.search.addEventListener("keydown", (event) => this.handleAutocompleteKeyboard(event));

      // Keep focus in the input long enough for delegated suggestion clicks to
      // run before the input's blur handler closes the listbox.
      suggestions.addEventListener("pointerdown", (event) => {
        if (event.target.closest("[data-action='select-suggestion']")) event.preventDefault();
      });
    }

    /**
     * Blend local reading history first and live API books second. The two
     * arrays are filtered with lowercase `includes()` matching, deduplicated,
     * and capped at six rows so predictive results remain quick to scan.
     */
    hybridSuggestions(query) {
      const normalizedQuery = String(query).toLowerCase();
      if (!normalizedQuery) return [];

      // previousBooks() is reconstructed from readingActivity and catalogRecords
      // loaded from localStorage, so a member's own history has top priority.
      const historyBooks = this.store.currentUser
        ? this.store.previousBooks().map((item) => item.book)
        : [];
      const historyKeys = new Set(historyBooks.map((book) => book.key));
      const globalCatalog = this.uniqueBooks([
        ...(Config.CATALOG_EXTRA_BOOKS || []),
        ...this.catalog.popular,
        ...this.catalog.searchResults,
        ...this.catalog.newest
      ]);
      const combined = [...historyBooks, ...globalCatalog];
      const seen = new Set();

      return combined
        .filter((book) => (
          book.title.toLowerCase().includes(normalizedQuery)
          || (book.subtitle || "").toLowerCase().includes(normalizedQuery)
          || (book.category || "").toLowerCase().includes(normalizedQuery)
        ))
        .filter((book) => {
          if (seen.has(book.key)) return false;
          seen.add(book.key);
          return true;
        })
        .slice(0, 6)
        .map((book) => ({ book, source: historyKeys.has(book.key) ? "History" : "Catalog" }));
    }

    updateAutocomplete(query = this.elements.search.value) {
      const hasValue = String(query).length > 0;
      this.autocompleteItems = this.hybridSuggestions(query);
      this.autocompleteIndex = -1;

      if (!this.searchHasFocus || !hasValue || !this.autocompleteItems.length) {
        this.closeAutocomplete();
        return;
      }

      this.elements.suggestions.innerHTML = this.autocompleteItems.map(({ book, source }, index) => {
        const covers = this.coverSources(book);
        const cover = covers[0] || "";
        return `
          <li id="search-suggestion-${index}" role="option" aria-selected="false">
            <button type="button" data-action="select-suggestion" data-book-key="${escapeHTML(book.key)}">
              <span class="suggestion-cover">
                ${cover ? `<img data-cover-image data-cover-srcs="${escapeHTML(JSON.stringify(covers))}" src="${escapeHTML(cover)}" alt="" loading="lazy">` : ""}
                <i data-cover-fallback ${cover ? "hidden" : ""}>${escapeHTML(book.title.charAt(0))}</i>
              </span>
              <span class="suggestion-copy"><strong>${escapeHTML(book.title)}</strong><small>${escapeHTML(book.category || book.readingTime || "Library edition")}</small></span>
              <span class="suggestion-source">${source}</span>
            </button>
          </li>
        `;
      }).join("");
      this.elements.suggestions.hidden = false;
      this.elements.search.setAttribute("aria-expanded", "true");
      this.elements.search.removeAttribute("aria-activedescendant");
    }

    closeAutocomplete() {
      if (!this.elements.suggestions) return;
      this.elements.suggestions.hidden = true;
      this.autocompleteIndex = -1;
      this.elements.search.setAttribute("aria-expanded", "false");
      this.elements.search.removeAttribute("aria-activedescendant");
    }

    setAutocompleteIndex(index) {
      if (!this.autocompleteItems.length) return;
      this.autocompleteIndex = (index + this.autocompleteItems.length) % this.autocompleteItems.length;
      this.elements.suggestions.querySelectorAll("li").forEach((item, itemIndex) => {
        const active = itemIndex === this.autocompleteIndex;
        item.classList.toggle("active", active);
        item.setAttribute("aria-selected", String(active));
      });
      const activeId = `search-suggestion-${this.autocompleteIndex}`;
      this.elements.search.setAttribute("aria-activedescendant", activeId);
      document.querySelector(`#${activeId}`)?.scrollIntoView({ block: "nearest" });
    }

    handleAutocompleteKeyboard(event) {
      if (this.elements.suggestions?.hidden) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        this.setAutocompleteIndex(this.autocompleteIndex + 1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        this.setAutocompleteIndex(this.autocompleteIndex - 1);
      } else if (event.key === "Enter" && this.autocompleteItems.length) {
        event.preventDefault();
        const selected = this.autocompleteItems[Math.max(0, this.autocompleteIndex)];
        this.selectSuggestion(selected.book.key);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.closeAutocomplete();
      }
    }

    selectSuggestion(bookKey) {
      const book = this.findBook(bookKey);
      if (!book) return;
      this.elements.search.value = book.title;
      this.store.setSearchQuery(book.title);
      this.closeAutocomplete();
      this.scheduleSearch(book.title);
      this.openBookDetails(book.key);
    }

    applyUiTheme() {
      let theme = "daylight";
      try {
        theme = localStorage.getItem("scholarscroll-ui-theme") === "midnight" ? "midnight" : "daylight";
      } catch { /* storage can be unavailable in private mode */ }
      document.documentElement.dataset.theme = theme;
      this.syncThemeColor(theme);
    }

    syncThemeColor(theme) {
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", theme === "midnight" ? "#0d141e" : "#eef4fd");
    }

    toggleUiTheme() {
      const next = document.documentElement.dataset.theme === "midnight" ? "daylight" : "midnight";
      document.documentElement.dataset.theme = next;
      this.syncThemeColor(next);
      try { localStorage.setItem("scholarscroll-ui-theme", next); } catch { /* ignore */ }
      this.renderChrome();
    }

    /**
     * Build a lightweight interest profile from the signed-in reader's own
     * history and saved shelf: genres/tracks, categories and subject terms.
     */
    readerInterestProfile() {
      const user = this.store.currentUser;
      const profile = { tracks: new Map(), categories: new Map(), terms: new Map(), total: 0 };
      if (!user) return profile;

      const bump = (map, key, amount) => {
        const cleanKey = String(key || "").trim().toLowerCase();
        if (!cleanKey || cleanKey === "other" || cleanKey === "library") return;
        map.set(cleanKey, (map.get(cleanKey) || 0) + amount);
      };
      const addBook = (book, weight) => {
        if (!book || !weight) return;
        const tracks = Array.isArray(book.readingTracks) && book.readingTracks.length
          ? book.readingTracks
          : [this.trackKeyForGrouping(book)];
        tracks.forEach((track) => bump(profile.tracks, track, weight));
        bump(profile.categories, book.category, weight * 1.4);
        const terms = new Set();
        (Array.isArray(book.subjects) ? book.subjects : []).forEach((subject) => {
          String(subject).toLowerCase().split(/[^a-z0-9]+/).forEach((word) => {
            if (word.length >= 4 && !["with", "from", "that", "this", "into", "their", "about"].includes(word)) {
              terms.add(word);
            }
          });
        });
        terms.forEach((term) => bump(profile.terms, term, weight * 0.35));
        profile.total += weight;
      };

      const activity = this.store.state.readingActivity?.[user.id] || {};
      const historyKeys = new Set();
      Object.entries(activity).forEach(([key, entry]) => {
        if (!entry || typeof entry !== "object") return;
        const book = this.store.getBook(key) || entry.book;
        if (!book) return;
        historyKeys.add(key);
        const progress = Math.max(0, Math.min(100, Number(entry.progress) || 0));
        let weight = 1 + (progress / 100) * 1.5;
        if (entry.completedAt) weight += 1.5;
        const saved = this.store.savedKeys(user.id).includes(key);
        if (saved) weight += 0.6;
        addBook(book, weight);
      });
      this.store.savedBookList(user.id).forEach((book) => {
        if (book?.key && !historyKeys.has(book.key)) addBook(book, 1.2);
      });
      return profile;
    }

    /**
     * Affinity of a candidate for the reader's profile. Matches on reading
     * tracks, category and subject terms, with tracks weighted highest.
     */
    surpriseAffinity(book, profile) {
      if (!book || !profile.total) return 0;
      const tracks = Array.isArray(book.readingTracks) && book.readingTracks.length
        ? book.readingTracks
        : [this.trackKeyForGrouping(book)];
      let score = 0;
      tracks.forEach((track) => {
        score += (profile.tracks.get(String(track || "").toLowerCase()) || 0) * 1.5;
      });
      score += profile.categories.get(String(book.category || "").trim().toLowerCase()) || 0;
      const terms = new Set();
      (Array.isArray(book.subjects) ? book.subjects : []).forEach((subject) => {
        String(subject).toLowerCase().split(/[^a-z0-9]+/).forEach((word) => {
          if (word.length >= 4) terms.add(word);
        });
      });
      terms.forEach((term) => {
        score += profile.terms.get(term) || 0;
      });
      return score;
    }

    /**
     * Pick a weighted-random book from `candidates` using the reader profile.
     * The baseline weight keeps room for discovery; a category bonus focuses
     * the pick on genres the reader already returns to.
     */
    pickPersonalizedSurprise(candidates, profile) {
      if (!candidates.length) return null;
      if (!profile.total) return candidates[Math.floor(Math.random() * candidates.length)];
      const weights = candidates.map((book) => {
        const affinity = Math.max(0, this.surpriseAffinity(book, profile));
        const lastPenalty = book.key === this.lastSurpriseKey && candidates.length > 1 ? 0.15 : 1;
        return (1 + Math.min(affinity, 40) * 2.5) * lastPenalty;
      });
      const total = weights.reduce((sum, value) => sum + value, 0);
      let cursor = Math.random() * total;
      for (let index = 0; index < candidates.length; index += 1) {
        cursor -= weights[index];
        if (cursor <= 0) return candidates[index];
      }
      return candidates[candidates.length - 1];
    }

    surpriseMe() {
      const pool = this.uniqueBooks([
        ...(Config.CATALOG_EXTRA_BOOKS || []),
        ...this.catalog.popular,
        ...this.catalog.newest,
        ...(Config.HINDI_BOOKS || []),
        ...Config.PREMIUM_BOOKS
      ]);
      if (!pool.length) {
        this.toast.show("The shelves are still arriving. Try again in a moment.", "warning", 3200);
        return;
      }
      const profile = this.readerInterestProfile();
      const user = this.store.currentUser;
      const activity = user ? (this.store.state.readingActivity?.[user.id] || {}) : {};
      const savedKeys = user ? new Set(this.store.savedKeys(user.id)) : new Set();
      // Prefer undiscovered titles: unread and unsaved, then unread, then all.
      const fresh = pool.filter((book) => !activity[book.key] && !savedKeys.has(book.key));
      const unread = pool.filter((book) => !activity[book.key]);
      const candidates = fresh.length ? fresh : (unread.length ? unread : pool);
      const pick = this.pickPersonalizedSurprise(candidates, profile);
      this.lastSurpriseKey = pick.key;
      this.openBookDetails(pick.key);
    }

    themeToggleMarkup() {
      const theme = document.documentElement.dataset.theme === "midnight" ? "midnight" : "daylight";
      const label = theme === "daylight" ? "Switch to midnight theme" : "Switch to daylight theme";
      return `
        <button class="theme-toggle" type="button" data-action="toggle-theme" aria-label="${label}" aria-pressed="${theme === "midnight"}" title="${label}">
          <svg class="theme-icon theme-icon-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path></svg>
          <svg class="theme-icon theme-icon-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"></path></svg>
          <span class="sr-only">${label}</span>
        </button>
      `;
    }

    homeRouteFor(user = this.store.currentUser) {
      if (!user) return "store";
      if (user.role === "admin" || user.role === "owner") return "admin";
      return "dashboard";
    }

    routeRoleMatches(requiredRole, actualRole) {
      if (!requiredRole) return true;
      return actualRole === requiredRole || (requiredRole === "admin" && actualRole === "owner");
    }

    isAdminUser(user = this.store.currentUser) {
      return ["admin", "owner"].includes(user?.role);
    }

    /**
     * The owner is an administrator account whose email the server marks with
     * the owner flag. Only that signed-in account sees the central vault inside
     * the administration page; other librarians never receive the data.
     */
    isOwnerUser(user = this.store.currentUser) {
      return Boolean(user && (user.owner === true || user.role === "owner"));
    }

    renderChrome() {
      const user = this.store.currentUser;
      const readerMode = document.body.classList.contains("reader-mode");
      document.body.classList.toggle("public-mode", !user && !readerMode);
      document.body.classList.toggle("authenticated-mode", Boolean(user) && !readerMode);
      document.body.classList.toggle("admin-mode", this.isAdminUser(user) && !readerMode);
      document.querySelectorAll("[data-home-link]").forEach((link) => {
        link.setAttribute("href", user ? `#${this.homeRouteFor(user)}` : "#store");
        link.setAttribute("aria-label", user ? "ScholarScroll dashboard" : "ScholarScroll home");
      });
      this.elements.storageDot.classList.toggle("unavailable", this.store.persistenceAvailable === false);
      this.elements.storageDot.dataset.tooltip = this.store.persistenceAvailable === false ? "Temporary state" : "Saved locally";

      const installButton = this.installButtonMarkup();
      this.elements.authControl.innerHTML = user ? `
        ${installButton}
        ${this.themeToggleMarkup()}
        <a class="user-profile" href="#settings" data-route-link aria-label="Open profile settings">
          <span class="profile-copy"><strong>${escapeHTML(user.name)}</strong><small>${escapeHTML(this.isOwnerUser(user) ? "owner" : user.role)}</small></span>
          <span class="profile-avatar" aria-hidden="true">${escapeHTML(user.initials)}</span>
        </a>
        <button class="logout-button" type="button" data-action="logout">Log out</button>
      ` : `${installButton}${this.themeToggleMarkup()}<button class="button button-small" type="button" data-action="open-login">Sign in</button>`;
      this.updateInstallButton();
    }

    installButtonMarkup() {
      return `
        <button class="header-install-button" id="pwa-install" type="button" data-action="install-pwa" aria-label="Install ScholarScroll app" title="Install app" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 20h14"></path></svg>
        </button>
      `;
    }

    renderRoute(requestedRoute) {
      if (requestedRoute.startsWith("reader/")) {
        this.renderReaderRoute(decodeURIComponent(requestedRoute.slice(7)));
        return;
      }
      if (requestedRoute.startsWith("verify/")) {
        this.renderVerifyRoute(decodeURIComponent(requestedRoute.slice(7)));
        return;
      }
      if (requestedRoute.startsWith("book/")) {
        this.renderBookRoute(decodeURIComponent(requestedRoute.slice(5)));
        return;
      }

      // The vault used to live at #owner. Keep old links working by sending the
      // account to its administration page, where the owner panel now lives.
      if (requestedRoute === "owner") {
        return this.router.navigate(this.store.currentUser ? this.homeRouteFor() : "store", true);
      }

      const routeName = this.routes[requestedRoute] ? requestedRoute : "store";
      if (routeName !== requestedRoute) return this.router.navigate(routeName, true);
      const route = this.routes[routeName];
      const user = this.store.currentUser;

      if (route.auth && !user) {
        this.router.navigate("store", true);
        this.openLogin();
        return;
      }
      if (route.role && !this.routeRoleMatches(route.role, user?.role)) {
        this.router.navigate(this.homeRouteFor(user), true);
        return;
      }

      this.reader?.destroy();
      this.reader = null;
      document.body.classList.remove("reader-mode");
      this.modal.close();
      this.renderChrome();
      if (routeName === "catalog") this.applyCatalogParams();
      this.elements.routeView.innerHTML = route.render();
      if (routeName === "admin" && this.isOwnerUser()) window.setTimeout(() => this.loadOwnerConsole(), 0);
      this.setNavigation(route);
      this.updateDocumentMeta(route);
      this.elements.routeAnnouncer.textContent = `${route.title} loaded.`;
      this.jumpTo(0);
      const activeTrack = routeName === "catalog" && Boolean(this.catalog.readingTrack);
      if (this.pendingTrackScroll || activeTrack) {
        this.pendingTrackScroll = false;
        if (activeTrack) this.scrollToTrackShelf();
      }
      this.elements.main?.focus({ preventScroll: true });
      window.setTimeout(() => this.updateStorageStats(), 0);
    }

    applyCatalogParams() {
      const params = this.router.query();
      const query = params.get("q") || "";
      const language = params.get("lang") || "";
      const sort = params.get("sort") || "relevance";
      const track = params.get("track") || "";
      const changed = query !== this.store.state.preferences.searchQuery.trim()
        || language !== this.catalog.searchLanguage
        || sort !== this.catalog.searchSort
        || track !== this.catalog.readingTrack;
      this.store.setSearchQuery(query);
      this.elements.search.value = query;
      this.catalog.searchLanguage = language;
      this.catalog.searchSort = sort;
      this.catalog.readingTrack = track;
      if (!changed) return;

      this.searchController?.abort();
      this.browseController?.abort();
      if (query) {
        this.catalog.loadingSearch = true;
        this.catalog.searchError = null;
        this.runSearch(query);
      } else if (language || sort !== "relevance") {
        this.runBrowse();
      } else {
        this.clearBrowseState();
      }
    }

    updateDocumentMeta(route, book = null) {
      document.title = book ? `${book.title} · ScholarScroll` : route.title;
      const description = book
        ? `Read ${book.title} in ScholarScroll, the online student library.`
        : route.description;
      const setMeta = (selector, value) => {
        const element = document.head.querySelector(selector);
        if (element) element.setAttribute("content", value);
      };
      setMeta('meta[name="description"]', description);
      setMeta('meta[property="og:title"]', document.title);
      setMeta('meta[property="og:description"]', description);
      setMeta('meta[property="og:type"]', book ? "book" : "website");
      setMeta('meta[property="og:url"]', window.location.href);
      setMeta('meta[name="twitter:title"]', document.title);
      setMeta('meta[name="twitter:description"]', description);
      const canonical = document.head.querySelector('link[rel="canonical"]');
      if (canonical) canonical.setAttribute("href", window.location.href);

      const structured = document.head.querySelector("#structured-data");
      if (structured) {
        structured.textContent = JSON.stringify(book ? {
          "@context": "https://schema.org",
          "@type": "Book",
          name: book.title,
          inLanguage: book.languages?.[0] || "en",
          isAccessibleForFree: true,
          url: window.location.href
        } : {
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "ScholarScroll",
          description,
          url: window.location.href
        });
      }
    }

    refreshView() {
      const current = this.router.current();
      if (current.startsWith("reader/") || current.startsWith("verify/") || current.startsWith("book/")) return;
      const route = this.routes[current] || this.routes.store;
      // A storage event can arrive after a sign-out while the URL still points
      // at a private route. Rendering the dashboard without a user used to
      // throw before the router could redirect, which broke signing back in.
      const user = this.store.currentUser;
      if (route.auth && !user) {
        this.router.navigate("store", true);
        return;
      }
      if (route.role && !this.routeRoleMatches(route.role, user?.role)) {
        this.router.navigate(this.homeRouteFor(user), true);
        return;
      }
      this.elements.routeView.innerHTML = route.render();
      this.setNavigation(route);
      this.updateDocumentMeta(route);
      this.updateStorageStats();
    }

    refreshCatalogView() {
      if (["store", "catalog", "dashboard", "bookmarks"].includes(this.router.current())) {
        this.refreshView();
      }
    }

    setNavigation(route) {
      document.querySelectorAll("[data-route-group]").forEach((link) => {
        const active = link.dataset.routeGroup === route.sidebar;
        link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      });
      document.querySelectorAll("[data-header-route]").forEach((link) => {
        const active = link.dataset.headerRoute === route.header;
        link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      });
    }

    indexBooks(books) {
      books.forEach((book) => {
        if (book?.key) this.bookIndex.set(book.key, identitySafeBook(book));
      });
    }

    findBook(key) {
      return this.bookIndex.get(key) || this.store.getBook(key);
    }

    loadCatalogCache() {
      try {
        const raw = JSON.parse(window.localStorage.getItem(this.catalogCacheKey) || "null");
        if (!raw || typeof raw !== "object") return false;
        const valid = (list) => Array.isArray(list)
          ? list.filter((book) => book && book.key && book.title).map((book) => identitySafeBook(book))
          : [];
        const popular = valid(raw.popular);
        const newest = valid(raw.newest);
        if (!popular.length && !newest.length) return false;
        this.catalog.popular = popular;
        this.catalog.newest = newest;
        this.catalog.totalCount = Number(raw.count) || this.catalog.totalCount;
        this.catalog.cachedAt = raw.savedAt || null;
        this.indexBooks([...popular, ...newest]);
        return true;
      } catch (error) {
        console.warn("Saved catalog results could not be read.", error);
        return false;
      }
    }

    saveCatalogCache() {
      try {
        window.localStorage.setItem(this.catalogCacheKey, JSON.stringify({
          savedAt: new Date().toISOString(),
          count: this.catalog.totalCount,
          popular: this.catalog.popular.slice(0, 16),
          newest: this.catalog.newest.slice(0, 16)
        }));
      } catch (error) {
        /* Storage can be full or blocked; the live catalog still works. */
        console.warn("Catalog results could not be saved for offline use.", error);
      }
    }

    applyStarterShelf() {
      const starter = Config.OFFLINE_STARTER_BOOKS || [];
      if (!starter.length) return false;
      if (!this.catalog.popular.length) this.catalog.popular = starter.slice(0, 8);
      if (!this.catalog.newest.length) this.catalog.newest = starter.slice(4, 12);
      this.indexBooks(starter);
      return true;
    }

    scheduleCatalogRetry() {
      if (this.catalogRetryTimer || this.catalogRetryCount >= 2 || !navigator.onLine) return;
      const wait = this.catalogRetryCount === 0 ? 7000 : 20000;
      this.catalogRetryCount += 1;
      this.catalogRetryTimer = window.setTimeout(() => {
        this.catalogRetryTimer = null;
        if (navigator.onLine) this.loadLiveShelves();
      }, wait);
    }

    retryCatalogIfNeeded() {
      if (!navigator.onLine || this.catalog.loadingShelves) return;
      if (!this.catalog.offlineNotice && !this.catalog.popularError && !this.catalog.newestError) return;
      this.catalogRetryCount = 0;
      this.loadLiveShelves();
    }

    catalogNoticeMarkup() {
      if (!this.catalog.offlineNotice) return "";
      return `
        <div class="catalog-notice" role="status">
          <span class="catalog-notice-icon" aria-hidden="true">☕</span>
          <p>${escapeHTML(this.catalog.offlineNotice)}</p>
          <button class="text-button" type="button" data-action="retry-api">Try the live catalog again</button>
        </div>
      `;
    }

    async loadLiveShelves() {
      if (this.catalog.loadingShelves) return;
      this.catalog.loadingShelves = true;
      window.clearTimeout(this.catalogRetryTimer);
      this.catalogRetryTimer = null;

      const hasBooks = this.catalog.popular.length > 0 || this.catalog.newest.length > 0;
      // With saved or starter books already in hand, paint them right away and
      // skip the skeleton state entirely.
      this.catalog.loadingPopular = !hasBooks;
      this.catalog.loadingNewest = !hasBooks;
      this.refreshCatalogView();

      let popular = { status: "rejected" };
      let newest = { status: "rejected" };

      // When the browser already knows there is no connection, go straight to
      // the saved/starter shelf instead of making the reader watch a spinner.
      if (navigator.onLine) {
        const popularController = new AbortController();
        const newestController = new AbortController();
        [popular, newest] = await Promise.allSettled([
          this.api.popular(popularController.signal),
          this.api.newest(newestController.signal)
        ]);
      }

      let loadedAny = false;
      if (popular.status === "fulfilled") {
        this.catalog.popular = popular.value.books;
        this.catalog.totalCount = popular.value.count || this.catalog.totalCount;
        this.catalog.popularError = null;
        this.indexBooks(popular.value.books);
        loadedAny = true;
      }
      if (newest.status === "fulfilled") {
        this.catalog.newest = newest.value.books;
        this.catalog.totalCount ||= newest.value.count;
        this.catalog.newestError = null;
        this.indexBooks(newest.value.books);
        loadedAny = true;
      }

      // Fill only the shelves that failed, so one slow request never leaves a
      // blank section next to a healthy one.
      const usedStarter = this.applyStarterShelf();

      if (loadedAny) {
        this.catalog.offlineNotice = "";
        this.catalog.cachedAt = new Date().toISOString();
        this.catalogRetryCount = 0;
        this.catalogFallbackNotified = false;
        this.saveCatalogCache();
      } else {
        const hadCache = Boolean(this.catalog.cachedAt);
        this.catalog.popularError = null;
        this.catalog.newestError = null;
        this.catalog.offlineNotice = hadCache
          ? "The live catalog is slow right now, so these are saved editions. They still open normally."
          : usedStarter
            ? "The live catalog is unreachable, so here is a starter shelf you can still read."
            : "The live catalog is unreachable. Retrying automatically…";
        this.scheduleCatalogRetry();
        if (!this.catalogFallbackNotified) {
          this.toast.show(this.catalog.offlineNotice, "warning", 7000);
          this.catalogFallbackNotified = true;
        }
      }

      this.catalog.loadingPopular = false;
      this.catalog.loadingNewest = false;
      this.catalog.loadingShelves = false;
      this.setApiStatus(loadedAny);
      this.updateAutocomplete(this.elements.search.value);
      this.refreshCatalogView();

      const currentQuery = this.store.state.preferences.searchQuery.trim();
      if (currentQuery && !this.catalog.loadingSearch) this.runSearch(currentQuery);
    }

    async hydrateUserRecords() {
      const user = this.store.currentUser;
      if (!user) return;
      const activities = this.store.state.readingActivity[user.id] || {};
      const missingIds = Object.entries(activities)
        .filter(([key, entry]) => key.startsWith("gutenberg-") && !this.store.state.catalogRecords[key])
        .map(([, entry]) => entry.sourceId);
      if (!missingIds.length) return;

      try {
        const result = await this.api.byIds(missingIds);
        this.indexBooks(result.books);
        this.store.rememberBooks(result.books);
        this.updateAutocomplete(this.elements.search.value);
        this.refreshCatalogView();
      } catch (error) {
        console.warn("Reading history metadata could not be hydrated.", error);
      }
    }

    browseActive() {
      return Boolean(this.catalog.searchLanguage) || this.catalog.searchSort !== "relevance";
    }

    catalogLanguageLabel(language = this.catalog.searchLanguage) {
      const labels = {
        "": "all languages",
        en: "English",
        fr: "French",
        de: "German",
        es: "Spanish",
        it: "Italian",
        pt: "Portuguese",
        nl: "Dutch",
        fi: "Finnish",
        sv: "Swedish",
        la: "Latin"
      };
      return labels[language] || "all languages";
    }

    catalogSortLabel(sort = this.catalog.searchSort) {
      const labels = {
        relevance: "best match",
        popular: "most downloaded",
        ascending: "oldest first",
        descending: "newest first"
      };
      return labels[sort] || "best match";
    }

    availabilityLabel(value = this.catalog.availability) {
      const labels = {
        "": "all availability",
        instant: "read instantly",
        bundled: "bundled editions"
      };
      return labels[value] || "all availability";
    }

    isBundledEdition(book) {
      return book?.source === "custom" || book?.source === "bundled" || this.bundledEditionKeys?.has(book?.key);
    }

    applyAvailabilityFilter(books) {
      const mode = this.catalog.availability;
      if (!mode) return books;
      if (mode === "instant") return books.filter((book) => Boolean(book?.reader));
      if (mode === "bundled") return books.filter((book) => this.isBundledEdition(book));
      return books;
    }

    // A small bundled shelf per language keeps language browsing instant and
    // resilient when Gutendex is slow. Live results replace it when they land.
    localBrowseBooks(language = this.catalog.searchLanguage, sort = this.catalog.searchSort) {
      const shelves = Config.LANGUAGE_SHELVES || {};
      const extras = (Config.CATALOG_EXTRA_BOOKS || [])
        .filter((book) => !language || (book.languages || []).includes(language));
      const list = language
        ? [...extras, ...(shelves[language]?.books || [])]
        : [...extras, ...Object.values(shelves).flatMap((shelf) => shelf.books || [])];
      return this.sortBrowseBooks(this.uniqueBooks(list), sort).slice(0, 64);
    }

    /** Bundled free PDF editions matching the active language filter. */
    catalogExtrasFor(language = this.catalog.searchLanguage) {
      return (Config.CATALOG_EXTRA_BOOKS || [])
        .filter((book) => !language || (book.languages || []).includes(language));
    }

    /** Bundled editions (free plus premium PDFs) whose text matches a query. */
    catalogExtrasMatching(query = "") {
      const needle = String(query || "").trim().toLowerCase();
      const extras = [
        ...(Config.CATALOG_EXTRA_BOOKS || []),
        ...(Config.PREMIUM_BOOKS || []).filter((book) => book.collection === "Reader editions")
      ];
      if (!needle) return extras;
      return extras.filter((book) => [
        book.title, book.subtitle, book.category, book.summary,
        ...(book.subjects || [])
      ].join(" ").toLowerCase().includes(needle));
    }

    /* ---- Reading tracks -------------------------------------------- */

    readingTrackList() {
      const tracks = Config.READING_TRACKS || [];
      return tracks.filter((track) => this.booksForTrack(track.key).length > 0);
    }

    trackByKey(key) {
      return this.readingTrackList().find((track) => track.key === key) || null;
    }

    booksForTrack(key) {
      if (key === "academic") return this.store.academicCatalog();
      return (Config.READER_EDITIONS || [])
        .filter((book) => (book.readingTracks || []).includes(key));
    }

    readingTrackForBook(book) {
      const key = (book.readingTracks || [])[0];
      return key ? this.trackByKey(key) : null;
    }

    /** Best-effort track for live catalog books that have no explicit track. */
    trackKeyForGrouping(book) {
      const explicit = (book.readingTracks || [])[0];
      if (explicit && this.trackByKey(explicit)) return explicit;
      const text = `${book.category || ""} ${book.title || ""} ${(book.subjects || []).join(" ")}`.toLowerCase();
      if (/philosoph|stoic|self[- ]help|success|habit|strategy|leadership|business|money|wisdom/.test(text)) return "growth-ideas";
      if (/history|histor|civilization|civilisation|politics|social science|india/.test(text)) return "history-ideas";
      if (/fiction|novel|mystery|detective|adventure|romance|gothic|science fiction|fantasy|tales|stories|poetry/.test(text)) return "classic-fiction";
      return "other";
    }

    filterReadingTrack(key) {
      const trackKey = this.trackByKey(key)?.key || "";
      // Academic titles live in their own circulation page, not in the
      // public-domain catalog grid, so the track opens that shelf directly.
      if (trackKey === "academic") {
        this.router.navigate("academic");
        return;
      }
      if (this.router.current() !== "catalog") {
        this.pendingTrackScroll = Boolean(trackKey);
        if (trackKey) this.router.navigate("catalog", false, new URLSearchParams({ track: trackKey }));
        else this.router.navigate("catalog");
        return;
      }
      this.catalog.readingTrack = trackKey;
      this.updateCatalogUrl();
      this.refreshView();
      if (trackKey) this.scrollToTrackShelf();
    }

    /**
     * Bring the chosen track shelf under the fixed header. The jump is instant
     * and retried once after layout settles, so late image/font work or a
     * catalog refresh cannot cancel it mid-scroll.
     */
    scrollToTrackShelf() {
      const apply = (force = false) => {
        const target = document.querySelector(".reading-track-shelf");
        if (!target) return;
        const header = document.querySelector(".top-header");
        const offset = (header?.getBoundingClientRect().height || 0) + 18;
        const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - offset);
        if (!force && Math.abs(window.scrollY - top) < 4) return;
        this.jumpTo(top);
      };
      apply(true);
      window.requestAnimationFrame(() => apply());
      window.setTimeout(() => {
        apply();
        const target = document.querySelector(".reading-track-shelf");
        if (!target) return;
        target.classList.remove("is-arrived");
        window.requestAnimationFrame(() => {
          target.classList.add("is-arrived");
          window.setTimeout(() => target.classList.remove("is-arrived"), 1400);
        });
      }, 180);
    }

    /** Scroll without letting the global smooth-scroll CSS animate or cancel it. */
    jumpTo(top) {
      window.scrollTo({ top, left: 0, behavior: "instant" });
    }

    /**
     * The floating dock follows reading intent: a downward scroll gets it out
     * of the way, a small upward flick brings it back. A tiny accumulator stops
     * trackpad jitter from flickering the bar.
     */
    initDockAutoHide() {
      const root = document.documentElement;
      let lastY = Math.max(0, window.scrollY || 0);
      let accumulated = 0;
      let ticking = false;
      const apply = () => {
        ticking = false;
        if (document.body.classList.contains("reader-mode")) {
          root.classList.remove("dock-hidden");
          return;
        }
        const y = Math.max(0, window.scrollY || 0);
        const delta = y - lastY;
        lastY = y;
        if (y <= 14) {
          accumulated = 0;
          root.classList.remove("dock-hidden");
          return;
        }
        if (Math.abs(delta) < 0.5) return;
        accumulated = delta > 0
          ? Math.max(0, accumulated) + delta
          : Math.min(0, accumulated) + delta;
        if (delta > 0 && accumulated > 10 && y > 120) root.classList.add("dock-hidden");
        else if (delta < 0 && accumulated < -6) root.classList.remove("dock-hidden");
      };
      const onScroll = () => {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(apply);
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("hashchange", () => root.classList.remove("dock-hidden"));
      this.revealDock = () => root.classList.remove("dock-hidden");
    }

    scrollToSection(sectionId) {
      const target = sectionId ? document.getElementById(sectionId) : null;
      if (!target) return;
      const headerHeight = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height")) || 0;
      const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - headerHeight - 16);
      const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      window.scrollTo({ top, behavior: reducedMotion ? "auto" : "smooth" });
      if (typeof target.focus === "function") {
        target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });
        target.addEventListener("blur", () => target.removeAttribute("tabindex"), { once: true });
      }
    }

    clearReadingTrack() {
      this.catalog.readingTrack = "";
      this.updateCatalogUrl();
      this.refreshView();
      this.jumpTo(0);
    }

    /** Compact discovery grid: one card per reading pace, with sample jackets. */
    readingTrackCards(activeKey = "") {
      const tracks = this.readingTrackList();
      if (!tracks.length) return "";
      return `
        <section class="reading-track-section" aria-labelledby="reading-tracks-title">
          <header class="reading-track-heading">
            <div><span class="page-kicker">Reading tracks</span><h2 id="reading-tracks-title">Choose a pace, then a book</h2><p>Short sittings, big stories or slow philosophy. Every track below is free to read.</p></div>
          </header>
          <div class="reading-track-grid">
            ${tracks.map((track) => {
              const books = this.booksForTrack(track.key);
              const active = track.key === activeKey;
              return `
                <button class="reading-track-card ${active ? "is-active" : ""}" type="button" data-action="filter-track" data-track="${escapeHTML(track.key)}" aria-pressed="${active}">
                  <span class="track-kicker">${escapeHTML(track.kicker)}</span>
                  <strong>${escapeHTML(track.label)}</strong>
                  <span class="track-level">${escapeHTML(track.level || "")}</span>
                  <span class="track-blurb">${escapeHTML(track.blurb)}</span>
                  <span class="track-footer"><span>${books.length} ${pluralize(books.length, "title")}</span><span class="track-arrow" aria-hidden="true">→</span></span>
                  <span class="track-covers" aria-hidden="true">${books.slice(0, 3).map((book) => this.trackCoverMarkup(book)).join("")}</span>
                </button>
              `;
            }).join("")}
          </div>
        </section>
      `;
    }

    readingTrackShelf(track) {
      if (!track) return "";
      const books = this.applyAvailabilityFilter(this.booksForTrack(track.key));
      return `
        <section class="reading-track-shelf" aria-labelledby="track-${escapeHTML(track.key)}">
          <header class="track-shelf-heading">
            <div><span class="page-kicker">${escapeHTML(track.kicker)} · ${escapeHTML(track.level || "")}</span><h2 id="track-${escapeHTML(track.key)}">${escapeHTML(track.label)}</h2><p>${escapeHTML(track.blurb)}</p></div>
            <div class="track-shelf-actions"><span class="track-count">${books.length} ${pluralize(books.length, "title")}</span><button class="button button-secondary button-small" type="button" data-action="clear-track">All tracks</button></div>
          </header>
          <div class="live-book-grid">${books.map((book) => this.liveBookCard(book)).join("")}</div>
        </section>
      `;
    }

    /** Group cards the reader already touched under their reading tracks. */
    trackedReadingMarkup(previous) {
      if (!previous.length) return this.emptyState("Start a book and it will appear here, grouped by reading pace.");
      const groups = new Map();
      previous.forEach((item) => {
        const key = this.trackKeyForGrouping(item.book);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
      });
      const ordered = [...this.readingTrackList(), { key: "other", label: "More from your library", blurb: "Your other saved and finished books." }]
        .filter((track) => groups.has(track.key));
      return ordered.map((track) => {
        const items = groups.get(track.key);
        return `
          <div class="track-reading-group">
            <div class="track-reading-label"><strong>${escapeHTML(track.label)}</strong><span>${items.length} ${pluralize(items.length, "title")}</span></div>
            <div class="reading-row">${items.slice(0, 4).map((item) => this.previousReadingCard(item)).join("")}</div>
          </div>
        `;
      }).join("");
    }

    /** Group saved cards under their reading tracks. */
    trackedBookShelfMarkup(books) {
      if (!books.length) return this.emptyState("Save books from the live catalog to find them here.");
      const groups = new Map();
      books.forEach((book) => {
        const key = this.trackKeyForGrouping(book);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(book);
      });
      const ordered = [...this.readingTrackList(), { key: "other", label: "More from your library", blurb: "Other editions you have saved." }]
        .filter((track) => groups.has(track.key));
      return ordered.map((track) => {
        const items = groups.get(track.key);
        return `
          <section class="tracked-book-shelf">
            <header class="track-shelf-heading"><div><span class="page-kicker">${escapeHTML(track.kicker || "Saved")}</span><h2>${escapeHTML(track.label)}</h2><p>${escapeHTML(track.blurb || "")}</p></div><span class="track-count">${items.length} ${pluralize(items.length, "title")}</span></header>
            <div class="live-book-grid">${items.map((book) => this.liveBookCard(book)).join("")}</div>
          </section>
        `;
      }).join("");
    }

    /** Reading-track links shown inside My Library. */
    readingTrackMiniList() {
      const tracks = this.readingTrackList();
      if (!tracks.length) return "";
      return `
        <section class="dashboard-section track-mini-panel">
          <header class="section-heading"><h2>Browse by reading track</h2><a href="#catalog" data-route-link>Discover</a></header>
          <div class="track-mini-list">
            ${tracks.map((track) => {
              const count = this.booksForTrack(track.key).length;
              return `<button class="track-mini" type="button" data-action="browse-track" data-track="${escapeHTML(track.key)}"><span><strong>${escapeHTML(track.label)}</strong><small>${escapeHTML(track.level || track.kicker)} · ${count} ${pluralize(count, "title")}</small></span><span aria-hidden="true">→</span></button>`;
            }).join("")}
          </div>
        </section>
      `;
    }

    sortBrowseBooks(books, sort = this.catalog.searchSort) {
      const sorted = [...books];
      if (sort === "ascending") sorted.sort((first, second) => Number(first.id) - Number(second.id));
      else if (sort === "descending") sorted.sort((first, second) => Number(second.id) - Number(first.id));
      else sorted.sort((first, second) => Number(second.downloadCount) - Number(first.downloadCount));
      return sorted;
    }

    scheduleSearch(query) {
      this.debouncedApiSearch.cancel();
      this.searchController?.abort();
      this.catalog.lastQuery = query.trim();
      this.catalog.readingTrack = "";
      this.catalog.searchPage = 1;
      this.catalog.searchHasMore = false;
      if (!query.trim()) {
        this.catalog.searchResults = [];
        this.catalog.searchCount = 0;
        this.catalog.loadingSearch = false;
        this.catalog.searchError = null;
        if (this.browseActive()) this.runBrowse();
        else this.refreshView();
        return;
      }

      // A typed query takes over from any language/sort browse request.
      this.browseController?.abort();
      this.catalog.browseLoading = false;
      this.catalog.browseLoadingMore = false;
      this.catalog.loadingSearch = true;
      this.catalog.searchError = null;
      this.refreshView();
      this.debouncedApiSearch(query);
    }

    async runSearch(query, append = false) {
      const trimmedQuery = query.trim();
      if (!trimmedQuery) return;
      const page = append ? this.catalog.searchPage + 1 : 1;
      this.searchController?.abort();
      const requestController = new AbortController();
      this.searchController = requestController;
      if (append) this.catalog.loadingMore = true;
      else {
        this.catalog.loadingSearch = true;
        this.catalog.searchPage = 1;
      }
      this.catalog.searchError = null;
      this.refreshView();

      try {
        const result = await this.api.search(trimmedQuery, page, requestController.signal, {
          language: this.catalog.searchLanguage,
          sort: this.catalog.searchSort
        });
        if (requestController !== this.searchController || this.store.state.preferences.searchQuery.trim() !== trimmedQuery) return;
        const merged = append
          ? this.uniqueBooks([...this.catalog.searchResults, ...result.books])
          : result.books;
        this.catalog.searchResults = merged;
        this.catalog.searchCount = result.count;
        this.catalog.searchPage = page;
        this.catalog.searchHasMore = Boolean(result.next);
        this.catalog.searchError = null;
        this.indexBooks(result.books);
        this.updateAutocomplete(trimmedQuery);
        this.setApiStatus(true);
        this.updateCatalogUrl();
      } catch (error) {
        if (error.name === "AbortError" || requestController !== this.searchController) return;
        this.catalog.searchError = error.message;
        this.setApiStatus(false);
        if (append) this.toast.show(error.message, "error");
      } finally {
        if (requestController === this.searchController && this.store.state.preferences.searchQuery.trim() === trimmedQuery) {
          this.catalog.loadingSearch = false;
          this.catalog.loadingMore = false;
          this.refreshView();
        }
      }
    }

    loadMoreResults() {
      if (this.store.state.preferences.searchQuery.trim()) {
        if (!this.catalog.searchHasMore || this.catalog.loadingMore || !this.catalog.lastQuery) return;
        this.runSearch(this.catalog.lastQuery, true);
        return;
      }
      if (!this.catalog.browseHasMore || this.catalog.browseLoadingMore) return;
      this.runBrowse(true);
    }

    async runBrowse(append = false) {
      if (!this.browseActive()) {
        this.clearBrowseState();
        this.refreshView();
        return;
      }

      const page = append ? this.catalog.browsePage + 1 : 1;
      const language = this.catalog.searchLanguage;
      const sort = this.catalog.searchSort;
      this.browseController?.abort();
      const requestController = new AbortController();
      this.browseController = requestController;
      if (append) this.catalog.browseLoadingMore = true;
      else {
        const sameLanguage = this.catalog.browseLanguage === language;
        const local = sameLanguage && this.catalog.browseResults.length
          ? this.sortBrowseBooks(this.catalog.browseResults, sort)
          : this.localBrowseBooks(language, sort);
        this.catalog.browseResults = local;
        this.catalog.browseCount = local.length;
        this.catalog.browsePage = 1;
        this.catalog.browseHasMore = false;
        this.catalog.browseLoading = true;
        this.catalog.browseNotice = local.length
          ? "Quick matches from the bundled shelf. Live results are loading."
          : "";
        this.catalog.browseLanguage = language;
        if (local.length) this.indexBooks(local);
      }
      this.catalog.browseError = null;
      this.refreshView();

      try {
        const result = await this.api.browse({ language, sort, page }, requestController.signal);
        if (requestController !== this.browseController) return;
        if (language !== this.catalog.searchLanguage || sort !== this.catalog.searchSort) return;
        this.catalog.browseResults = append
          ? this.uniqueBooks([...this.catalog.browseResults, ...result.books])
          : result.books;
        this.catalog.browseCount = result.count;
        this.catalog.browsePage = page;
        this.catalog.browseHasMore = Boolean(result.next);
        this.catalog.browseError = null;
        this.catalog.browseNotice = "";
        this.catalog.browseLanguage = language;
        this.indexBooks(result.books);
        this.setApiStatus(true);
        this.updateCatalogUrl();
      } catch (error) {
        if (error.name === "AbortError" || requestController !== this.browseController) return;
        this.setApiStatus(false);
        if (this.catalog.browseResults.length) {
          this.catalog.browseError = null;
          this.catalog.browseNotice = "The live catalog is slow right now, so these saved editions are shown instead. They open normally.";
        } else {
          this.catalog.browseError = error.message;
        }
        if (append) this.toast.show(error.message, "error");
      } finally {
        if (requestController === this.browseController) {
          this.catalog.browseLoading = false;
          this.catalog.browseLoadingMore = false;
          this.refreshView();
        }
      }
    }

    updateCatalogUrl() {
      if (this.router.current() !== "catalog") return;
      const params = new URLSearchParams();
      const query = this.store.state.preferences.searchQuery.trim();
      if (query) params.set("q", query);
      if (this.catalog.searchLanguage) params.set("lang", this.catalog.searchLanguage);
      if (this.catalog.searchSort && this.catalog.searchSort !== "relevance") params.set("sort", this.catalog.searchSort);
      if (this.catalog.readingTrack && !query && !params.has("lang") && !params.has("sort")) params.set("track", this.catalog.readingTrack);
      const hash = `#catalog${params.toString() ? `?${params.toString()}` : ""}`;
      if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
    }

    setApiStatus(online) {
      this.elements.apiStatusDot.classList.toggle("offline", !online);
      this.elements.apiStatusDot.dataset.tooltip = online ? "Gutendex connected" : "Gutendex unavailable";
    }

    handleSearchInput(event) {
      if (event.target.matches?.("[data-owner-filter]")) {
        this.owner.query = event.target.value;
        const table = document.querySelector("[data-owner-table]");
        if (table) table.innerHTML = this.ownerTableMarkup();
        return;
      }
      if (event.target.matches?.("[data-academic-search]")) {
        this.academic.query = event.target.value;
        this.refreshAcademicResults();
        return;
      }
      if (event.target !== this.elements.search) return;
      this.store.setSearchQuery(event.target.value);
      this.updateAutocomplete(event.target.value);
      if (!["store", "catalog", "dashboard", "bookmarks"].includes(this.router.current())) {
        this.router.navigate("catalog");
      }
      this.scheduleSearch(event.target.value);
    }

    handleChange(event) {
      const registerRole = event.target.closest('form[data-form="register"] select[name="role"]');
      if (registerRole) {
        const isLibrarian = this.normalizeAccountRole(registerRole.value) === "admin";
        const inviteField = document.querySelector("#register-invite-field");
        if (inviteField) inviteField.hidden = !isLibrarian;
        const libraryFields = document.querySelector("#register-library-fields");
        if (libraryFields) libraryFields.hidden = !isLibrarian;
        return;
      }
      const academicAvailable = event.target.closest("[data-academic-available]");
      if (academicAvailable) {
        this.academic.availableOnly = Boolean(academicAvailable.checked);
        this.refreshAcademicResults();
        return;
      }
      const academicReminders = event.target.closest("[data-academic-reminders]");
      if (academicReminders) {
        this.toggleAcademicReminders(academicReminders.checked);
        return;
      }
      const shareBaseInput = event.target.closest("[data-share-base]");
      if (shareBaseInput) {
        const normalized = this.store.saveShareBaseUrl(shareBaseInput.value);
        shareBaseInput.value = normalized;
        this.toast.show(normalized ? "Certificate share link saved." : "Certificate share link cleared. QR codes will use the text summary.", normalized ? "success" : "info", 4200);
        return;
      }
      const readerPreference = event.target.closest("[data-reader-pref]");
      if (readerPreference) {
        const key = readerPreference.dataset.readerPref;
        const value = ["theme", "layout"].includes(key)
          ? readerPreference.value
          : key === "autoRotate"
            ? Boolean(readerPreference.checked)
            : Number(readerPreference.value);
        this.store.saveReaderPreferences({ ...this.store.getReaderPreferences(), [key]: value });
        const output = readerPreference.closest(".settings-field")?.querySelector("output");
        if (output && (key === "fontSize" || key === "pdfZoom")) output.textContent = `${Math.round(value * 100)}%`;
        return;
      }
      const filter = event.target.closest("[data-catalog-filter]");
      if (!filter) return;
      this.catalog.readingTrack = "";
      if (filter.dataset.catalogFilter === "language") this.catalog.searchLanguage = filter.value;
      if (filter.dataset.catalogFilter === "sort") this.catalog.searchSort = filter.value;
      if (filter.dataset.catalogFilter === "availability") {
        this.catalog.availability = ["instant", "bundled"].includes(filter.value) ? filter.value : "";
        this.updateCatalogUrl();
        this.refreshView();
        return;
      }
      // Keep the address bar in step with the filter immediately, not only
      // when the network response lands.
      this.updateCatalogUrl();
      const query = this.store.state.preferences.searchQuery.trim();
      if (query) {
        this.runSearch(query);
      } else if (this.browseActive()) {
        this.runBrowse();
      } else {
        this.clearBrowseState();
        this.updateCatalogUrl();
        this.refreshView();
      }
    }

    handleKeyboard(event) {
      if (document.body.classList.contains("reader-mode")) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (this.openSearch) this.openSearch();
        else this.elements.search.focus();
      }
      if (event.key === "Escape" && document.activeElement === this.elements.search && this.elements.search.value) this.clearSearch();
    }

    handleImageError(event) {
      const image = event.target;
      if (!(image instanceof HTMLImageElement) || !image.matches("[data-cover-image]")) return;
      let sources = [];
      try {
        sources = JSON.parse(image.dataset.coverSrcs || "[]");
      } catch {
        sources = [];
      }
      // The first entry is the URL that just failed; try the next mirror.
      const remaining = sources.slice(1);
      if (remaining.length) {
        image.dataset.coverSrcs = JSON.stringify(remaining);
        image.hidden = false;
        image.classList.remove("is-loaded");
        image.src = remaining[0];
        return;
      }
      image.hidden = true;
      const sibling = image.nextElementSibling?.matches("[data-cover-fallback]") ? image.nextElementSibling : null;
      const fallback = sibling || image.closest(".cover-frame")?.querySelector("[data-cover-fallback]");
      if (fallback) fallback.hidden = false;
    }

    handleImageLoad(event) {
      const image = event.target;
      if (!(image instanceof HTMLImageElement) || !image.matches("[data-cover-image]")) return;
      if (!image.naturalWidth) return;
      image.classList.add("is-loaded");
      image.hidden = false;
    }

    handleStorageChange(event) {
      if (event.key !== Config.STATE_KEY || !this.store.reload()) return;
      this.elements.search.value = this.store.state.preferences.searchQuery;
      this.renderChrome();
      this.ensureDeviceSession();
      if (!this.router.current().startsWith("reader/")) this.refreshView();
    }

    handleClick(event) {
      if (!event.target.closest(".search-combobox")) this.closeAutocomplete();
      const trigger = event.target.closest("[data-action]");
      if (!trigger) return;
      event.preventDefault();
      const actions = {
        "toggle-theme": () => this.toggleUiTheme(),
        "surprise-me": () => this.surpriseMe(),
        "open-login": () => this.openLogin(),
        "open-register": () => this.openRegister(),
        "filter-hindi": () => this.filterHindi(trigger.dataset.category || "all"),
        "filter-track": () => this.filterReadingTrack(trigger.dataset.track || ""),
        "filter-academic-subject": () => this.filterAcademicSubject(trigger.dataset.subject || "all"),
      "scroll-section": () => this.scrollToSection(trigger.dataset.section),
        "clear-academic-filters": () => this.clearAcademicFilters(),
        "view-academic": () => this.openAcademicDetails(trigger.dataset.bookKey),
        "request-academic": () => this.openAcademicRequest(trigger.dataset.bookKey),
        "read-academic": () => this.readAcademicDigital(trigger.dataset.bookKey),
        "view-academic-ticket": () => this.openAcademicTicket(trigger.dataset.loanId),
        "cancel-academic-loan": () => this.cancelAcademicLoan(trigger.dataset.loanId),
        "return-academic-loan": () => this.markAcademicReturned(trigger.dataset.loanId),
        "approve-academic-loan": () => this.approveAcademicLoan(trigger.dataset.loanId),
        "reject-academic-loan": () => this.rejectAcademicLoan(trigger.dataset.loanId),
        "mark-academic-returned": () => this.markAcademicReturned(trigger.dataset.loanId),
        "renew-academic-loan": () => this.renewAcademicLoan(trigger.dataset.loanId),
        "remove-academic-book": () => this.confirmRemoveAcademicBook(trigger.dataset.bookKey),
        "confirm-remove-academic-book": () => this.removeAcademicBook(trigger.dataset.bookKey),
        "export-academic-records": () => this.exportAcademicRecords(),
        "print-academic-ticket": () => window.print(),
        "join-academic-library": () => this.openAcademicJoin(),
        "leave-academic-library": () => this.leaveAcademicLibrary(),
        "confirm-leave-academic-library": () => this.confirmLeaveAcademicLibrary(),
        "run-academic-reminders": () => this.runAcademicReminders(),
        "view-academic-reminders": () => this.openAcademicReminders(),
        "confirm-remove-academic-resource": () => this.removeAcademicResource(trigger.dataset.resourceId),
        "verify-academic-member": () => this.verifyAcademicMember(trigger.dataset.userId),
        "confirm-remove-academic-member": () => this.removeAcademicMember(trigger.dataset.userId),
        "export-academic-members": () => this.exportAcademicMembers(),
        "rotate-academic-code": () => this.rotateAcademicCode(),
        "clear-track": () => this.clearReadingTrack(),
        "browse-track": () => this.filterReadingTrack(trigger.dataset.track || ""),
        "edit-reading-goal": () => this.openReadingGoalDialog(),
        "filter-saved-status": () => this.filterSavedStatus(trigger.dataset.status || "all"),
        "apply-update": () => this.applyUpdate(),
        "dismiss-update": () => this.dismissUpdate(),
        "install-pwa": () => this.installPwa(),
        "check-backend": () => this.checkBackend(true),
        "owner-refresh": () => this.loadOwnerConsole(),
        "owner-export": () => this.downloadOwnerExport(),
        "view-owner-user": () => this.openOwnerRecord(trigger.dataset.userId),
        "download-owner-user": () => this.downloadOwnerUser(),
        "premium-backend-help": () => this.openPremiumBackendHelp(),
        "demo-login": () => this.demoLogin(trigger.dataset.role),
        "toggle-password": () => this.togglePasswordVisibility(),
        "open-forgot": () => this.openForgotPassword(),
        "forgot-send-otp": () => this.startOtpRecovery(),
        "forgot-resend-otp": () => this.resendOtp(),
        "forgot-back": () => this.openForgotPassword(),
        "copy-revealed-password": () => this.copyRevealedPassword(),
        "view-member-credentials": () => this.openMemberCredentials(trigger.dataset.userId),
        "select-suggestion": () => this.selectSuggestion(trigger.dataset.bookKey),
        "close-modal": () => this.modal.close(),
        "logout": () => this.logout(),
        "read-book": () => this.requestRead(trigger.dataset.bookKey),
        "view-book": () => this.openBookDetails(trigger.dataset.bookKey),
        "toggle-save": () => this.toggleSaved(trigger.dataset.bookKey),
        "buy-plan": () => this.openCheckout(trigger.dataset.plan, null, trigger.dataset.voucherCode || ""),
        "buy-single": () => this.openCheckout("single", trigger.dataset.bookKey, trigger.dataset.voucherCode || ""),
        "apply-voucher": () => {
          const form = trigger.closest("form");
          if (form) this.applyCheckoutVoucher(form);
        },
        "retry-api": () => this.loadLiveShelves(),
        "retry-search": () => this.runSearch(this.store.state.preferences.searchQuery),
        "retry-browse": () => this.runBrowse(),
        "clear-catalog-filters": () => this.resetCatalogFilters(),
        "clear-search": () => this.clearSearch(),
        "load-more": () => this.loadMoreResults(),
        "view-certificate": () => this.openCertificate(trigger.dataset.certificateId || null),
        "print-certificate": () => window.print(),
        "view-badge": () => this.openBadge(trigger.dataset.badgeId),
        "print-badge": () => window.print(),
        "use-voucher": () => this.openPremiumForCertificate(trigger.dataset.certificateId),
        "copy-verify-link": () => this.copyVerifyLink(trigger.dataset.certificateId),
        "download-qr": () => this.downloadCertificateQr(trigger.dataset.certificateId),
        "revoke-device": () => this.revokeDevice(trigger.dataset.sessionId),
        "delete-custom-book": () => this.confirmDeleteCustomBook(trigger.dataset.bookKey),
        "confirm-delete-custom-book": () => this.deleteCustomBook(trigger.dataset.bookKey),
        "request-reset": () => this.requestReset(),
        "confirm-reset": () => this.confirmReset()
      };
      actions[trigger.dataset.action]?.();
    }

    async handleSubmit(event) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (form.dataset.form === "login") {
        event.preventDefault();
        await this.submitLogin(form);
      }
      if (form.dataset.form === "register") {
        event.preventDefault();
        await this.submitRegister(form);
      }
      if (form.dataset.form === "forgot-email") {
        event.preventDefault();
        await this.submitForgotEmail(form);
      }
      if (form.dataset.form === "forgot-question") {
        event.preventDefault();
        await this.submitForgotAnswer(form);
      }
      if (form.dataset.form === "forgot-otp") {
        event.preventDefault();
        await this.submitForgotOtp(form);
      }
      if (form.dataset.form === "pdf-upload") {
        event.preventDefault();
        await this.uploadPdf(form);
      }
      if (form.dataset.form === "checkout") {
        event.preventDefault();
        await this.submitCheckout(form);
      }
      if (form.dataset.form === "search-feedback") {
        event.preventDefault();
        this.submitSearchFeedback(form);
      }
      if (form.dataset.form === "reading-goal") {
        event.preventDefault();
        this.submitReadingGoal(form);
      }
      if (form.dataset.form === "academic-request") {
        event.preventDefault();
        await this.submitAcademicRequest(form);
      }
      if (form.dataset.form === "academic-publish") {
        event.preventDefault();
        await this.submitAcademicPublish(form);
      }
      if (form.dataset.form === "academic-profile") {
        event.preventDefault();
        await this.submitAcademicProfile(form);
      }
      if (form.dataset.form === "academic-join") {
        event.preventDefault();
        await this.submitAcademicJoin(form);
      }
      if (form.dataset.form === "academic-resource") {
        event.preventDefault();
        await this.submitAcademicResource(form);
      }
      if (form.dataset.form === "library-profile") {
        event.preventDefault();
        await this.submitLibraryProfile(form);
      }
    }

    submitSearchFeedback(form) {
      const data = new FormData(form);
      const entry = {
        id: `feedback-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        query: String(data.get("query") || "").trim().slice(0, 180),
        book: String(data.get("book") || "").trim().slice(0, 1200),
        idea: String(data.get("idea") || "").trim().slice(0, 1200),
        createdAt: new Date().toISOString()
      };
      if (!entry.book && !entry.idea) {
        this.toast.show("Add a book name or an idea first — both fields are optional, not both at once.", "info", 4200);
        form.querySelector("textarea")?.focus();
        return;
      }
      try {
        const key = "scholarscroll-search-feedback-v1";
        const stored = JSON.parse(window.localStorage.getItem(key) || "[]");
        const list = Array.isArray(stored) ? stored : [];
        list.push(entry);
        window.localStorage.setItem(key, JSON.stringify(list.slice(-60)));
      } catch {
        this.toast.show("Your device blocked local storage, so the note could not be saved.", "error", 5000);
        return;
      }
      form.reset();
      const note = form.querySelector(".feedback-note");
      if (note) note.textContent = "Saved on this device. Thank you — we will use it to shape the next shelf.";
      this.toast.show("Thank you! Your feedback is saved.", "success", 5200);
    }

    resetCatalogFilters() {
      this.catalog.searchLanguage = "";
      this.catalog.searchSort = "relevance";
      this.catalog.availability = "";
      this.clearBrowseState();
      this.updateCatalogUrl();
      this.refreshView();
      this.elements.search.focus();
    }

    clearBrowseState() {
      this.browseController?.abort();
      this.catalog.browseResults = [];
      this.catalog.browseCount = 0;
      this.catalog.browsePage = 1;
      this.catalog.browseHasMore = false;
      this.catalog.browseLoading = false;
      this.catalog.browseLoadingMore = false;
      this.catalog.browseError = null;
      this.catalog.browseNotice = "";
      this.catalog.browseLanguage = "";
    }

    clearSearch() {
      this.elements.search.value = "";
      this.store.setSearchQuery("");
      this.debouncedApiSearch.cancel();
      this.searchController?.abort();
      this.catalog.searchResults = [];
      this.catalog.searchCount = 0;
      this.catalog.searchPage = 1;
      this.catalog.searchHasMore = false;
      this.catalog.loadingSearch = false;
      this.catalog.loadingMore = false;
      this.catalog.searchError = null;
      this.closeAutocomplete();
      this.updateCatalogUrl();
      if (this.browseActive()) {
        this.runBrowse();
      } else {
        this.clearBrowseState();
        this.refreshView();
      }
      this.elements.search.focus();
    }

    passwordToggleIcons() {
      return `<svg class="eye-open" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.4 12s3.5-7 9.6-7 9.6 7 9.6 7-3.5 7-9.6 7-9.6-7-9.6-7Z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-off" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18"/><path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.1 0 9.6 7 9.6 7a17.7 17.7 0 0 1-3.2 4.2"/><path d="M6.6 6.6C3.8 8.5 2.4 12 2.4 12s3.5 7 9.6 7a10.7 10.7 0 0 0 5.4-1.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>`;
    }

    authRoleOptions(selected = "student") {
      const role = this.normalizeAccountRole(selected);
      return [
        `<option value="student" ${role === "student" ? "selected" : ""}>Student reader</option>`,
        `<option value="admin" ${role === "admin" ? "selected" : ""}>Administrator / Librarian</option>`
      ].join("");
    }

    normalizeAccountRole(role) {
      return ["admin", "owner"].includes(role) ? "admin" : "student";
    }

    libraryTypeOptions(selected = "college") {
      const current = normalizeLibraryType(selected) || "college";
      return LIBRARY_TYPE_OPTIONS.map(([value, label]) => (
        `<option value="${value}" ${value === current ? "selected" : ""}>${escapeHTML(label)}</option>`
      )).join("");
    }

    applyPasswordVisibility() {
      const visible = Boolean(this.passwordVisible);
      document.querySelectorAll(".auth-form .password-field input").forEach((input) => {
        input.type = visible ? "text" : "password";
      });
      document.querySelectorAll(".auth-form [data-action='toggle-password']").forEach((button) => {
        button.setAttribute("aria-pressed", String(visible));
        button.setAttribute("aria-label", visible ? "Hide password" : "Show password");
        button.title = visible ? "Hide password" : "Show password";
      });
    }

    togglePasswordVisibility() {
      this.passwordVisible = !this.passwordVisible;
      try {
        sessionStorage.setItem("scholarscroll-password-visible", this.passwordVisible ? "1" : "0");
      } catch { /* private mode */ }
      this.applyPasswordVisibility();
      document.querySelector(".auth-form .password-field input")?.focus({ preventScroll: true });
    }

    authQuestionOptions(selected = "") {
      return AUTH_QUESTIONS.map((question) => (
        `<option value="${escapeHTML(question)}" ${question === selected ? "selected" : ""}>${escapeHTML(question)}</option>`
      )).join("");
    }

    authQuestionFor(account) {
      return account?.securityQuestion || AUTH_QUESTIONS[1];
    }

    stopAuthTimers() {
      window.clearInterval(this.recoveryTimer);
      window.clearInterval(this.passwordRevealTimer);
      this.recoveryTimer = null;
      this.passwordRevealTimer = null;
    }

    resetRecoveryState() {
      this.stopAuthTimers();
      this.recoveryMode = "local";
      this.recoveryEmail = "";
      this.recoveryServerOtp = null;
    }

    openLogin() {
      this.resetRecoveryState();
      const server = Boolean(this.backend?.available);
      this.modal.open(`
        <div class="login-layout">
          <div class="login-intro"><span class="login-mark">S</span><p class="page-kicker">Member access</p><h2 id="dialog-title">Continue your reading</h2><p>Sign in to open books, save progress, write notes, and use offline reading.</p></div>
          <form class="auth-form" data-form="login">
            <label>Email address<input class="form-control" name="email" type="email" autocomplete="username" placeholder="you@example.com" required></label>
            <label>Password<span class="password-field"><input class="form-control" name="password" type="password" autocomplete="current-password" placeholder="Enter password" required><button class="password-toggle" type="button" data-action="toggle-password" aria-label="Show password" aria-pressed="false">${this.passwordToggleIcons()}</button></span></label>
            <p class="form-error" id="login-error" role="alert"></p>
            <button class="button" type="submit">Sign in</button>
            <div class="auth-links">
              <button class="auth-link" type="button" data-action="open-forgot">Forgot password?</button>
              <button class="auth-link" type="button" data-action="open-register">New User? Sign In</button>
            </div>
            <p class="auth-hint">${server
              ? "Accounts, purchases, vouchers and the two-device limit are checked by the ScholarScroll server."
              : "Accounts created on this device work offline. You can also sign up right here in local demo mode."}</p>
          </form>
        </div>
      `, "input[name='email']");
      this.applyPasswordVisibility();
    }

    openRegister() {
      this.stopAuthTimers();
      const server = Boolean(this.backend?.available);
      this.modal.open(`
        <div class="login-layout">
          <div class="login-intro"><span class="login-mark">S</span><p class="page-kicker">New member</p><h2 id="dialog-title">Create your account</h2><p>Choose a security question now. It is the first step if you ever forget your password.</p></div>
          <form class="auth-form" data-form="register">
            <label>Your name<input class="form-control" name="name" type="text" autocomplete="name" maxlength="80" placeholder="Your name" required></label>
            <label>Email address<input class="form-control" name="email" type="email" autocomplete="username" maxlength="160" placeholder="you@example.com" required></label>
            <label>Password<span class="password-field"><input class="form-control" name="password" type="password" autocomplete="new-password" minlength="8" placeholder="At least 8 characters" required><button class="password-toggle" type="button" data-action="toggle-password" aria-label="Show password" aria-pressed="false">${this.passwordToggleIcons()}</button></span></label>
            <label>Sign up as<select class="form-control" name="role">${this.authRoleOptions()}</select></label>
            <label id="register-invite-field" hidden>Librarian invite code<input class="form-control" name="inviteCode" type="text" autocomplete="off" maxlength="120" placeholder="Provided by the library owner"><small class="field-hint">Required to create a librarian account on a public server.</small></label>
            <div id="register-library-fields" class="auth-library-fields" hidden>
              <label>Library type<select class="form-control" name="libraryType">${this.libraryTypeOptions()}</select></label>
              <label>Library or institution name<input class="form-control" name="libraryName" type="text" maxlength="120" placeholder="e.g. City College Library"></label>
              <label>Library connect code<input class="form-control" name="libraryCode" type="text" maxlength="30" autocomplete="off" placeholder="2-30 letters, digits or dashes"><small class="field-hint">Students use this code to connect to your library. It is separate from your login password.</small></label>
              <label>Library contact<input class="form-control" name="libraryContact" type="text" maxlength="120" placeholder="Email address or phone number"></label>
              <label>Library location<input class="form-control" name="libraryLocation" type="text" maxlength="120" placeholder="City, campus or building"></label>
            </div>
            <label>Security question<select class="form-control" name="securityQuestion">${this.authQuestionOptions()}</select></label>
            <label>Your answer<input class="form-control" name="securityAnswer" type="text" autocomplete="off" maxlength="120" placeholder="Only you should know this" required><small class="field-hint">Answers are not case-sensitive. This is only used for password recovery.</small></label>
            <p class="form-error" id="register-error" role="alert"></p>
            <button class="button" type="submit">Create account</button>
            <button class="button button-secondary" type="button" data-action="open-login">Back to sign in</button>
            <p class="auth-hint">${server
              ? "Registration is handled by the Python/SQLite server. Your recovery answer is stored as a hash."
              : "The server is offline, so this account will be saved securely in this browser."}</p>
          </form>
        </div>
      `, "input[name='name']");
      this.applyPasswordVisibility();
    }

    openForgotPassword() {
      this.resetRecoveryState();
      this.modal.open(`
        <div class="login-layout">
          <div class="login-intro"><span class="login-mark">?</span><p class="page-kicker">Account recovery</p><h2 id="dialog-title">Forgot your password?</h2><p>First verify your security answer. If that fails, you can send a one-time code to your registered email.</p></div>
          <form class="auth-form" data-form="forgot-email">
            <label>Email address<input class="form-control" name="email" type="email" autocomplete="username" placeholder="you@example.com" required></label>
            <p class="form-error" id="forgot-email-error" role="alert"></p>
            <button class="button" type="submit">Continue</button>
            <button class="button button-secondary" type="button" data-action="open-login">Back to sign in</button>
            <p class="auth-hint">We never reveal a password until your identity is confirmed.</p>
          </form>
        </div>
      `, "input[name='email']");
    }

    openSecurityQuestion(account, message = "") {
      this.stopAuthTimers();
      this.recoveryEmail = account.email;
      const question = this.authQuestionFor(account);
      this.modal.open(`
        <div class="login-layout">
          <div class="login-intro"><span class="login-mark">Q</span><p class="page-kicker">Security question</p><h2 id="dialog-title">Confirm it is you</h2><p>Answer the question saved with <b>${escapeHTML(account.email)}</b>. A correct answer signs you in and reveals your password for five seconds.</p></div>
          <form class="auth-form" data-form="forgot-question">
            <input type="hidden" name="email" value="${escapeHTML(account.email)}">
            <div class="recovery-question"><span>Your question</span><strong>${escapeHTML(question)}</strong></div>
            <label>Your answer<input class="form-control" name="securityAnswer" type="text" autocomplete="off" maxlength="120" placeholder="Type your answer" required></label>
            <p class="auth-status" id="forgot-question-status" role="status">${escapeHTML(message)}</p>
            <p class="form-error" id="forgot-question-error" role="alert"></p>
            <button class="button" type="submit">Answer and sign in</button>
            <button class="button button-secondary" type="button" data-action="forgot-send-otp">Send OTP to my email instead</button>
            <button class="button button-secondary" type="button" data-action="forgot-back">Use a different account</button>
          </form>
        </div>
      `, "input[name='securityAnswer']");
    }

    setRecoveryError(message) {
      const element = document.querySelector("#forgot-otp-error, #forgot-question-error, #forgot-email-error");
      if (element) element.textContent = message;
      else this.toast.show(message, "error", 6000);
    }

    serverOtpState(payload) {
      const expiresAt = Date.parse(payload?.expiresAt || "");
      return {
        sentCount: Number(payload?.sentCount) || 0,
        remaining: Number(payload?.remaining) || 0,
        expiresAt: Number.isFinite(expiresAt) ? expiresAt : Date.now() + 3 * 60 * 1000,
        lastSentAt: Date.now(),
        delivery: payload?.delivery || "",
        demoCode: payload?.otp ? String(payload.otp) : ""
      };
    }

    async submitForgotEmail(form) {
      const error = form.querySelector("#forgot-email-error");
      const submit = form.querySelector("button[type='submit']");
      const email = String(new FormData(form).get("email") || "").trim().toLowerCase();
      if (error) error.textContent = "";
      if (!email) return;
      if (submit) { submit.disabled = true; submit.textContent = "Checking…"; }
      try {
        if (this.backend?.available) {
          try {
            const serverAccount = await this.backend.recoveryQuestion(email);
            this.stopAuthTimers();
            this.recoveryMode = "server";
            this.recoveryEmail = email;
            this.recoveryServerOtp = null;
            if (serverAccount?.hasSecurityQuestion === false) {
              await this.startOtpRecovery({
                message: "This account has no security question saved, so we sent a one-time code to your email instead."
              });
              return;
            }
            this.openSecurityQuestion({
              email,
              securityQuestion: serverAccount?.securityQuestion || ""
            });
            return;
          } catch (serverError) {
            if (serverError?.code === "account_locked") {
              this.showRecoveryLock({ email });
              return;
            }
            if (serverError?.status === 429) {
              if (error) error.textContent = serverError.message;
              return;
            }
            // 404 means the account is local-only (or does not exist); a
            // network failure means the device mirror is all we have.
            if (serverError?.status !== 404 && serverError?.status !== null) {
              if (error) error.textContent = serverError.message;
              return;
            }
          }
        }
        this.stopAuthTimers();
        this.recoveryMode = "local";
        this.recoveryEmail = email;
        const account = this.auth.findAccount(email);
        if (!account) {
          if (error) error.textContent = "No ScholarScroll account uses that email address.";
          return;
        }
        if (this.store.accountLockedUntil(account.email)) {
          this.showRecoveryLock(account);
          return;
        }
        const record = this.store.authRecoveryFor(account.email);
        // A reader who already failed once (or already has an OTP) should not be
        // asked the same question again: the next request goes straight to a
        // one-time code, as the recovery policy promises.
        if ((Number(record.failedAttempts) || 0) > 0 || (Number(record.otpSentCount) || 0) > 0) {
          await this.startOtpRecovery({ force: true, message: "You already tried this account. A one-time code is being used instead." });
          return;
        }
        this.openSecurityQuestion(account);
      } finally {
        if (submit) { submit.disabled = false; submit.textContent = "Continue"; }
      }
    }

    recordAuthFailure(email) {
      let locked = false;
      this.store.updateAuthRecovery(email, (record) => {
        record.failedAttempts = (Number(record.failedAttempts) || 0) + 1;
        if (record.failedAttempts >= AUTH_MAX_FAILURES) {
          record.lockedUntil = Date.now() + AUTH_LOCK_MS;
          locked = true;
        }
      });
      return locked;
    }

    lockRecovery(email) {
      this.store.updateAuthRecovery(email, (record) => {
        record.failedAttempts = Math.max(Number(record.failedAttempts) || 0, AUTH_MAX_FAILURES);
        record.lockedUntil = Date.now() + AUTH_LOCK_MS;
      });
    }

    async submitForgotAnswer(form) {
      const error = form.querySelector("#forgot-question-error");
      const status = form.querySelector("#forgot-question-status");
      const email = this.recoveryEmail || String(new FormData(form).get("email") || "").trim().toLowerCase();
      const answer = new FormData(form).get("securityAnswer");
      const submit = form.querySelector("button[type='submit']");
      if (error) error.textContent = "";
      if (this.recoveryMode === "server") {
        if (submit) { submit.disabled = true; submit.textContent = "Checking…"; }
        try {
          const result = await this.backend.recoveryVerify({ email, securityAnswer: String(answer || "") });
          await this.completeServerRecovery(result, email);
        } catch (recoveryError) {
          if (recoveryError?.code === "account_locked") {
            this.showRecoveryLock({ email });
            return;
          }
          if (error) error.textContent = recoveryError?.message || "Your answer could not be verified. Try again.";
          if (submit) { submit.disabled = false; submit.textContent = "Answer and sign in"; }
        }
        return;
      }
      const account = this.auth.findAccount(email);
      if (!account || this.store.accountLockedUntil(email)) {
        if (account) this.showRecoveryLock(account);
        else if (error) error.textContent = "This account is no longer available.";
        return;
      }
      submit.disabled = true;
      submit.textContent = "Checking…";
      try {
        const matches = await this.auth.verifySecurityAnswer(account, answer);
        if (!matches) {
          const locked = this.recordAuthFailure(email);
          if (locked) {
            this.showRecoveryLock(account);
            return;
          }
          submit.disabled = false;
          submit.textContent = "Answer and sign in";
          await this.startOtpRecovery({ force: true, message: "That answer did not match. A one-time code has been sent to your registered email instead." });
          return;
        }
        await this.signInFromRecovery(account);
      } catch (recoveryError) {
        if (error) error.textContent = recoveryError.message;
        submit.disabled = false;
        submit.textContent = "Answer and sign in";
      }
    }

    generateOtp() {
      if (window.crypto?.getRandomValues) {
        const values = new Uint32Array(1);
        window.crypto.getRandomValues(values);
        return String(100000 + (values[0] % 900000));
      }
      return String(Math.floor(100000 + Math.random() * 900000));
    }

    issueOtp(email, { force = false } = {}) {
      const now = Date.now();
      let result = {};
      this.store.updateAuthRecovery(email, (record) => {
        if (Number(record.lockedUntil) > now) {
          result = { locked: true };
          return;
        }
        if (!force && record.otp && Number(record.otp.expiresAt) > now) {
          result = { record: { ...record }, reused: true };
          return;
        }
        const sentCount = Number(record.otpSentCount) || 0;
        if (sentCount >= 3) {
          record.failedAttempts = Math.max(Number(record.failedAttempts) || 0, AUTH_MAX_FAILURES);
          record.lockedUntil = now + AUTH_LOCK_MS;
          result = { locked: true };
          return;
        }
        const lastSent = Number(record.otpLastSentAt) || 0;
        if (force && lastSent && now - lastSent < 30 * 1000) {
          result = { cooldown: Math.ceil((30 * 1000 - (now - lastSent)) / 1000) };
          return;
        }
        record.otp = { code: this.generateOtp(), createdAt: now, expiresAt: now + 3 * 60 * 1000 };
        record.otpSentCount = sentCount + 1;
        record.otpLastSentAt = now;
        record.otpAttempts = 0;
        result = { record: { ...record }, sent: true };
      });
      return result;
    }

    async requestServerOtp(message = "") {
      const email = this.recoveryEmail;
      if (!email) {
        this.openForgotPassword();
        return;
      }
      if (!this.backend?.available) {
        this.setRecoveryError("The ScholarScroll server is not reachable right now. Check your connection and try again.");
        return;
      }
      try {
        const payload = await this.backend.recoveryRequestOtp(email);
        this.recoveryServerOtp = this.serverOtpState(payload);
        this.openServerOtpStep(message || `A one-time code has been sent to ${email}.`);
      } catch (otpError) {
        if (otpError?.code === "account_locked") {
          this.showRecoveryLock({ email });
          return;
        }
        this.setRecoveryError(otpError?.message || "The one-time code could not be sent. Try again later.");
      }
    }

    openServerOtpStep(message) {
      this.stopAuthTimers();
      const email = this.recoveryEmail;
      const state = this.recoveryServerOtp || {};
      const remainingSec = Math.max(0, Math.ceil(((Number(state.expiresAt) || 0) - Date.now()) / 1000));
      const left = Number(state.remaining) || 0;
      const secondsLeft = this.formatSeconds(remainingSec);
      const demoBox = state.demoCode ? `
            <div class="otp-demo-box" id="otp-demo-box">
              <span>Local test inbox · ${escapeHTML(email)}</span>
              <strong data-otp-code>${escapeHTML(state.demoCode)}</strong>
              <small data-otp-expiry>Valid for ${secondsLeft}</small>
            </div>` : "";
      this.modal.open(`
        <div class="login-layout">
          <div class="login-intro recovery-intro"><span class="login-mark">OTP</span><p class="page-kicker">One-time code</p><h2 id="dialog-title">Check your inbox</h2><p>We sent a 6-digit code to <b>${escapeHTML(email)}</b>. It expires in <b data-otp-expiry>${secondsLeft}</b>.</p><p class="auth-hint">Enter the code from the email. You can request ${left} more ${pluralize(left, "code")} at 30-second intervals. If it is missing, check your spam folder.</p></div>
          <form class="auth-form" data-form="forgot-otp">
            <input type="hidden" name="email" value="${escapeHTML(email)}">
            ${demoBox}
            <p class="auth-status">${escapeHTML(message || "")}</p>
            <label>Enter the 6-digit code<input class="form-control" name="otp" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="000000" required></label>
            <p class="form-error" id="forgot-otp-error" role="alert"></p>
            <button class="button" type="submit">Verify and sign in</button>
            <button class="button button-secondary" type="button" id="forgot-resend" data-action="forgot-resend-otp">Send another code${left > 0 ? ` (${left} left)` : ""}</button>
            <button class="button button-secondary" type="button" data-action="forgot-back">Use a different account</button>
          </form>
        </div>
      `, "input[name='otp']");
      this.startServerRecoveryClock();
    }

    startServerRecoveryClock() {
      window.clearInterval(this.recoveryTimer);
      const tick = () => {
        const state = this.recoveryServerOtp || {};
        const remaining = Math.max(0, Math.ceil(((Number(state.expiresAt) || 0) - Date.now()) / 1000));
        document.querySelectorAll("[data-otp-expiry]").forEach((element) => {
          element.textContent = remaining > 0 ? (element.tagName === "SMALL" ? `Valid for ${this.formatSeconds(remaining)}` : this.formatSeconds(remaining)) : "Expired";
        });
        const box = document.querySelector("#otp-demo-box");
        if (box) box.classList.toggle("is-expired", remaining <= 0);
        const resend = document.querySelector("#forgot-resend");
        if (resend) {
          const left = Number(state.remaining) || 0;
          const cooldown = Math.max(0, Math.ceil((30 * 1000 - (Date.now() - (Number(state.lastSentAt) || 0))) / 1000));
          resend.disabled = left <= 0 || cooldown > 0;
          resend.textContent = left <= 0 ? "No more codes available" : cooldown > 0 ? `Send another code in ${cooldown}s` : `Send another code (${left} left)`;
        }
      };
      tick();
      this.recoveryTimer = window.setInterval(tick, 1000);
    }

    async startOtpRecovery({ force = true, message = "" } = {}) {
      if (this.recoveryMode === "server") {
        await this.requestServerOtp(message);
        return;
      }
      const email = this.recoveryEmail;
      const account = this.auth.findAccount(email);
      if (!account) {
        this.openForgotPassword();
        return;
      }
      if (this.store.accountLockedUntil(email)) {
        this.showRecoveryLock(account);
        return;
      }
      const outcome = this.issueOtp(email, { force });
      if (outcome.locked) {
        this.showRecoveryLock(account);
        return;
      }
      if (outcome.cooldown) {
        const active = this.store.authRecoveryFor(email);
        if (active.otp && Number(active.otp.expiresAt) > Date.now()) {
          this.openOtpStep(account, active, "A code is already active. You can request another after the cooldown.");
          return;
        }
        const status = document.querySelector("#forgot-question-status") || document.querySelector("#forgot-email-error");
        if (status) status.textContent = `Please wait ${outcome.cooldown} seconds before requesting another code.`;
        return;
      }
      const record = outcome.record || this.store.authRecoveryFor(email);
      this.openOtpStep(account, record, message || "A one-time code has been sent to your registered email.");
    }

    openOtpStep(account, record, message) {
      this.stopAuthTimers();
      this.recoveryEmail = account.email;
      const otp = record.otp || {};
      const remaining = Math.max(0, Math.ceil(((Number(otp.expiresAt) || 0) - Date.now()) / 1000));
      const sentCount = Number(record.otpSentCount) || 0;
      const secondsLeft = this.formatSeconds(remaining);
      const resendLeft = Math.max(0, 3 - sentCount);
      this.modal.open(`
        <div class="login-layout">
          <div class="login-intro recovery-intro"><span class="login-mark">OTP</span><p class="page-kicker">One-time code</p><h2 id="dialog-title">Check your inbox</h2><p>We sent a 6-digit code to <b>${escapeHTML(account.email)}</b>. It expires in <b data-otp-expiry>${secondsLeft}</b>.</p><p class="auth-hint">For this demo the same code is shown below. You can request ${resendLeft} more ${pluralize(resendLeft, "code")} at 30-second intervals.</p></div>
          <form class="auth-form" data-form="forgot-otp">
            <input type="hidden" name="email" value="${escapeHTML(account.email)}">
            <div class="otp-demo-box" id="otp-demo-box">
              <span>Demo email inbox · ${escapeHTML(account.email)}</span>
              <strong data-otp-code>${escapeHTML(otp.code || "------")}</strong>
              <small data-otp-expiry>Valid for ${secondsLeft}</small>
            </div>
            <p class="auth-status">${escapeHTML(message || "")}</p>
            <label>Enter the 6-digit code<input class="form-control" name="otp" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="000000" required></label>
            <p class="form-error" id="forgot-otp-error" role="alert"></p>
            <button class="button" type="submit">Verify and sign in</button>
            <button class="button button-secondary" type="button" id="forgot-resend" data-action="forgot-resend-otp" ${resendLeft <= 0 ? "disabled" : ""}>Send another code${resendLeft > 0 ? ` (${resendLeft} left)` : ""}</button>
            <button class="button button-secondary" type="button" data-action="forgot-back">Use a different account</button>
          </form>
        </div>
      `, "input[name='otp']");
      this.startRecoveryClock(account);
    }

    formatSeconds(totalSeconds) {
      const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
      return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
    }

    startRecoveryClock(account) {
      window.clearInterval(this.recoveryTimer);
      const tick = () => {
        const record = this.store.authRecoveryFor(account.email);
        const otp = record.otp || {};
        const remaining = Math.max(0, Math.ceil(((Number(otp.expiresAt) || 0) - Date.now()) / 1000));
        document.querySelectorAll("[data-otp-expiry]").forEach((element) => {
          element.textContent = remaining > 0 ? (element.tagName === "SMALL" ? `Valid for ${this.formatSeconds(remaining)}` : this.formatSeconds(remaining)) : "Expired";
        });
        const box = document.querySelector("#otp-demo-box");
        if (box) box.classList.toggle("is-expired", remaining <= 0);
        const resend = document.querySelector("#forgot-resend");
        if (resend) {
          const sentCount = Number(record.otpSentCount) || 0;
          const cooldown = Math.max(0, Math.ceil((30 * 1000 - (Date.now() - (Number(record.otpLastSentAt) || 0))) / 1000));
          const left = Math.max(0, 3 - sentCount);
          resend.disabled = left <= 0 || cooldown > 0;
          resend.textContent = left <= 0 ? "No more codes available" : cooldown > 0 ? `Send another code in ${cooldown}s` : `Send another code (${left} left)`;
        }
        if (this.store.accountLockedUntil(account.email)) {
          window.clearInterval(this.recoveryTimer);
          this.recoveryTimer = null;
          this.showRecoveryLock(account);
        }
      };
      tick();
      this.recoveryTimer = window.setInterval(tick, 1000);
    }

    async resendOtp() {
      if (this.recoveryMode === "server") {
        const state = this.recoveryServerOtp || {};
        const cooldown = Math.max(0, Math.ceil((30 * 1000 - (Date.now() - (Number(state.lastSentAt) || 0))) / 1000));
        const error = document.querySelector("#forgot-otp-error");
        if (cooldown > 0) {
          if (error) error.textContent = `Please wait ${cooldown} seconds before requesting another code.`;
          return;
        }
        if ((Number(state.remaining) || 0) <= 0) {
          if (error) error.textContent = "No more codes are available for this account today.";
          return;
        }
        await this.requestServerOtp("A new one-time code has been sent to your registered email.");
        return;
      }
      const email = this.recoveryEmail;
      const account = this.auth.findAccount(email);
      if (!account) return;
      if (this.store.accountLockedUntil(email)) {
        this.showRecoveryLock(account);
        return;
      }
      const outcome = this.issueOtp(email, { force: true });
      if (outcome.locked) {
        this.showRecoveryLock(account);
        return;
      }
      if (outcome.cooldown) {
        const error = document.querySelector("#forgot-otp-error");
        if (error) error.textContent = `Please wait ${outcome.cooldown} seconds before requesting another code.`;
        return;
      }
      const record = outcome.record || this.store.authRecoveryFor(email);
      this.openOtpStep(account, record, "A new one-time code has been sent to your registered email.");
    }

    async submitForgotOtp(form) {
      const error = form.querySelector("#forgot-otp-error");
      const email = this.recoveryEmail || String(new FormData(form).get("email") || "").trim().toLowerCase();
      const entered = String(new FormData(form).get("otp") || "").trim();
      if (error) error.textContent = "";
      if (this.recoveryMode === "server") {
        const submit = form.querySelector("button[type='submit']");
        if (submit) { submit.disabled = true; submit.textContent = "Verifying…"; }
        try {
          const result = await this.backend.recoveryVerifyOtp({ email, otp: entered });
          await this.completeServerRecovery(result, email);
        } catch (verifyError) {
          if (verifyError?.code === "account_locked") {
            this.showRecoveryLock({ email });
            return;
          }
          if (error) error.textContent = verifyError?.message || "That code could not be verified. Request another one.";
          if (submit) { submit.disabled = false; submit.textContent = "Verify and sign in"; }
        }
        return;
      }
      const account = this.auth.findAccount(email);
      if (!account) {
        if (error) error.textContent = "This account is no longer available.";
        return;
      }
      if (this.store.accountLockedUntil(email)) {
        this.showRecoveryLock(account);
        return;
      }
      const record = this.store.authRecoveryFor(email);
      const otp = record.otp || {};
      if (!otp.code || Date.now() > Number(otp.expiresAt)) {
        if (error) error.textContent = "That code has expired. Request another one.";
        return;
      }
      if (entered !== String(otp.code)) {
        const attempts = (Number(record.otpAttempts) || 0) + 1;
        const locked = this.recordAuthFailure(email);
        this.store.updateAuthRecovery(email, (next) => {
          next.otpAttempts = attempts;
          if (attempts >= 3) {
            next.failedAttempts = Math.max(Number(next.failedAttempts) || 0, AUTH_MAX_FAILURES);
            next.lockedUntil = Date.now() + AUTH_LOCK_MS;
          }
        });
        if (locked || attempts >= 3) {
          this.showRecoveryLock(account);
          return;
        }
        if (error) error.textContent = `That code is not correct. ${3 - attempts} ${pluralize(3 - attempts, "attempt")} left.`;
        return;
      }
      try {
        await this.signInFromRecovery(account);
      } catch (recoveryError) {
        if (error) error.textContent = recoveryError.message;
      }
    }

    showRecoveryLock(account) {
      this.stopAuthTimers();
      this.modal.open(`
        <div class="recovery-lock" role="alert">
          <span class="recovery-lock-mark" aria-hidden="true">!</span>
          <p class="page-kicker">Account temporarily locked</p>
          <h2 id="dialog-title">Too many invalid attempts</h2>
          <p>${escapeHTML(AUTH_LOCK_MESSAGE)}</p>
          <div class="button-row">
            <button class="button" type="button" data-action="open-login">Back to sign in</button>
            <button class="button button-secondary" type="button" data-action="close-modal">Close</button>
          </div>
          <p class="auth-hint">Signed in on another device? Your librarian can read the saved password from the member record.</p>
        </div>
      `, "[data-action='open-login']");
    }

    async completeServerRecovery(result, email) {
      const password = String(result?.password || "");
      const serverUser = result?.user || {};
      if (!password) {
        throw new Error("The saved password is unavailable on the server. Ask your librarian for help.");
      }
      const loginResult = await this.backend.login({
        email,
        password,
        deviceId: this.store.deviceId(),
        deviceLabel: this.store.deviceLabel()
      });
      const user = loginResult.user || serverUser;
      this.store.clearAuthRecovery(email);
      try {
        const passwordHash = await this.auth.hash(password);
        this.store.addLocalAccount({
          ...user,
          passwordHash,
          securityQuestion: user.securityQuestion || this.authQuestionFor({}),
          securityAnswerHash: "",
          recoveryPassword: password,
          server: true
        });
      } catch {
        /* The server session is authoritative; the local mirror is best effort. */
      }
      const signedIn = this.enterServerSession(loginResult);
      this.finishSignIn(signedIn, { server: true, evicted: loginResult.evictedDevices });
      this.recoveryMode = "local";
      this.recoveryServerOtp = null;
      this.showRecoveredPassword(password, signedIn);
    }

    async signInFromRecovery(account) {
      const password = account.recoveryPassword || account.demoPassword || "";
      if (!password) {
        throw new Error("This account was created on the library server. Ask your librarian to share the saved password.");
      }
      let serverResult = null;
      if (account.server && this.backend?.available) {
        try {
          serverResult = await this.backend.login({
            email: account.email,
            password,
            deviceId: this.store.deviceId(),
            deviceLabel: this.store.deviceLabel()
          });
        } catch (serverError) {
          if (serverError?.status !== null) throw serverError;
        }
      }
      this.store.clearAuthRecovery(account.email);
      if (serverResult) {
        const signedIn = this.enterServerSession(serverResult);
        this.finishSignIn(signedIn, { server: true, evicted: serverResult.evictedDevices });
      } else {
        const signedIn = await this.auth.signIn(account.email, password);
        this.finishSignIn(signedIn, { server: false });
      }
      this.showRecoveredPassword(password, account);
    }

    showRecoveredPassword(password, account) {
      this.stopAuthTimers();
      this.revealedPassword = password;
      // Signing in changes the hash, and the route renderer closes open
      // modals a moment later. Hold the dialog for that transition so the
      // password card is not dismissed by its own sign-in navigation.
      this.modal.closeGuardUntil = Date.now() + 1400;
      let remaining = 5;
      const render = () => `
        <div class="password-reveal" role="status">
          <span class="login-mark">✓</span>
          <p class="page-kicker">Identity confirmed</p>
          <h2 id="dialog-title">Welcome back, ${escapeHTML(account.name.split(" ")[0])}</h2>
          <p>Your saved password is shown below. It will disappear in <b data-reveal-countdown>${remaining}</b> seconds.</p>
          <div class="revealed-password"><code>${escapeHTML(password)}</code><button class="button button-secondary button-small" type="button" data-action="copy-revealed-password">Copy</button></div>
          <p class="auth-hint">Only you and your connected librarian can see this saved password. Close this card or wait for the timer.</p>
        </div>`;
      this.modal.open(render(), "[data-action='copy-revealed-password']");
      this.passwordRevealTimer = window.setInterval(() => {
        remaining -= 1;
        const counter = document.querySelector("[data-reveal-countdown]");
        if (counter) counter.textContent = String(Math.max(0, remaining));
        if (remaining <= 0) {
          this.stopAuthTimers();
          this.modal.close();
        }
      }, 1000);
    }

    async copyRevealedPassword() {
      const text = this.revealedPassword;
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        this.toast.show("Password copied for a few seconds — keep it private.", "success", 4000);
      } catch {
        this.toast.show("Copy failed. Select the password and copy it manually.", "warning", 5000);
      }
    }

    /**
     * Librarians may read the saved password only while looking at a member
     * of their own library roster. Nothing on the member's own pages exposes
     * another reader's credentials.
     */
    async openMemberCredentials(userId) {
      const viewer = this.store.currentUser;
      if (!viewer || !this.isAdminUser(viewer)) {
        this.toast.show("Only a librarian can view a member's saved password.", "error", 5000);
        return;
      }
      const member = (this.store.academicMembers() || []).find((item) => item.userId === userId);
      if (!member || member.status === "removed") {
        this.toast.show("That reader is no longer connected to this library.", "warning", 5000);
        return;
      }
      let account = Config.users.find((user) => user.id === userId)
        || Config.users.find((user) => String(user.email || "").toLowerCase() === String(member.email || "").toLowerCase())
        || null;
      let password = account?.recoveryPassword || "";
      if (!password && this.backend?.available) {
        try {
          const result = await this.backend.memberCredentials(userId);
          password = result?.password || result?.recoveryPassword || "";
        } catch (error) {
          if (error?.status !== null) {
            this.toast.show(error.message || "The server could not share this password.", "error", 6000);
            return;
          }
        }
      }
      this.modal.open(`
        <div class="password-reveal" role="dialog" aria-labelledby="dialog-title">
          <span class="login-mark">🔑</span>
          <p class="page-kicker">Librarian access</p>
          <h2 id="dialog-title">${escapeHTML(member.name)}</h2>
          <p>Saved ScholarScroll password for <b>${escapeHTML(member.email)}</b>. Share it with this reader only, then ask them to change it.</p>
          ${password
            ? `<div class="revealed-password"><code data-member-password>${escapeHTML(password)}</code><button class="button button-secondary button-small" type="button" data-action="copy-member-password">Copy</button></div>`
            : `<p class="form-error">This account was created on the library server and has no recoverable password stored on this device. Ask the reader to reset it from the member portal.</p>`}
          <p class="auth-hint">Only this member and their connected librarian can see this. Other readers, including other librarians, cannot.</p>
          <div class="button-row"><button class="button" type="button" data-action="close-modal">Close</button></div>
        </div>
      `, "[data-action='close-modal']");
      if (password) {
        this.revealedPassword = password;
        const copy = this.modal.content.querySelector("[data-action='copy-member-password']");
        if (copy) copy.addEventListener("click", () => this.copyRevealedPassword());
      }
    }

    async demoLogin(role) {
      const user = Config.users.find((candidate) => candidate.role === role);
      if (!user) return;
      try {
        let serverResult = null;
        if (this.backend?.available) {
          try {
            serverResult = await this.backend.login({
              email: user.email,
              password: user.demoPassword,
              deviceId: this.store.deviceId(),
              deviceLabel: this.store.deviceLabel()
            });
          } catch (error) {
            // Invalid credentials on a reachable server should be visible; a
            // network failure falls back to the browser-only demo account.
            if (error?.status !== null && error?.status !== 401) throw error;
          }
        }
        if (serverResult) {
          const signedIn = this.enterServerSession(serverResult);
          this.finishSignIn(signedIn, { server: true, evicted: serverResult.evictedDevices });
        } else {
          const signedIn = await this.auth.signIn(user.email, user.demoPassword);
          this.finishSignIn(signedIn, { server: false });
        }
      } catch (error) {
        this.toast.show(error.message, "error");
      }
    }

    async submitLogin(form) {
      const submit = form.querySelector("button[type='submit']");
      const error = form.querySelector("#login-error");
      submit.disabled = true;
      submit.textContent = "Verifying…";
      error.textContent = "";
      try {
        const data = new FormData(form);
        const email = data.get("email");
        const password = data.get("password");
        let serverResult = null;
        if (this.backend?.available) {
          try {
            serverResult = await this.backend.login({
              email,
              password,
              deviceId: this.store.deviceId(),
              deviceLabel: this.store.deviceLabel()
            });
          } catch (serverError) {
            if (serverError?.status !== null) throw serverError;
            // The server went away between the probe and the request; the
            // local demo accounts still work.
          }
        }
        if (serverResult) {
          const signedIn = this.enterServerSession(serverResult);
          this.finishSignIn(signedIn, { server: true, evicted: serverResult.evictedDevices });
        } else {
          // The account record decides the role. Never let a form field grant
          // or guess permissions during sign-in.
          const signedIn = await this.auth.signIn(email, password);
          this.finishSignIn(signedIn, { server: false });
        }
      } catch (loginError) {
        error.textContent = loginError.message;
        submit.disabled = false;
        submit.textContent = "Sign in";
      }
    }

    async submitRegister(form) {
      const submit = form.querySelector("button[type='submit']");
      const error = form.querySelector("#register-error");
      if (error) error.textContent = "";
      const data = new FormData(form);
      const name = String(data.get("name") || "").trim();
      const email = String(data.get("email") || "").trim().toLowerCase();
      const password = String(data.get("password") || "");
      const role = this.normalizeAccountRole(data.get("role"));
      const inviteCode = String(data.get("inviteCode") || "").trim();
      const securityQuestion = String(data.get("securityQuestion") || "").trim();
      const securityAnswer = String(data.get("securityAnswer") || "").trim();
      if (!securityQuestion || !normalizeSecurityAnswer(securityAnswer)) {
        if (error) error.textContent = "Choose a security question and save your answer.";
        return;
      }
      let library = normalizeUserLibraryFields({});
      if (role === "admin") {
        const checkedLibrary = validateUserLibraryFields({
          libraryType: data.get("libraryType"),
          libraryName: data.get("libraryName"),
          libraryCode: data.get("libraryCode"),
          libraryContact: data.get("libraryContact"),
          libraryLocation: data.get("libraryLocation")
        });
        if (!checkedLibrary.ok) {
          if (error) error.textContent = checkedLibrary.error;
          return;
        }
        library = checkedLibrary.values;
      }
      submit.disabled = true;
      submit.textContent = "Creating…";
      try {
        if (this.backend?.available) {
          const result = await this.backend.register({
            name,
            email,
            password,
            role,
            securityQuestion,
            securityAnswer,
            inviteCode,
            ...library,
            deviceId: this.store.deviceId(),
            deviceLabel: this.store.deviceLabel()
          });
          const user = this.enterServerSession(result);
          // Keep a local recovery mirror so "Forgot password" keeps working
          // even when the API is offline afterwards.
          const passwordHash = await this.auth.hash(password);
          const securityAnswerHash = await this.auth.hashAnswer(securityAnswer);
          Object.assign(user, { securityQuestion, securityAnswerHash, recoveryPassword: password });
          this.store.addLocalAccount({
            ...user,
            passwordHash,
            securityQuestion,
            securityAnswerHash,
            recoveryPassword: password,
            server: true
          });
          this.finishSignIn(user, { server: true, evicted: result.evictedDevices });
        } else {
          const user = await this.auth.registerLocal({ name, email, password, role, securityQuestion, securityAnswer, ...library });
          this.store.setSession(user.id);
          this.finishSignIn(user, { server: false });
          this.toast.show("Account created and saved on this device. Your security question is ready for recovery.", "success", 7000);
        }
      } catch (registerError) {
        if (error) error.textContent = registerError.message;
        submit.disabled = false;
        submit.textContent = "Create account";
      }
    }

    enterServerSession(result) {
      const user = this.store.ensureUser(result.user);
      this.store.setSession(user.id);
      this.applyServerSnapshot({ ...result, user });
      return this.store.currentUser || user;
    }

    finishSignIn(user, { server = false, evicted = [] } = {}) {
      if (server) {
        if (evicted?.length) {
          this.toast.show(
            `Signed in. ${evicted.length} older ${pluralize(evicted.length, "device")} disconnected — an account can use at most ${Config.MAX_DEVICES} devices.`,
            "warning",
            8000
          );
        }
      } else {
        this.enterDeviceSession(user);
      }
      this.modal.close();
      this.renderChrome();
      const badges = this.store.syncBadges();
      if (badges.length) this.announceBadges(badges);
      this.hydrateUserRecords();
      const pendingCheckout = this.pendingCheckout;
      const pendingBookKey = this.pendingReadKey;
      const pendingAcademicKey = this.pendingAcademicKey;
      this.pendingReadKey = null;
      this.pendingCheckout = null;
      this.pendingAcademicKey = null;
      if (pendingCheckout) {
        this.router.navigate("premium");
        window.setTimeout(() => this.openCheckout(pendingCheckout.planId, pendingCheckout.bookKey, pendingCheckout.voucherCode), 180);
      } else if (pendingBookKey) this.requestRead(pendingBookKey);
      else if (pendingAcademicKey) {
        this.router.navigate("academic");
        window.setTimeout(() => this.openAcademicRequest(pendingAcademicKey), 180);
      } else this.router.navigate(this.homeRouteFor(user));
      this.toast.show(`Welcome back, ${user.name.split(" ")[0]}.`, "success");
      if (server) {
        this.scheduleBackendSync(true);
        this.syncCertificates();
        this.syncAcademicState();
        this.hydrateReaderDataFromServer();
      }
    }

    async logout() {
      const user = this.store.currentUser;
      // Persist the last reading snapshot before the token is discarded.
      if (user?.server) await this.syncReaderData();
      if (user) this.store.deactivateCurrentDevice(user.id);
      if (this.backend) this.backend.logout();
      this.backendSyncAt = 0;
      this.readerDataSyncAt = 0;
      this.lastReaderDataJson = "";
      window.clearTimeout(this.readerDataSyncTimer);
      this.reader?.destroy();
      this.reader = null;
      this.auth.signOut();
      document.body.classList.remove("reader-mode");
      this.renderChrome();
      this.router.navigate("store");
      this.toast.show("You have been signed out.", "info");
    }

    enterDeviceSession(user) {
      const { revoked } = this.store.registerDeviceSession(user.id);
      if (revoked.length) {
        this.toast.show(
          `Signed in. ${revoked.length} older ${pluralize(revoked.length, "device")} disconnected — an account can use at most ${Config.MAX_DEVICES} devices.`,
          "warning",
          8000
        );
      }
    }

    ensureDeviceSession() {
      const user = this.store.currentUser;
      if (!user) return;
      if (user.server && this.backend?.available && this.backend.hasToken()) {
        this.scheduleBackendSync();
        return;
      }
      const session = this.store.currentDeviceSession(user.id);
      if (!session) {
        this.enterDeviceSession(user);
        return;
      }
      if (session.active) return;
      this.reader?.destroy();
      this.reader = null;
      document.body.classList.remove("reader-mode");
      this.auth.signOut();
      this.renderChrome();
      this.router.navigate("store");
      this.toast.show(
        `You were signed out because ${user.name.split(" ")[0]}'s account is now active on ${Config.MAX_DEVICES} other devices.`,
        "error",
        9000
      );
    }

    requestRead(bookKey) {
      const book = this.findBook(bookKey);
      if (!book?.reader) return this.toast.show("This title has no browser-readable format.", "warning");
      if (!this.store.currentUser) {
        this.pendingReadKey = book.key;
        this.openLogin();
        return;
      }
      if (book.premium && !this.store.hasPremiumAccess(book.key)) {
        this.pendingReadKey = book.key;
        this.openPremiumGate(book);
        return;
      }
      this.startReader(book);
    }

    /**
     * Quietly download a text edition when the reader is about to be opened.
     * This is why a hovered or touched book now starts on page one almost
     * immediately even though the full text is several hundred kilobytes.
     */
    prefetchReadable(event) {
      const trigger = event.target?.closest?.("[data-action='read-book'], [data-action='view-book']");
      if (!trigger) return;
      const book = this.findBook(trigger.dataset.bookKey);
      if (!book?.reader) return;
      if (!this.store.currentUser) return;
      if (book.premium && !this.store.hasPremiumAccess(book.key)) return;
      if (book.hindi && this.backend?.available) return;
      const now = Date.now();
      this.prefetchedBooks ||= new Map();
      if (now - (this.prefetchedBooks.get(book.key) || 0) < 120000) return;
      this.prefetchedBooks.set(book.key, now);
      if (book.reader.engine === "pdf") {
        // A 512 KB range request per hovered card would be wasteful; warm the
        // PDF only once the reader actually presses or focuses the card.
        if (event.type === "pointerover") return;
        this.prefetchPdf(book, true);
        return;
      }
      window.LibraryReaders?.prefetchText?.(book);
    }

    /**
     * Tip a shelf jacket toward the pointer so browsing feels like handling a
     * physical book. Only mouse/pen pointers move the cover; touch readers get
     * the calm resting pose, and reduced-motion users keep it still.
     */
    tiltBookCover(event) {
      if (event.pointerType && event.pointerType !== "mouse" && event.pointerType !== "pen") return;
      const target = event.target;
      if (!target?.closest?.(".live-book-card")) return;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
      this.pendingTilt = {
        target,
        clientX: event.clientX,
        clientY: event.clientY
      };
      if (this.tiltFrame) return;
      this.tiltFrame = window.requestAnimationFrame(() => {
        this.tiltFrame = null;
        const pending = this.pendingTilt;
        this.pendingTilt = null;
        if (!pending) return;
        const card = pending.target.closest?.(".live-book-card");
        if (!card) return;
        const rect = card.getBoundingClientRect();
        if (rect.width < 40 || rect.height < 40) return;
        const x = clamp((pending.clientX - rect.left) / rect.width, 0, 1);
        const y = clamp((pending.clientY - rect.top) / rect.height, 0, 1);
        card.style.setProperty("--cover-tilt-x", `${((0.5 - y) * 11).toFixed(2)}deg`);
        card.style.setProperty("--cover-tilt-y", `${((x - 0.5) * 18).toFixed(2)}deg`);
        card.style.setProperty("--cover-shine-x", `${(x * 100).toFixed(1)}%`);
        card.style.setProperty("--cover-shine-y", `${(y * 100).toFixed(1)}%`);
        card.classList.add("cover-tilting");
      });
    }

    resetBookCover(event) {
      const card = event.target?.closest?.(".live-book-card");
      if (!card) return;
      if (event.relatedTarget && card.contains(event.relatedTarget)) return;
      this.pendingTilt = null;
      if (this.tiltFrame) {
        window.cancelAnimationFrame(this.tiltFrame);
        this.tiltFrame = null;
      }
      card.classList.remove("cover-tilting");
      card.style.removeProperty("--cover-tilt-x");
      card.style.removeProperty("--cover-tilt-y");
      card.style.removeProperty("--cover-shine-x");
      card.style.removeProperty("--cover-shine-y");
    }

    /**
     * Pull the first PDF byte range into the HTTP cache before the reader
     * opens. Vercel answers Range requests with 206, so a hover or a tap can
     * shave the first network round trip off the PDF.js start-up.
     */
    prefetchPdf(book, immediate = false) {
      const url = String(book?.reader?.sourceUrl || "").trim();
      if (!url || book.reader?.engine !== "pdf") return;
      if (navigator.connection?.saveData) return;
      this.prefetchedPdf ||= new Map();
      const now = Date.now();
      if (now - (this.prefetchedPdf.get(book.key) || 0) < 120000) return;
      this.prefetchedPdf.set(book.key, now);
      const run = () => {
        const controller = new AbortController();
        // A short guard stops a stale prefetch from holding the connection if
        // the reader has already started its own range request.
        const timer = window.setTimeout(() => controller.abort(), 6000);
        fetch(url, {
          headers: { Range: "bytes=0-524287" },
          credentials: "omit",
          cache: "force-cache",
          referrerPolicy: "no-referrer",
          signal: controller.signal
        }).then((response) => {
          // A server that ignores Range still returns 200; cancel the body so
          // the prefetch never becomes a full hidden download.
          if (response.status === 200) response.body?.cancel?.().catch(() => {});
        }).catch(() => {}).finally(() => window.clearTimeout(timer));
      };
      if (immediate) run();
      else if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(run, { timeout: 1400 });
      } else {
        window.setTimeout(run, 260);
      }
    }

    startReader(book) {
      const result = this.store.touchReading(book);
      if (result.newBadges?.length) this.announceBadges(result.newBadges);
      this.readerReturnRoute = this.router.current().startsWith("reader/") || this.router.current().startsWith("book/")
        ? "catalog"
        : this.router.current();
      this.router.navigate(`reader/${encodeURIComponent(book.key)}`);
    }

    announceBadges(badges) {
      if (!badges.length) return;
      const latest = badges[badges.length - 1];
      this.toast.show(`${latest.title} badge unlocked — open My Library to view it.`, "success", 6500);
    }

    closeReader() {
      if (this.academicExpiryTimer) {
        window.clearTimeout(this.academicExpiryTimer);
        this.academicExpiryTimer = null;
      }
      this.reader?.destroy();
      this.reader = null;
      document.body.classList.remove("reader-mode");
      this.renderChrome();
      this.router.navigate(this.routes[this.readerReturnRoute] ? this.readerReturnRoute : "catalog");
    }

    async renderReaderRoute(bookKey) {
      if (!this.store.currentUser) {
        this.pendingReadKey = bookKey;
        this.router.navigate("store", true);
        this.openLogin();
        return;
      }

      let book = this.findBook(bookKey);
      if (!book) {
        book = (Config.HINDI_BOOKS || []).find((item) => item.key === bookKey) || null;
        if (book) this.indexBooks([book]);
      }
      if (!book && bookKey.startsWith("gutenberg-")) {
        this.elements.routeView.innerHTML = this.loadingState("Restoring the live book record…");
        try {
          const result = await this.api.byIds([Number(bookKey.replace("gutenberg-", ""))]);
          book = result.books[0];
          if (book) {
            this.indexBooks([book]);
            this.store.rememberBooks([book]);
          }
        } catch (error) {
          this.toast.show(error.message, "error");
        }
      }
      if (!book?.reader) {
        this.router.navigate("catalog", true);
        this.toast.show("The reader format for this book is unavailable.", "error");
        return;
      }
      if (book.premium && !this.store.hasPremiumAccess(book.key)) {
        this.router.navigate("premium", true);
        this.toast.show("That premium title needs an active premium plan or book pass.", "warning", 6000);
        return;
      }
      if (this.premiumEditionNeedsBackend(book)) {
        this.toast.show(
          "This PDF edition is hosted by the ScholarScroll backend. Connect a backend in Settings to read it on this site.",
          "warning",
          7000
        );
        return;
      }

      this.reader?.destroy();
      this.modal.close();
      this.reader = new ReaderModule.ReaderManager({
        container: this.elements.routeView,
        cache: this.cache,
        state: {
          getRecord: (key) => this.store.getReaderRecord(key),
          saveLocation: (activeBook, location) => this.store.saveReaderLocation(activeBook, location),
          toggleBookmark: (key, page, percent) => this.store.toggleReaderBookmark(key, page, percent),
          saveNote: (key, page, text) => this.store.saveReaderNote(key, page, text),
          markComplete: (activeBook) => {
            const result = this.store.markComplete(activeBook);
            if (result?.certificate) this.syncCertificate(result.certificate);
            return result;
          }
        },
        preferences: () => this.store.getReaderPreferences(),
        savePreferences: (preferences) => this.store.saveReaderPreferences(preferences),
        isComplete: (key) => this.store.isComplete(key),
        onClose: () => this.closeReader(),
        notify: (message, type, duration) => this.toast.show(message, type, duration),
        watermark: () => {
          const user = this.store.currentUser;
          if (!user) return "";
          const now = new Date();
          const stamp = now.toISOString().slice(0, 10);
          const clock = now.toTimeString().slice(0, 5);
          return `${user.email} · ${stamp} ${clock}`;
        }
      });
      this.reader.open(this.prepareReaderBook(book));
      this.renderChrome();
      this.updateDocumentMeta(book.hindi ? this.routes.hindi : this.routes.catalog, book);
    }

    renderBookRoute(bookKey) {
      const show = (book) => {
        this.elements.routeView.innerHTML = this.renderCatalog();
        this.setNavigation(this.routes.catalog);
        this.updateDocumentMeta(this.routes.catalog, book || null);
        this.elements.routeAnnouncer.textContent = book ? `${book.title} details loaded.` : "Book not found.";
        this.elements.main?.focus({ preventScroll: true });
        if (book) this.openBookDetails(book.key);
        else this.toast.show("That book could not be found in the live catalog.", "error");
      };
      const book = this.findBook(bookKey);
      if (book) {
        show(book);
        return;
      }
      this.elements.routeView.innerHTML = this.loadingState("Restoring the book record…");
      this.api.byIds([Number(String(bookKey).replace("gutenberg-", ""))])
        .then((result) => {
          const fetched = result.books[0];
          if (fetched) {
            this.indexBooks([fetched]);
            this.store.rememberBooks([fetched]);
          }
          show(fetched || null);
        })
        .catch((error) => {
          show(null);
          this.toast.show(error.message, "error");
        });
    }

    openBookDetails(bookKey) {
      const book = this.findBook(bookKey);
      if (!book) return;
      // The details sheet is the last stop before the reader, so warm the PDF
      // while the reader is deciding whether to press "Read now".
      if (book.reader?.engine === "pdf") this.prefetchPdf(book);
      const saved = this.store.currentUser ? this.store.isSaved(book.key) : false;
      const subjects = (book.subjects || []).slice(0, 4);
      const needsPremium = Boolean(book.premium && this.store.currentUser && !this.store.hasPremiumAccess(book.key));
      const readLabel = !this.store.currentUser
        ? "Sign in to read"
        : this.isOwnerUser() ? "Review now" : needsPremium ? "Get premium access" : "Read now";
      const detailStats = [];
      if (Number(book.pages) > 0) detailStats.push(`<span><strong>${Number(book.pages).toLocaleString()}</strong> ${pluralize(Number(book.pages), "page")}</span>`);
      const readingTime = this.estimatedReadingTime(book);
      if (readingTime) detailStats.push(`<span><strong>${escapeHTML(readingTime)}</strong> estimated read</span>`);
      if (Number(book.downloadCount) > 0) detailStats.push(`<span><strong>${compactNumber(book.downloadCount)}</strong> downloads</span>`);
      detailStats.push(`<span><strong>${book.reader?.engine === "pdf" ? "PDF.js" : book.reader ? "Text" : "Metadata"}</strong> format</span>`);
      const category = String(book.category || "").trim();
      const displayCategory = category && !/^general(?:\s+collection)?$/i.test(category) ? category : "Public-domain literature";
      this.modal.open(`
        <div class="live-book-detail">
          <div class="detail-cover-wrap">${this.coverMarkup(book, "detail-live-cover")}</div>
          <div><p class="page-kicker">${escapeHTML(displayCategory)}</p><h2 id="dialog-title">${escapeHTML(book.title)}</h2><p class="detail-byline">${escapeHTML(book.subtitle || displayCategory)}${book.pages ? ` · ${Number(book.pages).toLocaleString()} ${pluralize(Number(book.pages), "page")}` : ""}</p><p class="detail-summary">${escapeHTML(book.summary || "No description is available for this edition.")}</p>${subjects.length ? `<p class="detail-subjects">${subjects.map((subject) => `<span>${escapeHTML(subject)}</span>`).join("")}</p>` : ""}<div class="detail-stats">${detailStats.join("")}</div><div class="button-row"><button class="button" type="button" data-action="read-book" data-book-key="${escapeHTML(book.key)}" ${book.reader ? "" : "disabled"}>${readLabel}</button>${this.store.currentUser && !this.isOwnerUser() ? `<button class="button button-secondary" type="button" data-action="toggle-save" data-book-key="${escapeHTML(book.key)}">${saved ? "Remove saved book" : "Save for later"}</button>` : ""}</div></div>
        </div>
        ${this.relatedBooksMarkup(book)}
      `);
    }

    estimatedReadingTime(book) {
      const pages = Number(book.pages);
      if (!Number.isFinite(pages) || pages <= 0) return "";
      const minutes = Math.max(5, Math.round(pages * 1.2));
      if (minutes < 60) return `${minutes} min`;
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
    }

    relatedBooksFor(book, limit = 3) {
      const pool = this.uniqueBooks([
        ...(this.bookIndex?.values?.() || []),
        ...(Config.CATALOG_EXTRA_BOOKS || []),
        ...this.catalog.popular,
        ...this.catalog.newest
      ]).filter((item) => item && item.key !== book.key && item.reader);
      const tracks = new Set(book.readingTracks || []);
      const subjects = new Set((book.subjects || []).map((subject) => String(subject).toLowerCase()));
      const category = String(book.category || "").toLowerCase();
      return pool
        .map((item) => {
          let score = 0;
          if (category && String(item.category || "").toLowerCase() === category) score += 3;
          (item.readingTracks || []).forEach((track) => { if (tracks.has(track)) score += 2; });
          (item.subjects || []).forEach((subject) => { if (subjects.has(String(subject).toLowerCase())) score += 1; });
          if (book.language && item.language === book.language) score += 0.5;
          return { item, score };
        })
        .filter((entry) => entry.score > 0)
        .sort((left, right) => (
          right.score - left.score
          || (Number(right.item.downloadCount) || 0) - (Number(left.item.downloadCount) || 0)
        ))
        .slice(0, limit)
        .map((entry) => entry.item);
    }

    relatedBooksMarkup(book) {
      const related = this.relatedBooksFor(book);
      if (!related.length) return "";
      return `
        <section class="detail-related" aria-label="More like this">
          <header><span class="page-kicker">More like this</span><h3>Readers also opened</h3></header>
          <div class="detail-related-grid">
            ${related.map((item) => `
              <button class="detail-related-card" type="button" data-action="view-book" data-book-key="${escapeHTML(item.key)}">
                <span class="detail-related-cover">${this.coverMarkup(item, "detail-related-image")}</span>
                <span class="detail-related-copy"><strong>${escapeHTML(item.title)}</strong><small>${escapeHTML(item.category || "Public-domain edition")}${Number(item.pages) > 0 ? ` · ${Number(item.pages).toLocaleString()} pp` : ""}</small></span>
              </button>
            `).join("")}
          </div>
        </section>
      `;
    }

    openReadingGoalDialog() {
      if (!this.store.currentUser) return this.openLogin();
      if (this.isOwnerUser()) {
        this.toast.show("Owner review is read-only — reading goals are not recorded.", "info", 4600);
        return;
      }
      const year = new Date().getFullYear();
      const goal = this.store.currentReadingGoal();
      const completed = this.store.completedBooksInYear(year).length;
      this.modal.open(`
        <div class="modal-heading">
          <p class="page-kicker">Yearly reading goal · ${year}</p>
          <h2 id="dialog-title">How many books will you finish in ${year}?</h2>
          <p>Set a target for the year and track it on My Library. You have completed ${completed} ${pluralize(completed, "book")} so far.</p>
        </div>
        <form class="auth-form reading-goal-form" data-form="reading-goal" novalidate>
          <input type="hidden" name="year" value="${year}">
          <label class="form-field"><span>Books to finish in ${year}</span><input class="form-control" type="number" name="target" min="1" max="1000" step="1" inputmode="numeric" value="${goal.active ? goal.target : 12}" required></label>
          <div class="modal-actions">
            <button class="button button-secondary" type="button" data-action="close-modal">Cancel</button>
            <button class="button" type="submit">Save goal</button>
          </div>
        </form>
      `, "input[name='target']");
    }

    submitReadingGoal(form) {
      const data = new FormData(form);
      const year = Number(data.get("year")) || new Date().getFullYear();
      const target = Math.round(Number(data.get("target")));
      if (!Number.isFinite(target) || target < 1 || target > 1000) {
        this.toast.show("Enter a whole number between 1 and 1000.", "error");
        form.querySelector("input[name='target']")?.focus();
        return;
      }
      const goal = this.store.setReadingGoal(target, year);
      if (!goal) {
        this.toast.show("That reading goal could not be saved.", "error");
        return;
      }
      this.modal.close();
      this.refreshView();
      this.toast.show(`Yearly goal set: ${target} ${pluralize(target, "book")} in ${year}.`, "success");
    }

    toggleSaved(bookKey) {
      if (!this.store.currentUser) return this.openLogin();
      const book = this.findBook(bookKey);
      if (!book) return;
      if (this.isOwnerUser()) {
        this.toast.show("Owner review is read-only — saved books are not recorded.", "info", 4600);
        return;
      }
      const saved = this.store.toggleSaved(book);
      this.modal.close();
      if (this.router.current().startsWith("book/")) this.elements.routeView.innerHTML = this.renderCatalog();
      else this.refreshView();
      this.toast.show(saved ? `${book.title} saved.` : `${book.title} removed from saved books.`, "success");
    }

    async uploadPdf(form) {
      const user = this.store.currentUser;
      if (!this.isAdminUser(user)) return;
      const data = new FormData(form);
      const file = data.get("pdf");
      const title = normalizeText(data.get("title"));
      const status = form.querySelector("[data-upload-status]");
      const submit = form.querySelector("button[type='submit']");

      try {
        if (!title) throw new Error("Enter a title for the uploaded PDF.");
        if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".pdf")) throw new Error("Choose a PDF file.");
        if (!file.size || file.size > Config.MAX_PDF_BYTES) throw new Error("PDF files must be between 1 byte and 50 MB.");
        submit.disabled = true;
        status.textContent = "Validating and saving PDF bytes…";
        const bytes = await file.arrayBuffer();
        const signature = String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(5, bytes.byteLength)));
        if (signature !== "%PDF-") throw new Error("The selected file does not contain a valid PDF signature.");

        const key = createId("custom-pdf");
        const book = {
          key,
          id: key,
          source: "custom",
          title,
          category: "Secure uploads",
          summary: normalizeText(data.get("description")) || "A private PDF supplied by a ScholarScroll administrator.",
          coverUrl: "",
          downloadCount: 0,
          uploadedAt: new Date().toISOString(),
          reader: { engine: "pdf", sourceIdentity: `custom:${key}`, mimeType: "application/pdf" }
        };
        await this.cache.put({
          key,
          sourceIdentity: `custom:${key}`,
          engine: "pdf",
          mimeType: "application/pdf",
          title,
          bytes
        });
        this.store.addCustomBook(book);
        this.bookIndex.set(book.key, book);
        form.reset();
        this.adminStatus = `${title} was validated and stored in IndexedDB.`;
        status.textContent = "PDF stored in browser IndexedDB.";
        this.refreshView();
        this.toast.show(`${title} is ready in the PDF.js reader.`, "success");
      } catch (error) {
        status.textContent = error.message;
        this.toast.show(error.message, "error");
      } finally {
        submit.disabled = false;
      }
    }

    requestReset() {
      this.modal.open(`<div class="confirm-icon">!</div><div class="modal-heading"><p class="page-kicker">Reset local state</p><h2 id="dialog-title">Clear profiles and reading history?</h2><p>This resets authentication, saved metadata, notes, and achievements. IndexedDB document caches remain available until individually removed.</p></div><div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancel</button><button class="button button-danger" type="button" data-action="confirm-reset">Reset local state</button></div>`, "[data-action='confirm-reset']");
    }

    confirmReset() {
      this.store.reset();
      this.elements.search.value = "";
      this.modal.close();
      this.renderChrome();
      this.router.navigate("store");
      this.toast.show("Local profiles and reading activity were reset.", "success");
    }

    renderStorefront() {
      const query = this.store.state.preferences.searchQuery.trim();
      return `
        <section class="storefront-page">
          <div class="storefront-hero">
            <div><span class="hero-eyebrow">Project Gutenberg · Live catalog</span><h1>Classics, discoveries,<br><em>and free books to read.</em></h1><p>Search Project Gutenberg's live catalog through Gutendex. Create a member session to read securely, keep notes, and save progress across visits.</p><div class="hero-actions"><button class="button" type="button" data-action="open-login">Member sign in</button><a class="button button-secondary" href="#catalog" data-route-link>Browse live catalog</a></div></div><figure class="hero-library-art"><picture><source type="image/avif" srcset="assets/library-reading-room-480.avif 480w, assets/library-reading-room-800.avif 800w, assets/library-reading-room-1280.avif 1280w" sizes="(max-width: 600px) calc(100vw - 76px), (max-width: 1050px) 460px, 440px" /><source type="image/webp" srcset="assets/library-reading-room-480.webp 480w, assets/library-reading-room-800.webp 800w, assets/library-reading-room-1280.webp 1280w" sizes="(max-width: 600px) calc(100vw - 76px), (max-width: 1050px) 460px, 440px" /><img src="assets/library-reading-room.jpg" width="1280" height="854" decoding="async" fetchpriority="high" alt="The Main Reading Room of the Library of Congress: arched windows, carved balconies, bookshelves and long reading desks glowing under warm lamps." /></picture></figure>
          </div>
          ${this.catalogNoticeMarkup()}
          ${query ? this.renderSearchSection(query) : `
            ${this.readingTrackCards()}
            ${this.liveSection("Most read this week", "Ranked by Project Gutenberg downloads", this.catalog.popular, this.catalog.loadingPopular, this.catalog.popularError, "popular")}
            ${this.shelfPulseMarkup()}
            ${this.hindiStorefrontTeaser()}
            ${this.liveSection("New to the archive", "Latest Gutenberg catalog additions", this.catalog.newest, this.catalog.loadingNewest, this.catalog.newestError, "new")}
            ${this.readingRoomMarkup()}
            ${this.libraryCtaMarkup()}
          `}
        </section>
      `;
    }

    shelfPulseMarkup() {
      const hindiCount = (Config.HINDI_BOOKS || []).length;
      return `
        <section class="shelf-pulse" aria-labelledby="shelf-pulse-title">
          <header class="shelf-pulse-head">
            <div><span class="hero-eyebrow">Pick a shelf</span><h2 id="shelf-pulse-title">Where do you want to wander today?</h2></div>
            <button class="button button-secondary button-small" type="button" data-action="surprise-me">
              <svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l10 10h3M4 17h3l10-10h3"></path><path d="m17 4 3 3-3 3M17 14l3 3-3 3"></path></svg>
              Surprise me
            </button>
          </header>
          <div class="shelf-pulse-grid">
            <a class="pulse-card pulse-card-rose" href="#hindi" data-route-link>
              <span class="pulse-icon" aria-hidden="true">अ</span>
              <span class="pulse-copy"><strong>Hindi classics</strong><small>${hindiCount} free editions</small></span>
              <span class="pulse-go" aria-hidden="true">Explore <span>→</span></span>
            </a>
            <a class="pulse-card pulse-card-blue" href="#catalog" data-route-link>
              <span class="pulse-icon" aria-hidden="true">✦</span>
              <span class="pulse-copy"><strong>Live classics</strong><small>Project Gutenberg via Gutendex</small></span>
              <span class="pulse-go" aria-hidden="true">Explore <span>→</span></span>
            </a>
            <a class="pulse-card pulse-card-green" href="#premium" data-route-link>
              <span class="pulse-icon" aria-hidden="true">₹</span>
              <span class="pulse-copy"><strong>Premium shelf</strong><small>Plans from ₹50</small></span>
              <span class="pulse-go" aria-hidden="true">Explore <span>→</span></span>
            </a>
            <a class="pulse-card pulse-card-amber" href="${this.store.currentUser ? "#dashboard" : "#about"}" data-route-link>
              <span class="pulse-icon" aria-hidden="true">◎</span>
              <span class="pulse-copy"><strong>Reading room</strong><small>Notes, streaks &amp; certificates</small></span>
              <span class="pulse-go" aria-hidden="true">Explore <span>→</span></span>
            </a>
          </div>
        </section>
      `;
    }

    readingRoomMarkup() {
      const shelf = (count) => Array.from({ length: count }, (_, index) => `<span class="book-spine" style="--spine:${index}"></span>`).join("");
      return `
        <section class="reading-room" aria-labelledby="reading-room-title">
          <div class="reading-room-copy">
            <span class="hero-eyebrow">The reading room</span>
            <h2 id="reading-room-title">A quieter corner for your next chapter.</h2>
            <p>Keep your place across devices, collect streak badges, scribble private page notes, and turn three finished books into a verified certificate.</p>
            <div class="hero-actions">
              <a class="button" href="#catalog" data-route-link>Find your next book</a>
              <a class="button button-secondary" href="#premium" data-route-link>See premium</a>
            </div>
          </div>
          <div class="shelf-scene" aria-hidden="true">
            <div class="shelf-glow"></div>
            <div class="shelf-tier">${shelf(9)}<span class="shelf-plant"></span></div>
            <div class="shelf-plank"></div>
            <div class="shelf-tier shelf-tier-lower">${shelf(7)}<span class="shelf-stack"><i></i><i></i><i></i></span></div>
            <div class="shelf-plank"></div>
            <div class="shelf-floor"></div>
          </div>
        </section>
      `;
    }

    libraryCtaMarkup() {
      return `
        <section class="library-cta" aria-labelledby="library-cta-title">
          <span class="cta-orb cta-orb-one" aria-hidden="true"></span>
          <span class="cta-orb cta-orb-two" aria-hidden="true"></span>
          <div class="library-cta-copy">
            <span>7-day reader challenge</span>
            <h2 id="library-cta-title">Three books.<br>One certificate.</h2>
            <p>Finish three books inside a week to unlock an Avid Reader certificate and a single-use premium discount.</p>
          </div>
          <div class="library-cta-actions">
            ${this.store.currentUser
              ? '<a class="button button-dark" href="#dashboard" data-route-link>Open my library</a>'
              : '<button class="button button-dark" type="button" data-action="open-login">Start reading free</button>'}
            <a class="button button-ghost" href="#about" data-route-link>How it works</a>
          </div>
        </section>
      `;
    }

    hindiStorefrontTeaser() {
      const books = Config.HINDI_BOOKS || [];
      if (!books.length) return "";
      const picks = ["hindi-bhagavad-gita", "hindi-ramcharitmanas", "hindi-chanakya-niti", "hindi-godaan"]
        .map((key) => books.find((book) => book.key === key))
        .filter(Boolean);
      return `
        <section class="store-section hindi-teaser-section">
          <header class="store-section-heading"><div><span>हिंदी पुस्तकालय</span><h2>हिंदी की अमर कृतियाँ</h2><p>गीता, रामायण, महाभारत, पुराण, नीति, भक्ति, आयुर्वेद, योग, इतिहास, विज्ञान और नाटक — मुफ़्त और खुला।</p></div><a href="#hindi" data-route-link>पूरा संग्रह →</a></header>
          <div class="hindi-mini-grid">${picks.map((book) => this.hindiMiniCard(book)).join("")}</div>
        </section>
      `;
    }

    renderCatalog() {
      const query = this.store.state.preferences.searchQuery.trim();
      const browsing = this.browseActive();
      const activeTrack = this.trackByKey(this.catalog.readingTrack);
      const showingTrack = Boolean(activeTrack && !query && !browsing);
      const languageLabel = this.catalogLanguageLabel();
      const sortLabel = this.catalogSortLabel();
      const customBooks = this.store.currentUser ? this.store.state.customBooks : [];
      const combined = this.applyAvailabilityFilter(this.uniqueBooks([
        ...(Config.CATALOG_EXTRA_BOOKS || []),
        ...customBooks,
        ...this.catalog.popular,
        ...this.catalog.newest
      ]));
      const heading = query
        ? `Search results for “${escapeHTML(query)}”`
        : showingTrack
          ? activeTrack.label
          : browsing
            ? this.catalog.searchLanguage
              ? `${languageLabel} books`
              : `Books sorted by ${sortLabel}`
            : "Browse Project Gutenberg books";
      const subtitle = query
        ? "Search results update live from Project Gutenberg through Gutendex."
        : showingTrack
          ? `${activeTrack.level || activeTrack.kicker} · ${this.booksForTrack(activeTrack.key).length} free ${pluralize(this.booksForTrack(activeTrack.key).length, "edition")} in this track.`
          : browsing
            ? `Live results from Project Gutenberg via Gutendex · ${sortLabel}.`
            : "Live metadata fetched from Project Gutenberg through Gutendex; books load on demand.";
      return `
        <section class="content-page live-catalog-page${showingTrack ? " has-reading-track" : ""}">
          <header class="page-intro"><div><p class="page-kicker">Live Gutendex database</p><h1>${heading}</h1><p>${subtitle}</p></div>${query ? '<button class="button button-secondary button-small" type="button" data-action="clear-search">Clear search</button>' : browsing ? '<button class="button button-secondary button-small" type="button" data-action="clear-catalog-filters">Reset filters</button>' : showingTrack ? '<button class="button button-secondary button-small" type="button" data-action="clear-track">All reading tracks</button>' : this.catalog.availability ? '<button class="button button-secondary button-small" type="button" data-action="clear-catalog-filters">Reset filters</button>' : ""}</header>
          ${this.catalogNoticeMarkup()}
          ${!query && !browsing ? this.readingTrackCards(activeTrack?.key || "") : ""}
          ${this.renderCatalogFilters(query)}
          ${query || browsing
            ? this.renderCatalogResults()
            : showingTrack
              ? this.readingTrackShelf(activeTrack)
              : `<div class="catalog-shelf-label"><span>All books</span><h2>Fresh from the live catalog</h2><p>Bundled editions appear first, then live Gutendex results.</p></div><div class="live-book-grid">${combined.length ? combined.map((book) => this.liveBookCard(book)).join("") : this.loadingCards(12)}</div>`}
        </section>
      `;
    }

    renderCatalogFilters(query) {
      const languages = [
        ["", "All languages"], ["en", "English"], ["fr", "French"], ["de", "German"],
        ["es", "Spanish"], ["it", "Italian"], ["pt", "Portuguese"], ["nl", "Dutch"],
        ["fi", "Finnish"], ["sv", "Swedish"], ["la", "Latin"]
      ];
      const sorts = [
        ["relevance", "Best match"], ["popular", "Most downloaded"],
        ["ascending", "Oldest first"], ["descending", "Newest first"]
      ];
      const availability = [
        ["", "All availability"], ["instant", "Read instantly"], ["bundled", "Bundled editions"]
      ];
      const browsing = this.browseActive();
      const hint = query
        ? "Refine these results"
        : browsing
          ? `Browsing ${this.catalog.searchLanguage ? this.catalogLanguageLabel() : "all languages"} · ${this.catalogSortLabel()} · ${this.availabilityLabel()}`
          : this.catalog.readingTrack
            ? "Pick a language, availability or sort order to leave this reading track"
            : "Pick a language, availability or sort order to browse the live catalog";
      return `
        <div class="catalog-filter-bar" role="group" aria-label="Catalog filters">
          <span class="catalog-filter-hint">${hint}</span>
          <label>Language<select data-catalog-filter="language">${languages.map(([value, label]) => `<option value="${value}" ${this.catalog.searchLanguage === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
          <label>Availability<select data-catalog-filter="availability">${availability.map(([value, label]) => `<option value="${value}" ${this.catalog.availability === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
          <label>Sort by<select data-catalog-filter="sort">${sorts.map(([value, label]) => `<option value="${value}" ${this.catalog.searchSort === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
        </div>
      `;
    }

    renderCatalogResults() {
      return this.store.state.preferences.searchQuery.trim() ? this.renderSearchGrid() : this.renderBrowseGrid();
    }

    renderBrowseGrid() {
      const languageLabel = this.catalogLanguageLabel();
      const sortLabel = this.catalogSortLabel();
      if (this.catalog.browseLoading && !this.catalog.browseResults.length) {
        return this.loadingState(`Loading ${languageLabel} books, ${sortLabel}…`);
      }
      if (this.catalog.browseError) return this.errorState(this.catalog.browseError, {
        action: "retry-browse",
        hint: "Browsing needs a live connection. You can still open saved books and the premium shelf."
      });
      const results = this.applyAvailabilityFilter(this.uniqueBooks([...this.catalogExtrasFor(), ...this.catalog.browseResults]));
      const notice = this.catalog.browseNotice
        ? `<p class="browse-notice" role="status"><span aria-hidden="true">◌</span> ${escapeHTML(this.catalog.browseNotice)}</p>`
        : "";
      return `
        ${notice}
        <div class="search-summary"><span>${this.catalog.browseLoading ? `${results.length.toLocaleString()} quick ${pluralize(results.length, "match", "matches")}` : "Live results from Gutendex"} · ${languageLabel}</span><span>Showing ${results.length.toLocaleString()}</span></div>
        <div class="live-book-grid">${results.length ? results.map((book) => this.liveBookCard(book)).join("") : this.emptyState(`No ${languageLabel} books matched this sort order. Try another language or reset the filters.`)}</div>
        ${this.catalog.browseLoading ? '<p class="results-end">Checking the live catalog…</p>' : this.catalog.browseHasMore ? `<div class="load-more-row"><button class="button button-secondary" type="button" data-action="load-more" ${this.catalog.browseLoadingMore ? "disabled" : ""}>${this.catalog.browseLoadingMore ? "Loading more…" : "Load more books"}</button></div>` : results.length ? '<p class="results-end">End of results for this browse.</p>' : ""}
      `;
    }

    renderSearchSection(query) {
      return `<section class="store-section"><header class="store-section-heading"><div><span>Live search</span><h2>Results for “${escapeHTML(query)}”</h2></div><button type="button" data-action="clear-search">Clear</button></header>${this.renderSearchGrid()}</section>`;
    }

    renderSearchGrid() {
      const query = this.store.state.preferences.searchQuery.trim();
      const extras = this.applyAvailabilityFilter(this.catalogExtrasMatching(query));
      const extrasGrid = extras.length
        ? `<div class="live-book-grid">${extras.map((book) => this.liveBookCard(book)).join("")}</div>`
        : "";
      // Bundled editions are local, so paint them at once instead of hiding
      // them behind a spinner while Gutendex is queried.
      if (this.catalog.loadingSearch) {
        if (extras.length) {
          return `
            <p class="browse-notice" role="status"><span aria-hidden="true">◌</span> Showing bundled editions while the live Gutendex catalog is searched…</p>
            ${extrasGrid}
          `;
        }
        return this.loadingState("Searching the full Gutendex catalog…");
      }
      if (this.catalog.searchError) {
        if (extras.length) {
          return `
            <p class="browse-notice" role="status"><span aria-hidden="true">◌</span> Live search is unavailable. Showing bundled editions that match this query.</p>
            ${extrasGrid}
          `;
        }
        return this.errorState(this.catalog.searchError, {
          action: "retry-search",
          hint: "Search needs a live connection. Saved books and the premium shelf still work."
        });
      }
      const results = this.applyAvailabilityFilter(this.uniqueBooks([...extras, ...this.catalog.searchResults]));
      if (!results.length) return this.noResultsMarkup(query);
      return `
        <div class="search-summary"><span>Live search results from Gutendex</span><span>Showing ${results.length.toLocaleString()}</span></div>
        <div class="live-book-grid">${results.map((book) => this.liveBookCard(book)).join("")}</div>
        ${this.catalog.searchHasMore ? `<div class="load-more-row"><button class="button button-secondary" type="button" data-action="load-more" ${this.catalog.loadingMore ? "disabled" : ""}>${this.catalog.loadingMore ? "Loading more…" : "Load more results"}</button></div>` : '<p class="results-end">End of results for this search.</p>'}
      `;
    }

    noResultsMarkup(query) {
      return `
        <div class="no-results-card">
          <div class="no-results-art" aria-hidden="true"><span>📚</span><span class="no-results-spark">✦</span></div>
          <h2>Oops! It seems that the book you are searching for is not here</h2>
          <p class="no-results-lede">We looked across Project Gutenberg and our bundled shelves for <strong>“${escapeHTML(query)}”</strong>, but nothing matched. Try a shorter title, a subject or a genre.</p>
          <form class="search-feedback-form" data-form="search-feedback" novalidate>
            <input type="hidden" name="query" value="${escapeHTML(query)}">
            <p class="feedback-kicker">Optional feedback · helps us stock the next shelf</p>
            <label class="feedback-field">
              <span>Tell us the book name or subject you are searching for, and we will try to make it available for you next time.</span>
              <textarea name="book" rows="2" placeholder="Book name or subject"></textarea>
            </label>
            <label class="feedback-field">
              <span>Kindly share us any improvement ideas for the website.</span>
              <textarea name="idea" rows="2" placeholder="What would make ScholarScroll better?"></textarea>
            </label>
            <div class="no-results-actions">
              <button class="button" type="submit">Send feedback</button>
              <button class="button button-secondary" type="button" data-action="clear-search">Try another search</button>
            </div>
            <p class="feedback-note">Both questions are optional. Feedback stays on this device until a library backend is connected.</p>
          </form>
        </div>
      `;
    }

    liveSection(title, subtitle, books, loading, error, variant) {
      return `<section class="store-section"><header class="store-section-heading"><div><span>${variant === "popular" ? "Reader favorites" : "Freshly catalogued"}</span><h2>${escapeHTML(title)}</h2><p>${escapeHTML(subtitle)}</p></div><a href="#catalog" data-route-link>View all →</a></header>${error ? this.errorState(error) : `<div class="live-book-grid ${variant}">${loading ? this.loadingCards(8) : books.slice(0, 8).map((book) => this.liveBookCard(book)).join("")}</div>`}</section>`;
    }

    liveBookCard(book) {
      const saved = this.store.currentUser && this.store.isSaved(book.key);
      const pages = Number(book.pages) > 0 ? `${Number(book.pages).toLocaleString()} ${Number(book.pages) === 1 ? "page" : "pages"}` : "";
      const downloads = Number(book.downloadCount) || 0;
      const rawCategory = String(book.category || "").trim();
      const category = rawCategory && !/^general(?:\s+collection)?$/i.test(rawCategory) ? rawCategory : "Public-domain literature";
      const editionLabel = book.source === "custom"
        ? "Private upload"
        : book.source === "bundled"
          ? (book.premium ? "Premium PDF edition" : book.reader?.engine === "text" ? "Free text edition" : "Free PDF edition")
          : downloads > 0 ? `${compactNumber(downloads)} downloads` : "Public-domain edition";
      const meta = [editionLabel, pages].filter(Boolean).join(" · ");
      const action = this.store.currentUser
        ? `<button type="button" data-action="read-book" data-book-key="${escapeHTML(book.key)}" ${book.reader ? "" : "disabled"}>${book.reader ? "Read" : "Unavailable"}</button>`
        : `<button type="button" data-action="view-book" data-book-key="${escapeHTML(book.key)}">Details</button>`;
      return `
        <article class="live-book-card" data-action="view-book" data-book-key="${escapeHTML(book.key)}">
          <div class="live-cover-stage">
            <button class="live-cover-button" type="button" data-action="view-book" data-book-key="${escapeHTML(book.key)}" aria-label="View ${escapeHTML(book.title)}">${this.coverMarkup(book, "live-cover")}</button>
            ${this.store.currentUser ? `<button class="bookmark-button ${saved ? "active" : ""}" type="button" data-action="toggle-save" data-book-key="${escapeHTML(book.key)}" aria-label="${saved ? "Remove" : "Save"} ${escapeHTML(book.title)}"><svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4V3Z"></path></svg></button>` : ""}
            <span class="reader-format ${book.reader ? "ready" : ""}">${book.reader?.engine === "pdf" ? "PDF" : book.reader ? "TEXT" : "METADATA"}</span>
          </div>
          <div class="live-book-copy"><span>${escapeHTML(category)}</span><h3>${escapeHTML(book.title)}</h3><p>${escapeHTML(book.subtitle || "Public-domain edition")}</p><div><small>${escapeHTML(meta)}</small>${action}</div></div>
        </article>
      `;
    }

    /** Tiny decorative jackets for the reading-track cards. */
    trackCoverMarkup(book) {
      const sources = this.coverSources(book);
      const hue = coverHue(book.key || book.title || "");
      const initial = String(book.title || "?").trim().charAt(0).toUpperCase();
      return `
        <span class="track-cover">
          <span class="track-cover-plate" data-cover-fallback style="--cover-hue:${hue}">${escapeHTML(initial)}</span>
          ${sources.length ? `<img data-cover-image data-cover-srcs="${escapeHTML(JSON.stringify(sources))}" src="${escapeHTML(sources[0])}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}
        </span>
      `;
    }

    coverMarkup(book, className) {
      const sources = this.coverSources(book);
      const title = book.title || "Untitled";
      const shortTitle = title.split(/\s+/).slice(0, 5).join(" ");
      const editionLine = book.premium ? "Premium reader edition" : book.hindi ? "हिंदी संस्करण" : "Public-domain edition";
      const hue = coverHue(book.key || title);
      return `
        <span class="cover-frame">
          <span class="live-cover-fallback cover-plate" data-cover-fallback style="--cover-hue:${hue}" aria-hidden="true">
            <span class="cover-plate-frame">
              <span class="cover-plate-kicker">${book.premium ? "ScholarScroll Premium" : book.hindi ? "ScholarScroll Hindi" : "ScholarScroll Classics"}</span>
              <span class="cover-plate-ornament" aria-hidden="true"><i></i><b>S</b><i></i></span>
              <strong>${escapeHTML(shortTitle)}</strong>
              <span class="cover-plate-rule" aria-hidden="true"></span>
              <em>${escapeHTML(editionLine)}</em>
            </span>
          </span>
          ${sources.length ? `<img class="${className} cover-plate-image" data-cover-image data-cover-srcs="${escapeHTML(JSON.stringify(sources))}" src="${escapeHTML(sources[0])}" alt="Cover of ${escapeHTML(title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}
        </span>
      `;
    }

    /**
     * Ordered cover URLs for one book.
     *
     * Project Gutenberg periodically answers cover requests with 503 from
     * www.gutenberg.org, which is why so many cards used to fall back to the
     * generated plate. The official pglaf mirror carries the same artwork, so
     * Gutenberg covers get a mirror in reserve and the image element walks the
     * list on error. Bundled assets stay same-origin.
     */
    coverSources(book) {
      // Only locally generated, identity-free SVG jackets are shown. Legacy JPG
      // files and remote cover art can carry creator names or portraits, so
      // everything else uses the built-in generated cover plate.
      const raw = cleanCoverUrl(book?.coverUrl);
      return raw ? [raw] : [];
    }

    renderDashboard() {
      const user = this.store.currentUser;
      const query = this.store.state.preferences.searchQuery.trim();
      const previous = this.store.previousBooks();
      const inProgress = previous.filter((item) => !item.activity.completedAt);
      const challenge = this.store.challenge();
      const streak = this.store.streakStats();
      const achievements = this.store.state.achievements.filter((item) => item.userId === user.id);
      const saved = this.store.savedBookList();
      const recommendations = query ? this.catalog.searchResults : this.catalog.popular;
      const completed = previous.filter((item) => item.activity.completedAt).length;
      const premiumTotal = Config.PREMIUM_BOOKS.length;

      return `
        <section class="dashboard-page auth-dashboard">
          <header class="dashboard-welcome">
            <div><span>${formatDate(new Date())}</span><h1>Welcome back, ${escapeHTML(user.name.split(" ")[0])}</h1><p>${streak.readToday ? "You have read today, so your streak is safe. Keep the momentum going." : "Read a few pages today to keep your reading streak alive."}</p></div>
            <a class="button" href="#catalog" data-route-link>Explore books</a>
          </header>

          ${this.dashboardQuotesMarkup()}

          <section class="stat-strip" aria-label="Reading statistics">
            ${this.statCard("Books completed", completed, "book")}
            ${this.statCard("Current streak", `${streak.current} ${pluralize(streak.current, "day")}`, "streak")}
            ${this.statCard("Best streak", `${streak.best} ${pluralize(streak.best, "day")}`, "best")}
            ${this.statCard("Reading days", streak.total, "calendar")}
            ${this.statCard("Certificates", achievements.length, "award")}
          </section>

          ${inProgress.length ? this.continueReadingCard(inProgress[0]) : ""}

          ${this.readingGoalCard(
            this.store.currentReadingGoal(user.id),
            this.store.completedBooksInYear(new Date().getFullYear(), user.id),
            completed
          )}

          <div class="dashboard-layout">
            <div class="primary-column">
              <section class="dashboard-section"><header class="section-heading"><h2>Previous reading</h2><span>${previous.length} ${pluralize(previous.length, "title")} · grouped by reading track</span></header><div class="track-reading-list">${this.trackedReadingMarkup(previous)}</div></section>
              <section class="dashboard-section"><header class="section-heading"><h2>Streak badges</h2><span>${streak.badges.length} of ${Config.STREAK_MILESTONES.length} unlocked</span></header>${this.badgeShelf(streak)}</section>
              <section class="dashboard-section"><header class="section-heading"><h2>Certificates</h2><span>${achievements.length} ${pluralize(achievements.length, "certificate")}</span></header>${this.certificateShelf(achievements, challenge)}</section>
              ${query ? `<section class="dashboard-section"><header class="section-heading"><h2>Live search results</h2><span>Loaded from Gutendex</span></header>${this.renderSearchGrid()}</section>` : ""}
              <section class="dashboard-section"><header class="section-heading"><h2>${query ? "More from your search" : "Recommended from Gutendex"}</h2><a href="#catalog" data-route-link>View all</a></header><div class="new-books-row">${this.catalog.loadingPopular ? this.loadingCards(5) : recommendations.slice(0, 5).map((book) => this.compactBookCard(book)).join("")}</div></section>
            </div>
            <aside class="discovery-column">
              ${this.streakPanel(streak)}
              ${this.challengeCard(challenge)}
              ${this.readingTrackMiniList()}
              <section class="dashboard-section"><header class="section-heading"><h2>New public-domain books</h2><span>Live</span></header><div class="special-list">${this.catalog.loadingNewest ? this.loadingCards(3) : this.catalog.newest.slice(0, 4).map((book) => this.listBookCard(book)).join("")}</div></section>
              <section class="dashboard-section premium-teaser"><header class="section-heading"><h2>Premium shelf</h2><a href="#premium" data-route-link>Open</a></header><p class="dashboard-note">${premiumTotal} curated ${pluralize(premiumTotal, "title")} · 2-week single-book pass, 1-month or 1-year Complete Premium.</p><a class="button button-secondary button-small" href="#premium" data-route-link>Visit premium books</a></section>
              <section class="dashboard-section hindi-teaser"><header class="section-heading"><h2>हिंदी पुस्तकालय</h2><a href="#hindi" data-route-link>खोलें</a></header><p class="dashboard-note">गीता, रामायण, महाभारत, पुराण, नीति और भक्ति — ${(Config.HINDI_BOOKS || []).length} मुफ़्त हिंदी कृतियाँ।</p><a class="button button-secondary button-small" href="#hindi" data-route-link>हिंदी में पढ़ें</a></section>
              <section class="dashboard-section"><header class="section-heading"><h2>Your saved books</h2><a href="#bookmarks" data-route-link>Open</a></header><p class="dashboard-note">${saved.length} saved ${pluralize(saved.length, "title")} · Notes and reader positions are stored on this device.</p></section>
            </aside>
          </div>
        </section>
      `;
    }

    dashboardQuotesMarkup() {
      const quotes = Config.DASHBOARD_QUOTES || [];
      if (!quotes.length) return "";
      return `
        <div class="dashboard-quotes" aria-label="Reading inspiration">
          ${quotes.map((quote) => `
            <figure class="quote-card">
              <blockquote>${escapeHTML(quote.text)}</blockquote>
              <figcaption><span>ScholarScroll reading note</span></figcaption>
            </figure>
          `).join("")}
        </div>
      `;
    }

    readingGoalCard(goal, goalBooks, completedTotal) {
      const year = goal.year;
      const count = goalBooks.length;
      const target = goal.target;
      const progress = target > 0 ? Math.min(100, Math.round((count / target) * 100)) : 0;
      const remaining = Math.max(0, target - count);
      const goalText = goal.active
        ? `${count} of ${target} ${pluralize(target, "book")} finished · ${count >= target ? "Goal reached — wonderful reading." : `${remaining} to go this year.`}`
        : `No goal set for ${year}. Pick a number of books to finish this year.`;
      return `
        <section class="reading-goal-panel" aria-labelledby="reading-goal-title">
          <div class="reading-goal-main">
            <header class="section-heading"><h2 id="reading-goal-title">${year} reading goal</h2><button type="button" data-action="edit-reading-goal">${goal.active ? "Edit goal" : "Set goal"}</button></header>
            <div class="goal-summary">
              <div class="goal-dial" style="--goal-progress:${progress}%"><strong>${goal.active ? `${count}/${target}` : "—"}</strong><span>${goal.active ? pluralize(target, "book") : "no goal"}</span></div>
              <div class="goal-copy"><p>${escapeHTML(goalText)}</p><small>${completedTotal} ${pluralize(completedTotal, "book")} completed across your whole library.</small><div class="progress-track"><div class="progress-fill" style="--progress:${progress}%"></div></div></div>
            </div>
          </div>
          <div class="reading-goal-activity">
            <header class="section-heading"><h2>Reading activity</h2><span>Last 13 weeks</span></header>
            ${this.readingHeatmapMarkup()}
            <p class="heatmap-legend"><span>Less</span><i class="heat-cell"></i><i class="heat-cell level-1"></i><i class="heat-cell level-2"></i><i class="heat-cell level-3"></i><i class="heat-cell level-4"></i><span>More</span></p>
          </div>
        </section>
      `;
    }

    readingHeatmapMarkup() {
      const counts = this.store.readingCountsByDay();
      const today = new Date();
      today.setHours(12, 0, 0, 0);
      const todayKey = dayKey(today);
      const start = new Date(today);
      start.setDate(start.getDate() - start.getDay() - 12 * 7);
      const weeks = [];
      for (let week = 0; week < 13; week += 1) {
        const days = [];
        for (let day = 0; day < 7; day += 1) {
          const date = new Date(start);
          date.setDate(start.getDate() + (week * 7) + day);
          const key = dayKey(date);
          if (!key) continue;
          const future = date > today;
          const count = counts[key] || 0;
          const level = future ? 0 : Math.min(4, count);
          const label = `${key}: ${count ? `${count} reading ${pluralize(count, "activity", "activities")}` : "No reading"}`;
          days.push(`<span class="heat-cell${level ? ` level-${level}` : ""}${future ? " is-future" : ""}${key === todayKey ? " is-today" : ""}" role="img" aria-label="${escapeHTML(label)}" title="${escapeHTML(label)}"></span>`);
        }
        weeks.push(`<span class="heat-week">${days.join("")}</span>`);
      }
      return `<div class="reading-heatmap" role="group" aria-label="Reading activity over the last 13 weeks">${weeks.join("")}</div>`;
    }

    statCard(label, value, icon) {
      const paths = STAT_ICONS[icon] || STAT_ICONS.book;
      return `<article class="stat-card"><span class="stat-icon stat-${escapeHTML(icon)}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">${paths}</svg></span><strong>${escapeHTML(String(value))}</strong><span>${escapeHTML(label)}</span></article>`;
    }

    continueReadingCard({ book, activity }) {
      const progress = Math.max(0, Math.min(99, Number(activity.progress) || 0));
      return `
        <section class="continue-card">
          <div class="continue-cover">${this.coverMarkup(book, "continue-cover-image")}</div>
          <div class="continue-copy"><span class="page-kicker">Continue reading</span><h2>${escapeHTML(book.title)}</h2><p>${escapeHTML(book.category || "Library")}${book.pages ? ` · ${Number(book.pages).toLocaleString()} ${pluralize(Number(book.pages), "page")}` : ""}</p><div class="reading-progress"><div class="progress-label"><span>Saved progress</span><span>${progress}%</span></div><div class="progress-track"><div class="progress-fill" style="--progress:${progress}%"></div></div></div></div>
          <button class="button" type="button" data-action="read-book" data-book-key="${escapeHTML(book.key)}">Resume</button>
        </section>
      `;
    }

    badgeShelf(streak) {
      const unlockedByDays = new Map(streak.badges.map((badge) => [Number(badge.days), badge]));
      return `<div class="milestone-grid">${Config.STREAK_MILESTONES.map((days) => {
        const badge = unlockedByDays.get(days);
        const title = streakTitle(days);
        if (badge) {
          return `<button class="milestone-card unlocked" type="button" data-action="view-badge" data-badge-id="${escapeHTML(badge.id)}"><span class="milestone-medal" aria-hidden="true">${escapeHTML(streakShort(days))}</span><strong>${escapeHTML(title)}</strong><small>Unlocked ${formatDate(badge.unlockedAt)}</small></button>`;
        }
        return `<div class="milestone-card locked"><span class="milestone-medal" aria-hidden="true">${escapeHTML(streakShort(days))}</span><strong>${escapeHTML(title)}</strong><small>Read ${days} ${pluralize(days, "day")} in a row</small></div>`;
      }).join("")}</div>`;
    }

    streakPanel(streak) {
      const nextTarget = streak.next || Math.max(365, streak.current + 1);
      const progress = Math.max(0, Math.min(100, Math.round((streak.current / nextTarget) * 100)));
      const remaining = streak.next ? streak.next - streak.current : 0;
      return `
        <section class="dashboard-section streak-panel">
          <header class="section-heading"><h2>Reading streak</h2><span>Personal best ${streak.best}</span></header>
          <div class="streak-hero">
            <div class="streak-dial" style="--streak-progress:${progress}%"><strong>${streak.current}</strong><span>${pluralize(streak.current, "day")}</span></div>
            <div><p>${streak.readToday ? "Today is counted. Come back tomorrow to extend your streak." : "Read anything today to keep your streak intact."}</p><small>${streak.next ? `${remaining} ${pluralize(remaining, "day")} until ${streakTitle(streak.next)}.` : "Every streak milestone is unlocked. Remarkable."}</small></div>
          </div>
          <div class="progress-track"><div class="progress-fill" style="--progress:${progress}%"></div></div>
        </section>
      `;
    }

    certificateShelf(achievements, challenge) {
      const cards = achievements.map((achievement) => {
        const books = this.certificateBooksFor(achievement);
        return `
          <article class="certificate-shelf-card">
            <span class="certificate-mini-seal" aria-hidden="true">✦</span>
            <div><span class="page-kicker">Avid Reader certificate</span><h3>${escapeHTML(this.store.currentUser.name)}</h3><p>${books.length} ${pluralize(books.length, "book")} completed · ${formatDate(achievement.unlockedAt)}</p><small>Scan the QR code to verify this record.</small></div>
            <button class="button button-secondary button-small" type="button" data-action="view-certificate" data-certificate-id="${escapeHTML(achievement.certificateId || achievement.id)}">View certificate</button>
          </article>
        `;
      });
      const target = Config.AVID_READER_TARGET;
      const progress = Math.min(100, Math.round((challenge.count / target) * 100));
      const progressCard = `<article class="certificate-progress-card"><span class="certificate-mini-seal" aria-hidden="true">✦</span><div><strong>${challenge.count} of ${target} books in ${Config.AVID_READER_WINDOW_DAYS} days</strong><p>Complete ${target} books inside ${Config.AVID_READER_WINDOW_DAYS} days to unlock a printable certificate and a scannable QR record of your achievement.</p><div class="progress-track"><div class="progress-fill" style="--progress:${progress}%"></div></div></div></article>`;
      return `<div class="certificate-shelf">${cards.join("")}${cards.length ? "" : progressCard}</div>`;
    }

    previousReadingCard({ book, activity }) {
      const progress = Math.max(0, Math.min(100, Number(activity.progress) || (activity.completedAt ? 100 : 0)));
      return `<article class="reading-card"><button class="cover-button" type="button" data-action="read-book" data-book-key="${escapeHTML(book.key)}">${this.coverMarkup(book, "reading-cover")}</button><div class="reading-copy"><span class="book-category">${escapeHTML(book.category || "Library")}</span><strong class="book-name">${escapeHTML(book.title)}</strong><span class="book-author">${escapeHTML(book.category || "Library edition")}</span><div class="reading-progress"><div class="progress-label"><span>${activity.completedAt ? "Completed" : "In progress"}</span><span>${progress}%</span></div><div class="progress-track"><div class="progress-fill" style="--progress:${progress}%"></div></div></div></div></article>`;
    }

    compactBookCard(book) {
      return `<article class="new-book-card"><div class="new-cover-stage"><button class="cover-button" type="button" data-action="view-book" data-book-key="${escapeHTML(book.key)}">${this.coverMarkup(book, "new-cover")}</button></div><strong class="book-name">${escapeHTML(book.title)}</strong><span class="book-author">${escapeHTML(book.category || "Public-domain edition")}</span></article>`;
    }

    listBookCard(book) {
      return `<article class="special-card"><button class="cover-button" type="button" data-action="view-book" data-book-key="${escapeHTML(book.key)}">${this.coverMarkup(book, "special-cover")}</button><div class="special-copy"><span>New archive entry</span><strong>${escapeHTML(book.title)}</strong><small>${escapeHTML(book.category || "Public-domain edition")}</small></div><button class="round-action" type="button" data-action="read-book" data-book-key="${escapeHTML(book.key)}" ${book.reader ? "" : "disabled"}>→</button></article>`;
    }

    challengeCard(challenge) {
      const target = Config.AVID_READER_TARGET;
      const progress = Math.min(100, Math.round((challenge.count / target) * 100));
      const earned = challenge.achievement;
      return `<section class="challenge-panel dashboard-challenge"><span class="badge badge-gold">${Config.AVID_READER_WINDOW_DAYS}-day reading target</span><h2>${earned ? "Certificate unlocked" : `${challenge.count} of ${target} books complete`}</h2><p>${earned ? `Earned ${formatDate(earned.unlockedAt)}. Your certificate carries a private discount voucher for premium books — one use, tied to your registered email.` : `Finish ${target} books inside ${Config.AVID_READER_WINDOW_DAYS} days to earn a printable certificate and a single-use discount voucher for the premium shelf.`}</p><div class="progress-track"><div class="progress-fill" style="--progress:${progress}%"></div></div>${earned ? `<button class="button button-small" type="button" data-action="view-certificate" data-certificate-id="${escapeHTML(earned.certificateId || earned.id)}">View certificate</button>` : ""}</section>`;
    }

    savedBookStatus(bookKey, userId = this.store.currentUser?.id) {
      const activity = this.store.state.readingActivity?.[userId]?.[bookKey];
      if (!activity) return "want";
      if (activity.completedAt) return "finished";
      if ((Number(activity.progress) || 0) > 0 || activity.lastReadAt || activity.startedAt) return "reading";
      return "want";
    }

    filterSavedStatus(status) {
      this.savedFilter = ["all", "want", "reading", "finished"].includes(status) ? status : "all";
      this.refreshView();
    }

    renderBookmarks() {
      const books = this.store.savedBookList();
      const counts = { all: books.length, want: 0, reading: 0, finished: 0 };
      books.forEach((book) => {
        const status = this.savedBookStatus(book.key);
        counts[status] = (counts[status] || 0) + 1;
      });
      const filters = [
        ["all", "All saved"],
        ["want", "Want to read"],
        ["reading", "In progress"],
        ["finished", "Finished"]
      ];
      const filtered = this.savedFilter === "all"
        ? books
        : books.filter((book) => this.savedBookStatus(book.key) === this.savedFilter);
      return `
        <section class="content-page saved-books-page">
          <header class="page-intro"><div><p class="page-kicker">Personal collection</p><h1>Saved books</h1><p>Metadata and reading shortcuts stored for ${escapeHTML(this.store.currentUser.name)}. Saved details remain available when the live catalog is offline.</p></div></header>
          <div class="saved-status-strip" role="group" aria-label="Filter saved books by reading status">
            ${filters.map(([value, label]) => `<button class="saved-status-card ${this.savedFilter === value ? "active" : ""}" type="button" data-action="filter-saved-status" data-status="${value}" aria-pressed="${this.savedFilter === value}"><strong>${counts[value] || 0}</strong><span>${label}</span></button>`).join("")}
          </div>
          <div class="tracked-book-list">${filtered.length || !books.length ? this.trackedBookShelfMarkup(filtered.length ? filtered : books) : this.emptyState("No saved books match this reading status yet.")}</div>
        </section>
      `;
    }

    renderHindi() {
      const books = Config.HINDI_BOOKS || [];
      const categories = ["all", ...new Set(books.map((book) => book.category))];
      const active = this.hindiCategory;
      const filtered = active === "all" ? books : books.filter((book) => book.category === active);
      const server = Boolean(this.backend?.available);
      return `
        <section class="content-page hindi-page">
          <header class="hindi-hero">
            <div class="hindi-hero-copy">
              <p class="page-kicker">हिंदी पुस्तकालय · मुफ़्त और खुला</p>
              <h1>हिंदी की अमर कृतियाँ</h1>
              <p class="hindi-lede">भगवद्गीता, रामायण, महाभारत और पुराणों से लेकर नीति, भक्ति, आयुर्वेद, योग, इतिहास, विज्ञान, नाटक और आत्मकथा तक — एक ही जगह, बिना शुल्क। पाठ सार्वजनिक स्रोतों और परियोजना स्वामी द्वारा उपलब्ध कराए गए संस्करणों से आते हैं।</p>
              <div class="hindi-hero-actions">
                ${this.store.currentUser
                  ? `<a class="button" href="#catalog" data-route-link>अंग्रेज़ी कैटलॉग</a>`
                  : `<button class="button" type="button" data-action="open-login">पढ़ने के लिए साइन इन करें</button>`}
                <a class="button button-secondary" href="#premium" data-route-link>प्रीमियम शेल्फ</a>
              </div>
            </div>
            <aside class="hindi-stat-card" aria-label="हिंदी संग्रह सारांश">
              <strong>${books.length}</strong>
              <span>हिंदी कृतियाँ</span>
              <small>${server ? "स्थानीय सर्वर से पाठ उपलब्ध" : "सीधे सार्वजनिक स्रोत से"}</small>
              <span class="backend-chip ${server ? "is-online" : ""}">${server ? "सर्वर ऑनलाइन" : "स्थानीय मोड"}</span>
            </aside>
          </header>

          <div class="hindi-filter-bar" role="group" aria-label="हिंदी श्रेणियाँ">
            ${categories.map((category) => `<button type="button" class="hindi-filter ${active === category ? "active" : ""}" data-action="filter-hindi" data-category="${escapeHTML(category)}">${category === "all" ? "सभी" : escapeHTML(category)}</button>`).join("")}
          </div>

          <div class="hindi-grid">
            ${filtered.map((book) => this.hindiBookCard(book)).join("")}
          </div>

          <p class="hindi-note">ये कृतियाँ सार्वजनिक डोमेन हैं और Internet Archive तथा Wikisource से आती हैं; कुछ संस्करण (जैसे भारत की खोज) परियोजना स्वामी द्वारा उपलब्ध कराए गए PDF हैं। स्थानीय सर्वर चालू होने पर पाठ पहली बार डाउनलोड होकर कैश होता है; सर्वर बंद होने पर पाठक सीधे स्रोत का प्रयास करता है। मूल स्रोत पर जाकर भी पढ़ा जा सकता है।</p>
        </section>
      `;
    }

    hindiBookCard(book) {
      const source = safeUrl(book.sourceUrl);
      const canRead = Boolean(book.reader);
      const premium = Boolean(book.premium);
      const unlocked = premium && Boolean(this.store.currentUser && this.store.hasPremiumAccess(book.key));
      return `
        <article class="hindi-book-card">
          <div class="hindi-cover-stage${book.reader?.engine === "pdf" ? " is-portrait" : ""}">
            ${this.coverMarkup(book, "hindi-cover-image")}
            <span class="hindi-cover-badge">${escapeHTML(book.category)}</span>
          </div>
          <div class="hindi-card-body">
            <span class="hindi-kicker">${escapeHTML(book.category)}${premium ? " · प्रीमियम" : ""}</span>
            <h2>${escapeHTML(book.title)}</h2>
            <p class="hindi-author">${book.pages ? `${Number(book.pages).toLocaleString()} पृष्ठ` : "सार्वजनिक डोमेन"}</p>
            <p class="hindi-summary">${escapeHTML(book.summary)}</p>
            <div class="hindi-actions">
              ${canRead
                ? `<button class="button" type="button" data-action="read-book" data-book-key="${escapeHTML(book.key)}">${premium && !unlocked ? "प्रीमियम में पढ़ें" : "पढ़ना शुरू करें"}</button>`
                : (source
                  ? `<a class="button button-secondary" href="${escapeHTML(source)}" target="_blank" rel="noopener noreferrer">स्रोत देखें</a>`
                  : `<button class="button button-secondary" type="button" disabled>स्रोत उपलब्ध नहीं</button>`)}
              ${source ? `<a class="hindi-source-link" href="${escapeHTML(source)}" target="_blank" rel="noopener noreferrer">मूल स्रोत</a>` : ""}
            </div>
          </div>
        </article>
      `;
    }

    hindiMiniCard(book) {
      return `
        <a class="hindi-mini" href="#hindi" data-route-link>
          <span>${escapeHTML(book.category)}</span>
          <strong>${escapeHTML(book.title)}</strong>
          <small>${escapeHTML(book.category)}</small>
        </a>
      `;
    }

    filterHindi(category) {
      this.hindiCategory = category || "all";
      this.refreshView();
    }

    renderPremium() {
      const user = this.store.currentUser;
      const total = Config.PREMIUM_BOOKS.length;
      const publicShelf = Config.PREMIUM_BOOKS.filter((book) => book.collection !== "Reader editions");
      const readerShelf = Config.PREMIUM_BOOKS.filter((book) => book.collection === "Reader editions");
      const readerBackendOnly = readerShelf.length > 0 && readerShelf.every((book) => this.premiumEditionNeedsBackend(book));
      const status = user ? this.store.premiumAccessStatus() : null;
      const vouchers = user ? this.store.availableVouchers() : [];
      const planNote = user
        ? (status.active ? `Your access: ${escapeHTML(status.label)}` : "No active premium access yet.")
        : "Sign in to choose a plan.";
      const planKickers = { single: "One book", monthly: "Complete section", yearly: "Best value" };
      const actionLabels = { single: "Pick a title", monthly: "Get 1 month", yearly: "Get 1 year" };
      const completeActive = Boolean(user && status?.monthlyActive);
      const lifetimeAll = Boolean(user && status?.lifetimeAll);
      const ownerReview = Boolean(user && this.isOwnerUser(user));
      const planButton = (plan) => {
        const label = actionLabels[plan.id] || `Get ${plan.name}`;
        if (ownerReview) {
          return `<button class="button button-secondary" type="button" disabled>Owner review · included</button>`;
        }
        if (lifetimeAll) {
          return `<button class="button button-secondary" type="button" disabled>Lifetime access active</button>`;
        }
        if (completeActive) {
          return `<button class="button button-secondary" type="button" disabled>Included until ${formatDate(status.monthlyUntil)}</button>`;
        }
        if (plan.scope === "book") {
          return `<button class="button button-secondary" type="button" data-action="scroll-section" data-section="premium-shelf">${escapeHTML(label)} · ₹${plan.price}</button>`;
        }
        return user
          ? `<button class="button" type="button" data-action="buy-plan" data-plan="${plan.id}">${escapeHTML(label)} · ₹${plan.price}</button>`
          : `<button class="button" type="button" data-action="open-login">Sign in · ₹${plan.price}</button>`;
      };
      const voucherLocked = lifetimeAll || completeActive || ownerReview;
      return `
        <section class="content-page premium-page">
          <header class="premium-hero">
            <div class="premium-hero-copy">
              <p class="page-kicker">Members' reading room</p>
              <h1>Premium books</h1>
              <p class="premium-lede">A curated shelf of public-domain essentials and supplied PDF editions — philosophy, classics, cognition, mindset and money. Choose one book for two weeks, the complete Premium section for one month, or the complete Premium section for one year.</p>
              <div class="premium-hero-actions">
                <a class="button button-secondary" href="#catalog" data-route-link>Browse the free catalog</a>
                ${user
                  ? `<button class="button" type="button" data-action="scroll-section" data-section="premium-plans">View plans</button>`
                  : `<button class="button" type="button" data-action="open-login">Sign in to subscribe</button>`}
              </div>
            </div>
            <aside class="premium-status-card" aria-label="Premium access summary">
              <span class="page-kicker">Your premium access</span>
              <strong>${user ? (status.active ? "Active" : "Locked") : "Guest"}</strong>
              <span>${planNote}</span>
              <div class="progress-track"><div class="progress-fill" style="--progress:${user && status.active ? 100 : 12}%"></div></div>
            </aside>
          </header>

          ${vouchers.length ? vouchers.map((voucher) => `
            <div class="voucher-banner" role="status">
              <span class="voucher-tag">${voucher.discountPercent}% OFF</span>
              <div>
                <strong>Hurray! Your certificate voucher is ready.</strong>
                <p>Code <b>${escapeHTML(voucher.code)}</b> · valid until ${formatDate(voucher.expiresAt)}. One voucher per order, one use only, tied to ${escapeHTML(voucher.email)}. Another voucher cannot be applied to a plan until its active access expires.</p>
              </div>
              ${voucherLocked
                ? `<button class="button button-small button-secondary" type="button" disabled>${lifetimeAll ? "Access already active" : "Use after expiry"}</button>`
                : `<button class="button button-small" type="button" data-action="buy-plan" data-plan="monthly" data-voucher-code="${escapeHTML(voucher.code)}">Use on a plan</button>`}
            </div>
          `).join("") : ""}

          <section class="premium-plans" id="premium-plans" aria-labelledby="premium-plans-title">
            <header class="section-heading">
              <div>
                <p class="page-kicker">Simple pricing · demo checkout</p>
                <h2 id="premium-plans-title">Choose how you read</h2>
              </div>
              <span class="premium-rights-badge">INR</span>
            </header>
            <div class="plan-grid">
              ${Config.PREMIUM_PLANS.map((plan) => `
                <article class="plan-card ${plan.id === "yearly" ? "plan-card-featured" : ""}">
                  <span class="page-kicker">${planKickers[plan.id] || "Premium"}</span>
                  <h3>${escapeHTML(plan.name)}</h3>
                  <p class="plan-price"><strong>₹${plan.price}</strong><span>${escapeHTML(plan.priceSuffix || "")}</span></p>
                  <p class="plan-tagline">${escapeHTML(plan.tagline)}</p>
                  <p class="plan-detail">${escapeHTML(plan.detail)}</p>
                  ${planButton(plan)}
                </article>
              `).join("")}
            </div>
            <p class="premium-rules">One voucher per order — vouchers never stack. Complete Premium already covers every premium book, so no other plan or extra voucher can be applied until it expires. A 2-week book pass works the same way for that same book.</p>
            <p class="premium-note">This is a local demo checkout — no real payment is taken and no card details are collected. Premium access is stored in this browser.</p>
          </section>

          <div id="premium-shelf"></div>
          <div class="premium-grid">
            ${publicShelf.map((book) => this.premiumBookCard(book, user)).join("")}
          </div>

          <p class="premium-note">The public-domain shelf above is drawn from ordinary Project Gutenberg texts. Reading it here requires an active premium plan.</p>

          ${readerShelf.length ? `
            <section class="premium-reader-shelf" aria-labelledby="premium-reader-shelf-title">
              <header class="section-heading">
                <div>
                  <p class="page-kicker">PDF reader editions</p>
                  <h2 id="premium-reader-shelf-title">Mind, meaning &amp; money shelf</h2>
                </div>
                <span class="premium-rights-badge">${readerBackendOnly ? "Backend required" : "PDF edition"}</span>
              </header>
              <p class="premium-spotlight-note">${readerBackendOnly
                ? "These PDF editions are kept off the public static deployment and are served by the ScholarScroll backend. Connect a backend in Settings to read them here; the public-domain shelf above still works in local mode."
                : "These PDF editions were supplied by the project owner for this demo. They open in the PDF.js reader with zoom, portrait/landscape layout and light/dark themes. Check that you have the right to use each copy in your jurisdiction; they are not downloads from Project Gutenberg."}</p>
              <div class="premium-grid">
                ${readerShelf.map((book) => this.premiumBookCard(book, user)).join("")}
              </div>
            </section>
          ` : ""}

          <section class="premium-spotlight" aria-labelledby="premium-spotlight-title">
            <header class="section-heading">
              <div>
                <p class="page-kicker">Modern bestsellers · rights-aware preview</p>
                <h2 id="premium-spotlight-title">Books people keep asking for</h2>
              </div>
              <span class="premium-rights-badge">Preview only</span>
            </header>
            <p class="premium-spotlight-note">These popular titles are still protected by copyright and no reader copy has been supplied, so ScholarScroll cannot host their full text. The cards below link to an Open Library record so you can borrow, preview or buy a licensed copy. They are not part of the paid shelf.</p>
            <div class="premium-spotlight-grid">
              ${Config.PREMIUM_SPOTLIGHT.map((book) => this.premiumSpotlightCard(book)).join("")}
            </div>
          </section>
        </section>
      `;
    }

    premiumSpotlightCard(book) {
      const link = safeUrl(book.sourceUrl);
      return `
        <article class="premium-card premium-card-spotlight">
          <div class="premium-cover-stage">
            ${this.coverMarkup(book, "premium-cover-image")}
            <span class="premium-access-badge premium-access-badge-muted">${escapeHTML(book.rights || "Copyrighted")}</span>
          </div>
          <div class="premium-card-body">
            <span class="book-category">${escapeHTML(book.category)}</span>
            <h3>${escapeHTML(book.title)}</h3>
            ${book.subtitle ? `<p class="premium-spotlight-subtitle">${escapeHTML(book.subtitle)}</p>` : ""}
            <p class="premium-author">${escapeHTML(book.category)}</p>
            <p class="premium-summary">${escapeHTML(book.summary)}</p>
            <div class="premium-card-actions">
              <small>Full text not supplied</small>
              ${link
                ? `<a class="button button-secondary" href="${escapeHTML(link)}" target="_blank" rel="noopener noreferrer">Find a licensed copy</a>`
                : `<button class="button button-secondary" type="button" disabled>Preview unavailable</button>`}
            </div>
          </div>
        </article>
      `;
    }

    premiumBookCard(book, user) {
      const edition = book.collection === "Reader editions" ? "PDF edition" : "Gutenberg text";
      const ownerReview = Boolean(user && this.isOwnerUser(user));
      const unlocked = Boolean(user && this.store.hasPremiumAccess(book.key));
      const status = user ? this.store.premiumAccessStatus() : null;
      const access = user ? this.store.premiumAccessFor(user.id) : null;
      const bookRecord = access?.books?.[book.key] || null;
      const bookPassActive = Boolean(bookRecord && this.store.bookAccessActive(bookRecord));
      const legacyBookLifetime = Boolean(status?.lifetimeAll || (bookPassActive && (bookRecord.lifetime || !bookRecord.expiresAt)));
      const needsBackend = this.premiumEditionNeedsBackend(book);
      const accessLabel = unlocked
        ? (ownerReview ? "Owner review" : legacyBookLifetime ? "Lifetime access" : status?.monthlyActive ? "Complete Premium" : bookPassActive ? "Book pass" : "Premium")
        : "Premium";
      const includedLabel = unlocked
        ? (ownerReview
            ? "Free owner review · no order needed"
            : legacyBookLifetime
              ? "Included for life"
              : bookPassActive
                ? `Access until ${formatDate(bookRecord.expiresAt)}`
                : status?.monthlyActive
                  ? `Complete Premium until ${formatDate(status.monthlyUntil)}`
                  : "Included in your access")
        : "Premium access required";
      const singlePlan = this.store.planById("single");
      return `
        <article class="premium-card ${unlocked ? "is-open" : "is-locked"} ${needsBackend ? "is-backend-only" : ""}">
          <div class="premium-cover-stage">
            ${this.coverMarkup(book, "premium-cover-image")}
            <span class="premium-access-badge ${unlocked ? "" : "premium-access-badge-muted"}">${escapeHTML(needsBackend ? "Backend required" : unlocked ? accessLabel : edition)}</span>
          </div>
          <div class="premium-card-body">
            <span class="book-category">${escapeHTML(book.categoryEn || book.category)}</span>
            <h2>${escapeHTML(book.title)}</h2>
            <p class="premium-author">${escapeHTML(edition)}</p>
            <p class="premium-summary">${escapeHTML(book.summary)}</p>
            <div class="premium-card-actions">
              <small>${book.pages ? `${book.pages} pages · ` : ""}${needsBackend ? "PDF served by the backend" : includedLabel}</small>
              ${needsBackend
                ? `<button class="button button-secondary" type="button" data-action="premium-backend-help">Connect backend</button>`
                : unlocked
                  ? `<button class="button" type="button" data-action="read-book" data-book-key="${escapeHTML(book.key)}">${ownerReview ? "Review now" : "Read now"}</button>`
                  : user
                    ? `<button class="button" type="button" data-action="buy-single" data-book-key="${escapeHTML(book.key)}">One book · 2 weeks · ₹${singlePlan?.price ?? 50}</button>`
                    : `<button class="button" type="button" data-action="open-login">Sign in for access</button>`}
            </div>
          </div>
        </article>
      `;
    }

    renderAcademic() {
      const data = window.LibraryAcademic;
      if (!data) return this.emptyState("The academic catalogue is not available in this build.");
      const profile = this.store.academicProfile();
      const books = this.store.academicCatalog();
      const subjects = data.subjects;
      const user = this.store.currentUser;
      if (user) this.store.touchAcademicMember(user.id);
      this.maybeRunAcademicReminders();
      const myLoans = user ? this.store.academicLoansByUser(user.id) : [];
      const openLoans = myLoans.filter((loan) => ["requested", "active"].includes(loan.status));
      const overdueLoans = openLoans.filter((loan) => loan.status === "active" && data.loanFine(loan, profile).overdueDays > 0);
      const totalCopies = books.reduce((sum, book) => sum + Math.max(0, Number(book.copies) || 0), 0);
      const onLoan = books.reduce((sum, book) => sum + this.store.academicAvailability(book).issued, 0);
      const activeSubject = this.academic.subject;
      const subjectLabel = subjects.find((subject) => subject.key === activeSubject)?.label || "All subjects";
      return `
        <section class="content-page academic-page">
          <header class="academic-hero">
            <div class="academic-hero-copy">
              <p class="page-kicker">Academic library · circulation desk</p>
              <h1>Course books, on the shelf and on issue.</h1>
              <p class="academic-lede">CSE, cyber security, data science, artificial intelligence, machine learning, IoT, mathematics, physics, chemistry, electrical engineering and electronics reference titles. Every record carries a real shelf code, copy count, issue period and per-day fine. Request a physical copy or open an available open-access edition.</p>
              <div class="academic-hero-actions">
                <button class="button" type="button" data-action="scroll-section" data-section="academic-shelf">Browse the academic shelf</button>
                ${user
                  ? `<button class="button button-secondary" type="button" data-action="scroll-section" data-section="academic-loans">My Issues${openLoans.length ? ` · ${openLoans.length}` : ""}</button>`
                  : `<button class="button button-secondary" type="button" data-action="open-login">Sign in to request a book</button>`}
                ${this.isAdminUser(user) ? `<a class="button button-secondary" href="#academic-desk">Librarian desk</a>` : ""}
              </div>
            </div>
            <aside class="academic-hero-card" aria-label="Academic shelf summary">
              <span class="page-kicker">Shelf at a glance</span>
              <strong>${books.length}</strong>
              <span>${pluralize(books.length, "title")} across ${subjects.length - 1} subjects</span>
              <div class="academic-hero-stats">
                <span><b>${totalCopies}</b> copies</span>
                <span><b>${onLoan}</b> issued</span>
              </div>
              <p>${profile.defaultLoanDays}-day standard issue · ₹${profile.finePerDay} per overdue day · ${profile.maxLoans} books per reader</p>
              ${overdueLoans.length ? `<span class="academic-hero-alert">${overdueLoans.length} ${pluralize(overdueLoans.length, "issue")} overdue</span>` : ""}
            </aside>
          </header>

          <div class="academic-policy-strip" role="note">
            <span><b>Join code</b> · connect with the code your librarian shares</span>
            <span><b>ERP verified</b> · requests need a valid student ID</span>
            <span><b>Physical</b> · collect from the shelf code after approval</span>
            <span><b>Reminders</b> · email notes on issue, ${profile.reminderDaysBefore || 2} days before, and on the due date</span>
          </div>

          ${this.academicMembershipPanel(profile, user)}
          ${this.academicResourcesPanel(profile, user)}

          ${this.academicLoanPanel(myLoans, profile)}

          <section class="academic-shelf" id="academic-shelf" aria-labelledby="academic-shelf-title">
            <header class="section-heading">
              <div>
                <p class="page-kicker">${escapeHTML(subjectLabel)}</p>
                <h2 id="academic-shelf-title">Academic collection</h2>
              </div>
              <div class="academic-shelf-tools">
                <label class="academic-search"><span class="sr-only">Search academic books</span><input type="search" placeholder="Search title, ISBN or shelf" value="${escapeHTML(this.academic.query)}" data-academic-search autocomplete="off"></label>
                <label class="academic-toggle"><input type="checkbox" data-academic-available ${this.academic.availableOnly ? "checked" : ""}> Available only</label>
              </div>
            </header>
            <div class="academic-subject-row" role="group" aria-label="Filter by subject">
              ${subjects.map((subject) => `
                <button type="button" class="academic-subject-filter ${activeSubject === subject.key ? "is-active" : ""}" data-action="filter-academic-subject" data-subject="${escapeHTML(subject.key)}" aria-pressed="${activeSubject === subject.key}">
                  <span>${escapeHTML(subject.short)}</span>
                  ${subject.key === "all" ? `<small>${books.length}</small>` : `<small>${books.filter((book) => book.category === subject.key).length}</small>`}
                </button>
              `).join("")}
            </div>
            <p class="academic-count" data-academic-count>${this.academicResultCount()}</p>
            <div class="academic-grid" id="academic-results">${this.academicResultsMarkup()}</div>
          </section>

          <section class="academic-explainer" aria-label="How academic circulation works">
            <article>
              <span class="academic-explainer-icon">01</span>
              <h2>Request with your ERP ID</h2>
              <p>Requests are checked against the library's ERP pattern and email before they reach the desk. Passwords, OTPs and card numbers are never accepted in a request.</p>
            </article>
            <article>
              <span class="academic-explainer-icon">02</span>
              <h2>Collect or open</h2>
              <p>Physical copies are issued after librarian approval and collected from the printed shelf code. Digital copies open the open-access edition in the existing reader, for the approved period.</p>
            </article>
            <article>
              <span class="academic-explainer-icon">03</span>
              <h2>Return and settle fines</h2>
              <p>Returns are recorded against the same ledger a librarian sees. Overdue days are calculated from the due date at ₹${profile.finePerDay} per day, and the outstanding amount stays on the ticket.</p>
            </article>
            <article>
              <span class="academic-explainer-icon">04</span>
              <h2>One secure record</h2>
              <p>Published titles, copies, reservations and returns live in one academic record. Local demo mode keeps it in this browser; the optional Python/SQLite backend keeps it on the server.</p>
            </article>
          </section>

          ${this.isAdminUser(user) ? `
            <aside class="academic-desk-cta">
              <div><p class="page-kicker">Librarian tools</p><h2>Publish titles and run the circulation desk</h2><p>Approve requests, issue physical or digital copies, record returns and keep the academic register in one place.</p></div>
              <a class="button" href="#academic-desk">Open the librarian desk</a>
            </aside>
          ` : ""}
        </section>
      `;
    }

    academicFilteredBooks() {
      const data = window.LibraryAcademic;
      if (!data) return [];
      return this.store.academicCatalog().filter((book) => {
        if (this.academic.subject !== "all" && book.category !== this.academic.subject) return false;
        if (!data.matchesQuery(book, this.academic.query)) return false;
        if (this.academic.availableOnly) {
          const summary = this.store.academicAvailability(book);
          if (summary.available <= 0 && !book.referenceOnly) return false;
        }
        return true;
      });
    }

    academicResultCount() {
      const count = this.academicFilteredBooks().length;
      return `${count} ${pluralize(count, "title")} shown${this.academic.query ? ` for “${escapeHTML(this.academic.query)}”` : ""}`;
    }

    academicResultsMarkup() {
      const books = this.academicFilteredBooks();
      if (!books.length) {
        return `<div class="academic-empty"><strong>No academic title matches that filter.</strong><p>Try another subject, clear the availability filter, or ask a librarian to publish the title.</p><button class="button button-secondary button-small" type="button" data-action="clear-academic-filters">Clear academic filters</button></div>`;
      }
      return books.map((book) => this.academicBookCard(book)).join("");
    }

    academicBookCard(book) {
      const data = window.LibraryAcademic;
      const profile = this.store.academicProfile();
      const summary = this.store.academicAvailability(book);
      const label = data?.availabilityLabel(book, summary) || "Availability unknown";
      const user = this.store.currentUser;
      const ownerReview = Boolean(user && this.isOwnerUser(user));
      const myLoan = user
        ? this.store.academicLoansByUser(user.id).find((loan) => loan.bookKey === book.key && ["requested", "active"].includes(loan.status))
        : null;
      const digital = String(book.digitalUrl || "").trim();
      const digitalLink = safeMediaUrl(digital);
      const isPdf = /\.pdf(?:[?#].*)?$/i.test(digital);
      const formats = [];
      if (["physical", "both"].includes(book.format) && !book.referenceOnly) formats.push("Physical");
      if (book.format === "digital" || book.format === "both") formats.push(isPdf ? "PDF" : "Online");
      if (book.referenceOnly) formats.push("Reference only");

      let primaryAction = "";
      if (ownerReview) {
        primaryAction = `<button class="button button-secondary" type="button" data-action="view-academic" data-book-key="${escapeHTML(book.key)}">Review details</button>`;
      } else if (myLoan) {
        primaryAction = `<button class="button button-secondary" type="button" data-action="view-academic-ticket" data-loan-id="${escapeHTML(myLoan.id)}">${myLoan.status === "requested" ? "Request pending" : "Issued · ticket"}</button>`;
      } else if (book.referenceOnly) {
        primaryAction = `<button class="button button-secondary" type="button" disabled>Reference only</button>`;
      } else if (summary.available <= 0) {
        primaryAction = `<button class="button button-secondary" type="button" disabled>All copies issued</button>`;
      } else if (!user) {
        primaryAction = `<button class="button button-secondary" type="button" data-action="view-academic" data-book-key="${escapeHTML(book.key)}">View details</button>`;
      } else {
        primaryAction = `<button class="button" type="button" data-action="request-academic" data-book-key="${escapeHTML(book.key)}">Request issue</button>`;
      }

      let digitalAction = "";
      if (digital && isPdf) {
        digitalAction = `<button class="button button-secondary" type="button" data-action="read-academic" data-book-key="${escapeHTML(book.key)}">${ownerReview ? "Review PDF" : "Read PDF"}</button>`;
      } else if (digital && digitalLink) {
        digitalAction = `<button class="button button-secondary" type="button" data-action="read-academic" data-book-key="${escapeHTML(book.key)}">${ownerReview ? "Review digital edition" : "Open digital edition"}</button>`;
      }

      return `
        <article class="academic-card academic-card-${summary.state}">
          <div class="academic-cover-stage">
            <button class="academic-cover-button" type="button" data-action="view-academic" data-book-key="${escapeHTML(book.key)}" aria-label="View ${escapeHTML(book.title)}">
              ${this.coverMarkup(book, "academic-cover-image")}
            </button>
            <span class="academic-availability academic-availability-${summary.state}">${escapeHTML(label)}</span>
            <span class="academic-format-row">${formats.map((format) => `<span>${escapeHTML(format)}</span>`).join("")}</span>
          </div>
          <div class="academic-card-body">
            <span class="academic-subject-tag">${escapeHTML(book.category)}</span>
            <button class="academic-title-button" type="button" data-action="view-academic" data-book-key="${escapeHTML(book.key)}">${escapeHTML(book.title)}</button>
            <p class="academic-author">${escapeHTML(book.edition || "Library edition")}</p>
            <p class="academic-summary">${escapeHTML(book.summary || "A course reference title in the academic collection.")}</p>
            <details class="academic-disclosure">
              <summary><span>Details</span><small>Edition, ISBN, shelf &amp; issue terms</small></summary>
              <dl class="academic-meta">
                <div><dt>Edition</dt><dd>${escapeHTML(book.edition || "Library edition")}</dd></div>
                <div><dt>ISBN</dt><dd>${escapeHTML(book.isbn || "—")}</dd></div>
                <div><dt>Shelf</dt><dd>${escapeHTML(book.shelf || "—")}</dd></div>
                <div><dt>Issue</dt><dd>${Number(book.loanDays) || profile.defaultLoanDays} days · ₹${Number(book.finePerDay ?? profile.finePerDay) || 0}/day</dd></div>
              </dl>
            </details>
            <div class="academic-card-actions">
              ${primaryAction}
              ${digitalAction}
            </div>
          </div>
        </article>
      `;
    }

    academicMemberIdentity(member) {
      if (!member) return "";
      if (member.role === "school") {
        return `Class ${member.className || "—"}${member.section ? ` · Section ${member.section}` : ""}`;
      }
      if (member.role === "college") {
        return [member.branch || "College member", member.section ? `Sec ${member.section}` : "", member.erpId ? `ERP ${member.erpId}` : ""]
          .filter(Boolean)
          .join(" · ");
      }
      return member.cardNumber ? `Card ${member.cardNumber}` : "Public member";
    }

    academicMembershipPanel(profile, user) {
      const member = user ? this.store.academicMemberFor(user.id) : null;
      if (this.isOwnerUser(user)) {
        return `
          <section class="academic-membership academic-membership-owner" id="academic-membership" aria-labelledby="academic-membership-title">
            <div class="academic-membership-copy">
              <p class="page-kicker">Owner review access</p>
              <h2 id="academic-membership-title">Review every academic title silently</h2>
              <p>Digital editions and premium books open directly for the owner without creating loans, memberships, orders, vouchers or reading records. Library details are available in the librarian desk and Settings.</p>
            </div>
            <div class="academic-membership-side">
              <span class="academic-join-code">${escapeHTML(profile.code)}</span>
              <a class="button button-secondary" href="#academic-desk" data-route-link>Open the librarian desk</a>
              <small>Connect code ${escapeHTML(profile.code)} · read-only owner review</small>
            </div>
          </section>`;
      }
      if (!user) {
        return `
          <section class="academic-membership" id="academic-membership" aria-labelledby="academic-membership-title">
            <div class="academic-membership-copy">
              <p class="page-kicker">Your library</p>
              <h2 id="academic-membership-title">Connect with your institution</h2>
              <p>Sign in, then enter the join code your librarian shares. The code keeps your issues, templates and reminders inside your own school, college or public library.</p>
            </div>
            <div class="academic-membership-side">
              <button class="button" type="button" data-action="open-login">Sign in to connect</button>
              <small>Your join code is separate from your login password.</small>
            </div>
          </section>`;
      }
      if (!member) {
        if (this.isAdminUser(user)) {
          return `
            <section class="academic-membership" id="academic-membership" aria-labelledby="academic-membership-title">
              <div class="academic-membership-copy">
                <p class="page-kicker">Librarian account</p>
                <h2 id="academic-membership-title">Share your join code</h2>
                <p>Students and patrons use this code to connect to ${escapeHTML(profile.name)}. It is separate from any login password and unlocks the roster, issues and code-gated resources.</p>
              </div>
              <div class="academic-membership-side">
                <span class="academic-join-code">${escapeHTML(profile.code)}</span>
                <a class="button button-secondary" href="#academic-desk" data-route-link>Open the librarian desk</a>
                <small>Change the code any time from the desk policy form.</small>
              </div>
            </section>`;
        }
        return `
          <section class="academic-membership" id="academic-membership" aria-labelledby="academic-membership-title">
            <div class="academic-membership-copy">
              <p class="page-kicker">Your library</p>
              <h2 id="academic-membership-title">Connect to ${escapeHTML(profile.name)}</h2>
              <p>Enter the join code your librarian shared, plus your class or branch details. Connecting unlocks reservations, templates and email reminders for this library only.</p>
            </div>
            <div class="academic-membership-side">
              <button class="button" type="button" data-action="join-academic-library">Enter my library code</button>
              <small>Ask the librarian for the current code. It is not your login password.</small>
            </div>
          </section>`;
      }
      const status = member.verified
        ? `<span class="academic-member-chip academic-member-verified">Verified member</span>`
        : `<span class="academic-member-chip academic-member-pending">Awaiting librarian verification</span>`;
      return `
        <section class="academic-membership academic-membership-connected" id="academic-membership" aria-labelledby="academic-membership-title">
          <div class="academic-membership-copy">
            <p class="page-kicker">Connected library · ${escapeHTML(member.libraryCode)}</p>
            <h2 id="academic-membership-title">${escapeHTML(profile.name)}</h2>
            <p>${escapeHTML(this.academicMemberIdentity(member))}</p>
            <div class="academic-membership-meta">
              ${status}
              <span>Last access ${escapeHTML(formatDateTime(member.lastAccessAt))}</span>
            </div>
          </div>
          <div class="academic-membership-side">
            <label class="academic-switch">
              <input type="checkbox" data-academic-reminders ${member.remindersEnabled !== false ? "checked" : ""}>
              <span><b>Email reminders</b><small>${member.remindersEnabled !== false ? "On · issue day, due soon and due date" : "Off · no reminder emails"}</small></span>
            </label>
            <div class="academic-membership-actions">
              <button class="text-button" type="button" data-action="scroll-section" data-section="academic-resources">Library resources</button>
              <button class="text-button" type="button" data-action="join-academic-library">Update details</button>
              <button class="text-button academic-danger-link" type="button" data-action="leave-academic-library">Leave library</button>
            </div>
          </div>
        </section>`;
    }

    academicResourcesPanel(profile, user) {
      const member = user ? this.store.academicMemberFor(user.id) : null;
      const unlocked = Boolean(member) || this.isAdminUser(user);
      const resources = unlocked ? this.store.academicResourcesFor(profile.code) : [];
      const typeLabel = (key) => window.LibraryAcademic?.resourceTypes?.find((item) => item.key === key)?.label || "Resource";
      return `
        <section class="academic-resources" id="academic-resources" aria-labelledby="academic-resources-title">
          <header class="section-heading">
            <div>
              <p class="page-kicker">Code-gated resources</p>
              <h2 id="academic-resources-title">Templates, papers and practice sheets</h2>
            </div>
            <span>${unlocked ? `${resources.length} ${pluralize(resources.length, "resource")}` : "Library members only"}</span>
          </header>
          ${!unlocked
            ? `<div class="academic-empty academic-empty-inline"><p>These files are shared by your librarian and unlock only after you connect with the library join code.</p>${user ? `<button class="button button-small" type="button" data-action="join-academic-library">Enter library code</button>` : `<button class="button button-small" type="button" data-action="open-login">Sign in to connect</button>`}</div>`
            : resources.length
              ? `<div class="academic-resource-list">${resources.map((resource) => {
                const href = /^https:\/\//i.test(resource.url) ? safeUrl(resource.url) : resource.url;
                return `<article class="academic-resource-card">
                  <span class="academic-resource-type">${escapeHTML(typeLabel(resource.type))}</span>
                  <strong>${escapeHTML(resource.title)}</strong>
                  <small>${escapeHTML(resource.subject || "General")} · added ${escapeHTML(formatDate(resource.addedAt))}</small>
                  <p>${escapeHTML(resource.description || "Shared by your librarian.")}</p>
                  ${href ? `<a class="button button-secondary button-small" href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">Open resource</a>` : ""}
                </article>`;
              }).join("")}</div>`
              : `<div class="academic-empty academic-empty-inline"><p>No templates or practice sheets have been published for this library yet.</p></div>`}
        </section>`;
    }

    academicLoanPanel(myLoans, profile) {
      const user = this.store.currentUser;
      const data = window.LibraryAcademic;
      const recent = myLoans
        .slice()
        .sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")))
        .slice(0, 6);
      return `
        <section class="academic-loans" id="academic-loans" aria-labelledby="academic-loans-title">
          <header class="section-heading">
            <div>
              <p class="page-kicker">Your circulation record</p>
              <h2 id="academic-loans-title">${user ? "Issues and reservations" : "Sign in to borrow"}</h2>
            </div>
            ${user ? `<span>${myLoans.filter((loan) => loan.status === "active").length} issued · ${myLoans.filter((loan) => loan.status === "requested").length} pending</span>` : ""}
          </header>
          ${!user
            ? `<div class="academic-empty academic-empty-inline"><p>Requests are tied to your account so a librarian can verify the ERP ID and keep one record. Sign in with a student account to reserve a copy.</p><button class="button button-small" type="button" data-action="open-login">Sign in</button></div>`
            : recent.length
              ? `<div class="academic-loan-list">${recent.map((loan) => this.academicLoanCard(loan, profile)).join("")}</div>`
              : `<div class="academic-empty academic-empty-inline"><p>No academic issues yet. Request a physical copy or open a digital edition from the shelf below.</p></div>`}
        </section>
      `;
    }

    academicLoanCard(loan, profile) {
      const data = window.LibraryAcademic;
      const book = this.store.academicBook(loan.bookKey);
      const status = data?.loanStatus(loan, profile) || { key: "unknown", label: "Unknown", fine: 0, overdueDays: 0 };
      const due = loan.status === "active" && loan.dueAt ? `Due ${formatDate(loan.dueAt)}` : loan.status === "requested" ? "Awaiting librarian approval" : loan.status === "returned" ? `Returned ${formatDate(loan.returnedAt)}` : "Closed";
      const coverBook = book || { key: loan.bookKey, title: loan.bookTitle || "Academic title" };
      return `
        <article class="academic-loan-card academic-loan-${status.key}">
          <div class="academic-loan-cover">${this.coverMarkup(coverBook, "academic-cover-image")}</div>
          <div class="academic-loan-copy">
            <span class="academic-subject-tag">${escapeHTML(book?.category || "Academic")}</span>
            <strong>${escapeHTML(loan.bookTitle || book?.title || "Academic title")}</strong>
            <span>${escapeHTML(loan.format === "digital" ? "Digital access" : "Physical copy")} · ${escapeHTML(due)}</span>
            <small>${escapeHTML(loan.erpId || "")}${loan.finePerDay ? ` · ₹${loan.finePerDay}/day late` : ""}${loan.renewals ? ` · renewed ${loan.renewals}×` : ""}</small>
          </div>
          <div class="academic-loan-side">
            <span class="academic-status-chip academic-status-${status.key}">${escapeHTML(status.label)}</span>
            <div class="academic-loan-actions">
              <button class="text-button" type="button" data-action="view-academic-ticket" data-loan-id="${escapeHTML(loan.id)}">Ticket</button>
              ${loan.status === "requested" ? `<button class="text-button" type="button" data-action="cancel-academic-loan" data-loan-id="${escapeHTML(loan.id)}">Cancel</button>` : ""}
              ${loan.status === "active" ? `<button class="text-button" type="button" data-action="return-academic-loan" data-loan-id="${escapeHTML(loan.id)}">Return</button>` : ""}
            </div>
          </div>
        </article>
      `;
    }

    renderAcademicDesk() {
      const data = window.LibraryAcademic;
      const user = this.store.currentUser;
      if (!user || !this.isAdminUser(user)) {
        return this.emptyState("The librarian desk is available to administrator accounts.");
      }
      if (!data) return this.emptyState("The academic catalogue is not available in this build.");
      const profile = this.store.academicProfile();
      const books = this.store.academicCatalog();
      const loans = this.store.state.academicLoans || [];
      const pending = loans.filter((loan) => loan.status === "requested");
      const active = loans.filter((loan) => loan.status === "active");
      const history = loans.filter((loan) => ["returned", "rejected", "cancelled"].includes(loan.status)).slice(0, 12);
      const overdue = active.filter((loan) => data.loanFine(loan, profile).overdueDays > 0);
      const fines = active.reduce((sum, loan) => sum + data.loanFine(loan, profile).fine, 0);
      const customKeys = new Set((this.store.state.academicBooks || []).map((book) => book.key));
      const totalCopies = books.reduce((sum, book) => sum + Math.max(0, Number(book.copies) || 0), 0);
      const members = this.store.academicActiveMembers();
      const unverified = members.filter((member) => !member.verified).length;
      const remindersOn = members.filter((member) => member.remindersEnabled !== false).length;
      const resources = this.store.academicResourcesFor(profile.code);
      const reminderLog = (this.store.state.academicReminders || [])
        .slice()
        .sort((left, right) => String(right.sentAt || "").localeCompare(String(left.sentAt || "")))
        .slice(0, 10);
      return `
        <section class="content-page academic-desk-page">
          <header class="page-intro academic-desk-intro">
            <div>
              <p class="page-kicker">Librarian desk · ${escapeHTML(profile.name)}</p>
              <h1>Circulation &amp; academic records</h1>
              <p>Approve ERP-validated requests, issue physical or digital copies for a fixed period, record returns and keep every fine in one ledger. ${this.backend?.available ? "Changes are mirrored to the Python/SQLite backend." : "Local demo mode stores changes in this browser; connect the backend for shared records."}</p>
            </div>
            <div class="academic-desk-actions">
              <button class="button button-secondary button-small" type="button" data-action="export-academic-records">Export issue register</button>
              <a class="button button-small" href="#academic" data-route-link>View public shelf</a>
            </div>
          </header>

          <div class="academic-desk-stats">
            ${this.academicDeskStat("Titles", books.length, `${totalCopies} copies`)}
            ${this.academicDeskStat("Pending", pending.length, "requests to review")}
            ${this.academicDeskStat("Issued", active.length, `${overdue.length} overdue`)}
            ${this.academicDeskStat("Fines due", `₹${fines}`, "at today's rate")}
            ${this.academicDeskStat("Members", members.length, `${unverified} awaiting verification`)}
            ${this.academicDeskStat("Reminders", remindersOn, "members opted in")}
          </div>

          <section class="academic-desk-section" aria-labelledby="academic-members-title">
            <header class="section-heading">
              <div><p class="page-kicker">Connected readers</p><h2 id="academic-members-title">Library roster</h2></div>
              <div class="academic-row-actions">
                <button class="button button-secondary button-small" type="button" data-action="export-academic-members">Export roster</button>
                <button class="button button-secondary button-small" type="button" data-action="view-academic-reminders">Reminder outbox</button>
              </div>
            </header>
            <p class="academic-desk-note">Only readers who entered the join code <b>${escapeHTML(profile.code)}</b> appear here. Verify names against your institution list, then disconnect anyone you do not recognise.</p>
            ${members.length ? `<div class="academic-table-wrap"><table class="academic-table"><thead><tr><th>Student</th><th>Class / branch</th><th>Connected</th><th>Last access</th><th>Reminders</th><th>Status</th><th>Actions</th></tr></thead><tbody>${members.map((member) => `
              <tr>
                <td><strong>${escapeHTML(member.name)}</strong><small>${escapeHTML(member.email)}</small></td>
                <td>${escapeHTML(this.academicMemberIdentity(member))}<small>${escapeHTML(member.libraryCode)}</small></td>
                <td>${formatDate(member.joinedAt)}</td>
                <td>${formatDateTime(member.lastAccessAt)}</td>
                <td>${member.remindersEnabled !== false ? "On" : "Off"}</td>
                <td>${member.verified ? `<span class="academic-member-chip academic-member-verified">Verified</span>` : `<span class="academic-member-chip academic-member-pending">Unverified</span>`}</td>
                <td><div class="academic-row-actions">${member.verified ? "" : `<button class="button button-small" type="button" data-action="verify-academic-member" data-user-id="${escapeHTML(member.userId)}">Verify</button>`}<button class="button button-secondary button-small" type="button" data-action="view-member-credentials" data-user-id="${escapeHTML(member.userId)}">Password</button><button class="text-button academic-danger-link" type="button" data-action="confirm-remove-academic-member" data-user-id="${escapeHTML(member.userId)}">Disconnect</button></div></td>
              </tr>`).join("")}</tbody></table></div>` : `<div class="academic-empty academic-empty-inline"><p>No readers have connected yet. Share code <b>${escapeHTML(profile.code)}</b> and their names will appear here.</p></div>`}
          </section>

          <section class="academic-desk-section" aria-labelledby="academic-pending-title">
            <header class="section-heading"><div><p class="page-kicker">Requests</p><h2 id="academic-pending-title">Awaiting approval</h2></div><span>${pending.length} ${pluralize(pending.length, "request")}</span></header>
            ${pending.length ? `<div class="academic-table-wrap"><table class="academic-table"><thead><tr><th>Student</th><th>Book</th><th>Format</th><th>Pickup / start</th><th>Days</th><th>Purpose</th><th>Actions</th></tr></thead><tbody>${pending.map((loan) => {
              const book = this.store.academicBook(loan.bookKey);
              return `<tr>
                <td><strong>${escapeHTML(loan.studentName)}</strong><small>${escapeHTML(loan.erpId)} · ${escapeHTML(loan.email)}</small></td>
                <td><strong>${escapeHTML(loan.bookTitle || book?.title || "Academic title")}</strong><small>${escapeHTML(book?.shelf || "—")} · ${escapeHTML(book?.isbn || "no ISBN")}</small></td>
                <td><span class="academic-format-chip">${escapeHTML(loan.format === "digital" ? "Digital" : "Physical")}</span></td>
                <td>${formatDate(loan.pickupDate)}</td>
                <td>${Number(loan.requestedDays) || book?.loanDays || profile.defaultLoanDays}</td>
                <td class="academic-purpose-cell">${escapeHTML(loan.purpose || "—")}</td>
                <td><div class="academic-row-actions"><button class="button button-small" type="button" data-action="approve-academic-loan" data-loan-id="${escapeHTML(loan.id)}">Approve</button><button class="button button-secondary button-small" type="button" data-action="reject-academic-loan" data-loan-id="${escapeHTML(loan.id)}">Decline</button></div></td>
              </tr>`;
            }).join("")}</tbody></table></div>` : `<div class="academic-empty academic-empty-inline"><p>No requests are waiting. New student reservations appear here for approval.</p></div>`}
          </section>

          <section class="academic-desk-section" aria-labelledby="academic-active-title">
            <header class="section-heading"><div><p class="page-kicker">Issued copies</p><h2 id="academic-active-title">Issued</h2></div><span>${active.length} active</span></header>
            ${active.length ? `<div class="academic-table-wrap"><table class="academic-table"><thead><tr><th>Student</th><th>Book</th><th>Format</th><th>Due</th><th>Fine</th><th>Actions</th></tr></thead><tbody>${active.map((loan) => {
              const book = this.store.academicBook(loan.bookKey);
              const status = data.loanStatus(loan, profile);
              return `<tr class="${status.key === "overdue" ? "is-overdue" : ""}">
                <td><strong>${escapeHTML(loan.studentName)}</strong><small>${escapeHTML(loan.erpId)}</small></td>
                <td><strong>${escapeHTML(loan.bookTitle || book?.title || "Academic title")}</strong><small>${escapeHTML(book?.shelf || "—")}</small></td>
                <td><span class="academic-format-chip">${escapeHTML(loan.format === "digital" ? "Digital" : "Physical")}</span></td>
                <td>${formatDate(loan.dueAt)}<small>${status.overdueDays ? `${status.overdueDays} ${pluralize(status.overdueDays, "day")} overdue` : "On time"}</small></td>
                <td>${status.fine ? `<strong class="academic-fine">₹${status.fine}</strong>` : "₹0"}</td>
                <td><div class="academic-row-actions"><button class="button button-small" type="button" data-action="mark-academic-returned" data-loan-id="${escapeHTML(loan.id)}">Record return</button><button class="button button-secondary button-small" type="button" data-action="renew-academic-loan" data-loan-id="${escapeHTML(loan.id)}">Renew</button><button class="text-button" type="button" data-action="view-academic-ticket" data-loan-id="${escapeHTML(loan.id)}">Ticket</button></div></td>
              </tr>`;
            }).join("")}</tbody></table></div>` : `<div class="academic-empty academic-empty-inline"><p>No copies are currently issued.</p></div>`}
          </section>

          <div class="academic-desk-grid">
            <form class="academic-form" data-form="academic-publish">
              <header><p class="page-kicker">Catalogue</p><h2>Publish an academic title</h2><p>Physical copies get a shelf code and copy count. Digital titles need an https PDF or open-access link.</p></header>
              <div class="academic-form-grid">
                <label>Title<input class="form-control" name="title" maxlength="160" required></label>
                <label>Edition<input class="form-control" name="edition" maxlength="40" placeholder="2nd edition"></label>
                <label>ISBN<input class="form-control" name="isbn" maxlength="17" placeholder="978-0-00-000000-0"></label>
                <label>Subject<select class="form-control" name="category">${data.subjects.filter((subject) => subject.key !== "all").map((subject) => `<option value="${escapeHTML(subject.key)}">${escapeHTML(subject.label)}</option>`).join("")}</select></label>
                <label>Course topic<input class="form-control" name="subject" maxlength="80" placeholder="Algorithms"></label>
                <label>Shelf code<input class="form-control" name="shelf" maxlength="24" placeholder="CSE-A5"></label>
                <label>Copies<input class="form-control" name="copies" type="number" min="1" max="99" value="2"></label>
                <label>Issue days<input class="form-control" name="loanDays" type="number" min="1" max="90" value="${profile.defaultLoanDays}"></label>
                <label>Fine per day (₹)<input class="form-control" name="finePerDay" type="number" min="0" max="100" value="${profile.finePerDay}"></label>
                <label>Format<select class="form-control" name="format"><option value="physical">Physical only</option><option value="both">Physical and digital</option><option value="digital">Digital only</option></select></label>
                <label>Digital URL<input class="form-control" name="digitalUrl" type="url" placeholder="https://…/book.pdf"></label>
                <label>Pages<input class="form-control" name="pages" type="number" min="0" max="5000"></label>
                <label class="academic-check"><input type="checkbox" name="referenceOnly"> Reference only (no lending)</label>
              </div>
              <label>Description<textarea class="form-control" name="summary" maxlength="700" rows="3" placeholder="What the book covers and who it is for."></textarea></label>
              <div class="academic-form-errors" data-academic-form-errors></div>
              <div class="academic-form-actions"><button class="button" type="submit">Add to academic shelf</button><span class="academic-form-note">Only publish copies you are allowed to lend or link.</span></div>
            </form>

            <form class="academic-form academic-profile-form" data-form="academic-profile">
              <header><p class="page-kicker">Library identity</p><h2>Institution &amp; circulation policy</h2><p>These rules validate every new request. The ERP pattern is a regular expression.</p></header>
              <div class="academic-form-grid">
                <label>Library name<input class="form-control" name="name" maxlength="120" value="${escapeHTML(profile.name)}" required></label>
                <label>Library type<select class="form-control" name="kind">${["School library", "College library", "University library", "Public library"].map((kind) => `<option value="${escapeHTML(kind)}" ${profile.kind === kind ? "selected" : ""}>${escapeHTML(kind)}</option>`).join("")}</select></label>
                <label>Library join code<div class="academic-code-field"><input class="form-control" name="code" maxlength="30" value="${escapeHTML(profile.code)}" required><button class="button button-secondary button-small" type="button" data-action="rotate-academic-code">Generate</button></div><small>Students need this code to connect. It is separate from their login password.</small></label>
                <label>ERP pattern<input class="form-control" name="erpPattern" maxlength="120" value="${escapeHTML(profile.erpPattern)}" required></label>
                <label>ERP hint<input class="form-control" name="erpHint" maxlength="120" value="${escapeHTML(profile.erpHint)}"></label>
                <label>Contact email<input class="form-control" name="contactEmail" type="email" maxlength="160" value="${escapeHTML(profile.contactEmail)}"></label>
                <label>Default issue days<input class="form-control" name="defaultLoanDays" type="number" min="1" max="90" value="${profile.defaultLoanDays}"></label>
                <label>Fine per day (₹)<input class="form-control" name="finePerDay" type="number" min="0" max="100" value="${profile.finePerDay}"></label>
                <label>Max books per reader<input class="form-control" name="maxLoans" type="number" min="1" max="20" value="${profile.maxLoans}"></label>
                <label>Reminder days before due<input class="form-control" name="reminderDaysBefore" type="number" min="1" max="7" value="${profile.reminderDaysBefore || 2}"><small>An automatic email goes out this many days before the due date.</small></label>
              </div>
              <div class="academic-form-errors" data-academic-form-errors></div>
              <div class="academic-form-actions"><button class="button" type="submit">Save library policy</button><span class="academic-form-note">Students see the join code, ERP hint, fine rate and reminder schedule.</span></div>
            </form>

            <form class="academic-form academic-resource-form" data-form="academic-resource">
              <header><p class="page-kicker">Code-gated resources</p><h2>Publish a template or practice sheet</h2><p>Only readers connected with <b>${escapeHTML(profile.code)}</b> can open these files.</p></header>
              <div class="academic-form-grid">
                <label>Title<input class="form-control" name="title" maxlength="160" required></label>
                <label>Type<select class="form-control" name="type">${(data.resourceTypes || []).map((type) => `<option value="${escapeHTML(type.key)}">${escapeHTML(type.label)}</option>`).join("")}</select></label>
                <label>Subject<input class="form-control" name="subject" maxlength="80" placeholder="DBMS"></label>
                <label>File or page link<input class="form-control" name="url" type="url" maxlength="400" placeholder="https://…" required></label>
              </div>
              <label>Description<textarea class="form-control" name="description" maxlength="500" rows="2" placeholder="What it covers and when to use it."></textarea></label>
              <div class="academic-form-errors" data-academic-form-errors></div>
              <div class="academic-form-actions"><button class="button" type="submit">Publish resource</button><span class="academic-form-note">Only publish files you are allowed to share.</span></div>
            </form>
          </div>

          <section class="academic-desk-section" aria-labelledby="academic-resource-admin-title">
            <header class="section-heading"><div><p class="page-kicker">Member-only library</p><h2 id="academic-resource-admin-title">Published resources</h2></div><span>${resources.length} for ${escapeHTML(profile.code)}</span></header>
            ${resources.length ? `<div class="academic-manage-list">${resources.map((resource) => `
              <article class="academic-manage-row">
                <div><span class="academic-resource-type">${escapeHTML((data.resourceTypes || []).find((type) => type.key === resource.type)?.label || "Resource")}</span><strong>${escapeHTML(resource.title)}</strong><small>${escapeHTML(resource.subject || "General")} · ${escapeHTML(resource.url)}</small></div>
                <div class="academic-row-actions"><span class="academic-manage-tag">${escapeHTML(profile.code)}</span><button class="text-button academic-danger-link" type="button" data-action="confirm-remove-academic-resource" data-resource-id="${escapeHTML(resource.id)}">Remove</button></div>
              </article>`).join("")}</div>` : `<div class="academic-empty academic-empty-inline"><p>No templates or practice sheets yet. Publish one above and it will unlock for connected readers.</p></div>`}
          </section>

          <section class="academic-desk-section" aria-labelledby="academic-reminder-admin-title">
            <header class="section-heading"><div><p class="page-kicker">Automatic email</p><h2 id="academic-reminder-admin-title">Reminder schedule</h2></div><div class="academic-row-actions"><button class="button button-secondary button-small" type="button" data-action="view-academic-reminders">Outbox</button><button class="button button-small" type="button" data-action="run-academic-reminders">Send reminders now</button></div></header>
            <p class="academic-desk-note">A note goes out on the day a copy is issued, ${profile.reminderDaysBefore || 2} ${pluralize(profile.reminderDaysBefore || 2, "day")} before the due date, and on the due date. Readers can switch reminders off from their membership card. ${this.backend?.available ? "The backend sends over SMTP when mail settings are configured." : "Static mode records every note in a local outbox."}</p>
            ${reminderLog.length ? `<div class="academic-table-wrap"><table class="academic-table"><thead><tr><th>Reader</th><th>Book</th><th>Note</th><th>Status</th><th>Recorded</th></tr></thead><tbody>${reminderLog.map((reminder) => `<tr><td><strong>${escapeHTML(reminder.name || "")}</strong><small>${escapeHTML(reminder.email || "")}</small></td><td>${escapeHTML(reminder.bookTitle || "Academic title")}</td><td>${escapeHTML(reminder.subject || reminder.kind || "")}</td><td><span class="academic-status-chip academic-status-${reminder.kind === "overdue" ? "overdue" : "active"}">${escapeHTML(reminder.status || "queued")}</span></td><td>${formatDateTime(reminder.sentAt)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="academic-empty academic-empty-inline"><p>No reminders recorded yet. The schedule starts as soon as an issue is approved.</p></div>`}
          </section>

          <section class="academic-desk-section" aria-labelledby="academic-register-title">
            <header class="section-heading"><div><p class="page-kicker">Register</p><h2 id="academic-register-title">Recent closed records</h2></div><span>${history.length} shown</span></header>
            ${history.length ? `<div class="academic-table-wrap"><table class="academic-table"><thead><tr><th>Student</th><th>Book</th><th>Status</th><th>Closed</th><th>Fine</th></tr></thead><tbody>${history.map((loan) => {
              const status = data.loanStatus(loan, profile, loan.returnedAt || new Date());
              return `<tr><td><strong>${escapeHTML(loan.studentName)}</strong><small>${escapeHTML(loan.erpId)}</small></td><td>${escapeHTML(loan.bookTitle || "Academic title")}</td><td><span class="academic-status-chip academic-status-${status.key}">${escapeHTML(status.label)}</span></td><td>${formatDate(loan.returnedAt || loan.closedAt || loan.createdAt)}</td><td>${status.fine ? `₹${status.fine}` : "₹0"}</td></tr>`;
            }).join("")}</tbody></table></div>` : `<div class="academic-empty academic-empty-inline"><p>No returned or closed records yet.</p></div>`}
          </section>

          <section class="academic-desk-section" aria-labelledby="academic-manage-title">
            <header class="section-heading"><div><p class="page-kicker">Catalogue control</p><h2 id="academic-manage-title">Published titles</h2></div><span>${customKeys.size} added by the desk</span></header>
            <div class="academic-manage-list">
              ${books.map((book) => {
                const summary = this.store.academicAvailability(book);
                return `<article class="academic-manage-row">
                  <div><span class="academic-subject-tag">${escapeHTML(book.category)}</span><strong>${escapeHTML(book.title)}</strong><small>${escapeHTML(book.shelf || "—")} · ${summary.available}/${summary.total} on shelf · ${escapeHTML(book.edition || "Library edition")}</small></div>
                  <div class="academic-row-actions">
                    <button class="text-button" type="button" data-action="view-academic" data-book-key="${escapeHTML(book.key)}">Inspect</button>
                    ${customKeys.has(book.key) ? `<button class="text-button academic-danger-link" type="button" data-action="remove-academic-book" data-book-key="${escapeHTML(book.key)}">Remove</button>` : `<span class="academic-manage-tag">Bundled</span>`}
                  </div>
                </article>`;
              }).join("")}
            </div>
          </section>
        </section>
      `;
    }

    academicDeskStat(label, value, note) {
      return `<article class="academic-desk-stat"><span>${escapeHTML(label)}</span><strong>${escapeHTML(String(value))}</strong><small>${escapeHTML(note)}</small></article>`;
    }

    openAcademicDetails(bookKey) {
      const book = this.store.academicBook(bookKey);
      const data = window.LibraryAcademic;
      if (!book || !data) return;
      const profile = this.store.academicProfile();
      const summary = this.store.academicAvailability(book);
      const availability = data.availabilityLabel(book, summary);
      const user = this.store.currentUser;
      const myLoan = user
        ? this.store.academicLoansByUser(user.id).find((loan) => loan.bookKey === book.key && ["requested", "active"].includes(loan.status))
        : null;
      const digital = String(book.digitalUrl || "").trim();
      const digitalLink = safeMediaUrl(digital);
      const isPdf = /\.pdf(?:[?#].*)?$/i.test(digital);
      const subjects = Array.isArray(book.subjects) ? book.subjects : [];
      const ownerReview = this.isOwnerUser(user);
      const canRequest = !ownerReview && !book.referenceOnly && summary.available > 0 && !myLoan;
      this.modal.open(`
        <div class="academic-detail">
          <div class="academic-detail-cover">${this.coverMarkup(book, "academic-cover-image")}<span class="academic-availability academic-availability-${summary.state}">${escapeHTML(availability)}</span></div>
          <div class="academic-detail-copy">
            <p class="page-kicker">${escapeHTML(book.category)} · ${escapeHTML(book.shelf || "Academic shelf")}</p>
            <h2 id="dialog-title">${escapeHTML(book.title)}</h2>
            <p class="detail-byline">${escapeHTML(book.edition || "Library edition")} · ${escapeHTML(book.shelf || "Academic shelf")}</p>
            <p class="detail-summary">${escapeHTML(book.summary || "A course reference title in the academic collection.")}</p>
            ${subjects.length ? `<p class="detail-subjects">${subjects.map((subject) => `<span>${escapeHTML(subject)}</span>`).join("")}</p>` : ""}
            <dl class="academic-detail-meta">
              <div><dt>Edition</dt><dd>${escapeHTML(book.edition || "Library edition")}</dd></div>
              <div><dt>ISBN</dt><dd>${escapeHTML(book.isbn || "—")}</dd></div>
              <div><dt>Copies</dt><dd>${summary.available} of ${summary.total} on shelf</dd></div>
              <div><dt>Issue period</dt><dd>${Number(book.loanDays) || profile.defaultLoanDays} days</dd></div>
              <div><dt>Overdue fine</dt><dd>₹${Number(book.finePerDay ?? profile.finePerDay) || 0} per day</dd></div>
              <div><dt>Format</dt><dd>${escapeHTML(book.referenceOnly ? "Reference only" : book.format === "both" ? "Physical and digital" : book.format === "digital" ? "Digital" : "Physical")}</dd></div>
            </dl>
            <div class="button-row">
              ${ownerReview
                ? `<span class="owner-review-badge">Owner review access · free, no request needed</span>`
                : myLoan
                  ? `<button class="button button-secondary" type="button" data-action="view-academic-ticket" data-loan-id="${escapeHTML(myLoan.id)}">View your ticket</button>`
                  : canRequest
                    ? `<button class="button" type="button" data-action="request-academic" data-book-key="${escapeHTML(book.key)}">${user ? "Request this book" : "Sign in to request"}</button>`
                    : `<button class="button button-secondary" type="button" disabled>${book.referenceOnly ? "Reference only" : "No copies on shelf"}</button>`}
              ${digital && isPdf ? `<button class="button button-secondary" type="button" data-action="read-academic" data-book-key="${escapeHTML(book.key)}">${ownerReview ? "Review PDF edition" : "Read PDF edition"}</button>` : ""}
              ${digital && !isPdf && digitalLink ? `<button class="button button-secondary" type="button" data-action="read-academic" data-book-key="${escapeHTML(book.key)}">${ownerReview ? "Review digital edition" : "Open digital edition"}</button>` : ""}
              <button class="button button-secondary" type="button" data-action="close-modal">Close</button>
            </div>
            <p class="academic-detail-note">${ownerReview
              ? "Owner review access opens this edition directly for verification and creates no loan, membership, order, voucher or reading record."
              : `Physical copies are collected from ${escapeHTML(book.shelf || "the academic shelf")} after librarian approval. Bundled open-access editions open directly; desk-published digital editions unlock only for an approved digital issue and close when that issue's due date passes.`}</p>
          </div>
        </div>
      `, "[data-action='close-modal']");
    }

    openAcademicRequest(bookKey) {
      const data = window.LibraryAcademic;
      const user = this.store.currentUser;
      if (!user) {
        this.pendingAcademicKey = bookKey;
        this.openLogin();
        this.toast.show("Sign in before requesting an academic book.", "info", 4600);
        return;
      }
      if (this.isOwnerUser(user)) {
        this.toast.show("Owner review access is read-only — open the digital edition directly from the shelf.", "info", 5600);
        return;
      }
      const member = this.store.academicMemberFor(user.id);
      if (!member) {
        this.pendingAcademicKey = bookKey;
        this.openAcademicJoin(bookKey);
        this.toast.show("Connect to your library with its join code before requesting a book.", "info", 5200);
        return;
      }
      const book = this.store.academicBook(bookKey);
      if (!book || !data) return;
      const profile = this.store.academicProfile();
      const summary = this.store.academicAvailability(book);
      const myLoans = this.store.academicLoansByUser(user.id);
      const existing = myLoans.find((loan) => loan.bookKey === book.key && ["requested", "active"].includes(loan.status));
      if (existing) {
        this.modal.close();
        this.openAcademicTicket(existing.id);
        return;
      }
      if (book.referenceOnly) {
        this.toast.show("This title is reference-only. Ask the librarian for a desk pass.", "warning", 5400);
        return;
      }
      if (summary.available <= 0) {
        this.toast.show("All copies are currently issued. Try again after a copy is returned.", "warning", 5400);
        return;
      }
      if (myLoans.filter((loan) => ["requested", "active"].includes(loan.status)).length >= profile.maxLoans) {
        this.toast.show(`You already hold the maximum of ${profile.maxLoans} academic books.`, "warning", 5400);
        return;
      }
      const last = myLoans[0];
      const maxDays = Math.max(1, Number(book.loanDays) || profile.defaultLoanDays);
      const pickup = data.isoDate(new Date(Date.now() + 86400000));
      const canChooseDigital = ["digital", "both"].includes(book.format);
      const canChoosePhysical = ["physical", "both"].includes(book.format);
      const needsErp = !member.role || member.role === "college";
      const identityField = needsErp
        ? `<label>ERP ID<input class="form-control" name="erpId" maxlength="32" value="${escapeHTML(member.erpId || last?.erpId || "")}" placeholder="Your ERP ID" required><small>${escapeHTML(profile.erpHint)}</small></label>`
        : `<input type="hidden" name="erpId" value="${escapeHTML(member.erpId || member.cardNumber || "")}"><label>Library identity<input class="form-control" value="${escapeHTML(this.academicMemberIdentity(member))}" disabled><small>Your librarian already verified this identity.</small></label>`;
      this.modal.open(`
        <div class="academic-request">
          <div class="academic-request-head">
            <div class="academic-request-cover">${this.coverMarkup(book, "academic-cover-image")}</div>
            <div>
              <p class="page-kicker">Academic issue request</p>
              <h2 id="dialog-title">${escapeHTML(book.title)}</h2>
              <p class="detail-byline">${escapeHTML(book.edition || "Library edition")} · ${escapeHTML(book.shelf || "Academic shelf")}</p>
              <p class="academic-request-availability academic-availability-${summary.state}">${escapeHTML(data.availabilityLabel(book, summary))}</p>
              <p class="academic-request-member">Connected to ${escapeHTML(profile.name)} · ${escapeHTML(member.libraryCode)}</p>
            </div>
          </div>
          <form data-form="academic-request" data-book-key="${escapeHTML(book.key)}" novalidate>
            <input type="hidden" name="libraryCode" value="${escapeHTML(member.libraryCode)}">
            <div class="academic-request-grid">
              <label>Student name<input class="form-control" name="studentName" maxlength="50" value="${escapeHTML(member.name || user.name)}" required></label>
              ${identityField}
              <label>Email<input class="form-control" name="email" type="email" maxlength="160" value="${escapeHTML(member.email || user.email)}" required></label>
              <label>${canChooseDigital && !canChoosePhysical ? "Access starts" : "Pickup date"}<input class="form-control" name="pickupDate" type="date" value="${pickup}" min="${data.isoDate(new Date())}" required></label>
              <label>Issue duration (days)<input class="form-control" name="durationDays" type="number" min="1" max="${maxDays}" value="${maxDays}" required><small>Maximum ${maxDays} days for this title.</small></label>
              ${canChooseDigital && canChoosePhysical ? `<label>Copy format<select class="form-control" name="format"><option value="physical">Physical copy</option><option value="digital">Digital edition</option></select></label>` : `<input type="hidden" name="format" value="${canChooseDigital ? "digital" : "physical"}">`}
            </div>
            <label>Purpose<textarea class="form-control" name="purpose" maxlength="240" rows="3" placeholder="Course, paper or project this copy supports."></textarea><small>Never enter passwords, OTPs or card numbers.</small></label>
            <div class="academic-form-errors" data-academic-form-errors></div>
            <p class="academic-request-policy">By requesting, you accept a ${maxDays}-day issue and a ₹${Number(book.finePerDay ?? profile.finePerDay) || 0} per-day fine after the due date. The librarian's approval is required before a physical copy is issued.</p>
            <div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancel</button><button class="button" type="submit">Send request</button></div>
          </form>
        </div>
      `, "[data-action='close-modal']");
    }

    academicFormErrors(errors) {
      const messages = Object.values(errors || {}).filter(Boolean);
      if (!messages.length) return "";
      return `<ul>${messages.map((message) => `<li>${escapeHTML(message)}</li>`).join("")}</ul>`;
    }

    async submitAcademicRequest(form) {
      const data = window.LibraryAcademic;
      const book = this.store.academicBook(form.dataset.bookKey);
      const user = this.store.currentUser;
      if (!data || !book || !user) {
        this.toast.show("The academic request could not be prepared. Reload and try again.", "error");
        return;
      }
      if (this.isOwnerUser(user)) {
        this.modal.close();
        this.toast.show("Owner review access is read-only and does not create academic requests.", "info", 5200);
        return;
      }
      const member = this.store.academicMemberFor(user.id);
      if (!member) {
        this.modal.close();
        this.pendingAcademicKey = book.key;
        this.openAcademicJoin(book.key);
        this.toast.show("Connect to your library before sending a request.", "warning", 5000);
        return;
      }
      const profile = this.store.academicProfile();
      const values = Object.fromEntries(new FormData(form).entries());
      values.format = values.format === "digital" ? "digital" : "physical";
      values.libraryCode = member.libraryCode;
      const result = data.validateRequest({
        record: book,
        values,
        profile,
        loans: this.store.state.academicLoans || [],
        userId: user.id,
        member
      });
      const errorBox = form.querySelector("[data-academic-form-errors]");
      if (!result.ok) {
        if (errorBox) errorBox.innerHTML = this.academicFormErrors(result.errors);
        form.querySelectorAll(".form-control").forEach((input) => input.removeAttribute("aria-invalid"));
        Object.keys(result.errors).forEach((field) => {
          const input = form.elements.namedItem(field);
          if (input && "setAttribute" in input) input.setAttribute("aria-invalid", "true");
        });
        this.toast.show("Check the highlighted fields before sending the request.", "warning", 5000);
        return;
      }
      if (errorBox) errorBox.innerHTML = "";
      form.querySelectorAll("[type='submit']").forEach((button) => { button.disabled = true; });
      let loan = null;
      if (this.backend?.available) {
        try {
          const response = await this.backend.requestAcademicLoan({
            bookKey: book.key,
            bookTitle: book.title,
            bookCopies: Number(book.copies) || 0,
            loanLimit: Number(book.loanDays) || profile.defaultLoanDays,
            finePerDay: Number(book.finePerDay ?? profile.finePerDay) || 0,
            libraryCode: member.libraryCode,
            format: values.format,
            ...result.values
          });
          loan = response?.loan || null;
          if (loan) {
            this.store.commit((state) => {
              state.academicLoans = [loan, ...(state.academicLoans || []).filter((item) => item.id !== loan.id)];
            });
          }
        } catch (error) {
          this.toast.show(error.message || "The library server could not record the request. It was saved locally.", "warning", 6500);
        }
      }
      if (!loan) loan = this.store.requestAcademicLoan(book, { ...result.values, format: values.format }, user.id);
      this.modal.close();
      if (loan) {
        this.toast.show("Academic request sent. The librarian desk will review it.", "success", 5200);
        this.refreshView();
        this.openAcademicTicket(loan.id);
      }
    }

    openAcademicTicket(loanId) {
      const loan = (this.store.state.academicLoans || []).find((item) => item.id === loanId);
      const data = window.LibraryAcademic;
      if (!loan || !data) return;
      const profile = this.store.academicProfile();
      const book = this.store.academicBook(loan.bookKey);
      const status = data.loanStatus(loan, profile);
      const ticketCode = `SS-ACAD-${String(loan.id).slice(-8).toUpperCase()}`;
      const requested = loan.status === "requested";
      const due = loan.status === "active" && loan.dueAt
        ? formatDate(loan.dueAt)
        : requested
          ? formatDate(loan.pickupDate)
          : formatDate(loan.returnedAt || loan.closedAt || loan.createdAt);
      const dateLabel = requested
        ? (loan.format === "digital" ? "Access starts" : "Pickup date")
        : loan.format === "digital" ? "Access ends" : "Due date";
      this.modal.open(`
        <div class="academic-ticket">
          <header class="academic-ticket-head">
            <div><p class="page-kicker">${escapeHTML(profile.name)}</p><h2 id="dialog-title">${loan.status === "requested" ? "Reservation ticket" : loan.status === "active" ? "Issue ticket" : "Circulation record"}</h2><p>${escapeHTML(ticketCode)}</p></div>
            <span class="academic-status-chip academic-status-${status.key}">${escapeHTML(status.label)}</span>
          </header>
          <div class="academic-ticket-grid">
            <div class="academic-ticket-book"><span class="academic-subject-tag">${escapeHTML(book?.category || "Academic")}</span><strong>${escapeHTML(loan.bookTitle || book?.title || "Academic title")}</strong><small>${escapeHTML(book?.shelf || "Shelf pending")} · ${escapeHTML(loan.format === "digital" ? "Digital access" : "Physical copy")}</small></div>
            <div class="academic-ticket-qr">${this.qrMarkup(`ScholarScroll academic ticket\n${ticketCode}\n${loan.studentName || ""}\n${loan.bookTitle || ""}\n${due}`, "Academic issue ticket QR code")}</div>
            <dl>
              <div><dt>Student</dt><dd>${escapeHTML(loan.studentName || "")}</dd></div>
              <div><dt>ERP ID</dt><dd>${escapeHTML(loan.erpId || "")}</dd></div>
              <div><dt>${dateLabel}</dt><dd>${escapeHTML(due)}</dd></div>
              <div><dt>Fine rate</dt><dd>₹${Number(loan.finePerDay) || profile.finePerDay} per overdue day</dd></div>
              <div><dt>Outstanding</dt><dd>${status.fine ? `₹${status.fine}` : "₹0"}</dd></div>
            </dl>
          </div>
          ${loan.status === "requested" ? `<p class="academic-ticket-note">Keep this ticket. A librarian will approve the request before a physical copy is issued or digital access starts.</p>` : ""}
          ${status.key === "overdue" ? `<p class="academic-ticket-alert">This issue is ${status.overdueDays} ${pluralize(status.overdueDays, "day")} overdue. The fine shown is calculated at today's date.</p>` : ""}
          <div class="modal-actions">
            <button class="button button-secondary" type="button" data-action="close-modal">Close</button>
            <button class="button button-secondary" type="button" data-action="print-academic-ticket">Print ticket</button>
          </div>
        </div>
      `, "[data-action='close-modal']");
    }

    readAcademicDigital(bookKey) {
      const record = this.store.academicBook(bookKey);
      if (!record) return;
      const data = window.LibraryAcademic;
      const user = this.store.currentUser;
      const ownerReview = Boolean(user && this.isOwnerUser(user));
      const digitalLoans = user ? this.store.academicLoansByUser(user.id).filter((loan) => loan.bookKey === bookKey && loan.format === "digital") : [];
      const myDigital = ownerReview ? null : (digitalLoans.find((loan) => loan.status === "active" && !loan.returnedAt) || digitalLoans[0] || null);
      const activeDigital = Boolean(myDigital && myDigital.status === "active" && !myDigital.returnedAt);
      const expired = Boolean(
        activeDigital && myDigital.dueAt && data?.startOfDay(myDigital.dueAt) < data.startOfDay(new Date())
      );
      if (!record.openAccess && !ownerReview) {
        if (!user) {
          this.openLogin();
          this.toast.show("Sign in and connect to your library before opening a licensed digital edition.", "info", 5200);
          return;
        }
        if (!activeDigital) {
          this.toast.show("A librarian must approve your digital issue before this edition opens.", "warning", 5400);
          return;
        }
        if (expired) {
          this.toast.show("Your digital access period has ended. Ask the desk to renew the issue.", "warning", 5600);
          return;
        }
      }
      const source = String(record.digitalUrl || "").trim();
      const link = safeMediaUrl(source);
      if (!link) {
        this.toast.show("This title does not have a digital edition on the shelf.", "warning");
        return;
      }
      if (!/\.pdf(?:[?#].*)?$/i.test(link)) {
        window.open(link, "_blank", "noopener,noreferrer");
        return;
      }
      const digitalBook = this.academicDigitalBook(record);
      if (!digitalBook) return;
      this.indexBooks([digitalBook]);
      this.startReader(digitalBook);
      if (!ownerReview && !record.openAccess && activeDigital && myDigital?.dueAt) {
        const dueDay = data.startOfDay(myDigital.dueAt);
        if (dueDay) {
          const expiry = dueDay.getTime() + 86400000;
          const delay = expiry - Date.now();
          if (delay > 0 && delay <= 2147483647) {
            if (this.academicExpiryTimer) window.clearTimeout(this.academicExpiryTimer);
            this.academicExpiryTimer = window.setTimeout(() => {
              this.academicExpiryTimer = null;
              if (this.router.current() === `reader/${encodeURIComponent(digitalBook.key)}`) {
                this.toast.show("Your digital access period has ended. The edition has been closed.", "warning", 6500);
                this.closeReader();
              }
            }, delay);
          }
        }
      }
    }

    academicDigitalBook(record) {
      if (!record) return null;
      const raw = String(record.digitalUrl || "").trim();
      const link = safeMediaUrl(raw);
      if (!link || !/\.pdf(?:[?#].*)?$/i.test(link)) return null;
      // Keep repository-relative paths relative so prepareReaderBook() can
      // route them through a connected backend's origin before reading.
      const sourceUrl = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw) ? link : raw;
      return {
        ...record,
        source: "academic",
        reader: { engine: "pdf", sourceUrl, mimeType: "application/pdf" }
      };
    }

    academicPublish(values) {
      const data = window.LibraryAcademic;
      const profile = this.store.academicProfile();
      const result = data.sanitizeBook(values, profile);
      if (!result.ok) return result;
      this.store.publishAcademicBook(result.book);
      this.indexBooks([result.book]);
      return result;
    }

    async submitAcademicPublish(form) {
      const values = Object.fromEntries(new FormData(form).entries());
      values.referenceOnly = form.elements.namedItem("referenceOnly")?.checked || false;
      const result = this.academicPublish(values);
      const errorBox = form.querySelector("[data-academic-form-errors]");
      if (!result.ok) {
        if (errorBox) errorBox.innerHTML = this.academicFormErrors(result.errors);
        this.toast.show("Check the catalogue fields before publishing.", "warning", 5000);
        return;
      }
      if (errorBox) errorBox.innerHTML = "";
      if (this.backend?.available) {
        try {
          await this.backend.publishAcademicBook({ ...result.book, author: "Library desk" });
        } catch (error) {
          this.toast.show(error.message || "Published locally; the server could not store the title.", "warning", 6500);
        }
      }
      form.reset();
      this.toast.show("Academic title published to the shelf.", "success", 4800);
      this.refreshView();
    }

    async submitAcademicProfile(form) {
      const data = Object.fromEntries(new FormData(form).entries());
      try {
        new RegExp(String(data.erpPattern || ""));
      } catch {
        const errorBox = form.querySelector("[data-academic-form-errors]");
        if (errorBox) errorBox.innerHTML = this.academicFormErrors({ erpPattern: "The ERP pattern is not a valid regular expression." });
        this.toast.show("Check the ERP pattern.", "warning", 5000);
        return;
      }
      const profile = this.store.saveAcademicProfile(data);
      if (this.backend?.available) {
        try {
          await this.backend.saveAcademicProfile(profile);
        } catch (error) {
          this.toast.show(error.message || "Policy saved locally; the server could not store it.", "warning", 6500);
        }
      }
      const errorBox = form.querySelector("[data-academic-form-errors]");
      if (errorBox) errorBox.innerHTML = "";
      this.toast.show("Library policy saved.", "success", 4200);
      this.refreshView();
    }

    async submitLibraryProfile(form) {
      const user = this.store.currentUser;
      if (!user || !this.isAdminUser(user)) return;
      const errorBox = form.querySelector("[data-library-form-errors]");
      if (errorBox) errorBox.innerHTML = "";
      const data = Object.fromEntries(new FormData(form).entries());
      const checked = validateUserLibraryFields(data);
      if (!checked.ok) {
        if (errorBox) errorBox.textContent = checked.error;
        this.toast.show(checked.error, "warning", 5200);
        return;
      }
      const submit = form.querySelector("button[type='submit']");
      if (submit) {
        submit.disabled = true;
        submit.textContent = "Saving…";
      }
      try {
        if (user.server) {
          const payload = await this.backend.updateLibraryProfile(checked.values);
          this.store.saveUserLibrary(user.id, payload?.user || checked.values);
        } else {
          this.store.saveUserLibrary(user.id, checked.values);
        }
        this.toast.show("Library profile saved.", "success", 4200);
        this.refreshView();
      } catch (error) {
        const message = error?.message || "The library profile could not be saved.";
        if (errorBox) errorBox.textContent = message;
        this.toast.show(message, "error", 6000);
      } finally {
        if (submit) {
          submit.disabled = false;
          submit.textContent = "Save library profile";
        }
      }
    }

    openAcademicJoin(bookKey = null) {
      const data = window.LibraryAcademic;
      const user = this.store.currentUser;
      if (!user) {
        this.pendingAcademicKey = bookKey;
        this.openLogin();
        return;
      }
      this.pendingAcademicKey = bookKey || null;
      if (this.isAdminUser(user)) {
        this.pendingAcademicKey = null;
        this.router.navigate("academic-desk");
        return;
      }
      if (!data) return;
      const profile = this.store.academicProfile();
      const member = this.store.academicMemberFor(user.id);
      const role = member?.role || data.defaultRoleForKind(profile.kind);
      const value = (key, fallback = "") => escapeHTML(member?.[key] || fallback);
      let roleFields = "";
      if (role === "school") {
        roleFields = `
          <label>Class<input class="form-control" name="className" maxlength="10" value="${value("className")}" placeholder="10" required></label>
          <label>Section<input class="form-control" name="section" maxlength="3" value="${value("section")}" placeholder="A" required></label>`;
      } else if (role === "college") {
        roleFields = `
          <label>Branch / programme<input class="form-control" name="branch" maxlength="50" value="${value("branch")}" placeholder="B.Tech CSE" required></label>
          <label>Section<input class="form-control" name="section" maxlength="3" value="${value("section")}" placeholder="A" required></label>
          <label>ERP ID<input class="form-control" name="erpId" maxlength="32" value="${value("erpId")}" placeholder="Your ERP ID" required><small>${escapeHTML(profile.erpHint)}</small></label>`;
      } else {
        roleFields = `<label>Library card number<input class="form-control" name="cardNumber" maxlength="24" value="${value("cardNumber")}" placeholder="CARD-1042" required></label>`;
      }
      const roleLabel = data.memberRoles.find((item) => item.key === role)?.label || "Library member";
      this.modal.open(`
        <div class="academic-join">
          <header class="academic-join-head">
            <p class="page-kicker">${escapeHTML(roleLabel)} membership</p>
            <h2 id="dialog-title">Connect to ${escapeHTML(profile.name)}</h2>
            <p>Enter the join code your librarian shared. It is separate from your ScholarScroll login and only unlocks this library's issues, templates and reminders.</p>
          </header>
          <form data-form="academic-join" novalidate>
            <input type="hidden" name="memberRole" value="${escapeHTML(role)}">
            <div class="academic-form-grid">
              <label>Full name<input class="form-control" name="studentName" maxlength="50" value="${value("name", user.name)}" required></label>
              <label>Email<input class="form-control" name="email" type="email" maxlength="160" value="${value("email", user.email)}" required></label>
              <label>Library join code<input class="form-control" name="libraryCode" maxlength="30" value="${value("libraryCode")}" placeholder="Ask your librarian" autocomplete="off" required><small>Case does not matter. Never use your login password here.</small></label>
            </div>
            <div class="academic-form-grid">${roleFields}</div>
            <label class="academic-check"><input type="checkbox" name="remindersEnabled" ${member?.remindersEnabled !== false ? "checked" : ""}> Email me issue, due-soon and due-date reminders</label>
            <div class="academic-form-errors" data-academic-form-errors></div>
            <div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancel</button><button class="button" type="submit">${member ? "Update membership" : "Connect to library"}</button></div>
          </form>
        </div>
      `, "[data-action='close-modal']");
    }

    async submitAcademicJoin(form) {
      const data = window.LibraryAcademic;
      const user = this.store.currentUser;
      if (!data || !user) return;
      if (this.isOwnerUser(user)) {
        this.modal.close();
        this.toast.show("Owner review access does not join libraries or create membership records.", "info", 5200);
        return;
      }
      const profile = this.store.academicProfile();
      const values = Object.fromEntries(new FormData(form).entries());
      values.remindersEnabled = form.elements.namedItem("remindersEnabled")?.checked ?? true;
      const result = data.validateJoin({ values, profile, user });
      const errorBox = form.querySelector("[data-academic-form-errors]");
      if (!result.ok) {
        if (errorBox) errorBox.innerHTML = this.academicFormErrors(result.errors);
        this.toast.show("Check the join code and your details.", "warning", 5000);
        return;
      }
      form.querySelectorAll("[type='submit']").forEach((button) => { button.disabled = true; });
      const member = this.store.joinAcademicLibrary(result.values, user.id);
      if (this.backend?.available) {
        try {
          await this.backend.joinAcademicLibrary(result.values);
        } catch (error) {
          this.toast.show(error.message || "Connected locally; the server could not store the membership.", "warning", 6500);
        }
      }
      const pending = this.pendingAcademicKey;
      this.pendingAcademicKey = null;
      this.modal.close();
      this.toast.show(`Connected to ${profile.name} with code ${member?.libraryCode || result.values.libraryCode}.`, "success", 5200);
      this.refreshView();
      if (pending) this.openAcademicRequest(pending);
    }

    leaveAcademicLibrary() {
      const user = this.store.currentUser;
      const member = user ? this.store.academicMemberFor(user.id) : null;
      if (!member) return;
      const openLoans = this.store.academicLoansByUser(user.id).filter((loan) => ["requested", "active"].includes(loan.status)).length;
      this.modal.open(`
        <div class="academic-confirm">
          <p class="page-kicker">Library membership</p>
          <h2 id="dialog-title">Leave ${escapeHTML(this.store.academicProfile().name)}?</h2>
          <p>Your saved books and reading history stay on your account. This library will no longer appear on your shelf and code-gated resources will lock.</p>
          ${openLoans ? `<p class="academic-ticket-alert">You still have ${openLoans} open ${pluralize(openLoans, "issue")}. Return them at the desk before leaving if you want a clean record.</p>` : ""}
          <div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Keep membership</button><button class="button" type="button" data-action="confirm-leave-academic-library">Leave library</button></div>
        </div>
      `, "[data-action='close-modal']");
    }

    async confirmLeaveAcademicLibrary() {
      const user = this.store.currentUser;
      if (!user) return;
      this.store.leaveAcademicLibrary(user.id);
      if (this.backend?.available) {
        try {
          await this.backend.leaveAcademicLibrary();
        } catch (error) {
          console.warn("The membership change was stored locally only.", error);
        }
      }
      this.modal.close();
      this.toast.show("You left the library. Your issue history stays with the librarian.", "info", 5000);
      this.refreshView();
    }

    async toggleAcademicReminders(enabled) {
      const member = this.store.setAcademicReminders(Boolean(enabled));
      if (!member) return;
      if (this.backend?.available) {
        try {
          await this.backend.updateAcademicReminders(Boolean(enabled));
        } catch (error) {
          console.warn("The reminder preference was stored locally only.", error);
        }
      }
      this.toast.show(enabled ? "Email reminders are on." : "Email reminders are off.", enabled ? "success" : "info", 3200);
      this.refreshView();
    }

    /**
     * Queue one note per loan per day. This mirrors the backend's scheduler so
     * a static deployment still produces the same readable reminder record.
     */
    maybeRunAcademicReminders() {
      const user = this.store.currentUser;
      if (!user || this.isOwnerUser(user)) return;
      const stamp = dayKey(new Date());
      if (this.academic.reminderCheckKey === stamp) return;
      this.academic.reminderCheckKey = stamp;
      const queue = this.store.academicReminderQueue();
      if (!queue.length) return;
      const fresh = this.store.recordAcademicReminders(queue, "queued");
      const mine = fresh.filter((reminder) => reminder.userId === user.id);
      if (mine.length) {
        this.toast.show(`${mine.length} library reminder${mine.length === 1 ? "" : "s"} queued for ${mine[0].email}.`, "info", 5200);
      }
    }

    async runAcademicReminders() {
      const user = this.store.currentUser;
      if (!user || !this.isAdminUser(user)) return;
      let sent = [];
      let failure = "";
      if (this.backend?.available) {
        try {
          const payload = await this.backend.runAcademicReminders();
          sent = Array.isArray(payload?.reminders) ? payload.reminders : [];
          const grouped = new Map();
          sent.forEach((reminder) => {
            const key = reminder.key || `${reminder.loanId}:${reminder.kind}:${dayKey(new Date())}`;
            const status = reminder.status || "sent";
            if (!grouped.has(status)) grouped.set(status, []);
            grouped.get(status).push({ ...reminder, key });
          });
          grouped.forEach((list, status) => this.store.recordAcademicReminders(list, status));
        } catch (error) {
          failure = error.message || "The server could not send reminders.";
          this.toast.show(failure, "warning", 6500);
        }
      }
      if (!this.backend?.available) {
        // Static mode: keep today's notes in the outbox, then mark the queued
        // records as simulated so the desk can see the send happen.
        this.store.recordAcademicReminders(this.store.academicReminderQueue(), "queued");
        sent = this.store.flushAcademicReminders("simulated");
      }
      const emailed = sent.some((reminder) => reminder.status === "sent");
      this.toast.show(
        sent.length
          ? `${sent.length} reminder${sent.length === 1 ? "" : "s"} ${emailed ? "emailed" : this.backend?.available ? "recorded on the server" : "recorded in the local outbox"}.`
          : failure || "No reminders are due today.",
        sent.length ? "success" : failure ? "warning" : "info",
        5000
      );
      this.refreshView();
    }

    openAcademicReminders() {
      const user = this.store.currentUser;
      if (!user) return;
      const kindLabel = { borrowed: "Issued today", "due-soon": "Due soon", "due-today": "Due today", overdue: "Overdue" };
      const all = (this.store.state.academicReminders || [])
        .slice()
        .sort((left, right) => String(right.sentAt || "").localeCompare(String(left.sentAt || "")));
      const list = (this.isAdminUser(user) ? all : all.filter((reminder) => reminder.userId === user.id)).slice(0, 40);
      this.modal.open(`
        <div class="academic-reminder-inbox">
          <header class="academic-join-head">
            <p class="page-kicker">Email reminder outbox</p>
            <h2 id="dialog-title">Reminders</h2>
            <p>Issue-day, ${this.store.academicProfile().reminderDaysBefore || 2}-days-before and due-date notes. ${this.backend?.available ? "The server delivers them over SMTP when configured." : "Static mode records them here; connect the backend to deliver real email."}</p>
          </header>
          ${list.length
            ? `<div class="academic-reminder-list">${list.map((reminder) => `
                <article class="academic-reminder-row">
                  <div><span class="academic-resource-type">${escapeHTML(kindLabel[reminder.kind] || reminder.kind)}</span><strong>${escapeHTML(reminder.bookTitle || "Academic title")}</strong><small>${escapeHTML(reminder.email || "")} · ${escapeHTML(reminder.libraryCode || "")}</small></div>
                  <div><span class="academic-status-chip academic-status-${reminder.kind === "overdue" ? "overdue" : "active"}">${escapeHTML(reminder.status || "queued")}</span><small>${escapeHTML(formatDateTime(reminder.sentAt))}</small></div>
                </article>`).join("")}</div>`
            : `<div class="academic-empty academic-empty-inline"><p>No reminders have been recorded yet. They are created automatically when a book is issued and as the due date approaches.</p></div>`}
          <div class="modal-actions">
            <button class="button button-secondary" type="button" data-action="close-modal">Close</button>
            ${this.isAdminUser(user) ? `<button class="button" type="button" data-action="run-academic-reminders">Send reminders now</button>` : ""}
          </div>
        </div>
      `, "[data-action='close-modal']");
    }

    async submitAcademicResource(form) {
      const data = window.LibraryAcademic;
      if (!data) return;
      const profile = this.store.academicProfile();
      const values = Object.fromEntries(new FormData(form).entries());
      const result = data.validateResource(values);
      const errorBox = form.querySelector("[data-academic-form-errors]");
      if (!result.ok) {
        if (errorBox) errorBox.innerHTML = this.academicFormErrors(result.errors);
        this.toast.show("Check the resource title and link.", "warning", 5000);
        return;
      }
      const resource = this.store.publishAcademicResource(result.resource, profile.code);
      if (this.backend?.available) {
        try {
          await this.backend.publishAcademicResource(resource);
        } catch (error) {
          this.toast.show(error.message || "Published locally; the server could not store the resource.", "warning", 6500);
        }
      }
      if (errorBox) errorBox.innerHTML = "";
      form.reset();
      this.toast.show("Resource published for members of this library.", "success", 4800);
      this.refreshView();
    }

    confirmRemoveAcademicResource(resourceId) {
      const resource = (this.store.state.academicResources || []).find((item) => item.id === resourceId);
      if (!resource) return;
      this.modal.open(`
        <div class="academic-confirm">
          <p class="page-kicker">Code-gated resource</p>
          <h2 id="dialog-title">Remove “${escapeHTML(resource.title)}”?</h2>
          <p>Members of this library will no longer see or open it.</p>
          <div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Keep resource</button><button class="button" type="button" data-action="confirm-remove-academic-resource" data-resource-id="${escapeHTML(resource.id)}">Remove resource</button></div>
        </div>
      `, "[data-action='close-modal']");
    }

    async removeAcademicResource(resourceId) {
      this.store.removeAcademicResource(resourceId);
      if (this.backend?.available) {
        try {
          await this.backend.removeAcademicResource(resourceId);
        } catch (error) {
          console.warn("The resource was removed locally only.", error);
        }
      }
      this.modal.close();
      this.toast.show("Resource removed.", "info", 3800);
      this.refreshView();
    }

    async verifyAcademicMember(userId) {
      const member = this.store.verifyAcademicMember(userId, true);
      if (!member) return;
      if (this.backend?.available) {
        try {
          await this.backend.verifyAcademicMember(userId);
        } catch (error) {
          console.warn("The verification was stored locally only.", error);
        }
      }
      this.toast.show(`${member.name} verified for this library.`, "success", 4200);
      this.refreshView();
    }

    confirmRemoveAcademicMember(userId) {
      const member = (this.store.state.academicMembers || []).find((item) => item.userId === userId);
      if (!member) return;
      this.modal.open(`
        <div class="academic-confirm">
          <p class="page-kicker">Library roster</p>
          <h2 id="dialog-title">Disconnect ${escapeHTML(member.name)}?</h2>
          <p>They will lose access to this library's code-gated resources and reminder emails. Their issue history stays on the register.</p>
          <div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Keep member</button><button class="button" type="button" data-action="confirm-remove-academic-member" data-user-id="${escapeHTML(member.userId)}">Disconnect member</button></div>
        </div>
      `, "[data-action='close-modal']");
    }

    async removeAcademicMember(userId) {
      const member = this.store.removeAcademicMember(userId);
      if (!member) return;
      if (this.backend?.available) {
        try {
          await this.backend.removeAcademicMember(userId);
        } catch (error) {
          console.warn("The roster change was stored locally only.", error);
        }
      }
      this.modal.close();
      this.toast.show(`${member.name} was disconnected from the library.`, "info", 4200);
      this.refreshView();
    }

    exportAcademicMembers() {
      const rows = [["Name", "Email", "Role", "Class", "Branch", "Section", "ERP", "Card", "Library code", "Verified", "Reminders", "Joined", "Last access"]];
      this.store.academicActiveMembers().forEach((member) => {
        rows.push([
          member.name, member.email, member.role, member.className || "", member.branch || "",
          member.section || "", member.erpId || "", member.cardNumber || "", member.libraryCode || "",
          member.verified ? "yes" : "no", member.remindersEnabled !== false ? "on" : "off",
          member.joinedAt || "", member.lastAccessAt || ""
        ]);
      });
      const csv = rows.map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `scholarscroll-members-${dayKey(new Date())}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
      this.toast.show("Member roster exported.", "success", 3600);
    }

    rotateAcademicCode() {
      const form = document.querySelector("form[data-form='academic-profile']");
      const input = form?.elements.namedItem("code");
      if (!input) return;
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let suffix = "";
      for (let index = 0; index < 6; index += 1) suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
      input.value = `SC-${suffix}`;
      input.focus();
      this.toast.show("New code generated. Save the policy so students can use it.", "info", 5600);
    }

    filterAcademicSubject(subject) {
      this.academic.subject = subject || "all";
      this.refreshView();
    }

    clearAcademicFilters() {
      this.academic.query = "";
      this.academic.subject = "all";
      this.academic.availableOnly = false;
      this.refreshView();
    }

    refreshAcademicResults() {
      const grid = document.querySelector("#academic-results");
      if (grid) grid.innerHTML = this.academicResultsMarkup();
      const count = document.querySelector("[data-academic-count]");
      if (count) count.textContent = this.academicResultCount();
    }

    exportAcademicRecords() {
      const rows = [["Ticket", "Student", "ERP", "Email", "Book", "Format", "Status", "Pickup", "Due", "Returned", "Fine"]];
      (this.store.state.academicLoans || []).forEach((loan) => {
        const fine = window.LibraryAcademic?.loanFine(loan, this.store.academicProfile(), loan.returnedAt || new Date()).fine || 0;
        rows.push([loan.id, loan.studentName, loan.erpId, loan.email, loan.bookTitle, loan.format, loan.status, loan.pickupDate || "", loan.dueAt || "", loan.returnedAt || "", fine]);
      });
      const csv = rows.map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "scholarscroll-academic-issues.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      this.toast.show("Issue register exported as CSV.", "success", 4200);
    }

    confirmRemoveAcademicBook(bookKey) {
      const book = this.store.academicBook(bookKey);
      if (!book) return;
      this.modal.open(`<div class="modal-heading"><p class="page-kicker">Remove academic title</p><h2 id="dialog-title">Remove “${escapeHTML(book.title)}”?</h2><p>This removes the catalogue record. Closed issue history is kept for the register; open requests or issues block removal.</p></div><div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancel</button><button class="button button-danger" type="button" data-action="confirm-remove-academic-book" data-book-key="${escapeHTML(bookKey)}">Remove title</button></div>`, "[data-action='close-modal']");
    }

    async removeAcademicBook(bookKey) {
      const result = this.store.removeAcademicBook(bookKey);
      if (!result.ok) {
        this.toast.show(result.reason, "warning", 5400);
        return;
      }
      if (this.backend?.available) {
        try {
          await this.backend.removeAcademicBook(bookKey);
        } catch (error) {
          console.warn("The academic title was removed locally only.", error);
        }
      }
      this.modal.close();
      this.toast.show("Academic title removed from the shelf.", "success", 4200);
      this.refreshView();
    }

    mergeAcademicLoan(loan) {
      if (!loan?.id) return;
      this.store.commit((state) => {
        state.academicLoans = [loan, ...(state.academicLoans || []).filter((item) => item.id !== loan.id)];
      });
    }

    async approveAcademicLoan(loanId) {
      const loan = this.store.approveAcademicLoan(loanId);
      if (!loan) {
        this.toast.show("That request is no longer open.", "warning");
        return;
      }
      let saved = loan;
      if (this.backend?.available) {
        try {
          const response = await this.backend.updateAcademicLoan(loanId, "approve");
          if (response?.loan) {
            saved = response.loan;
            this.mergeAcademicLoan(saved);
          }
        } catch (error) {
          console.warn("The approval was stored locally only.", error);
        }
      }
      this.store.recordAcademicReminders(this.store.academicReminderQueue(), "queued");
      this.toast.show(`Approved. The copy is due ${formatDate(saved.dueAt)}.`, "success", 5200);
      this.refreshView();
    }

    async rejectAcademicLoan(loanId) {
      const loan = this.store.setAcademicLoanStatus(loanId, "rejected");
      if (!loan) {
        this.toast.show("That request is no longer open.", "warning");
        return;
      }
      if (this.backend?.available) {
        try {
          await this.backend.updateAcademicLoan(loanId, "reject");
        } catch (error) {
          console.warn("The rejection was stored locally only.", error);
        }
      }
      this.toast.show("Request declined and recorded.", "info", 4200);
      this.refreshView();
    }

    async cancelAcademicLoan(loanId) {
      const loan = this.store.setAcademicLoanStatus(loanId, "cancelled");
      if (!loan) {
        this.toast.show("Only an open request can be cancelled.", "warning");
        return;
      }
      if (this.backend?.available) {
        try {
          await this.backend.updateAcademicLoan(loanId, "cancel");
        } catch (error) {
          console.warn("The cancellation was stored locally only.", error);
        }
      }
      this.toast.show("Request cancelled.", "info", 3800);
      this.refreshView();
    }

    async markAcademicReturned(loanId) {
      const before = (this.store.state.academicLoans || []).find((loan) => loan.id === loanId);
      const fine = before ? window.LibraryAcademic?.loanFine(before, this.store.academicProfile(), new Date()).fine || 0 : 0;
      const loan = this.store.returnAcademicLoan(loanId);
      if (!loan) {
        this.toast.show("That copy is not currently issued.", "warning");
        return;
      }
      if (this.backend?.available) {
        try {
          const response = await this.backend.updateAcademicLoan(loanId, "return");
          if (response?.loan) this.mergeAcademicLoan(response.loan);
        } catch (error) {
          console.warn("The return was stored locally only.", error);
        }
      }
      this.toast.show(fine ? `Return recorded with a ₹${fine} overdue fine.` : "Return recorded. No fine due.", fine ? "warning" : "success", 5200);
      this.refreshView();
    }

    async renewAcademicLoan(loanId) {
      const loan = this.store.renewAcademicLoan(loanId);
      if (!loan) {
        this.toast.show("Only an active issue can be renewed.", "warning");
        return;
      }
      if (this.backend?.available) {
        try {
          const response = await this.backend.updateAcademicLoan(loanId, "renew");
          if (response?.loan) this.mergeAcademicLoan(response.loan);
        } catch (error) {
          console.warn("The renewal was stored locally only.", error);
        }
      }
      this.toast.show(`Loan renewed. New due date ${formatDate(loan.dueAt)}.`, "success", 4800);
      this.refreshView();
    }

    ownerFilteredUsers() {
      const query = String(this.owner.query || "").trim().toLowerCase();
      const users = Array.isArray(this.owner.users) ? this.owner.users : [];
      if (!query) return users;
      return users.filter((user) => [
        user.name, user.email, user.role, user.id,
        user.owner ? "owner" : "",
        user.libraryType, LIBRARY_TYPE_LABELS[user.libraryType] || "",
        user.libraryName, user.libraryCode, user.libraryContact, user.libraryLocation
      ].join(" ").toLowerCase().includes(query));
    }

    ownerTableMarkup() {
      const users = this.ownerFilteredUsers();
      if (this.owner.loading && !users.length) {
        return `<p class="owner-empty">Loading the central vault…</p>`;
      }
      if (!users.length) {
        return `<p class="owner-empty">No accounts match that search.</p>`;
      }
      return `
        <table class="academic-table owner-table">
          <thead><tr><th>Reader</th><th>Role</th><th>Library</th><th>Joined</th><th>Reading</th><th>Snapshot</th><th></th></tr></thead>
          <tbody>${users.map((user) => {
            const summary = user.readerDataSummary || {};
            const roleKey = user.owner ? "owner" : (user.role === "admin" ? "admin" : "student");
            const roleLabel = user.owner ? "owner" : user.role;
            const isLibrarian = user.role === "admin" || user.role === "owner" || user.owner;
            const typeLabel = LIBRARY_TYPE_LABELS[user.libraryType] || "";
            const libraryCell = isLibrarian
              ? `<div class="owner-library-cell">
                  <span class="owner-library-type">${escapeHTML(typeLabel || "Library not set")}</span>
                  <strong>${escapeHTML(user.libraryName || "Library name not set")}</strong>
                  <small>${user.libraryCode ? `Code ${escapeHTML(user.libraryCode)}` : "No connect code"}${user.libraryContact ? ` · ${escapeHTML(user.libraryContact)}` : ""}${user.libraryLocation ? ` · ${escapeHTML(user.libraryLocation)}` : ""}</small>
                </div>`
              : `<span class="owner-library-none">—</span>`;
            return `<tr>
              <td><strong>${escapeHTML(user.name)}</strong><small>${escapeHTML(user.email)}</small></td>
              <td><span class="owner-role owner-role-${roleKey}">${escapeHTML(roleLabel)}</span></td>
              <td>${libraryCell}</td>
              <td>${formatDate(user.createdAt)}<small>${user.deviceCount || 0} device${Number(user.deviceCount) === 1 ? "" : "s"} · ${user.orderCount || 0} order${Number(user.orderCount) === 1 ? "" : "s"}</small></td>
              <td>${summary.records || 0} records<small>${summary.savedBooks || 0} saved · ${summary.notes || 0} notes · ${summary.readingDays || 0} days</small></td>
              <td>${user.readerDataUpdatedAt ? formatDate(user.readerDataUpdatedAt) : "Not mirrored"}<small>${user.sessionCount || 0} active session${Number(user.sessionCount) === 1 ? "" : "s"}</small></td>
              <td><button class="button button-secondary button-small" type="button" data-action="view-owner-user" data-user-id="${escapeHTML(user.id)}">Open record</button></td>
            </tr>`;
          }).join("")}</tbody>
        </table>`;
    }

    ownerVaultMarkup() {
      const user = this.store.currentUser;
      if (!this.isOwnerUser(user)) return "";
      if (!this.backend?.available) {
        return `
          <section class="owner-vault" aria-labelledby="owner-vault-title">
            <div class="owner-vault-head">
              <div><p class="page-kicker">Owner vault</p><h2 id="owner-vault-title">Central reader records</h2><p>The central vault stores every reader's account, orders, loans and reading snapshot in the Python/SQLite backend. Static hosting alone cannot provide it.</p></div>
            </div>
            <div class="owner-callout"><h2>Server not connected</h2><p>Start the bundled backend with <code>run-server.cmd</code>, or host it with a persistent disk and open this site with <code>?backend=https://your-api.example.com</code>. This panel will then show the data recognised for <strong>${escapeHTML(user.email)}</strong>.</p><button class="button" type="button" data-action="check-backend">Check connection</button></div>
          </section>`;
      }
      if (!user?.server || !this.backend.hasToken()) {
        return `
          <section class="owner-vault" aria-labelledby="owner-vault-title">
            <div class="owner-vault-head">
              <div><p class="page-kicker">Owner vault</p><h2 id="owner-vault-title">Verify this owner account</h2><p>The library server is connected, but this browser is still using a local owner session.</p></div>
            </div>
            <div class="owner-callout"><h2>Sign in again to open the central vault</h2><p>Sign out and sign in with <strong>${escapeHTML(user.email)}</strong> as <strong>Administrator / Librarian</strong>. The server will then confirm the owner email and release the central records.</p><button class="button" type="button" data-action="logout">Sign out and verify</button></div>
          </section>`;
      }
      const overview = this.owner.overview;
      const counts = overview?.counts || {};
      const libraries = Array.isArray(overview?.libraries)
        ? overview.libraries
        : this.owner.users
          .filter((item) => item.role === "admin" || item.role === "owner" || item.owner)
          .map((item) => {
            const details = normalizeUserLibraryFields(item);
            return {
              userId: item.id,
              librarianName: item.name,
              email: item.email,
              role: item.role,
              owner: item.owner,
              ...details,
              profileComplete: Boolean(details.libraryType && details.libraryName && details.libraryCode)
            };
          });
      const cards = [
        ["Accounts", counts.users ?? this.owner.users.length, "One row per reader"],
        ["Librarian libraries", counts.librarians ?? libraries.length, `${counts.libraryProfiles ?? 0} with library profile`],
        ["Reading snapshots", counts.readerSnapshots ?? 0, "Central history and notes"],
        ["Orders", counts.orders ?? 0, "Premium purchases"],
        ["Academic loans", counts.academicLoans ?? 0, "Requests, active and closed"]
      ];
      return `
        <section class="owner-vault" aria-labelledby="owner-vault-title">
          <div class="owner-vault-head">
            <div>
              <p class="page-kicker">Owner vault</p>
              <h2 id="owner-vault-title">Every account, in one place</h2>
              <p>Only the signed-in owner account <strong>${escapeHTML(user.email)}</strong> can read these records. Reader passwords appear only after opening an individual record, and every export is generated on demand.</p>
            </div>
            <div class="owner-actions">
              <button class="button button-secondary" type="button" data-action="owner-refresh">Refresh</button>
              <button class="button" type="button" data-action="owner-export">Download all data</button>
            </div>
          </div>
          ${this.owner.error ? `<p class="owner-error" role="alert">${escapeHTML(this.owner.error)}</p>` : ""}
          <div class="academic-desk-stats owner-stats">
            ${cards.map(([label, value, hint]) => `<div class="academic-desk-stat"><span>${escapeHTML(label)}</span><strong>${escapeHTML(String(value))}</strong><small>${escapeHTML(hint)}</small></div>`).join("")}
          </div>
          <section class="academic-desk-section owner-libraries" aria-labelledby="owner-libraries-title">
            <header class="section-heading">
              <div><p class="page-kicker">Library verification</p><h2 id="owner-libraries-title">Librarian library details</h2></div>
              <span>${libraries.length} ${pluralize(libraries.length, "librarian")} · ${counts.libraryProfiles ?? libraries.filter((item) => item.profileComplete).length} complete</span>
            </header>
            ${libraries.length ? `<div class="owner-library-grid">${libraries.map((library) => {
              const roleKey = library.owner ? "owner" : (library.role === "admin" ? "admin" : "student");
              const roleLabel = library.owner ? "owner" : (library.role === "admin" ? "librarian" : library.role);
              const typeLabel = LIBRARY_TYPE_LABELS[library.libraryType] || "Library type not set";
              return `<article class="owner-library-card">
                <header><div><strong>${escapeHTML(library.librarianName || "Librarian")}</strong><small>${escapeHTML(library.email || "")}</small></div><span class="owner-role owner-role-${roleKey}">${escapeHTML(roleLabel)}</span></header>
                <dl class="owner-facts">
                  <dt>Type</dt><dd>${escapeHTML(typeLabel)}</dd>
                  <dt>Library</dt><dd>${escapeHTML(library.libraryName || "Not set")}</dd>
                  <dt>Connect code</dt><dd>${library.libraryCode ? `<code>${escapeHTML(library.libraryCode)}</code>` : "Not set"}</dd>
                  <dt>Contact</dt><dd>${escapeHTML(library.libraryContact || "Not set")}</dd>
                  <dt>Location</dt><dd>${escapeHTML(library.libraryLocation || "Not set")}</dd>
                </dl>
                <footer><span class="owner-library-status ${library.profileComplete ? "is-complete" : ""}">${library.profileComplete ? "Profile complete" : "Profile incomplete"}</span><button class="text-button" type="button" data-action="view-owner-user" data-user-id="${escapeHTML(library.userId)}">Open record</button></footer>
              </article>`;
            }).join("")}</div>` : `<p class="owner-empty">No librarian accounts recorded yet.</p>`}
          </section>
          <section class="academic-desk-section">
            <header class="section-heading"><h2>Accounts</h2><span>${this.owner.users.length} ${pluralize(this.owner.users.length, "reader")} · ${counts.activeSessions || 0} active sessions</span></header>
            <div class="owner-toolbar">
              <label class="owner-search"><span class="sr-only">Search accounts</span><input class="form-control" type="search" data-owner-filter value="${escapeHTML(this.owner.query)}" placeholder="Search name, email, role, library or code" /></label>
              <small>Database: ${escapeHTML(overview?.database || "server SQLite")} · ${overview?.generatedAt ? `refreshed ${formatDate(overview.generatedAt)}` : "not refreshed"}</small>
            </div>
            <div class="academic-table-wrap" data-owner-table>${this.ownerTableMarkup()}</div>
          </section>
        </section>`;
    }

    async loadOwnerConsole() {
      const user = this.store.currentUser;
      if (!this.isOwnerUser(user) || !this.backend?.available) return;
      // A local-only owner session cannot read the server vault. Ask the user
      // to sign in again instead of firing owner requests with no token.
      if (!user.server || !this.backend.hasToken()) {
        if (this.router.current() === "admin") this.refreshView();
        return;
      }
      if (this.owner.loading) return;
      this.owner.loading = true;
      this.owner.error = null;
      if (this.router.current() === "admin") this.refreshView();
      try {
        const [overview, list] = await Promise.all([
          this.backend.ownerOverview(),
          this.backend.ownerUsers()
        ]);
        this.owner.overview = overview;
        this.owner.users = Array.isArray(list?.users) ? list.users : [];
      } catch (error) {
        this.owner.error = error?.status === 403
          ? "This account is not recognised as the owner by the server."
          : error?.message || "The central vault could not be loaded.";
      } finally {
        this.owner.loading = false;
        if (this.router.current() === "admin") this.refreshView();
      }
    }

    async openOwnerRecord(userId) {
      if (!userId || !this.backend?.available) return;
      this.toast.show("Opening the central record…", "info", 2200);
      try {
        const result = await this.backend.ownerUser(userId);
        const record = result?.record;
        if (!record) throw new Error("That record was empty.");
        this.owner.record = record;
        this.openOwnerRecordModal(record);
      } catch (error) {
        this.toast.show(error?.message || "The reader record could not be opened.", "error", 6000);
      }
    }

    openOwnerRecordModal(record) {
      const user = record.user || {};
      const summary = record.readerDataSummary || {};
      const loans = Array.isArray(record.academicLoans) ? record.academicLoans : [];
      const devices = Array.isArray(record.devices) ? record.devices : [];
      const vouchers = Array.isArray(record.vouchers) ? record.vouchers : [];
      const orders = Array.isArray(record.orders) ? record.orders : [];
      const readerJson = record.readerData ? JSON.stringify(record.readerData, null, 2) : "";
      const roleKey = user.owner ? "owner" : (user.role === "admin" ? "admin" : "student");
      const roleLabel = user.owner ? "owner" : (user.role || "student");
      const libraryDetails = normalizeUserLibraryFields(user);
      const hasLibrary = ["admin", "owner"].includes(user.role) || user.owner || Object.values(libraryDetails).some(Boolean);
      const libraryTypeLabel = LIBRARY_TYPE_LABELS[libraryDetails.libraryType] || libraryDetails.libraryType || "Not set";
      this.modal.open(`
        <div class="owner-record">
          <header class="owner-record-head">
            <div><p class="page-kicker">Central record</p><h2 id="dialog-title">${escapeHTML(user.name || "Reader")}</h2><p>${escapeHTML(user.email || "")} · <span class="owner-role owner-role-${roleKey}">${escapeHTML(roleLabel)}</span></p></div>
            <div class="owner-actions"><button class="button button-secondary button-small" type="button" data-action="download-owner-user">Download JSON</button><button class="button button-small" type="button" data-action="close-modal">Close</button></div>
          </header>
          <div class="owner-record-stats">
            <span><strong>${summary.records || 0}</strong> reading records</span>
            <span><strong>${summary.savedBooks || 0}</strong> saved books</span>
            <span><strong>${summary.notes || 0}</strong> notes</span>
            <span><strong>${loans.length}</strong> academic loans</span>
            <span><strong>${devices.length}</strong> devices</span>
          </div>
          <section class="owner-record-grid">
            <article><h3>Account</h3><dl class="owner-facts">
              <dt>Joined</dt><dd>${formatDate(user.createdAt)}</dd>
              <dt>User id</dt><dd><code>${escapeHTML(user.id || "")}</code></dd>
              <dt>Saved password</dt><dd><code>${escapeHTML(user.recoveryPassword || "not stored")}</code></dd>
              <dt>Orders</dt><dd>${orders.length}</dd>
              <dt>Vouchers</dt><dd>${vouchers.length}</dd>
              <dt>Snapshot</dt><dd>${record.readerDataUpdatedAt ? formatDate(record.readerDataUpdatedAt) : "not mirrored yet"}</dd>
            </dl></article>
            <article><h3>Library profile</h3>${hasLibrary ? `<dl class="owner-facts">
              <dt>Type</dt><dd>${escapeHTML(libraryTypeLabel)}</dd>
              <dt>Library name</dt><dd>${escapeHTML(libraryDetails.libraryName || "Not set")}</dd>
              <dt>Connect code</dt><dd>${libraryDetails.libraryCode ? `<code>${escapeHTML(libraryDetails.libraryCode)}</code>` : "Not set"}</dd>
              <dt>Contact</dt><dd>${escapeHTML(libraryDetails.libraryContact || "Not set")}</dd>
              <dt>Location</dt><dd>${escapeHTML(libraryDetails.libraryLocation || "Not set")}</dd>
            </dl>` : `<p class="owner-empty">No library details recorded for this reader.</p>`}</article>
            <article><h3>Membership</h3>${record.academicMember ? `<dl class="owner-facts"><dt>Library</dt><dd>${escapeHTML(record.academicMember.libraryCode || "")}</dd><dt>Role</dt><dd>${escapeHTML(record.academicMember.role || "")}</dd><dt>Status</dt><dd>${escapeHTML(record.academicMember.status || "")}</dd><dt>ERP / card</dt><dd>${escapeHTML(record.academicMember.erpId || record.academicMember.cardNumber || "—")}</dd></dl>` : `<p class="owner-empty">Not connected to the academic library.</p>`}</article>
            <article><h3>Devices</h3>${devices.length ? `<ul class="owner-list">${devices.map((device) => `<li><strong>${escapeHTML(device.label)}</strong><small>Last active ${formatDate(device.lastSeenAt)} · ${escapeHTML(device.deviceId)}</small></li>`).join("")}</ul>` : `<p class="owner-empty">No devices recorded.</p>`}</article>
            <article><h3>Academic loans</h3>${loans.length ? `<ul class="owner-list">${loans.slice(0, 8).map((loan) => `<li><strong>${escapeHTML(loan.bookTitle || loan.bookKey)}</strong><small>${escapeHTML(loan.status)} · due ${loan.dueAt ? formatDate(loan.dueAt) : "—"}</small></li>`).join("")}</ul>` : `<p class="owner-empty">No academic loans.</p>`}</article>
          </section>
          <section class="owner-record-json">
            <h3>Mirrored reading data</h3>
            ${readerJson ? `<pre>${escapeHTML(readerJson)}</pre>` : `<p class="owner-empty">This reader has not mirrored a snapshot yet.</p>`}
          </section>
        </div>
      `, "[data-action='close-modal']");
    }

    downloadJson(filename, payload) {
      try {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      } catch (error) {
        this.toast.show("The download could not be prepared.", "error", 5000);
      }
    }

    downloadOwnerUser() {
      const record = this.owner.record;
      if (!record?.user) return;
      const name = String(record.user.email || record.user.id || "reader").replace(/[^a-z0-9@._-]+/gi, "-");
      this.downloadJson(`scholarscroll-reader-${name}.json`, record);
    }

    async downloadOwnerExport() {
      if (!this.backend?.available) return;
      this.toast.show("Preparing the central export…", "info", 2500);
      try {
        const payload = await this.backend.ownerExport();
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
        this.downloadJson(`scholarscroll-owner-export-${stamp}.json`, payload);
        this.toast.show("Central export downloaded.", "success", 4500);
      } catch (error) {
        this.toast.show(error?.message || "The central export failed.", "error", 6000);
      }
    }

    renderSettings() {
      const user = this.store.currentUser;
      const challenge = this.store.challenge();
      const streak = this.store.streakStats();
      const preferences = this.store.getReaderPreferences();
      const access = this.store.premiumAccessStatus(user.id);
      const vouchers = (this.store.state.achievements || [])
        .filter((item) => item.userId === user.id && item.type === "avid-reader")
        .map((item) => this.store.voucherForCertificate(item));
      const devices = (this.store.state.deviceSessions?.[user.id] || []).filter((session) => session.active);
      const currentSession = this.store.currentDeviceSession(user.id);
      const voucherState = (voucher) => voucher.redeemed ? "used" : voucher.expired ? "expired" : "active";
      return `
        <section class="content-page settings-page">
          <header class="page-intro"><div><p class="page-kicker">Account</p><h1>Profile and local data</h1><p>${user.server ? "This account is stored by the ScholarScroll server." : "Authentication and reader state are scoped to this browser profile."} Notes and progress stay on this device and, for server accounts, are mirrored to the central vault when the backend is connected. Purchases and devices are always checked by the server.</p></div></header>
          <div class="settings-layout">
            <section class="settings-card">
              <h2>${escapeHTML(user.name)}</h2>
              <p>${escapeHTML(user.email)} · ${escapeHTML(user.role)}</p>
              <div class="profile-summary"><span class="profile-avatar">${escapeHTML(user.initials)}</span><div><strong>${this.store.previousBooks().length} reading records</strong><small>${this.store.savedKeys().length} saved books · ${streak.badges.length} badges</small></div></div>
              <div class="settings-stats"><span><strong>${streak.current}</strong>day streak</span><span><strong>${streak.best}</strong>personal best</span><span><strong>${this.store.state.achievements.filter((item) => item.userId === user.id).length}</strong>certificates</span></div>
            </section>
            ${this.isAdminUser(user) ? `
              <section class="settings-card settings-library-card">
                <h2>Library profile</h2>
                <p>These library details identify your library to readers and the library owner. Connect codes are 2-30 letters, digits or dashes; they are separate from login passwords.</p>
                <form class="academic-form settings-library-form" data-form="library-profile" novalidate>
                  <div class="academic-form-grid">
                    <label>Library type<select class="form-control" name="libraryType">${this.libraryTypeOptions(user.libraryType || "college")}</select></label>
                    <label>Library or institution name<input class="form-control" name="libraryName" maxlength="120" value="${escapeHTML(user.libraryName || "")}" placeholder="e.g. City College Library" required></label>
                    <label>Library connect code<input class="form-control" name="libraryCode" maxlength="30" value="${escapeHTML(user.libraryCode || "")}" placeholder="2-30 letters, digits or dashes" autocomplete="off" required><small>Students use this code to connect to your library.</small></label>
                    <label>Library contact<input class="form-control" name="libraryContact" maxlength="120" value="${escapeHTML(user.libraryContact || "")}" placeholder="Email address or phone number"></label>
                    <label>Library location<input class="form-control" name="libraryLocation" maxlength="120" value="${escapeHTML(user.libraryLocation || "")}" placeholder="City, campus or building"></label>
                  </div>
                  <div class="academic-form-errors" data-library-form-errors></div>
                  <div class="academic-form-actions"><button class="button" type="submit">Save library profile</button><span class="academic-form-note">${user.owner ? "Owner accounts use this profile for verification too." : "Visible to the library owner for verification."}</span></div>
                </form>
              </section>
            ` : ""}
            <section class="settings-card settings-premium-card">
              <h2>Premium access</h2>
              <p class="settings-status ${access.active ? "is-active" : ""}"><strong>${access.active ? "Active" : "Not active"}</strong> · ${escapeHTML(access.label)}</p>
              <p>Single-book 2-week passes and 1-month or 1-year Complete Premium plans are managed from the premium shelf. One voucher per order; once a plan is active, no other plan or extra voucher can be applied until it expires. Demo checkout only; no real payment is taken.</p>
              <div class="settings-actions"><a class="button button-small" href="#premium" data-route-link>View premium plans</a><a class="button button-secondary button-small" href="#hindi" data-route-link>हिंदी पुस्तकालय</a></div>
            </section>
            <section class="settings-card settings-backend-card">
              <h2>Library server <span class="backend-chip ${this.backend?.available ? "is-online" : ""}">${this.backend?.available ? "Connected" : "Offline"}</span></h2>
              <p>${this.backend?.available
                ? `Connected to the Python/SQLite backend. Accounts, purchases, vouchers and the ${Config.MAX_DEVICES}-device limit are enforced by the server.`
                : "The Python/SQLite backend is not connected. Demo accounts and device limits fall back to this browser only. Start it locally with run-server.cmd, or open this site with ?backend=https://your-api.example.com."}</p>
              <p class="settings-hint">Server address: ${this.backend?.available ? escapeHTML(this.backend.baseUrl.replace(/\/api$/, "")) : "not connected"} · Hindi texts are proxied and cached by the server when it is online.</p>
              <div class="settings-actions"><button class="button button-secondary button-small" type="button" data-action="check-backend">Check connection</button></div>
            </section>
            <section class="settings-card">
              <h2>Certificate vouchers</h2>
              ${vouchers.length
                ? `<ul class="voucher-status-list">${vouchers.map((voucher) => {
                    const state = voucherState(voucher);
                    return `<li class="voucher-status voucher-status-${state}"><div><strong>${voucher.discountPercent}% off premium</strong><span>${escapeHTML(voucher.code)}</span><small>${state === "active" ? `Valid until ${formatDate(voucher.expiresAt)}` : state === "used" ? "Already used" : `Expired ${formatDate(voucher.expiresAt)}`} · ${escapeHTML(voucher.email)}</small></div><span class="voucher-chip">${state === "active" ? "Active" : state === "used" ? "Used" : "Expired"}</span></li>`;
                  }).join("")}</ul>`
                : `<p>No certificate vouchers yet. Finish ${Config.AVID_READER_TARGET} books in ${Config.AVID_READER_WINDOW_DAYS} days to earn a single-use discount voucher.</p>`}
              <p class="settings-hint">Vouchers are private to your registered email, accept only 5%, 10%, 15%, 20%, 25% or 30% off, work once, cannot be combined with another voucher, and expire after ${Config.VOUCHER_VALID_DAYS} days. After using one on a plan, another voucher for that plan can only be applied once the active access expires.</p>
            </section>
            <section class="settings-card">
              <h2>Devices <span class="settings-count">${devices.length} of ${Config.MAX_DEVICES}</span></h2>
              <p>Your account can be active on at most ${Config.MAX_DEVICES} devices. Signing in on a third device automatically disconnects the oldest one.</p>
              <ul class="device-list">${devices.map((session) => `
                <li class="device-item ${session.id === currentSession?.id ? "is-current" : ""}">
                  <div><strong>${escapeHTML(session.label)}</strong><small>${session.id === currentSession?.id ? "This device" : `Last active ${formatDate(session.lastSeenAt || session.createdAt)}`}</small></div>
                  ${session.id === currentSession?.id
                    ? `<span class="device-chip">Current</span>`
                    : `<button class="button button-secondary button-small" type="button" data-action="revoke-device" data-session-id="${escapeHTML(session.id)}">Disconnect</button>`}
                </li>
              `).join("")}</ul>
              <p class="settings-hint">${user.server
                ? "Device limits and sessions are enforced by the backend."
                : "Device limits are enforced inside this browser demo. Connect the backend to enforce them across devices."}</p>
            </section>
            <section class="settings-card">
              <h2>Reader appearance</h2>
              <p>These preferences apply every time you open a book.</p>
              <label class="settings-field">Text size <span class="settings-range"><input type="range" min="0.8" max="2" step="0.1" value="${preferences.fontSize}" data-reader-pref="fontSize" aria-label="Reader text size"> <output>${Math.round(preferences.fontSize * 100)}%</output></span></label>
              <label class="settings-field">PDF zoom <span class="settings-range"><input type="range" min="0.5" max="2.5" step="0.1" value="${preferences.pdfZoom}" data-reader-pref="pdfZoom" aria-label="PDF zoom"> <output>${Math.round(preferences.pdfZoom * 100)}%</output></span></label>
              <label class="settings-field">Theme <select data-reader-pref="theme" class="form-control"><option value="paper" ${preferences.theme === "paper" ? "selected" : ""}>Light</option><option value="sepia" ${preferences.theme === "sepia" ? "selected" : ""}>Sepia</option><option value="night" ${preferences.theme === "night" ? "selected" : ""}>Dark</option></select></label>
              <label class="settings-field">Page view <select data-reader-pref="layout" class="form-control"><option value="auto" ${preferences.layout === "auto" ? "selected" : ""}>Single page</option><option value="portrait" ${preferences.layout === "portrait" ? "selected" : ""}>Portrait</option><option value="landscape" ${preferences.layout === "landscape" ? "selected" : ""}>Two-page spread</option></select></label>
              <label class="settings-field">Page rotation <select data-reader-pref="rotation" class="form-control"><option value="0" ${Number(preferences.rotation) === 0 ? "selected" : ""}>Upright · 0°</option><option value="90" ${Number(preferences.rotation) === 90 ? "selected" : ""}>Right · 90°</option><option value="180" ${Number(preferences.rotation) === 180 ? "selected" : ""}>Upside down · 180°</option><option value="270" ${Number(preferences.rotation) === 270 ? "selected" : ""}>Left · 270°</option></select></label>
              <label class="settings-field settings-field-inline"><input type="checkbox" data-reader-pref="autoRotate" ${preferences.autoRotate ? "checked" : ""}> Follow device orientation</label>
              <label class="settings-field">Line spacing <select data-reader-pref="lineHeight" class="form-control"><option value="1.6" ${Number(preferences.lineHeight) === 1.6 ? "selected" : ""}>Compact</option><option value="1.95" ${Number(preferences.lineHeight) === 1.95 ? "selected" : ""}>Comfortable</option><option value="2.2" ${Number(preferences.lineHeight) === 2.2 ? "selected" : ""}>Relaxed</option></select></label>
              <label class="settings-field">Certificate share link <input class="form-control" type="url" inputmode="url" placeholder="https://your-site.example or http://192.168.1.20:8123" value="${escapeHTML(this.store.state.preferences.shareBaseUrl || "")}" data-share-base></label>
              <p class="settings-hint">Optional. A phone cannot open 127.0.0.1, so certificate QR codes use a readable text summary on localhost. Enter a hosted URL or your computer's Wi-Fi address here to make the QR open the full verification page on a phone.</p>
            </section>
            <section class="settings-card">
              <h2>Storage &amp; privacy</h2>
              <p>Metadata, notes and reader positions use localStorage. Offline document bytes use IndexedDB. When the backend is connected, account, entitlement, voucher and device records are stored in its SQLite database, and a per-reader snapshot of reading history, notes and saved books is mirrored there for the owner's administration panel.</p>
              <p class="storage-estimate"><span>Browser storage used</span><strong data-storage-estimate>Calculating…</strong></p>
              <div class="settings-actions"><button class="button button-danger" type="button" data-action="request-reset">Reset local state</button><button class="button button-secondary" type="button" data-action="logout">Log out</button></div>
            </section>
            <section class="settings-card">
              <h2>About this demo</h2>
              <p>ScholarScroll is a static student project. Sign-in, certificates and badges are local browser demonstrations and are not legally verifiable credentials.</p>
              <div class="settings-links"><a href="#about" data-route-link>About ScholarScroll</a><a href="#sources" data-route-link>Sources &amp; licensing</a><a href="#privacy" data-route-link>Privacy</a><a href="#accessibility" data-route-link>Accessibility</a></div>
            </section>
          </div>
          <div class="settings-achievement">${this.challengeCard(challenge)}</div>
        </section>
      `;
    }

    renderAdmin() {
      const books = this.store.state.customBooks;
      const owner = this.isOwnerUser();
      return `
        <section class="content-page admin-page${owner ? " owner-page" : ""}">
          <header class="page-intro${owner ? " owner-intro" : ""}">
            <div>
              <p class="page-kicker">${owner ? "Library owner · Administrator" : "Administrator"}</p>
              <h1>${owner ? "Library administration" : "Secure PDF library"}</h1>
              <p>${owner ? `Signed in as the owner. This account runs the same PDF tools as any librarian and additionally sees every reader's central account, orders, loans and reading snapshot.` : "PDF bytes are validated and stored directly in browser IndexedDB for canvas-only rendering. This is a local demonstration of administrative tooling."}</p>
            </div>
          </header>
          ${owner ? this.ownerVaultMarkup() : ""}
          <div class="admin-status-row">
            <p class="admin-status" role="status">${escapeHTML(this.adminStatus || "Administrator session active. Uploads stay in this browser.")}</p>
            <p class="storage-estimate"><span>Browser storage used</span><strong data-storage-estimate>Calculating…</strong></p>
          </div>
          <div class="admin-grid">
            <form class="upload-card" data-form="pdf-upload">
              <h2>Upload a custom PDF</h2>
              <p>No raw file link is created. The selected ArrayBuffer is written to IndexedDB.</p>
              <label>Book title<input class="form-control" name="title" maxlength="120" required></label>
              <label>Description<textarea class="form-control" name="description" maxlength="500"></textarea></label>
              <label class="file-control">PDF file<input name="pdf" type="file" accept="application/pdf,.pdf" required></label>
              <span class="upload-status" data-upload-status>Maximum file size: 50 MB</span>
              <button class="button" type="submit">Store secure PDF</button>
            </form>
            <section>
              <header class="section-heading"><h2>Uploaded documents</h2><span>${books.length} ${pluralize(books.length, "PDF")}</span></header>
              <div class="admin-book-list">${books.length ? books.map((book) => this.adminBookCard(book)).join("") : this.emptyState("No administrator PDFs have been uploaded in this browser.")}</div>
            </section>
          </div>
        </section>
      `;
    }

    adminBookCard(book) {
      return `
        <article class="admin-book-card">
          <div class="admin-book-cover">${this.coverMarkup(book, "admin-cover")}</div>
          <div class="admin-book-copy"><span class="page-kicker">${escapeHTML(book.category || "Secure uploads")}</span><h3>${escapeHTML(book.title)}</h3><p>Local PDF edition</p><small>Uploaded ${formatDate(book.uploadedAt)} · IndexedDB</small></div>
          <div class="admin-book-actions"><button class="button button-secondary button-small" type="button" data-action="read-book" data-book-key="${escapeHTML(book.key)}">Open</button><button class="button button-danger button-small" type="button" data-action="delete-custom-book" data-book-key="${escapeHTML(book.key)}">Delete</button></div>
        </article>
      `;
    }

    renderAbout() {
      return `
        <section class="content-page prose-page">
          <header class="page-intro"><div><p class="page-kicker">About</p><h1>A calmer way to read the classics</h1><p>ScholarScroll is a student-built library for public-domain books. It combines live catalog discovery, a free Hindi classics shelf and a distraction-free reader with progress tracking.</p></div></header>
          <div class="prose-grid">
            <article class="prose-card"><h2>What it does</h2><p>Search Project Gutenberg's live catalog through Gutendex, read available text editions in a protected reader, keep private notes and bookmarks, and store documents for offline reading. This site does not store the whole Gutenberg catalog; book details and texts are fetched on demand.</p></article>
            <article class="prose-card"><h2>हिंदी पुस्तकालय</h2><p>भगवद्गीता, रामायण, महाभारत, पुराण, नीति, भक्ति, आयुर्वेद और इतिहास सहित सार्वजनिक-डोमेन हिंदी कृतियाँ — बिना शुल्क पढ़ें। पाठ Internet Archive से आते हैं और स्थानीय सर्वर उन्हें कैश करता है।</p></article>
            <article class="prose-card"><h2>Reading streaks &amp; badges</h2><p>Every day you read is recorded. Milestones at 1, 7, 30, 180 and 365 consecutive days unlock a badge carrying your name and a personal congratulation.</p></article>
            <article class="prose-card"><h2>Certificates &amp; vouchers</h2><p>Completing three books inside a seven-day window unlocks an Avid Reader certificate and a single-use discount voucher for the premium shelf. The QR code verifies the reading record but never contains the voucher code.</p></article>
            <article class="prose-card"><h2>Premium shelf</h2><p>Three demo plans: ₹50 for one book for 2 weeks, ₹150 for the complete Premium section for 1 month, or ₹1000 for the complete Premium section for 1 year. No real payment is taken until a payment provider is connected.</p></article>
            <article class="prose-card"><h2>Optional library server</h2><p>Run <code>run-server.cmd</code> locally, or host the included Python/SQLite backend, to enable server-side accounts, the two-device limit, purchases and vouchers. Without it the app falls back to browser-only demo mode.</p></article>
            <article class="prose-card"><h2>Honest boundaries</h2><p>Certificates are reading records, not legal credentials. Screenshot blocking is a deterrent, not a guarantee. Payments are simulated until a provider is added.</p></article>
          </div>
          <div class="prose-actions"><a class="button" href="#catalog" data-route-link>Browse the catalog</a><a class="button button-secondary" href="#hindi" data-route-link>हिंदी पुस्तकालय</a><a class="button button-secondary" href="#sources" data-route-link>Read about our sources</a></div>
        </section>
      `;
    }

    renderSources() {
      return `
        <section class="content-page prose-page">
          <header class="page-intro"><div><p class="page-kicker">Sources &amp; licensing</p><h1>Where the books come from</h1><p>ScholarScroll indexes and presents public-domain works. It does not claim ownership of the books or their covers.</p></div></header>
          <div class="prose-grid">
            <article class="prose-card"><h2>Project Gutenberg</h2><p>Book texts, covers and catalogue metadata originate from <a href="https://www.gutenberg.org/" target="_blank" rel="noopener noreferrer">Project Gutenberg</a>. Most works are in the public domain in the United States; local copyright rules may differ.</p></article>
            <article class="prose-card"><h2>Gutendex API</h2><p>Live discovery uses the free <a href="https://gutendex.com/" target="_blank" rel="noopener noreferrer">Gutendex</a> JSON API. Availability and latency depend on that public service. Search results are cached only in memory for the current session.</p></article>
            <article class="prose-card"><h2>हिंदी स्रोत</h2><p>हिंदी कृतियाँ <a href="https://archive.org/" target="_blank" rel="noopener noreferrer">Internet Archive</a> के सार्वजनिक-डोमेन स्कैन से आती हैं, और कुछ भक्ति कृतियाँ Wikisource से जुड़ी हैं। स्थानीय सर्वर पाठ को डाउनलोड और कैश करता है; मूल स्रोत लिंक हर कार्ड पर दिया गया है।</p></article>
            <article class="prose-card"><h2>Reader technology</h2><p>PDF documents are rendered with <a href="https://mozilla.github.io/pdf.js/" target="_blank" rel="noopener noreferrer">PDF.js</a>. QR codes are generated locally with the MIT-licensed <code>qrcode-generator</code> library, so certificate codes never leave your browser.</p></article>
            <article class="prose-card"><h2>Attribution &amp; takedown</h2><p>If you believe a work is presented incorrectly, contact the project maintainer with the title, source identifier and the nature of the concern. Public-domain status is always determined by the source archive and your local law.</p></article>
            <article class="prose-card"><h2>Hero photograph</h2><p>The storefront photograph shows the Main Reading Room of the Library of Congress, photographed by Carol M. Highsmith for the Library of Congress and released as public domain.</p></article>
          </div>
        </section>
      `;
    }

    renderPrivacy() {
      return `
        <section class="content-page prose-page">
          <header class="page-intro"><div><p class="page-kicker">Privacy</p><h1>Your reading stays on your device</h1><p>ScholarScroll has no analytics, advertising or tracking pixels. An optional Python/SQLite backend can store accounts and purchases on a server you control.</p></div></header>
          <div class="prose-grid">
            <article class="prose-card"><h2>Stored in your browser</h2><p>localStorage keeps your session flag, reading history, streak days, badges, certificates, reader preferences, bookmarks and notes. IndexedDB keeps optional offline book bytes and administrator PDFs.</p></article>
            <article class="prose-card"><h2>Stored by the library server</h2><p>When you connect the backend, the server keeps your account, hashed password, session, device list, orders and vouchers in its SQLite database (<code>server/data/scholarscroll.sqlite3</code> for a local run). The database is ignored by git.</p></article>
            <article class="prose-card"><h2>Sent over the network</h2><p>Search terms and book IDs go to Gutendex. Book text may be requested from Project Gutenberg, Internet Archive or the connected backend. PDF.js and web fonts load from public CDNs. These requests are subject to those services' policies.</p></article>
            <article class="prose-card"><h2>Clearing your data</h2><p>Use “Reset local state” in Settings to clear browser profiles and reading data. Server data can be removed by deleting the SQLite file while the server is stopped. You can also clear site data in your browser.</p></article>
            <article class="prose-card"><h2>Certificates are public by design</h2><p>A certificate QR code contains the recipient name, date and completed book titles. Anyone who scans it can read that information. Voucher codes are deliberately excluded from the QR payload.</p></article>
          </div>
        </section>
      `;
    }

    renderAccessibility() {
      return `
        <section class="content-page prose-page">
          <header class="page-intro"><div><p class="page-kicker">Accessibility</p><h1>Reading should work for everyone</h1><p>ScholarScroll aims to meet WCAG 2.2 AA practices in its interface and reader.</p></div></header>
          <div class="prose-grid">
            <article class="prose-card"><h2>Keyboard support</h2><p>Every control is reachable by keyboard. Press <kbd>Tab</kbd> to move, <kbd>Enter</kbd> or <kbd>Space</kbd> to activate, and <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> to focus search. The reader uses the arrow keys for page navigation.</p></article>
            <article class="prose-card"><h2>Screen readers</h2><p>Route changes are announced, dialogs manage focus, the search combobox exposes listbox semantics, and progress bars carry readable values. Decorative imagery is hidden from assistive technology.</p></article>
            <article class="prose-card"><h2>Comfort controls</h2><p>The reader offers three themes, adjustable text size and three line-spacing options. Visible focus rings and reduced-motion support respect system preferences.</p></article>
            <article class="prose-card"><h2>Known limitations</h2><p>Some Project Gutenberg covers lack alternative descriptions. The PDF canvas reader cannot expose selectable text to screen readers, and third-party fonts or APIs may fail without a connection. Report barriers to the project maintainer.</p></article>
          </div>
        </section>
      `;
    }

    certificateOwner(achievement) {
      return Config.users.find((user) => user.id === achievement.userId) || this.store.currentUser || Config.users[0];
    }

    certificateBooksFor(achievement) {
      const snapshots = Array.isArray(achievement.bookSnapshots) ? achievement.bookSnapshots.filter(Boolean) : [];
      if (snapshots.length) {
        return snapshots.map((item) => ({
          key: item.key || item.title,
          title: item.title || "Untitled"
        }));
      }
      return (achievement.evidenceBookKeys || [])
        .map((key) => this.store.getBook(key))
        .filter(Boolean)
        .map((book) => ({ key: book.key, title: book.title }));
    }

    findAchievement(certificateId) {
      return (this.store.state.achievements || []).find((item) => (item.certificateId || item.id) === certificateId) || null;
    }

    /**
     * Compact certificate payload. Version 2 keeps the QR sparse enough to scan
     * at a comfortable size: short keys, an ISO date for issue, and the book
     * titles. Version 1 tokens from earlier builds still decode.
     */
    certificateToken(achievement) {
      const owner = this.certificateOwner(achievement);
      const books = this.certificateBooksFor(achievement);
      return base64UrlEncode(JSON.stringify({
        v: 2,
        k: "ssc",
        c: achievement.certificateId || achievement.id,
        u: achievement.userId || owner?.id || "",
        n: owner?.name || "ScholarScroll reader",
        d: String(achievement.unlockedAt || "").slice(0, 10),
        b: books.map((book) => book.title)
      }));
    }

    decodeCertificateToken(token) {
      let decoded = null;
      try {
        decoded = JSON.parse(base64UrlDecode(token));
      } catch {
        return null;
      }
      if (!decoded || typeof decoded !== "object") return null;
      if (decoded.v === 2 && decoded.k === "ssc" && decoded.c) {
        return {
          certificateId: decoded.c,
          userId: decoded.u || null,
          recipient: decoded.n || "ScholarScroll reader",
          issuedAt: decoded.d || null,
          books: (Array.isArray(decoded.b) ? decoded.b : []).map((book) => {
            if (Array.isArray(book)) return { title: String(book[0] || "Untitled") };
            if (book && typeof book === "object") return { title: String(book.title || "Untitled") };
            return { title: String(book || "Untitled") };
          }),
          rewardCode: decoded.r || "",
          /* Date-only values are treated as the end of that day. */
          rewardExpiresAt: decoded.e ? `${decoded.e}T23:59:59.999Z` : null,
          target: `Complete ${Config.AVID_READER_TARGET} books in ${Config.AVID_READER_WINDOW_DAYS} days`
        };
      }
      if (decoded.kind === "scholarscroll-certificate" && decoded.certificateId) {
        return {
          certificateId: decoded.certificateId,
          userId: decoded.userId || null,
          recipient: decoded.recipient || "ScholarScroll reader",
          issuedAt: decoded.issuedAt || null,
          books: Array.isArray(decoded.books) ? decoded.books : [],
          rewardCode: decoded.rewardCode || "",
          rewardExpiresAt: decoded.rewardExpiresAt || null,
          target: decoded.target || `Complete ${Config.AVID_READER_TARGET} books in ${Config.AVID_READER_WINDOW_DAYS} days`
        };
      }
      return null;
    }

    certificateVerifyUrl(achievement) {
      return `${window.location.href.split("#")[0]}#verify/${this.certificateToken(achievement)}`;
    }

    /**
     * A phone scanning a 127.0.0.1 URL can never reach the development machine.
     * For local demos the QR therefore carries a human-readable summary, which
     * every camera can display. On a hosted origin it carries the verification
     * URL so scanning opens the full record.
     */
    certificateQrPayload(achievement) {
      const shareBase = this.store.state.preferences.shareBaseUrl;
      if (shareBase) return `${shareBase}#verify/${this.certificateToken(achievement)}`;

      const hostname = window.location.hostname;
      const isLocal = window.location.protocol === "file:"
        || ["", "localhost", "127.0.0.1", "::1"].includes(hostname)
        || hostname.endsWith(".local");
      if (!isLocal) return this.certificateVerifyUrl(achievement);

      const owner = this.certificateOwner(achievement);
      const books = this.certificateBooksFor(achievement);
      return [
        "ScholarScroll certificate",
        owner?.name || "ScholarScroll reader",
        `Received: ${String(achievement.unlockedAt || "").slice(0, 10)}`,
        `Books: ${books.map((book) => book.title).join("; ")}`,
        `${books.length} books completed in ${Config.AVID_READER_WINDOW_DAYS} days`
      ].join("\n");
    }

    qrMarkup(text, label = "Certificate QR code") {
      try {
        if (typeof window.qrcode !== "function") throw new Error("QR generator is unavailable.");
        /* Error correction L keeps the module count low enough that the code
           remains readable at the on-screen size; the display is clean and
           digital, so extra recovery capacity is not needed. */
        const qr = window.qrcode(0, "L");
        qr.addData(text);
        qr.make();
        return qr.createSvgTag({ cellSize: 8, margin: 4, alt: label, title: label, scalable: true });
      } catch (error) {
        console.warn("Certificate QR code could not be generated.", error);
        return '<div class="qr-fallback">QR code unavailable</div>';
      }
    }

    downloadCertificateQr(certificateId) {
      const achievement = this.findAchievement(certificateId);
      if (!achievement) return;
      try {
        if (typeof window.qrcode !== "function") throw new Error("QR generator is unavailable.");
        const qr = window.qrcode(0, "L");
        qr.addData(this.certificateQrPayload(achievement));
        qr.make();
        /* The generator returns a lossless GIF data URL. Downloading it
           directly avoids a canvas round-trip that can stall on some
           embedded browsers. */
        const link = document.createElement("a");
        link.href = qr.createDataURL(12, 8);
        link.download = `scholarscroll-qr-${String(achievement.certificateId || achievement.id).slice(-8)}.gif`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        this.toast.show("QR code downloaded. Print it or scan it from another screen.", "success", 5000);
      } catch (error) {
        console.warn("Certificate QR download failed.", error);
        this.toast.show("The QR code could not be downloaded. Use the verification link instead.", "error");
      }
    }

    rewardExpired(achievement) {
      const expiresAt = dateValue(achievement.rewardExpiresAt);
      return expiresAt !== null && expiresAt < Date.now();
    }

    openPremiumForCertificate(certificateId) {
      const achievement = this.findAchievement(certificateId);
      if (!achievement) {
        this.router.navigate("premium");
        return;
      }
      if (this.isOwnerUser()) {
        this.toast.show("Owner review access is free and does not use vouchers or create orders.", "info", 5200);
        return;
      }
      const voucher = this.store.voucherForCertificate(achievement);
      const access = this.store.premiumAccessStatus();
      if (access.lifetimeAll) {
        this.toast.show("You already have lifetime access, so no voucher is needed.", "info", 5000);
        return;
      }
      if (access.monthlyActive) {
        this.toast.show(
          `Complete Premium is active until ${formatDate(access.monthlyUntil)}. Keep this voucher for after it expires; another plan or voucher cannot be applied now.`,
          "info",
          6500
        );
        return;
      }
      this.modal.close();
      this.router.navigate("premium");
      if (!voucher || voucher.redeemed || voucher.expired) {
        this.toast.show("This certificate voucher is no longer available.", "info", 5000);
        return;
      }
      window.setTimeout(() => this.openCheckout("monthly", null, voucher.code), 260);
    }

    openPremiumGate(book) {
      if (!book) return;
      const singlePlan = this.store.planById("single");
      const monthlyPlan = this.store.planById("monthly");
      const yearlyPlan = this.store.planById("yearly");
      this.modal.open(`
        <div class="premium-gate">
          <span class="page-kicker">Premium title</span>
          <h2 id="dialog-title">Unlock “${escapeHTML(book.title)}”</h2>
          <p>This title is part of the paid premium shelf. Read this book for 2 weeks, or unlock the complete Premium section for 1 month or 1 year.</p>
          <div class="premium-gate-options">
            <button class="button" type="button" data-action="buy-single" data-book-key="${escapeHTML(book.key)}">This book · 2 weeks · ₹${singlePlan?.price ?? 50}</button>
            <button class="button button-secondary" type="button" data-action="buy-plan" data-plan="monthly">Complete Premium · 1 month · ₹${monthlyPlan?.price ?? 150}</button>
            <button class="button button-secondary" type="button" data-action="buy-plan" data-plan="yearly">Complete Premium · 1 year · ₹${yearlyPlan?.price ?? 1000}</button>
          </div>
          <p class="premium-gate-note">Vouchers from certificates can be applied at checkout. Prices are demo amounts; no real payment is taken.</p>
          <div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Not now</button></div>
        </div>
      `, "[data-action='close-modal']");
    }

    openCheckout(planId, bookKey = null, voucherCode = "") {
      const user = this.store.currentUser;
      const plan = this.store.planById(planId);
      if (!plan) return;
      if (!user) {
        this.pendingCheckout = { planId, bookKey, voucherCode };
        this.openLogin();
        return;
      }
      if (this.isOwnerUser(user)) {
        this.toast.show("Owner review access is free — open any book directly without checkout.", "info", 5200);
        return;
      }
      const book = plan.scope === "book" ? this.store.premiumBook(bookKey) : null;
      if (plan.scope === "book" && !book) {
        this.toast.show("Choose a premium book for the single-book pass.", "info");
        return;
      }
      const suggested = String(voucherCode || "").trim();
      const quote = this.store.quotePlan(planId, { bookKey, voucherCode: suggested });
      if (!quote.ok) {
        this.toast.show(quote.error || "This plan cannot be purchased right now.", "error", 6500);
        return;
      }
      const percent = quote.percent;
      const total = quote.total;
      const discount = plan.price - total;
      this.modal.open(`
        <form class="checkout-form" data-form="checkout" data-plan="${escapeHTML(plan.id)}" data-book-key="${escapeHTML(book?.key || "")}" data-percent="${percent}">
          <p class="page-kicker">Demo checkout</p>
          <h2 id="dialog-title">${escapeHTML(plan.name)}</h2>
          ${book ? `<p class="checkout-book">${escapeHTML(book.title)}</p>` : ""}
          <p class="checkout-intro">${escapeHTML(plan.detail)}</p>
          <div class="checkout-lines">
            <div><span>${escapeHTML(plan.name)}</span><strong>₹${plan.price}</strong></div>
            <div class="checkout-discount" ${percent ? "" : "hidden"}>
              <span>Voucher discount (<span data-discount-percent>${percent}</span>%)</span>
              <strong data-discount-amount>−₹${discount}</strong>
            </div>
            <div class="checkout-total"><span>Total</span><strong data-checkout-total>₹${total}</strong></div>
          </div>
          <label class="checkout-voucher-label" for="checkout-voucher">Voucher code (optional — one per order)
            <div class="checkout-voucher-row">
              <input class="form-control" id="checkout-voucher" name="voucherCode" type="text" value="${escapeHTML(suggested)}" placeholder="SCHOLAR-XXXXXX" autocomplete="off" autocapitalize="characters" spellcheck="false">
              <button class="button button-secondary button-small" type="button" data-action="apply-voucher">Apply</button>
            </div>
          </label>
          <p class="form-error" id="checkout-error" role="alert"></p>
          <p class="checkout-note">Local demo checkout — no real payment is taken and no card details are collected. One voucher per order, single-use and tied to ${escapeHTML(user.email)}. Extra vouchers cannot be stacked on an active plan; wait until it expires.</p>
          <div class="modal-actions">
            <button class="button button-secondary" type="button" data-action="close-modal">Cancel</button>
            <button class="button" type="submit" data-checkout-submit>Pay ₹${total} (demo)</button>
          </div>
        </form>
      `, "#checkout-voucher");
    }

    updateCheckoutTotals(form, percent) {
      const plan = this.store.planById(form.dataset.plan);
      if (!plan) return;
      const total = Math.max(0, Math.round(plan.price * (100 - percent) / 100));
      form.dataset.percent = String(percent);
      const row = form.querySelector(".checkout-discount");
      if (row) row.hidden = percent === 0;
      const percentNode = form.querySelector("[data-discount-percent]");
      if (percentNode) percentNode.textContent = String(percent);
      const amountNode = form.querySelector("[data-discount-amount]");
      if (amountNode) amountNode.textContent = `−₹${plan.price - total}`;
      const totalNode = form.querySelector("[data-checkout-total]");
      if (totalNode) totalNode.textContent = `₹${total}`;
      const submit = form.querySelector("[data-checkout-submit]");
      if (submit) submit.textContent = `Pay ₹${total} (demo)`;
    }

    applyCheckoutVoucher(form) {
      const input = form.querySelector("#checkout-voucher");
      const error = form.querySelector("#checkout-error");
      if (error) error.textContent = "";
      const result = this.store.validateVoucherForCheckout(input?.value || "");
      if (!result.ok) {
        if (error) error.textContent = result.error;
        this.updateCheckoutTotals(form, 0);
        input?.focus();
        return;
      }
      this.updateCheckoutTotals(form, result.percent);
      this.toast.show(`${result.percent}% voucher applied.`, "success", 3600);
    }

    async submitCheckout(form) {
      if (this.isOwnerUser()) {
        this.modal.close();
        this.pendingCheckout = null;
        this.toast.show("Owner review access is free and does not create orders or vouchers.", "info", 5200);
        return;
      }
      const error = form.querySelector("#checkout-error");
      const submit = form.querySelector("[data-checkout-submit]");
      if (error) error.textContent = "";
      if (submit) submit.disabled = true;
      const voucherInput = form.querySelector("#checkout-voucher");
      const pendingReadKey = this.pendingReadKey;
      const planId = form.dataset.plan;
      const bookKey = form.dataset.bookKey || null;
      const voucherCode = voucherInput?.value || "";

      // Server-first checkout: the server re-validates the voucher, records the
      // order and returns authoritative entitlements.
      if (this.backend?.available && this.backend.hasToken() && this.store.currentUser?.server) {
        try {
          const payload = await this.backend.purchase(planId, bookKey, voucherCode);
          this.applyServerSnapshot({ ...payload, user: payload.user || this.store.currentUser });
          this.finishCheckout({
            plan: this.store.planById(payload.order?.planId || planId),
            total: payload.order?.amount,
            percent: payload.order?.discountPercent || 0,
            orderId: payload.order?.id
          }, pendingReadKey);
          return;
        } catch (serverError) {
          if (serverError?.status !== null) {
            if (submit) submit.disabled = false;
            if (error) error.textContent = serverError.message;
            return;
          }
          // Network failure: keep the demo usable with the local ledger.
        }
      }

      const result = this.store.purchasePlan(planId, { bookKey, voucherCode });
      if (!result.ok) {
        if (submit) submit.disabled = false;
        if (error) error.textContent = result.error;
        return;
      }
      this.finishCheckout(result, pendingReadKey);
    }

    finishCheckout(result, pendingReadKey) {
      this.modal.close();
      this.pendingReadKey = null;
      this.pendingCheckout = null;
      this.renderChrome();
      this.refreshView();
      const total = Number(result.total) || 0;
      const percent = Number(result.percent) || 0;
      const paid = percent
        ? `₹${total} paid after ${percent}% voucher (demo).`
        : `₹${total} paid (demo).`;
      const planName = result.plan?.name || "Premium access";
      this.toast.show(`${planName} unlocked. ${paid}`, "success", 7000);
      if (pendingReadKey && this.store.hasPremiumAccess(pendingReadKey)) {
        window.setTimeout(() => this.requestRead(pendingReadKey), 240);
      }
    }

    async revokeDevice(sessionId) {
      if (this.backend?.available && this.backend.hasToken() && this.store.currentUser?.server) {
        try {
          const payload = await this.backend.revokeDevice(sessionId);
          this.applyServerSnapshot({ user: this.store.currentUser, devices: payload.devices });
          this.refreshView();
          this.toast.show("That device was disconnected.", "success");
          return;
        } catch (serverError) {
          if (serverError?.status !== null) {
            this.toast.show(serverError.message, "error");
            return;
          }
        }
      }
      const result = this.store.revokeDeviceSession(sessionId);
      if (!result.ok) {
        this.toast.show(result.error, "error");
        return;
      }
      this.refreshView();
      this.toast.show("That device was disconnected.", "success");
    }

    badgeMarkup(badge) {
      const owner = Config.users.find((user) => user.id === badge.userId) || this.store.currentUser;
      const firstName = owner.name.split(" ")[0];
      const milestone = streakShort(badge.days);
      return `
        <article class="badge-award" aria-label="${escapeHTML(badge.title)} badge for ${escapeHTML(owner.name)}">
          <div class="badge-award-medal" aria-hidden="true"><strong>${badge.days}</strong><span>${badge.days === 1 ? "DAY" : "DAYS"}</span></div>
          <p class="badge-award-kicker">ScholarScroll achievement</p>
          <h2 id="dialog-title">${escapeHTML(badge.title)}</h2>
          <p class="badge-award-recipient">Awarded to <strong>${escapeHTML(owner.name)}</strong></p>
          <p class="badge-award-copy">Congratulations, ${escapeHTML(firstName)}! You read on ${badge.days} consecutive ${pluralize(badge.days, "day")} — ${escapeHTML(milestone)} of showing up for yourself, one page at a time. Your consistency is worth celebrating.</p>
          <div class="badge-award-footer"><span><strong>${formatDate(badge.unlockedAt)}</strong>Date earned</span><span><strong>${escapeHTML(badge.id.slice(-8).toUpperCase())}</strong>Badge ID</span></div>
        </article>
      `;
    }

    openBadge(badgeId) {
      const badge = (this.store.state.badges || []).find((item) => item.id === badgeId);
      if (!badge) return;
      this.modal.open(`${this.badgeMarkup(badge)}<div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Close</button><button class="button" type="button" data-action="print-badge">Print badge</button></div>`, "[data-action='close-modal']");
    }

    certificateMarkup(achievement, dialog = false) {
      const owner = this.certificateOwner(achievement);
      const books = this.certificateBooksFor(achievement);
      const certificateId = achievement.certificateId || achievement.id;
      const token = this.certificateToken(achievement);
      const qrPayload = this.certificateQrPayload(achievement);
      const shareBase = this.store.state.preferences.shareBaseUrl;
      const qrIsLink = Boolean(shareBase) || !qrPayload.startsWith("ScholarScroll certificate");
      const voucher = this.store.voucherForCertificate(achievement);
      const voucherState = voucher.redeemed ? "used" : voucher.expired ? "expired" : "active";
      return `
        <article class="certificate" aria-label="Avid Reader certificate for ${escapeHTML(owner.name)}">
          <div class="certificate-frame">
            <div class="certificate-ornament" aria-hidden="true">✦</div>
            <p class="certificate-kicker">ScholarScroll · Online Student Library</p>
            <h2 ${dialog ? 'id="dialog-title"' : ""}>Certificate of Reading Achievement</h2>
            <p class="certificate-presented">This certificate is proudly presented to</p>
            <p class="certificate-name">${escapeHTML(owner.name)}</p>
            <p class="certificate-copy">for completing <strong>${books.length} ${pluralize(books.length, "book")}</strong> within ${Config.AVID_READER_WINDOW_DAYS} days — a testament to hard work, dedication and consistency.</p>
            <ul class="certificate-books">${books.map((book) => `<li><strong>${escapeHTML(book.title)}</strong></li>`).join("")}</ul>
            <div class="certificate-meta">
              <span><strong>${formatDate(achievement.unlockedAt)}</strong>Date received</span>
              <span><strong>${books.length}</strong>Books completed</span>
              <span><strong>${escapeHTML(certificateId.slice(-10).toUpperCase())}</strong>Certificate ID</span>
            </div>
            <div class="certificate-reward certificate-voucher">
              <div><span class="page-kicker">Certificate voucher</span><h3>Hurray! You earned ${voucher.discountPercent}% off premium</h3><p>Use code <strong>${escapeHTML(voucher.code)}</strong> before ${formatDate(voucher.expiresAt)} on a 2-week single-book pass or a Complete Premium plan. One use only, tied to ${escapeHTML(owner.email)}.</p><p class="voucher-fineprint">${voucherState === "used"
                ? "This voucher has already been used."
                : voucherState === "expired"
                  ? "This voucher has expired."
                  : "This voucher cannot be transferred, shared or used from another account."}</p></div>
              <div class="certificate-reward-actions">${voucherState === "active"
                ? `<button class="button button-small" type="button" data-action="use-voucher" data-certificate-id="${escapeHTML(certificateId)}">Use voucher</button>`
                : `<span class="voucher-status voucher-status-${voucherState}">${voucherState === "used" ? "Used" : "Expired"}</span>`}</div>
            </div>
            <div class="certificate-qr-row">
              <div class="certificate-qr">${this.qrMarkup(qrPayload, `QR code for ${owner.name}'s certificate`)}<span>Scan for details</span></div>
              <div class="certificate-qr-copy">
                <p class="certificate-fineprint">${qrIsLink
                  ? `Scanning opens the full verification record with the recipient's name, the date received and the books completed.`
                  : `Scanning reveals the recipient's name, the date received and the books completed.`}</p>
                <p class="certificate-qr-fallback"><a class="text-link" href="#verify/${token}" data-route-link>Open the verification page</a> <button class="text-button" type="button" data-action="copy-verify-link" data-certificate-id="${escapeHTML(certificateId)}">Copy link</button> <button class="text-button" type="button" data-action="download-qr" data-certificate-id="${escapeHTML(certificateId)}">Download QR</button></p>
                <p class="certificate-fineprint">${qrIsLink
                  ? `The QR links to ${escapeHTML(shareBase || window.location.hostname)} and works on any phone that can reach that address.`
                  : `This demo is served from ${escapeHTML(window.location.hostname || "a local file")}, which a phone cannot reach. The QR carries a readable summary here. To scan a working link, <a class="text-link" href="#settings" data-route-link>set a phone-friendly share link</a> in Settings.`}</p>
              </div>
            </div>
          </div>
        </article>
      `;
    }

    openCertificate(certificateId = null) {
      const achievements = this.store.state.achievements.filter((item) => item.userId === this.store.currentUser?.id);
      const achievement = certificateId
        ? this.findAchievement(certificateId)
        : achievements[achievements.length - 1] || this.store.challenge().achievement;
      if (!achievement) return;
      this.modal.open(`
        ${this.certificateMarkup(achievement, true)}
        <div class="modal-actions">
          <button class="button button-secondary" type="button" data-action="close-modal">Close</button>
          <button class="button" type="button" data-action="print-certificate">Print</button>
        </div>
      `);
    }

    copyVerifyLink(certificateId) {
      const achievement = this.findAchievement(certificateId);
      if (!achievement) return;
      const url = this.certificateVerifyUrl(achievement);
      const done = () => this.toast.show("Certificate verification link copied.", "success");
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url).then(done).catch(() => this.toast.show("Copy failed. Open the certificate QR code instead.", "error"));
      } else {
        this.toast.show("Clipboard access is unavailable. Scan the QR code instead.", "warning");
      }
    }

    renderVerifyRoute(token) {
      this.reader?.destroy();
      this.reader = null;
      document.body.classList.remove("reader-mode");
      this.modal.close();
      this.renderChrome();
      this.verifyPayload = null;

      let payload = null;
      payload = this.decodeCertificateToken(token);

      if (!payload) {
        this.elements.routeView.innerHTML = `
          <section class="content-page verify-page">
            <article class="verify-card verify-invalid">
              <span class="verify-stamp">Unreadable record</span>
              <h1>This certificate link is not valid</h1>
              <p>The QR code may have been shortened or altered. Ask the recipient for a fresh certificate link.</p>
              <a class="button" href="#store" data-route-link>Return to the library</a>
            </article>
          </section>
        `;
        this.setNavigation({});
        this.updateDocumentMeta({ title: "Certificate verification · ScholarScroll", description: "A certificate verification link for ScholarScroll." });
        this.elements.routeAnnouncer.textContent = "Certificate link could not be read.";
        this.elements.main?.focus({ preventScroll: true });
        return;
      }

      this.verifyPayload = payload;
      const achievement = this.findAchievement(payload.certificateId);
      const localBooks = achievement ? this.certificateBooksFor(achievement) : [];
      const books = (Array.isArray(payload.books) ? payload.books : []).map((book) => ({
        title: typeof book === "string" ? book : String(book?.title || "Untitled")
      }));
      const title = `Certificate for ${payload.recipient} · ScholarScroll`;
      this.elements.routeView.innerHTML = `
        <section class="content-page verify-page">
          <article class="verify-card">
            <div class="verify-header">
              <span class="verify-stamp">Certificate record</span>
              <p class="page-kicker">ScholarScroll certificate verification</p>
              <h1>Certificate of Reading Achievement</h1>
              <p class="verify-recipient">Awarded to <strong>${escapeHTML(payload.recipient)}</strong></p>
            </div>
            <dl class="verify-details">
              <div><dt>Date received</dt><dd>${formatDate(payload.issuedAt)}</dd></div>
              <div><dt>Books completed</dt><dd>${books.length}</dd></div>
              <div><dt>Target</dt><dd>${escapeHTML(payload.target || `${Config.AVID_READER_TARGET} books in ${Config.AVID_READER_WINDOW_DAYS} days`)}</dd></div>
              <div><dt>Certificate ID</dt><dd>${escapeHTML(String(payload.certificateId).slice(-12).toUpperCase())}</dd></div>
            </dl>
            <section class="verify-books"><h2>Books completed at the time</h2><ul>${books.map((book) => `<li><strong>${escapeHTML(book.title)}</strong></li>`).join("")}</ul></section>
            <section class="verify-reward">
              <span class="page-kicker">Congratulations</span>
              <h2>Hard work, dedication and consistency</h2>
              <p>${escapeHTML(payload.recipient)} completed ${books.length} ${pluralize(books.length, "book")} in ${Config.AVID_READER_WINDOW_DAYS} days. The accompanying certificate voucher is private to the recipient's account and cannot be transferred.</p>
            </section>
            <p class="verify-note">This page is generated from data embedded in the certificate QR code. It is a static demonstration record, not a server-verified credential.</p>
            <div class="verify-actions"><a class="button button-secondary" href="#premium" data-route-link>Browse premium books</a><a class="button button-secondary" href="#store" data-route-link>Explore ScholarScroll</a><button class="button button-secondary" type="button" data-action="print-certificate">Print this record</button></div>
          </article>
        </section>
      `;
      this.setNavigation({});
      this.updateDocumentMeta({ title, description: `A ScholarScroll reading certificate awarded to ${payload.recipient}.` });
      this.elements.routeAnnouncer.textContent = `Certificate for ${payload.recipient} loaded.`;
      this.elements.main?.focus({ preventScroll: true });
    }

    async updateStorageStats() {
      const nodes = document.querySelectorAll("[data-storage-estimate]");
      if (!nodes.length) return;
      let label = "Storage details are unavailable in this browser.";
      try {
        const estimate = await navigator.storage?.estimate?.();
        if (estimate && Number.isFinite(Number(estimate.usage))) {
          const used = formatBytes(estimate.usage);
          const quota = Number(estimate.quota);
          label = Number.isFinite(quota) && quota > 0
            ? `${used} used of ${formatBytes(quota)} available`
            : `${used} used`;
        }
      } catch {
        /* Storage estimation is a progressive enhancement. */
      }
      nodes.forEach((node) => { node.textContent = label; });
    }

    confirmDeleteCustomBook(bookKey) {
      const book = this.findBook(bookKey);
      if (!book) return;
      this.modal.open(`
        <div class="confirm-icon">!</div>
        <div class="modal-heading"><p class="page-kicker">Delete PDF</p><h2 id="dialog-title">Remove “${escapeHTML(book.title)}”?</h2><p>The PDF bytes will be deleted from this browser's IndexedDB. Reading history entries for this upload are also removed. This cannot be undone.</p></div>
        <div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancel</button><button class="button button-danger" type="button" data-action="confirm-delete-custom-book" data-book-key="${escapeHTML(bookKey)}">Delete PDF</button></div>
      `, "[data-action='close-modal']");
    }

    async deleteCustomBook(bookKey) {
      const book = this.findBook(bookKey);
      try {
        await this.cache.delete(bookKey);
      } catch (error) {
        console.warn("The offline PDF record could not be removed.", error);
      }
      this.store.removeCustomBook(bookKey);
      this.bookIndex.delete(bookKey);
      this.adminStatus = `${book?.title || "The PDF"} was removed from this browser.`;
      this.modal.close();
      this.refreshView();
      this.toast.show(`${book?.title || "The PDF"} deleted.`, "success");
    }

    loadingCards(count) {
      return Array.from({ length: count }, () => '<div class="api-skeleton"><span></span><i></i><i></i></div>').join("");
    }

    loadingState(message) {
      return `<div class="api-loading"><span></span><p>${escapeHTML(message)}</p></div>`;
    }

    errorState(message, options = {}) {
      const action = options.action || "retry-api";
      return `
        <div class="api-error">
          <div class="api-error-art" aria-hidden="true"><span class="api-error-emoji">📚</span><span class="api-error-spark">✦</span></div>
          <strong>The shelves are taking a moment</strong>
          <p>${escapeHTML(message)}</p>
          <p class="api-error-hint">${escapeHTML(options.hint || "Your saved books and the premium shelf still work while the live catalog reconnects.")}</p>
          <div class="api-error-actions">
            <button class="button button-small" type="button" data-action="${action}">Try again</button>
            <a class="text-link" href="#premium" data-route-link>Open premium shelf</a>
          </div>
        </div>
      `;
    }

    emptyState(message) {
      return `<div class="empty-slot">${escapeHTML(message)}</div>`;
    }

    uniqueBooks(books) {
      return [...new Map(books.map((book) => [book.key, book])).values()];
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    try {
      const app = new ScholarScrollApp();
      app.init();
      window.ScholarScroll = app;
    } catch (error) {
      console.error("ScholarScroll failed to start.", error);
      document.body.innerHTML = `<main style="max-width:680px;margin:12vh auto;padding:24px;font-family:Inter,sans-serif;color:#f5f7fa"><h1>ScholarScroll could not start</h1><p style="color:#7f8b9b">Check the browser console for details, then reload the page.</p></main>`;
    }
  });
})();
