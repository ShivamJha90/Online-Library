# ScholarScroll

**ScholarScroll** is a student library built with vanilla JavaScript, plus an optional zero-dependency Python/SQLite backend. It combines a live public-domain catalog, a free Hindi classics shelf, a course-textbook academic shelf with a librarian circulation desk, a protected reading experience, reading analytics, streak badges, and printable certificates with QR verification.

> **Demo notice.** The front end still works as a static site. Run `run-server.cmd` to start the local Python/SQLite backend, which adds real server-side accounts, purchases, vouchers and the two-device limit. Payments remain simulated until a payment provider is connected, and certificates are reading records rather than legal credentials.

## Features

### Live catalog
- Search Project Gutenberg's live catalog through the public [Gutendex](https://gutendex.com/) API. Book metadata and texts are fetched on demand rather than stored in this repository.
- Predictive search suggestions blending local history and live catalog results.
- Language and sorting filters that browse the catalog even without a search term, paginated results with "Load more", and URL-synced `#catalog?lang=fr&sort=ascending` deep links.
- **Reading-track discovery.** Discover groups the bundled free editions into *Quick Reads*, *Classic Fiction*, *Student Growth & Ideas*, *History & Ideas*, *Academic* and *हिंदी साहित्य*, with URL-synced `#catalog?track=quick-reads` deep links. My Library groups previous reading and saved books by the same tracks.
- **Graceful empty search.** A zero-result search shows a friendly message and an optional two-question feedback form instead of a bare “no results” line.
- **Instant language shelves.** Ten bundled shelves (English, French, German, Spanish, Italian, Portuguese, Dutch, Finnish, Swedish, Latin) paint immediately, keep the filter usable when Gutendex is slow, and are replaced by live results when they arrive.
- Shareable certificate links (`#verify/<token>`), loading skeletons, and graceful API error states. Book share links are intentionally not offered: books are personal to the signed-in account.
- **A jacket on every card.** Each card paints a generated ScholarScroll plate (kicker, ornament, title and category, tinted by the book) or a cleaned local SVG jacket, so no remote artwork or creator identity is fetched and a slow or blocked image service never leaves an empty card. The whole card, not just the cover or Read button, opens the title.
- **Scroll-aware floating dock.** The translucent bottom navigation glides out of the way on a downward scroll and returns on the first upward flick, leaving the page unobstructed while reading lists.
- **Physical-feeling depth.** Cards and jackets lean toward the pointer, a soft highlight follows the cursor across the cover, and dashboards/shelves lift in 3D on hover. Every effect is decorative and disappears under `prefers-reduced-motion`.
- Saved books keep a metadata snapshot so the collection still renders while the API is offline.
- **Resilient shelves.** Requests retry once with a 7-second timeout, and successful results are cached in `localStorage`. If Gutendex is slow or unreachable, the storefront shows the saved shelf (or a bundled 12-book starter shelf) with a friendly notice and toast instead of a blank section or a bare “Retry”. The catalog also retries automatically when the browser comes back online or the tab becomes visible.

### हिंदी पुस्तकालय (Hindi classics)
- A free shelf of **37 Hindi works** across literature, scripture and general knowledge: the Bhagavad Gita, Valmiki Ramayan, Ramcharitmanas, two Mahabharat parvas, Chanakya Niti, Godaan, Gaban, Nirmala, Karmabhoomi, Rangbhoomi, Devdas, Premchand stories, Betal Pachchisi, Raghuvansh, Bhagwat/Shiv/Vishnu Puran, Kabir Bijak, Hitopadesh, Panchatantra, Yoga Vasistha, Surdas and Meera, plus Ayurveda (Charak Samhita), yoga, drama (Andher Nangari), autobiography (Satya ke Prayog), medieval history, Indian science, Hindi grammar, Jyotish, Tantra and *भारत की खोज*.
- **34 titles are readable in the browser**: 33 cleaned texts bundled in `assets/text/` (Internet Archive scans) and one supplied PDF (*भारत की खोज*).
- **Most of them ship in this repository** as gzipped UTF-8 text in `assets/text/` (listed in `assets/text/manifest.json`). The reader checks that manifest first, so those editions open instantly and work offline; anything not bundled still comes from Archive.org or the backend proxy and is cached after the first read.
- **3 titles are link-only** (`मीराबाई`, `कौटिल्य अर्थशास्त्र`, `गरुड़ पुराण`) because no clean public-domain full text was available; each card links to the original source.
- Category filters, Devanagari covers, a storefront teaser and dashboard/settings cross-links.
- With the backend offline the reader tries the Archive.org URL directly and falls back gracefully; the original source link always works.

### Interface themes
- **Daylight** is the default interface: a light-blue library shell, a translucent floating navigation dock, an orange accent, white book cards and an illustrated bookshelf scene.
- The header sun/moon button switches to the original **Midnight** palette; the choice is stored in `localStorage["scholarscroll-ui-theme"]` and applied before first paint so the shell never flashes the wrong theme.
- Interactive storefront sections include gradient shelf cards ("Where do you want to wander today?"), a **Surprise me** personalized recommendation action, the reading-room bookshelf and an orange certificate call to action.
- **Responsive navigation.** On every viewport the old side rail is a floating, translucent bottom dock (Home, Books, Academic, Premium, हिंदी) with safe-area padding; signed-in members also get Saved and Settings, and the header links remain on wide screens. The header search is a compact icon that expands into the full predictive field, so the navigation sections always have room.
- Reader paper themes (light, sepia, dark) are independent of the interface theme.

### Reader
- Text/HTML reader with allowlist-based sanitization, Gutenberg licence-wrapper removal, and charset detection.
- **Paginated page sheets**: each page is a fixed-height sheet with a 52 px desk gap and a `Page N of M` footer, so page boundaries and the page count are unambiguous. Rendered sheets use `content-visibility: auto`, so font-size changes reflow in well under a second even on a 2 MB edition.
- Administrator and bundled PDFs are rendered with PDF.js onto a canvas. Bundled PDFs load through **byte-range requests** (`rangeChunkSize`, auto-fetch disabled), so the first page paints from the first ~512 KB instead of waiting for a multi-megabyte file; the loading panel reports real percent progress. Once the first page is visible the complete file is quietly cached in the background when it is under 15 MB, so the next open is instant. The service worker leaves range requests to the browser so `206` responses are never replaced by a cached full body.
- **Opening speed:** bundled Hindi and Gutenberg texts are fetched once, validated and kept in Cache Storage (`scholarscroll-text-v1`); hovering, focusing or tapping a readable card starts that prefetch, so repeat opens are near-instant.
- **Zoom controls** in the toolbar (`−`, percentage, `+`, and click-to-reset), a page-size slider in the appearance panel, and two-finger pinch zoom on touch screens.
- **Portrait / landscape layout**: portrait fits the page width and scrolls; landscape fits the page height and uses two columns for text editions. PDFs open as a fit-to-screen two-page spread on landscape screens, with a cached 3D page-turn animation and wheel/swipe navigation. The spread re-fits itself when the stage changes size (notes panel, fullscreen or phone rotation). Neighbour pages are rasterised ahead of time, so a turn lifts in the same frame as the gesture.
- **Light, sepia and dark themes**, with a one-click light/dark toggle in the toolbar.
- **Full screen** reading from the toolbar button or the `F` key. The toolbar slides away after three seconds; moving the pointer or finger to the top edge brings it back for another three seconds. A small corner pencil opens a two-choice menu: **Make notes** opens the notes column, and **Draw** paints freehand ink over the current page with undo, clear and done controls. Strokes are stored per page on the device. `Esc`/`F` returns to the normal view with the toolbar restored.
- Adjustable text size, line spacing and saved reader preferences.
- Chapter shortcuts for text editions, stable percent-based bookmarks, page bookmarks for PDFs, and per-page notes.
- Progress is saved at most once per second and never regresses after a book is completed.
- **Search inside a book** from the toolbar, `Ctrl/Cmd+F` or `/`: works for both text and PDF editions with match count, previous/next navigation, snippets and jump-to-page, without reloading the book.
- **Export notes and bookmarks** from the notes panel as a Markdown (`.md`) file, including page notes and every bookmarked position.
- Optional per-book offline copies stored in IndexedDB.
- **Clean, identity-free editions.** Every bundled PDF is rewritten before release so user-facing pages carry only readable content: images, logos, trademarks, signs, human figures, links/annotations, cover artwork, author/creator lines and promotional marks are removed or redacted, metadata is reset to ScholarScroll, and catalogue summaries, covers, ARIA labels and URLs never expose a work's creator identity. The newest additions — four foreign-language reader editions and four Hindi texts — were checked and cleaned the same way before release; the four new academic records link to open-access editions.

### Streaks, badges and certificates
- Each local calendar day with reading activity extends a streak.
- Milestones at **1, 7, 30, 180 and 365 consecutive days** unlock named badges.
- Badge modals show the reader’s name, milestone, congratulations and date earned, and can be printed.
- Completing **3 books inside 7 days** unlocks an **Avid Reader certificate** and a private premium discount voucher.
- The certificate contains a locally generated QR code. On a hosted or LAN origin, scanning opens `#verify/<token>` with:
  - the recipient’s name,
  - the date received,
  - the books completed at that time,
  - the certificate ID and reading target.
- On `localhost`/`127.0.0.1` a phone cannot reach the development machine, so the QR carries the same details as readable text. Set **Settings → Certificate share link** to a hosted or Wi-Fi address to make the QR open the full verification page.

### Premium plans and vouchers
- The premium shelf is paid. Three local-demo plans are offered in Indian rupees:
  - **₹50** for one premium book for **2 weeks** (14 days),
  - **₹150** for the complete Premium section for **1 month** (30 days),
  - **₹1000** for the complete Premium section for **1 year** (365 days).
- No reading target, certificate or voucher grants free premium reading. Checkout is a clearly labelled local demo; no card details are collected and no real payment is processed.
- Payment integration is intentionally deferred. `LibraryStateStore.purchasePlan()` is the local fallback hook; the backend's `apply_purchase()` is where a real gateway confirmation should be added later.
- Completing the 3-books-in-7-days target now issues a **5%, 10%, 15%, 20%, 25% or 30% discount voucher** instead of free access (vouchers stored under the older 10–50% card are normalized to one of the current values).
- A voucher is **single-use**, expires after **7 days**, applies only to a premium purchase (single book or all-access) and is bound to the recipient’s registered email address. It cannot be transferred, shared or redeemed from another account.
- **Only one voucher can be applied per order** — extra fields, lists or comma/space-separated codes are rejected. Discounts never stack.
- **No stacking or early renewal:** while Complete Premium is active, every plan and extra voucher is blocked until it expires, because one-month and one-year plans already include every premium book. A 2-week single-book pass likewise blocks another pass or voucher for that same book until it expires. After expiry the reader can choose a plan and use another voucher.
- With the backend running, vouchers are issued and redeemed on the server, so the same code cannot be reused from another browser and the restrictions are re-checked inside the purchase transaction.
- Premium gating is enforced in the reader entry points and in the direct `#reader/<book-key>` route, so a copied URL cannot bypass a locked title.

### Content protection and device limit
- **Best-effort capture protection:** `PrintScreen`, `Ctrl/Cmd+P` and `Ctrl/Cmd+S` are intercepted. Copy, cut and the context menu are blocked inside the reader, and reader pages print as a black notice.
- **Per-account watermark with a unique code:** every page is stamped with the signed-in email, a per-session code (`SS-XXXX-XXXX`), the minute and `p.N/M`. The code is shown again in the appearance panel so a reader can confirm which session a page belongs to. It refreshes on every page turn and every minute, so a screenshot can be tied to an account, a session and a rough time.
- Browser JavaScript cannot stop an operating-system screenshot tool or a camera. **On phones this is the honest limit:** Android and iOS screenshot tools capture the screen without firing any event the page can observe, so no website can black the screen for them. What the app can do - and does - is make every capture traceable through the watermark and code. Blocking captures outright needs a native app (Android `FLAG_SECURE` / iOS secure text entry). This README carries the limitation instead of putting a notice over the page.
- An account may be active on at most **2 devices**. Signing in on a third device automatically disconnects the least recently used session. Active devices are listed in Settings with a manual **Disconnect** action.
- With the local backend running, device sessions are enforced on the server and the evicted browser is signed out on its next heartbeat. Without it, the limit is enforced inside the local browser profile.

### Premium reader editions
- The premium page includes a PDF shelf of editions supplied by the project owner: *The Power of Your Subconscious Mind*, *The 4-Hour Workweek*, *The Almanack of Wealth and Happiness*, *Wealth*, *The Game of Life and How to Play It*, *Think and Grow Rich*, *Atomic Habits*, *The Richest Man in Babylon*, *The Science of Getting Rich*, *The Art of Money Getting*, *As a Man Thinketh*, *Acres of Diamonds*, *The Psychology of Selling*, *No Excuses!*, *Million Dollar Habits*, *Radical Empiricism and the Metaphysics of Experience*, *Pragmatism as a Way of Life*, *Exploring Unseen Worlds*, *Get Out of Your Mind and Into Your Life*, *Overcoming Impulse Control Problems*, *The Craving Mind*, six embodied-cognition titles (*The Routledge Handbook of Embodied Cognition*, *The Embodied Mind*, *Radical Embodied Cognitive Science*, *Handbook of Embodied Cognition and Sport Psychology*, *Embodied Cognition* and *Embodiment, Political Economy and Human Flourishing*), plus three public-domain editions: *How to Live on 24 Hours a Day*, *The Kybalion* and *The Power of Concentration*.
### Free reader editions and reading tracks
- 54 supplied editions are **free for every signed-in reader** and sit in the catalogue and language shelves rather than the paid shelf:
  - **The Discovery of India** — *Indian history*, 580 pages.
  - **भारत की खोज** — *भारतीय इतिहास* (Hindi edition), 97 pages.
  - **The Time Machine** — *Classic science fiction*, 66 pages.
  - **The Hound of the Baskervilles** — *Detective fiction*, 73 pages.
  - **Journey to the Centre of the Earth** — *Science adventure*, 155 pages.
  - **The War of the Worlds** — *Classic science fiction*, 293 pages.
  - **The Art of War** — *Strategy & leadership*, 104 pages.
  - **Meditations** — *Stoic philosophy*, 128 pages.
  - **Letters from a Stoic** — *Stoic philosophy*, 575 pages.
  - **Crime and Punishment** — *Psychological fiction*, 741 pages.
  - **The 80/20 Principle** — *Productivity*, 290 pages.
  - **The Adventures of Sherlock Holmes** — *Detective fiction*, 261 pages.
  - **The Mysterious Affair at Styles** — *Detective fiction*, 176 pages.
  - **The Murder on the Links** — *Detective fiction*, 202 pages.
  - **The Innocence of Father Brown** — *Detective fiction*, 124 pages.
  - **The Maltese Falcon** — *Hard-boiled detective*, 127 pages.
  - **The Thirty-Nine Steps** — *Spy fiction*, 184 pages.
  - **Greenmantle** — *Spy fiction*, 232 pages.
  - **The Secret Agent** — *Spy fiction*, 145 pages.
  - **The Riddle of the Sands** — *Spy fiction*, 181 pages.
  - **Ashenden** — *Spy fiction*, 157 pages.
  - **The Moonstone** — *Mystery fiction*, 527 pages.
  - **The Murders in the Rue Morgue** — *Mystery fiction*, 30 pages.
  - **The Mystery of the Yellow Room** — *Mystery fiction*, 226 pages.
  - **Whose Body?** — *Detective fiction*, 180 pages.
  - **The Sign of the Four** — *Detective fiction*, 51 pages.
  - **The Spirit of Noir** — *Comics criticism*, 6 pages.
  - **Krazy Kat & Modernism** — *Comics criticism*, 12 pages.
  - **Tarzan of the Apes** — *Classic adventure novel*, 211 pages.
  - **The Middle Passage** — *Midlife & meaning*, 245 pages.
  - **The 100 Simple Secrets of the Best Half of Life** — *Positive aging*, 220 pages.
  - **The Survival Papers** — *Jungian psychology*, 156 pages.
  - **Living an Examined Life** — *Midlife & meaning*, 122 pages.
  - **Finding Meaning in the Second Half of Life** — *Midlife & meaning*, 279 pages.
  - **Finding Meaning in Life, at Midlife and Beyond** — *Logotherapy*, 189 pages.
  - **Adventures of Huckleberry Finn** — *Classic adventure*, 168 pages.
  - **The Metamorphosis** — *Modern classic*, 29 pages.
  - **The Call of the Wild** — *Classic adventure*, 45 pages.
  - **The Souls of Black Folk** — *History & essays*, 102 pages.
  - **Tao Te Ching** — *Eastern philosophy*, 21 pages.
  - **The Yellow Wallpaper** — *Gothic fiction*, 13 pages.
  - **The Strange Case of Dr. Jekyll and Mr. Hyde** — *Gothic mystery*, 38 pages.
  - **The Scarlet Letter** — *Classic fiction*, 103 pages.
  - **The Turn of the Screw** — *Gothic mystery*, 70 pages.
  - **The Enchiridion** — *Stoic philosophy*, 12 pages.
  - **The Importance of Being Earnest** — *Classic comedy*, 45 pages.
  - **The Happy Prince and Other Tales** — *Fairy tales*, 27 pages.
  - **The Prince** — *Political thought*, 47 pages.
  - **Common Sense** — *Political pamphlet*, 32 pages.
  - **The Wind in the Willows** — *Classic adventure*, 89 pages.
  - **Candide, ou l'optimisme** — *French satire*, 49 pages.
  - **Faust: Der Tragödie erster Teil** — *German tragedy*, 81 pages.
  - **Trafalgar** — *Spanish sea novel*, 80 pages.
  - **I promessi sposi** — *Italian historical novel*, 334 pages.
- The files live in `assets/library/` with their jackets in `assets/library/covers/`; they share the PDF.js reader and the account watermark with the rest of the library.
- **Reading tracks** group these editions by pace and difficulty instead of forcing readers to pick a genre first: *Quick Reads* (under 150 pages), *Classic Fiction* (150–300 pages), *Detective, Spy & Mystery* (crime, locked rooms and secret agents), *Comics & Graphic Novels* (strips, panels and comics criticism), *Student Growth & Ideas* (philosophy and strategy), *History & Ideas* (long-form history), *The Second Half of Life* (midlife, meaning and Jungian psychology) and *हिंदी साहित्य*. Track cards appear on **Discover**, previous reading is grouped by track in **My Library**, and saved books are grouped the same way.
- **Surprise Me** builds a private interest profile from reading history, saved titles, reading tracks and genre/subject terms, then makes a weighted pick that prefers unread, unsaved books.
- Every page in the reader carries a small ScholarScroll colophon. Text editions show it in the sheet footer beside *Page N of M*; PDF editions show it on a slim running-head plate just above the page. Both sit outside the text block, so no line or panel is ever covered.
- A search with no matches shows the friendly “Oops! It seems that the book you are searching for is not here” message plus an optional two-question feedback form (requested title and author, plus improvement ideas). Feedback is stored locally in `localStorage["scholarscroll-search-feedback-v1"]` until a backend endpoint is added.

### Academic library & circulation desk
- A dedicated **Academic** shelf and a librarian-only **circulation desk** (`#academic`, `#academic-desk`) keep course books separate from Classic Fiction, Quick Reads and Premium. The shelf covers **CSE, Cyber Security, Data Science, AI, ML, IoT, Mathematics, Physics, Chemistry, Electrical Engineering and Electronics**, with bundled reference titles alongside 2025-26 question papers and first-year notes for Mathematics, Physics, Chemistry, Electrical Engineering, Electronics and Programming for Problem Solving. Open-access full texts include *Think Python*, *Open Data Structures*, *Pro Git*, *Think Java*, *Crafting Interpreters*, *Automate the Boring Stuff with Python*, *Computer Networks: A Systems Approach*, *Linear Algebra Done Right*, *Linear Algebra*, *Precalculus*, *Calculus Volume 1*, *Calculus Volume 2*, *Calculus Volume 3*, *Mathematics for Computer Science*, *University Physics Volume 1*, *University Physics Volume 2*, *College Physics 2e*, *Chemistry 2e*, *Dive into Deep Learning*, *An Introduction to Statistical Learning*, CyBOK, NIST SP 800-53 Rev. 5, *Enabling Things to Talk*, the *Raspberry Pi Beginner's Guide*, and *Electric Circuits* volumes I–IV.
- Every record carries a real shelf code, edition, ISBN, copy count, issue period and per-day fine. Bundled jackets live in `assets/academic/covers/` so the shelf works offline.
- Students request a copy with their **ERP ID and email**. The request form checks the library's configurable ERP regular expression, the email, the pickup window, the maximum issue length, the copy count, duplicate issues and the per-reader issue limit before the request reaches the desk.
- A librarian can publish titles, adjust the library identity/policy, approve or decline requests, issue physical or digital copies for a fixed period, record returns, renew issues and export the issue register as CSV. Readers see the same records under **My Issues**.
- Overdues are calculated in calendar days at the issue/book/library rate and stay visible on the student ticket and the desk ledger. Each reservation or issue has a printable ticket with a locally generated QR code.
- Digital reading is offered **only** where a complete open-access edition exists: Cornell *Foundations of Data Science*, *Mathematics for Machine Learning*, *Crafting Interpreters*, *Dive into Deep Learning*, *The Joy of Cryptography*, OSTEP, *Deep Learning*, the OpenStax volumes, *Automate the Boring Stuff with Python*, *An Introduction to Statistical Learning* and *Artificial Intelligence: Foundations of Computational Agents*. Copyrighted textbooks remain physical circulation records. Desk-published digital titles unlock only for an approved digital issue and close when that issue's due date passes. The backend withholds a licensed file URL from guests, unconnected readers and readers without an approved, unexpired digital issue.
- **Organisation join code.** The librarian's policy form holds a code such as `SC-ACAD`, separate from any ScholarScroll login password. Readers enter it (case-insensitively) with their class/section for a school, branch/section/ERP ID for a college, or library card for a public library. Changing the code migrates existing members, published resources and open issues instead of stranding them.
- **Connected-reader roster.** The desk lists every connected reader with name, email, class and section or branch/section/ERP ID, library code, join date, last access time, reminder preference and verification state. A librarian can verify or disconnect a reader; a removed reader must re-enter the code and be verified again.
- **Code-gated resources.** Librarians publish templates, test papers, practice sheets, lecture notes and book links from the desk. Only readers connected with the same library code can see or open them, and the resource panel stays locked for guests and unconnected accounts.
- **Email reminders.** Readers can switch reminders on or off from their membership card. A note is recorded/sent on the day a copy is issued, exactly `reminderDaysBefore` days before the due date (default 2), and on the due date, with the book title and return or access-expiry date. The static build keeps a readable local outbox; the backend delivers through the HTTPS email API (or SMTP where allowed) when configured, and an hourly worker sends due notes even when no librarian has the desk open.
- Static/demo mode keeps circulation, members, resources and reminders in browser storage. Connecting the Python/SQLite backend persists the same records on the server so every signed-in librarian and student sees the shared ledger.

### Owner data vault
- The owner is an administrator account recognised by email through the `is_owner` flag. There is no separate owner role or navigation section: sign in with the owner email and password, and the **Owner vault** panel appears at the top of the administration page (`#admin`).
- Only that signed-in account can read every reader's stored data. Other administrators and students can use the rest of the admin and librarian tools, but the server's `require_owner` guard rejects their vault requests with `owner_required`.
- The panel lists every account with join date, device/session counts, order count, library details for librarians and reading snapshot summary. Opening a record shows entitlements, orders, vouchers, academic membership and loans, devices, sessions, the saved password, and the mirrored reading JSON. **Download all data** exports the whole vault as one JSON file.
- **Librarian library details.** Every librarian/administrator profile carries a library type (`college`, `school`, `public` or `private`), library name, connect code, contact phone/email and location. These are required when registering or updating a librarian profile (via registration or Settings → Library profile), stored on the `users` row (`POST /api/me/library`), and shown to the owner in the vault's library cards, account table, individual records, overview and export. Students keep these fields blank.
- **Silent owner review access.** The owner can open every premium and academic edition, including digital PDFs, directly for verification without buying a plan, issuing a voucher, joining a library, requesting a loan or touching reader data. The server rejects owner premium purchases, voucher issue, academic joins and reader-loan requests with `owner_review_read_only`, and `POST /api/me/data` is a read-only no-op (`reviewOnly: true`) for the owner, so other librarians and readers never see orders, loans, activity or snapshots caused by owner review.
- With the Python/SQLite backend connected, each signed-in reader mirrors a per-account snapshot of reading activity, reading days, reader state (notes, bookmarks, last page), saved books, achievements, badges, reward claims, orders, academic membership/loans and reader preferences into the `user_data` table. The browser stays the source of truth; the server copy is merged back on a new device or after local storage is cleared.
- API: `GET|POST /api/me/data` for the signed-in reader, `POST /api/me/library` for librarian library details, and owner-only `GET /api/owner/overview`, `GET /api/owner/users`, `GET /api/owner/users/<userId>`, `GET /api/owner/export`.
- Central storage needs the Python service. A static-only deployment keeps data per browser; connect the backend (see below) to give the owner one central vault.

### Modern bestsellers spotlight
- The bottom of the premium page previews popular modern titles that still have no supplied reader copy: *Rich Dad Poor Dad*, *The 7 Habits of Highly Effective People* and *How to Win Friends and Influence People*.
- These works are **still in copyright**, so the app stores metadata only and paints a generated cover plate. It does **not** bundle or fetch their full text.
- Each spotlight card is labelled *Copyrighted / Preview only* and links to an Open Library record so readers can find a licensed copy. The rest of the premium page is fully readable.

### Local backend (optional)
- `server/app.py` is a **zero-dependency Python 3 + SQLite** API. It has no pip installs and no external services.
- Server-side accounts with PBKDF2-SHA256 password hashing and bearer sessions.
- **Password recovery** with a saved security question. A correct answer signs the reader in and shows the saved password for five seconds. A wrong answer (or a repeat request) can move to a six-digit OTP: the local demo also shows it in the browser, while a public server only emails it (HTTPS email API or SMTP) and never echoes it in the API response. Verification works through the server on any device. Codes expire after three minutes; three OTPs are allowed at 30-second intervals, and five invalid attempts lock the account for a day with the librarian-help message. The saved password is visible only to the reader and to a librarian viewing that member's roster record.
- **Two-device limit enforced by the server.** A third sign-in deletes the oldest device's sessions, so the evicted browser is rejected on its next heartbeat.
- Premium plans, quotes, orders and entitlements; the server recalculates every price, normalizes vouchers to the 5–30% card, rejects multiple voucher codes (`voucher_multiple`), and blocks stacked purchases (`access_active`, `book_pass_active`, `already_owned`) inside the purchase transaction.
- Deterministic single-use, email-bound vouchers with a 7-day expiry.
- A cached Hindi text proxy for Archive.org `_djvu.txt` files.
- Academic circulation: a shared library profile/join code, published academic titles, loan requests, approvals, renewals, returns, aggregate copy counts, a connected-member roster with last-access times, code-gated resources and a reminder outbox. The HTTPS email API (or SMTP) is optional; without it the server records simulated reminders.
- **Central reader data.** A `user_data` row per account keeps the mirrored reading snapshot (history, notes, saved books, achievements, orders, academic records and preferences). Readers read/write only their own row through `/api/me/data`; the owner-flagged administrator reads every row through the vault endpoints.
- **Owner account.** An administrator account seeded from the environment on first run and promoted on later runs, with an optional password rotation. It shares every librarian guard, while its `is_owner` flag is the only key to the vault. The owner's reading/review path is read-only so reviewing titles leaves no orders, vouchers, loans, memberships or reader-data traces.
- Static hosting for the whole front end, so `http://127.0.0.1:8000/` serves the app and API together.
- The front end probes same-origin `/api`, then `127.0.0.1:8000` and `localhost:8000`. If none answer, it falls back to the original local demo mode, so the static GitHub Pages build still works.

### Dashboard & administration
- Completed books, current streak, personal-best streak, reading days and certificate counts.
- **Yearly reading goal** with an editable target, progress dial and completed-this-year count, alongside a 13-week reading activity heatmap built from reading days and reader timestamps. Goals sync through the reader-data snapshot when the optional backend is connected.
- **Saved books status filter** (All saved / Want to read / In progress / Finished) with live counts for each shelf.
- **Book details extras:** estimated reading time from page count and a "More like this" row matched by reading track, category, subject and language.
- Continue-reading card, saved shelf, recommendations, streak milestones and certificate shelf.
- Catalog availability filter for **Read instantly** editions (in-browser reader available) and **Bundled editions** (shipped with the site for offline reading).
- Admin PDF upload with signature/size validation, IndexedDB storage, browser storage estimates, and delete actions.
- The administration page adds an owner-only vault panel when the signed-in administrator's email is the configured owner; other librarians see the PDF tools without the vault. The vault shows each librarian's library type, name, connect code, contact and location alongside account records.
- Settings for account summary, librarian library profile, premium status, certificate vouchers, active devices, reader preferences, certificate share link, storage estimates, and local-state reset.

### PWA, SEO and accessibility
- `manifest.webmanifest`, generated icons, and a service worker for the app shell and runtime caching.
- **Install prompt button** appears in the header when the browser fires `beforeinstallprompt` (and hides when already running standalone). A **new-version banner** lets readers reload when a fresh service worker is waiting, instead of taking over mid-read; updates are never applied while the reader is open.
- Catalog API responses are cached per query with stale-while-revalidate, so repeat visits paint instantly and still refresh in the background.
- Navigation requests fall back to the cached shell when the origin is unreachable **or** returns a 5xx response, so a reverse-proxy error does not replace the offline app.
- Dynamic document title, description, canonical URL, Open Graph/Twitter tags and JSON-LD for books/routes.
- Skip link, visible focus states, route announcements, focus-managed dialogs, combobox semantics, reduced-motion support.
- Trust pages: About, Sources & Licensing, Privacy and Accessibility.

## Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Student | `maya@scholarscroll.local` | `reader2026` |
| Admin | `elena@scholarscroll.local` | `admin2026` |
| Owner (administrator) | `owner@scholarscroll` | `ScholarOwner@2026` |

**Owner access:** sign in with `owner@scholarscroll` and `ScholarOwner@2026`. The account opens `#admin` with the **Owner vault** panel at the top. The former demo password `owner2026` is rotated automatically on the next server start.

The live deployment keeps its owner credentials in the host WSGI config (never committed) and does not seed the bundled student/librarian demo accounts. Use the owner credentials configured there for <https://onlinelibrary-beta.vercel.app/>.

Type an account into the sign-in dialog. Sign-in authenticates by email and password only; the account record decides whether it is a student, librarian or owner, so there is no role picker to get wrong. The owner is recognised by the configured owner email and gets the vault panel on the administration page. Registration offers only the student and librarian roles, so it cannot create an owner; on a public server, creating a librarian account requires the librarian invite code configured by the owner. The owner account is seeded from the `SCHOLARSCROLL_OWNER_*` environment variables. The password eye shows or hides the password and keeps that choice for the session. Never enter a real password.

**Forgot password?** asks the security question saved at registration (fetched from the server for server accounts, so it works on a new device). For the seeded accounts the answers are `frankenstein` (student), `london` (admin) and `library` (owner), matched case-insensitively. A wrong answer shows the remaining attempts; **Send OTP to my email instead** emails a code on a configured server, while the offline/local demo shows it on screen. **New User? Sign In** opens registration, where a security question and answer are required. On the static build, accounts created in this browser persist in local storage; the Python server stores them when it is available.

Reader note: PDF pages fit both width and height in portrait, landscape and auto layouts. Zooming past 100% lets the stage pan horizontally and vertically with a wheel, touchpad or finger. The reader toolbar hides after two seconds of inactivity; tap the page to hide or show it, or move to the top edge to bring it back.

The seeded student profile has two completed books and a five-day streak, so you can:
1. Open a third book, mark it complete, and unlock the certificate with its QR record.
2. Open a book to keep the streak alive and inspect the 1-day badge.

## Run locally

The app is static, but the service worker and PDF.js modules require an HTTP origin.

On Windows, double-click **`serve-local.cmd`** in the project folder. It starts the server on port 8124 and opens <http://127.0.0.1:8124/>.

Or run it manually:

```powershell
python -m http.server 8124 --bind 127.0.0.1
```

Open <http://127.0.0.1:8124/>.

To test certificate QR links with a phone on the same Wi-Fi, bind to all interfaces and use the computer's LAN address:

```powershell
python -m http.server 8124 --bind 0.0.0.0
```

Open `http://<your-lan-ip>:8124/` (for example `http://192.168.1.20:8124/`), then either leave the certificate share link empty (the current origin is used automatically) or enter that address under **Settings → Certificate share link**. A phone cannot reach `127.0.0.1`, so a localhost QR intentionally falls back to a readable text summary.

If the page looks stale after an update, hard-refresh once with **Ctrl + Shift + R**. The server must stay running while you use the app; closing its window stops the site.

### Run with the Python/SQLite backend

Double-click **`run-server.cmd`**, or run:

```powershell
python server/app.py
```

Then open <http://127.0.0.1:8000/>. This single process serves the app and the API, creates `server/data/scholarscroll.sqlite3` on first run (ignored by git), and seeds the same demo accounts. The static server on port 8124 still works; in that case the app probes the backend on port 8000 and uses local fallback if it is not running.

Backend environment variables:

| Variable | Purpose | Default |
| --- | --- | --- |
| `SCHOLARSCROLL_HOST` | Bind host | `127.0.0.1`, or `0.0.0.0` when `PORT` is set |
| `SCHOLARSCROLL_PORT` | Bind port | `8000` (a platform `PORT` variable takes precedence) |
| `SCHOLARSCROLL_DATA_DIR` | Data directory | `server/data` |
| `SCHOLARSCROLL_SEED_DEMO` | `0` skips the bundled student/librarian demo accounts (use on a public host) | `1` |
| `SCHOLARSCROLL_LIBRARIAN_INVITE_CODE` | Shared code required to self-register an Administrator/Librarian account. When unset, librarian sign-up is allowed only while `SCHOLARSCROLL_SEED_DEMO` is on | unset (disabled on public hosts) |
| `SCHOLARSCROLL_OTP_ECHO` | `1` returns recovery OTPs in the API response (local demo only). Defaults to on only when demo seeding is on | `1` in demo, `0` on public hosts |
| `SCHOLARSCROLL_BACKUP_DIR` | Folder for daily SQLite snapshots | `<data>/backups` |
| `SCHOLARSCROLL_BACKUP_KEEP` | Number of daily snapshots to retain | `14` |
| `SCHOLARSCROLL_DB` | SQLite file path | `<data>/scholarscroll.sqlite3` |
| `SCHOLARSCROLL_HINDI_FIXTURES` | Folder of `<key>.txt` fixtures instead of downloading Hindi texts | unset |
| `SCHOLARSCROLL_HINDI_CACHE_DAYS` | Hindi text cache lifetime | `30` |
| `SCHOLARSCROLL_EMAIL_API_PROVIDER` | HTTPS email API provider: `resend`, `brevo`, `mailtrap` or `generic` | unset (simulated unless SMTP is set) |
| `SCHOLARSCROLL_EMAIL_API_KEY` | API key for the HTTPS email provider | unset |
| `SCHOLARSCROLL_EMAIL_API_URL` | Endpoint override (required for `generic`, optional for others) | provider default |
| `SCHOLARSCROLL_EMAIL_FROM` | Verified sender, e.g. `ScholarScroll <library@yourdomain.com>` | falls back to `SCHOLARSCROLL_SMTP_FROM` |
| `SCHOLARSCROLL_EMAIL_API_PROXY` | Optional HTTP proxy for the API call (for example `http://proxy.server:3128` on PythonAnywhere's free plan) | environment proxy |
| `SCHOLARSCROLL_SMTP_HOST` | SMTP fallback host for email delivery (blocked on PythonAnywhere free accounts) | unset |
| `SCHOLARSCROLL_SMTP_PORT` | SMTP port | `25` |
| `SCHOLARSCROLL_SMTP_USER` | SMTP username | unset |
| `SCHOLARSCROLL_SMTP_PASSWORD` | SMTP password | unset |
| `SCHOLARSCROLL_SMTP_FROM` | From address | `library@scholarscroll.local` |
| `SCHOLARSCROLL_SMTP_TLS` | `0` disables STARTTLS | enabled |
| `SCHOLARSCROLL_OWNER_NAME` | Owner display name | `Library Owner` |
| `SCHOLARSCROLL_OWNER_EMAIL` | Owner sign-in email (lower-cased) | `owner@scholarscroll` |
| `SCHOLARSCROLL_OWNER_PASSWORD` | Owner password; setting it on a later run rotates the password | `ScholarOwner@2026` (demo) |
| `SCHOLARSCROLL_OWNER_SECURITY_QUESTION` | Owner recovery question | `What is your favourite library?` |
| `SCHOLARSCROLL_OWNER_SECURITY_ANSWER` | Owner recovery answer | `library` (demo) |

> **Set the owner credentials before a production launch.** The defaults are demo values published in this README. The owner can read every account's data, so use a long unique password and keep the backend on HTTPS.

**Public-host safeguards.** On a deployed server (`SCHOLARSCROLL_SEED_DEMO=0`) the owner account is the only seeded account, anonymous visitors cannot self-register as librarians unless they enter `SCHOLARSCROLL_LIBRARIAN_INVITE_CODE`, and the account-recovery OTP is never returned in an API response — it is only emailed through the HTTPS email API (or SMTP when available), so with neither configured the OTP endpoint returns `503 otp_unavailable`. The recovery screen on the site asks the security question first; both recovery methods now call the server when it is reachable, so they work on a new device. Repeated failed sign-ins are throttled in memory (10 failures per email per 15 minutes).

**Automatic backups.** Every running server keeps one consistent SQLite snapshot per day using SQLite's online backup API, written to `<backup dir>/scholarscroll-YYYY-MM-DD.sqlite3` and rotated to the newest `SCHOLARSCROLL_BACKUP_KEEP` files. Each request checks the date at most once every five minutes, so it works on WSGI hosts such as PythonAnywhere without cron. To restore, stop the web app, copy the chosen snapshot over the live `scholarscroll.sqlite3` (and remove any `-wal`/`-shm` sides files), then reload. Snapshots live on the same disk as the database, so periodically download one to a safe off-site location via the host's file browser or the vault's **Download all data** export.

**Tests.** Backend regression tests cover the vault guard, librarian library profile validation/storage and owner visibility, owner read-only review guards and direct digital access, public-host librarian sign-up refusal, invite codes, OTP non-disclosure, login throttling, backup rotation and HTTPS email API delivery (using a local mock endpoint, so no provider account is needed). Run them with:

```powershell
python -m unittest discover -s tests -v
```

GitHub Actions runs the same suite on every push via `.github/workflows/ci.yml`.

API summary: `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/recovery/question`, `POST /api/auth/recovery/verify`, `POST /api/auth/recovery/otp`, `POST /api/auth/recovery/otp/verify`, `GET /api/members/<userId>/credentials`, `GET /api/me`, `GET|POST /api/me/data`, `POST /api/me/library`, `GET /api/owner/overview`, `GET /api/owner/users`, `GET /api/owner/users/<userId>`, `GET /api/owner/export`, `GET|DELETE /api/devices`, `POST /api/devices/heartbeat`, `GET /api/premium/plans`, `POST /api/premium/quote`, `POST /api/premium/purchase`, `GET /api/premium/entitlements`, `GET /api/orders`, `GET /api/vouchers`, `POST /api/vouchers/issue`, `POST /api/vouchers/validate`, `GET /api/hindi/books`, `GET /api/hindi/text/<key>`, `GET /api/academic/state`, `POST /api/academic/books`, `DELETE /api/academic/books/<key>`, `POST /api/academic/profile`, `POST /api/academic/loans`, `POST /api/academic/loans/<id>/<approve|reject|cancel|return|renew>`, `POST /api/academic/join`, `POST /api/academic/membership/leave`, `GET /api/academic/members`, `POST /api/academic/members/<userId>/<verify|unverify|remove>`, `GET|POST /api/academic/resources`, `DELETE /api/academic/resources/<id>`, `GET /api/academic/reminders`, `POST /api/academic/reminders/preferences`, `POST /api/academic/reminders/run`.

The server binds to loopback only by default. If you expose it on a LAN, put it behind HTTPS and a reverse proxy; bearer tokens and demo payments are not hardened for the public internet.

Do not open `index.html` through `file://` if you want service-worker caching or module imports to behave normally.

## Deploying the front end to Vercel

Vercel can host the static front end at <https://onlinelibrary-beta.vercel.app/>. It **cannot** run the Python/SQLite backend as written: Vercel functions have an ephemeral filesystem, so a SQLite database would reset and would not be shared between instances.

`vercel.json` adds security/caching headers and blocks accidental requests to backend files. `.vercelignore` keeps `server/`, local scripts and the database out of the upload. Deploy the Python service separately on a host with a persistent disk or volume (Render, Railway, Fly.io, PythonAnywhere, or a small VPS), then point the front end at it:

```text
https://onlinelibrary-beta.vercel.app/?backend=https://your-api.example.com
```

The `?backend=` value is stored in `localStorage`, so it only needs to be opened once per browser. You can also set the default in `index.html`:

```html
<meta name="scholarscroll-backend" content="https://your-api.example.com" />
```

When the Python server hosts the app itself, it injects `content="auto"` into that meta tag so the browser probes the same origin automatically. On a static host with an empty value, the app skips doomed `/api` probes and runs in local demo mode. The public build adds a short guard that fills the meta tag with the hosted API on any non-local host, so the deployed site connects by default and a cloned copy still uses `127.0.0.1:8000` locally.

> **Premium PDFs:** `assets/premium/` ships with the static deployment so the premium shelf opens without a backend. If you later exclude that folder in `.vercelignore`, those cards automatically fall back to a **Backend required** state, and the front end rewrites repository-relative PDF paths through `backend.assetUrl()` when a server is connected. Add authenticated, short-lived URLs before treating the files as licensed content.

### Hosting the backend

The repository includes a `Dockerfile` that runs the same Python/SQLite service. Build and run it with a persistent volume:

```powershell
docker build -t scholarscroll-api .
docker run -p 8000:8000 -v scholarscroll-data:/data \
  -e SCHOLARSCROLL_OWNER_PASSWORD='replace-with-a-long-unique-secret' \
  scholarscroll-api
```

> The server **refuses to bind a non-loopback host** while the owner password is still the published demo default. Set `SCHOLARSCROLL_OWNER_PASSWORD` (plus the email/name if you like) on the host or container.

On Render, Railway, Fly.io or a VPS, mount a persistent disk at `/data` and expose the service over HTTPS. The server now honours the platform `PORT` variable and binds to `0.0.0.0` automatically when `PORT` is present. Then connect the Vercel front end with `?backend=https://your-api.example.com` or the meta tag described above.

### Free WSGI host (PythonAnywhere) — live deployment

The production API runs at <https://scholars1head.pythonanywhere.com/api/health> on PythonAnywhere's free plan: no card, HTTPS, and 512 MB of persistent storage (100 CPU-seconds/day, which is ample because the catalog and covers stay on Vercel). The frontend at <https://onlinelibrary-beta.vercel.app/> talks to it automatically on any non-local host.

Live layout on the host:

```
/home/Scholars1Head/scholarscroll/app.py    API + router
/home/Scholars1Head/scholarscroll/wsgi.py   WSGI adapter
/home/Scholars1Head/scholarscroll/data/     SQLite database (persistent)
/home/Scholars1Head/scholarscroll/data/backups/  Daily snapshots (14 kept)
/var/www/scholars1head_pythonanywhere_com_wsgi.py   env vars + entry point
```

The WSGI file holds the private owner password, `SCHOLARSCROLL_OWNER_EMAIL`, `SCHOLARSCROLL_DATA_DIR`, `SCHOLARSCROLL_SEED_DEMO=0`, `SCHOLARSCROLL_OTP_ECHO=0` and `SCHOLARSCROLL_LIBRARIAN_INVITE_CODE`. It is **not** in this repository. `force_https` is enabled on the web app. The invite code is what lets the owner create additional librarian accounts through the normal registration form; rotate it in the WSGI file and reload the web app if it leaks.

**Email on PythonAnywhere's free plan.** Free accounts cannot open outbound SMTP connections, so the backend sends OTP codes and academic reminders through an HTTPS email API instead (Resend, Brevo or Mailtrap are on PythonAnywhere's allowlist). Create a provider account, verify a sender domain/address, then add to the WSGI file:

```python
os.environ["SCHOLARSCROLL_EMAIL_API_PROVIDER"] = "resend"  # or brevo / mailtrap
os.environ["SCHOLARSCROLL_EMAIL_API_KEY"] = "your-provider-api-key"
os.environ["SCHOLARSCROLL_EMAIL_FROM"] = "ScholarScroll <library@yourdomain.com>"
# If the provider call reports a connection error, route it via PythonAnywhere's proxy:
os.environ["SCHOLARSCROLL_EMAIL_API_PROXY"] = "http://proxy.server:3128"
```

Reload the web app, then check `GET /api/health` (`emailDelivery` should read `api`) and request a recovery code from a test account. Do not paste the provider key into chat, commits or the front end; keep it only in the WSGI file. Without these variables, reminders are recorded as `simulated` and the OTP endpoint returns `503 otp_unavailable`.

To rebuild the same deployment from scratch:

1. Create a free PythonAnywhere account and open a **Bash** console.
2. Download just the two backend files (the static assets stay on Vercel):
   ```bash
   mkdir -p ~/scholarscroll
   cd ~/scholarscroll
   wget https://raw.githubusercontent.com/ShivamJha90/Online-Library/main/server/app.py
   wget https://raw.githubusercontent.com/ShivamJha90/Online-Library/main/server/wsgi.py
   ```
3. Create a **Manual configuration** web app with the current Python version, then edit its WSGI file:
   ```python
   import os, sys
   os.environ["SCHOLARSCROLL_OWNER_EMAIL"] = "owner@scholarscroll"
   os.environ["SCHOLARSCROLL_OWNER_PASSWORD"] = "replace-with-a-long-unique-secret"
   os.environ["SCHOLARSCROLL_DATA_DIR"] = "/home/YOUR_USERNAME/scholarscroll/data"
   os.environ["SCHOLARSCROLL_SEED_DEMO"] = "0"
   os.environ["SCHOLARSCROLL_OTP_ECHO"] = "0"
   os.environ["SCHOLARSCROLL_LIBRARIAN_INVITE_CODE"] = "choose-a-long-staff-code"
   sys.path.insert(0, "/home/YOUR_USERNAME/scholarscroll")
   from wsgi import application
   ```
   Leave out `SCHOLARSCROLL_LIBRARIAN_INVITE_CODE` to keep librarian sign-up closed.
4. Reload the web app and open `https://YOUR_USERNAME.pythonanywhere.com/api/health`.
5. Point `index.html` at that origin with the meta tag or `?backend=...`, then sign in as the owner.

`server/wsgi.py` refuses to start unless `SCHOLARSCROLL_OWNER_PASSWORD` is set, creates the schema itself, and disables the published demo accounts unless `SCHOLARSCROLL_SEED_DEMO=1` is explicitly set. The standalone server seeds them by default for offline use. The threading reminder worker from the standalone server does not run under WSGI; trigger `POST /api/academic/reminders/run` from the librarian desk when needed.

SQLite is suitable for a small single-instance deployment. If you need multiple backend instances, move accounts/orders to a shared database (Postgres or similar) before scaling horizontally.

## Project structure

```
index.html                 Application shell, metadata, footer
css/styles.css             Daylight/Midnight interface themes, paginated reader, certificate styles
js/data.js                 Config, demo identities, schema v8 seed state, premium + Hindi catalog
js/academic.js             Academic subjects, 75 course records, join/resource/reminder validation and circulation helpers
js/api.js                  Gutendex client and normalization
js/backend.js              Backend client: probe, token, auth, devices, purchases, vouchers, Hindi URLs, academic circulation
js/reader.js               Text/PDF engines, IndexedDB cache, reader UI
js/app.js                  State store, auth, router, views, badges/certificates, Hindi shelf, academic desk, server sync
js/vendor/qrcode.js        MIT qrcode-generator by Kazuhiko Arase
server/app.py              Zero-dependency Python/SQLite backend (API + static hosting)
server/wsgi.py             WSGI adapter for free shared hosts (PythonAnywhere and similar)
server/data/               Local SQLite database and daily backups (git-ignored, created on first run)
tests/test_backend.py      Stdlib backend regression tests (guards, invite codes, OTP, backups)
.github/workflows/ci.yml   Runs the backend tests on every push and pull request
assets/                    Optimized logo, favicon, PWA icons
assets/academic/           Academic shelf jackets (generated SVG covers)
assets/academic/books/     Bundled question papers, unit notes and mathematics ebooks
assets/premium/            User-supplied premium PDF reader editions
assets/library/            Free bundled reader editions (history, classics, crime, comics text and midlife) and their jackets
assets/text/               Bundled gzipped Hindi texts + manifest.json (instant, offline)
api/text.js                Same-origin Vercel text proxy for CORS-blocked book hosts
sw.js                      Offline app-shell/runtime worker
manifest.webmanifest       PWA manifest
robots.txt, sitemap.xml    Crawler hints (replace example origin)
serve-local.cmd            Windows one-click static preview on port 8124
run-server.cmd             Windows one-click backend + app on port 8000
vercel.json                Vercel headers + blocked backend paths
.vercelignore              Keeps backend/local files out of the static deployment
Dockerfile                 Backend container with a persistent /data volume
.dockerignore              Keeps git data, caches and local DB out of the image
.gitignore                 Ignores the SQLite database and Python caches
```

## Local state model (schema v8)

- `scholarscroll-library-v8` is the canonical state key.
- Legacy keys from earlier ScholarScroll builds and the old Lumina v3–v7 keys are migrated on first load.
- Per user: `readingActivity`, `readingDays`, reader records, saved books, saved metadata snapshots, badges and achievements.
- `premiumAccess` stores an active Complete Premium window (`monthlyUntil`), timed single-book passes in `books` (`expiresAt`, `lifetime: false`), and legacy `lifetimeAll` / lifetime `books` unlocks so access already bought is preserved. Older `premiumUnlocks` voucher unlocks migrate into lifetime single-book access. New purchases start their timed window at payment time and never extend or stack onto an active plan.
- `orders` is a local demo purchase ledger. `deviceSessions` tracks active browser sessions for the two-device limit. `rewardClaims` records voucher redemption (single use) by certificate ID.
- Reader preferences and the optional certificate share link are global.

All state is browser-local by default. With the backend running, server accounts and entitlements are mirrored into the same local state so existing views render unchanged. A signed-in server account also mirrors a per-reader snapshot (history, notes, saved books, achievements, orders, academic records and preferences) into the `user_data` table; the owner's administration panel reads every row.

Clearing site data removes browser profiles, history, badges, certificates and reading records, but the next sign-in restores a server account's mirrored snapshot. Deleting `server/data/scholarscroll.sqlite3` removes server accounts, orders, vouchers, devices and every mirrored snapshot.

## Certificate QR format

On a hosted or LAN origin the QR contains a URL pointing to `#verify/<base64url-token>`. The v2 token is a compact JSON payload:

```json
{
  "v": 2,
  "k": "ssc",
  "c": "certificate-…",
  "u": "student-maya",
  "n": "Maya Chen",
  "d": "2026-11-09",
  "b": ["Pride and Prejudice", "Frankenstein; Or, The Modern Prometheus", "The Adventures of Sherlock Holmes"]
}
```

The decoder also accepts the earlier v1 `kind: "scholarscroll-certificate"` shape. On `localhost`/`127.0.0.1` the QR instead carries a human-readable summary:

```text
ScholarScroll certificate
Maya Chen
Received: 2026-11-09
Books: Pride and Prejudice; Frankenstein; Or, The Modern Prometheus; The Adventures of Sherlock Holmes
3 books completed in 7 days
```

The QR is rendered at up to 300×300 CSS pixels with error correction L and can be downloaded as a GIF from the certificate dialog. The payload is self-contained but **not cryptographically signed**. It is intended for the demo’s shareable/printable experience, not for admissions, employment or other high-trust verification. A production implementation would sign the payload server-side and verify it at a trusted endpoint.

## Production limitations

These items are intentionally documented rather than faked:

- **The hosted API is a free single instance.** Production uses PythonAnywhere's free WSGI plan (100 CPU-seconds/day) with a persistent SQLite file. That is enough for a small library but not for heavy traffic or multiple app servers; move to a paid instance or Postgres before scaling. The local backend still binds to `127.0.0.1` by default.
- **Central storage follows the backend.** On the deployed build, accounts, reader snapshots and the owner vault are stored by the hosted API and readable only by the owner token. A static-only copy (or the app with no reachable server) keeps everything in the browser profile instead.
- **The owner is a single administrator account.** `ensure_owner_account` promotes only the account whose email matches `SCHOLARSCROLL_OWNER_EMAIL` and clears the owner flag from every other account; registration cannot create an owner. Change the environment variables and restart to rotate the owner email or password.
- **No real payments.** Premium plans are recorded as `demo-paid` orders. No card data is collected. Connect a payment provider in `server/app.py` (`apply_purchase`) and verify its webhook before granting entitlements.
- **Certificates are not signed credentials.** QR records are self-contained reading records, not server-signed certificates. A production implementation would sign and verify them at a trusted endpoint.
- **QR verification needs a reachable origin.** A phone cannot open `127.0.0.1`. Use a LAN/hosted URL, or set **Settings → Certificate share link**; otherwise the QR intentionally carries a readable text summary.
- **No true SEO prerendering.** `index.html` carries baseline metadata; route-specific metadata updates at runtime, which most crawlers will not execute.
- **Gutendex availability and CORS.** Book-text requests may need a same-origin text proxy in production. The demo falls back to `r.jina.ai`, which is a third-party service.
- **Archive.org can be slow or rate-limited.** Hindi text is proxied and cached by the backend, but a first download can fail. The UI then links to the original source instead of pretending to have the text.
- **Google Fonts / PDF.js CDNs.** These are external dependencies. Self-host them for a fully offline, privacy-hardened deployment.
- **IndexedDB is not DRM.** Users with browser control can inspect stored documents. Protect licensed content on the server.
- **Screenshot protection is best-effort.** JavaScript can black the page on blur, intercept common shortcuts and stamp every page with the account, a per-session code and the time, but it cannot block an OS-level screenshot tool, a camera, or a modified browser. **Phone screenshots in particular cannot be intercepted by any website:** Android and iOS capture the screen without notifying the page. Blocking them needs a native shell (Android `FLAG_SECURE`, iOS secure text entry).
- **Bundled text adds repository weight.** `assets/text/` holds about 15 MB of gzipped public-domain Hindi text so those editions open instantly and work offline. Without the folder the reader still works through Archive.org and the proxy.
- **The static build still has local-only vouchers and devices.** If the backend is offline, single-use vouchers and the two-device limit are enforced only in the browser profile.
- **Modern bestsellers are previews only unless a PDF was supplied.** *Rich Dad Poor Dad* and *The 7 Habits of Highly Effective People* remain copyrighted; the app links out to licensed sources instead of hosting their text. The user-supplied reader editions in `assets/premium/` are included at the project owner's request and are not a licence to redistribute them. Confirm that you hold the rights to each title before publishing them.
- **Hindi scans vary in OCR quality.** Some Archive.org texts contain OCR errors, and a few titles are link-only because no clean public-domain copy was available.

## Credits & licensing

- Book texts and covers: [Project Gutenberg](https://www.gutenberg.org/).
- Catalog API: [Gutendex](https://gutendex.com/).
- Hindi texts and covers: [Internet Archive](https://archive.org/) public-domain scans, plus [Wikisource](https://hi.wikisource.org/) for linked poetry.
- PDF rendering: [PDF.js](https://mozilla.github.io/pdf.js/).
- QR generation: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase (MIT).
- Fonts: Inter and Merriweather via Google Fonts.
