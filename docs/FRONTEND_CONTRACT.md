# FRONTEND_CONTRACT.md — Phase 0 frontend audit

Status: **verified against the source on 2026-12-12 (Phase 0, second pass).** Every `VERIFY` marker from the
first pass is resolved (see §10). Paths are the *current* paths; after BUILD_SPEC §0A they live under `legacy/`.
Line numbers are 1-indexed. Function start lines are exact (from `grep -n`); event-handler lines are ±1.

Short names used below:
- **LP** = `Landing page` (1,094 lines, 92,910 bytes)
- **WS** = `creator dasboard UI/public/grovyn-creator-workspace.html` (1,982 lines, 222,651 bytes)
- **DIR** = `creator dasboard UI/public/grovyn-creators-directory.html` (480 lines, 54,519 bytes)
- **ADM** = `Creators admil panel UI/src/` (React 19 + TS, ~7,000 lines)
- **SQL003** = `creator dasboard UI/db/migrations/003_network.sql` (108 lines)

Conflicts with the product principles are marked **⚠P** and cross-referenced to OPEN_QUESTIONS.md (`Qnn`).

---

## 0. What exists

| App | Path | Tech | Notes |
|---|---|---|---|
| Landing | LP | Static HTML, inline CSS + one IIFE script (L653–1091) | Two `<dialog>` forms that POST JSON with `submissionId` and `consentVersion`. `CONFIG.endpoints.apply/brand` are empty strings (L664–667), so both forms show "This form isn't connected yet, so nothing was sent." (honest). No storage, analytics or external scripts. |
| Workspace | WS | One HTML file, vanilla JS IIFE (L199–1980), hash routing `#<route>` | All state in one in-memory object `S` from `makeSample()` (L279–411) or `makeFresh()` (L414–427). Nothing persists. Prototype banner `.proto` (L170–174) with two switches: `#pmode` (sample/fresh) and `#pacct` (live/pending/changes/rejected). |
| Directory | DIR | One HTML file, vanilla JS IIFE (L100–478), hash routing `#/`, `#/c/<slug>`, `#/shortlist` | 13 sample creators in `CREATORS` (L129–143). Shortlist in `localStorage['grovyn_shortlist']`. Every submit is fake (see §3.8). |
| Vite shell | `creator dasboard UI/src/App.tsx` (21 lines) | React 19 | Full-screen `<iframe>`: `?view=directory` → DIR, otherwise WS. `allow="clipboard-write; clipboard-read; web-share"`. |
| Admin | ADM | React 19 + TS + Vite; `index.css` (1,494 lines) starts with `@import "tailwindcss"` but every component uses hand-written class names | All data from `createInitialState(now)` in `src/data/initialData.ts`. No fetch, no storage, no login screen. Role switcher "Preview as" in the top bar. |
| Stray migration | SQL003 | SQL | References tables that don't exist (`creator_profiles`, `categories`, `users`, `brand_enquiries`). Rules worth keeping: note ≤200, idea 10–600, report details ≤2000, one active connection per pair, no self-connection, featured is staff-attributed. Superseded by the new schema. |

Template leftovers in both Vite projects (remove in P0.5): `@google/genai`, `express@4`, `@types/express`, `dotenv`, `tsx`; `metadata.json` declares `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`; `vite.config.ts` has the AI Studio "copy-unbundled-src-assets" plugin and `DISABLE_HMR` switch. `lucide-react` and `motion` are listed but not used by WS/DIR (ADM uses its own `Icon.tsx`).

Design tokens (identical in LP, WS, DIR): `--bg/--paper #F4EEE1`, `--ink #16130E`, `--verm #FF4A1C`, `--cob #2A3BF5`, `--lime #D6FF3F`; secondary `--bg2 #EDE6D6`, `--sf/--card #FFFDF8`, `--ink2 #40392F` (LP `#3F3A31`), `--mut #6F685C` (LP `#6B6457`), `--ln #E3DBCB` (LP `#DDD3C0`), `--ln2 #CDC3AE`. Status pairs: ok `#E7F3E9/#1E6B35`, wn `#FBF0D9/#7E5100`, bd `#FCE8E4/#B3261E`, if `#ECEEFF/#2733C9`. "Soon" `#FFF2E8/#C2410C/#FFC9AE`. Fonts: Bricolage Grotesque (opsz 12–96, wdth 75–100, wght 600–800), Plus Jakarta Sans (400–700), **JetBrains Mono (500, 700)** for the mono labels in LP and WS. Focus ring: cobalt. All three HTML apps honour `prefers-reduced-motion`.
Tile colours: `TILE_COLS` WS L275 `#FF4A1C #D6FF3F #AEB6FF #FFD3C5 #DDE1FF #EDE6D6`; people/creator covers also use `#FFE7A8 #C9F2D6 #F7C6D9 #E2D6C2`.

---

## 1. Landing page (LP)

### 1.1 Structure
Head: title "Grovyn: Creator network and workspace | Chhattisgarh and India", canonical/og:url `https://creator.grovyn.in/`, og image `/assets/og.jpg`. JSON-LD (L22–65): Organization (email `contact@grovyn.in`), WebSite with SearchAction `…/creators?q={search_term_string}`, FAQPage mirroring the 10 FAQ items.

| Line | Section | Content |
|---|---|---|
| L274–283 | Nav | Logo → `#top`; links "Creator network" `#network`, "What you get" `#everything`, "For brands" `#brands`, "FAQ" `#faq`; "Sign in" → `/login`; "Apply for your free creator profile" / "Apply free". |
| L287 | `#top` hero | Hindi greeting `जय छत्तीसगढ़ महतारी।` (lang=hi), pill "Founding batch open · Free to join", H1 "CG ke creators. Ab sab ek jagah.", slogan "Dikho. Judo. Kamao.", finder form, CTAs, ticks "Free to join / No follower minimum / Every application reviewed by a person", photo collage (`assets/hero-*.jpg`, removed if missing). |
| L318 | ticker | 33 districts scrolling (decorative), easter egg `छत्तीसगढ़िया सबले बढ़िया!` (lang=hne). Founder comment L319 flags it as a former government slogan. |
| L326 | `#why` | Six pain → solution cards. |
| L339 | `.beyond` | "Beyond followers…", "Starting in Chhattisgarh. Open to all of India." |
| L347 | `#network` | Four numbered points + directory illustration (labelled "Illustration", anonymous cards) + "Apply to join the network" / "Browse creators" → `/creators` + `#catLinks` (first 12 categories → `/creators?cat=<label>`). |
| L379 | `#everything` | 17 feature cards with `data-key`; "Coming soon" badge only for keys in `CONFIG.comingSoon` = `instagramAutomation`, `opportunities`. |
| L409 | `#preview` | Accessible carousel, 5 slides (Today, Profile, Deals, Money, Planner), each "Illustration · sample"; real screenshots `assets/preview-*.png` replace illustrations if they load. |
| L494 | `#brands` | Offer cards "₹0 / 1 form / Your call", "Post your requirement free", "Browse creators". |
| L509 | `#how` | Three steps. |
| L519 | `.founding` | Founding Creator batch: badge, free setup, first access, shape what we build. **⚠P** "Join the founding batch" implies applying earns the badge (Q13). |
| L531 | trust | "Reviewed by a person… not identity verification", "Your data stays yours", "No cut of your own work". |
| L541 | `#faq` | 10 `<details>` (same as JSON-LD). |
| L556 | `.final` | Final CTA. |
| L566 | footer | Links, `mailto:contact@grovyn.in`, LinkedIn/Instagram/X (founder to confirm URLs, comment L572), Privacy `/privacy`, Terms `/terms`. |

`CONFIG` (L657–673): `signInUrl:'/login'`, `directoryUrl:'/creators'`, `privacyUrl:'/privacy'`, `termsUrl:'/terms'`, `contactEmail:'contact@grovyn.in'`, `endpoints:{apply:'', brand:''}`, `comingSoon:['instagramAutomation','opportunities']`, `consentVersion:'2026-11-v1'`, `requestTimeoutMs:15000`.

Hero finder (L295–299, JS L732–739): `#fCat` "Find a" = "Any creator" + 18 categories; `#fCity` "In" = "Anywhere" + `FINDER_CITIES`. Submit → `location.href = /creators?cat=<label>&city=<label>` (empty values dropped). The JSON-LD SearchAction uses `q`; the finder never sends `q`.

### 1.2 Creator application `#applyForm` (L584–619, JS L885–973) → `POST /api/v1/public/applications`
Two steps: step 1 "About you" (name, email, category), step 2 "Your work". "Continue" validates step 1; Enter in step 1 advances.

| Field id | name | Label | Type | Client rule (exact message) |
|---|---|---|---|---|
| a_name | fullName | Full name | text | trim length ≥2 — "Please enter your full name." |
| a_email | email | Email (hint "We'll send your reference number and next steps here. Never shown publicly.") | email | `/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/` — "Please enter a valid email address." Sent lower-cased. |
| a_cat | category | What do you mainly create? | select, placeholder "Choose a category" | required — "Please choose a category." Options: CATEGORIES (§1.4). |
| a_loc | location | Where are you based? | select, placeholder "Choose" | required — "Please choose where you are based." Options: 33 × "`<District>`, Chhattisgarh", "Elsewhere in India", "Outside India". |
| a_city | city | City or town (optional) | text | — |
| a_ig | instagram | Instagram handle (or add another link below) | text, placeholder "@yourhandle" | `normaliseInstagram()`: accepts `instagram.com/<h>` URL or `@h`/`h`, `[A-Za-z0-9._]{1,30}`, lower-cased, `@` dropped. Invalid → "That doesn't look like an Instagram handle. Use letters, numbers, dots or underscores." |
| a_link | otherLink | Another link to your work (YouTube, portfolio, website) | url, placeholder "https://" | if set: `/^https?:\/\/\S+\.\S+/` (http allowed) — "Please enter a full link starting with https://". If both empty — "Please add your Instagram handle or one link to your work." |
| a_intro | intro | A line about what you make (optional) | textarea maxlength 300, live counter `0/300` | — |
| a_phone | phone | Phone (optional, never public) | tel, placeholder "10-digit mobile number" | spaces/dashes stripped; `^(\+91)?[6-9]\d{9}$` or `^\+\d{8,15}$` — "Please enter a valid phone number, or leave it empty." |
| a_age | ageConfirmed | I am 18 or older. | checkbox | required — "Grovyn is currently open to creators aged 18 and over." |
| a_consent | (consent) | I agree that Grovyn may store and review my application as described in the privacy policy. | checkbox | required — "Please agree so we can review your application." |
| a_hp | website_hp | (honeypot, off-screen, tabindex −1) | text | if filled: submit silently aborts. |

Payload (L899–913, exact): `{ submissionId, fullName, email, category, location, city|null, instagram|null, otherLink|null, intro|null, phone|null, ageConfirmed:true, consentVersion:'2026-11-v1', website_hp:'', source:'landing' }`.
`submissionId` = `crypto.randomUUID()`, fallback `'id-'+Date.now()+'-'+hex` (**not always a UUID**, L686). Reused across retries; regenerated only after a 2xx. Sent in the body, not as a header.
Response handling (L917–966): 200/201 → success panel "Application received. Thank you!" + reference from `data.reference || data.applicationReference` + "We've sent next steps to <email>. Confirm your email, and a person from our team will review your application." · 409 → "You already have an application with this email…" + sign-in link · 422 → maps `error.fields.{fullName,email,category,location,city,instagram,otherLink,intro,phone}` to inputs, returns to step 1 if needed · 429 → "Too many attempts…" · 503 → "Applications are paused for a short while…" · other → "Something went wrong on our side…" · network/timeout → "We couldn't reach Grovyn…". Button disabled + "Submitting…" while busy.

### 1.3 Brand requirement `#brandForm` (L621–646, JS L975–1077) → `POST /api/v1/public/brand-enquiries`
Title "Post your requirement". Intro: "Free at launch. Tell us what you need…". Footer "No account needed."

| Field id | name | Label | Type | Client rule |
|---|---|---|---|---|
| b_name | name | Your name | text | ≥2 — "Please enter your name." |
| b_company | company | Business or brand | text | ≥2 — "Please enter your business or brand name." |
| b_email | email | Work email | email | regex as above — "Please enter a valid email address." Lower-cased. |
| b_phone | phone | Phone (optional) | tel | same phone rule. |
| b_web | website | Website or Instagram (optional) | text, placeholder "https:// or @handle" | none (URL **or** handle). |
| b_city | city | City | text | ≥2 — "Please enter your city." |
| b_ind | industry | Your industry | select | required. INDUSTRIES. |
| b_cat | creatorCategory | Creators you need | select | required. CATEGORIES **+ "Not sure, please suggest"**. |
| b_budget | budget | Budget | select | required. BUDGETS (6). |
| b_time | timeline | When | select | required. TIMELINES: **This month · In 1 to 3 months · Later · Just exploring**. |
| b_msg | message | What do you need? | textarea maxlength 1500, placeholder "e.g. 2 Reels showing our new menu, shot at our Raipur outlet." | trim ≥20 — "Please describe what you need (at least 20 characters)." |
| b_consent | (consent) | I agree that Grovyn may contact me about this requirement and share it with suitable creators. | checkbox | required. |
| b_hp | website_hp | honeypot | text | silent abort. |

Payload (L1003–1019): `{ submissionId, name, company, email, phone|null, website|null, city, industry, creatorCategory, budget, timeline, message, consentVersion, website_hp:'', source:'landing' }`.
Responses: 2xx → "Requirement received." + reference `data.reference || data.enquiryReference` · **409 → "We already received a similar requirement from this email in the last day."** (implies a server dedupe rule, Q30) · 422 → field map · 429 · other/network as above. No 503 branch.

### 1.4 Reference lists in LP (L675–680) — exact labels
- **CATEGORIES (18, L675):** Food and Culinary · Travel and Tourism · Photography · Film and Production · Videography · Fashion and Style · Beauty · Fitness and Wellness · Lifestyle · Music · Art and Illustration · Comedy and Entertainment · Education · Technology · Gaming · Business · Culture and Community · Other Creative Fields. (ADM `CATS` has the same 18 in a different order; DIR/WS samples also use "Podcasts", which is not a category — Q32.)
- **CG_DISTRICTS (L676, exactly 33):** Balod, Baloda Bazar-Bhatapara, Balrampur-Ramanujganj, Bastar, Bemetara, Bijapur, Bilaspur, Dantewada, Dhamtari, Durg, Gariaband, Gaurela-Pendra-Marwahi, Janjgir-Champa, Jashpur, Kabirdham, Kanker, Khairagarh-Chhuikhadan-Gandai, Kondagaon, Korba, Koriya, Mahasamund, Manendragarh-Chirmiri-Bharatpur, Mohla-Manpur-Ambagarh Chowki, Mungeli, Narayanpur, Raigarh, Raipur, Rajnandgaon, Sakti, Sarangarh-Bilaigarh, Sukma, Surajpur, Surguja. Per BUILD_SPEC §6 the seed must come from an official source, not this list.
- **FINDER_CITIES (L677):** Raipur, Bhilai, Durg, Bilaspur, Jagdalpur, Korba, Raigarh, Ambikapur, Rajnandgaon (cities, not districts).
- **INDUSTRIES (L678):** Restaurant or café · Hotel, travel or tourism · Fashion or retail · Beauty or wellness · Food or FMCG brand · Education · Events · Real estate · Agency · Other.
- **BUDGETS (L679):** Under ₹25,000 · ₹25,000 to ₹1,00,000 · ₹1,00,000 to ₹5,00,000 · Above ₹5,00,000 · Barter or product exchange · Not sure yet.
- **TIMELINES (L680):** This month · In 1 to 3 months · Later · Just exploring.
- Extra literals: "Elsewhere in India", "Outside India" (a_loc), "Not sure, please suggest" (b_cat), "Any creator", "Anywhere" (finder).

### 1.5 Mock / illustration content in LP
No invented creators, testimonials, counts or the word "verified". Illustrations are labelled: hero toast chips (L310–312), directory mock (L356–367, "Illustration"), carousel slides (L420–480, "Illustration · sample", money figures ₹3,500/₹12,000/₹4,000/₹15,500). Copy to keep honest in the port: L291 says "manage … payments" (Grovyn keeps records only); L401 Insights card "Real profile views and shares. No borrowed or estimated numbers." — WS currently contradicts this (Q17).

Accessibility (keep): skip link, `aria-labelledby` on dialogs, native `showModal()` (fallback `open` attribute has no trap), focus returns to the opener, `role=alert` on form alerts, `aria-invalid`/`aria-describedby` per field, carousel arrow/Home/End keys and `aria-live` status, `<noscript>` email fallback.

---

## 2. Creator workspace (WS)

### 2.1 Account gate (`vGate`, L657–680; shown when `S.acct !== 'live'`, `render` L582)
Values come only from the banner select `#pacct` (L172): `live` "Live", `pending` "Under review", `changes` "Changes requested", `rejected` "Not approved". No URL parameter.
Common: logo, `S.me.email`, "Sign out" (`fake-signout` → toast "Signed out (sample)." only), reference box "YOUR REFERENCE" `gate.ref` (format `GRV-2611-4821`) + "Applied <date>", footer "Questions? Email contact@grovyn.in and mention your reference."

| `S.acct` | Copy | Content | Actions |
|---|---|---|---|
| pending | H1 "Your application is under review." Lead "A person from the Grovyn team reviews every application before a profile goes public. We'll email you at <email> as soon as there's an update." | Timeline "Where you are": Application sent ✓ (applied date), Email confirmed ✓ (**reuses applied date**), Reviewed by the Grovyn team ("In progress"), Profile goes live ("Next"). Checklist "Get ready while you wait" (4 static tips). | none |
| changes | H1 "Almost there. A few changes needed." | "What to change" = ordered list `gate.changes[]`. Form `data-form=resubmit` "Update your application": rs1 Creator name (prefilled), rs2 City or town (prefilled), rs3 Public link to your work (https, required), rs4 Note for the team (optional). Button "Send for review again". | Validation toasts: "Add your creator name." / "Add your city or town." / "Add a public link to your work starting with https://". On success sets `acct='pending'`; **link and note are discarded**. |
| rejected (default branch) | H1 "We couldn't approve your profile this time." Lead "This isn't a judgement of your talent…" | "Why" = `gate.reason`; "What you can do" (3 tips) + "You can apply again from <gate.reapply>." | none |

Mapping to BUILD_SPEC §3B: pending ← APPLICATION_SUBMITTED, WAITING_FOR_CAPACITY, UNDER_REVIEW · changes ← ADDITIONAL_INFORMATION_REQUIRED · rejected ← REJECTED · live ← ACTIVATED with a PUBLISHED profile.
**Missing gate screens** (no UI exists): REGISTRATION_STARTED, waiting room (WAITING_FOR_CAPACITY must show only real state, no position/time), APPROVED-not-yet-claimed, ACTIVATED with DRAFT / IN_REVIEW / CHANGES_REQUESTED profile, publication-consent step. **⚠ Access conflict:** the spec creates an account only at claim (after APPROVED), but these gate screens and the resubmit form need the applicant to be signed in while still pending (Q18).

### 2.2 Shell and navigation
Routes object `R` (L538–556); `route()` (L598) falls back to `today` for unknown/empty hashes; `go(v)` (L605).

| Group | Hash | Title | Badge (`n`) |
|---|---|---|---|
| Work | `#today` | Today | `dueCount()` (L535) = `allTasks()` with `due` and `dd(due) ≤ 0` — includes enquiry/connection/collab-request items, excludes undated |
| Work | `#deals` | Deals | `newEnquiries().length` (inbox status New) |
| Work | `#brands` | Brands | — |
| Work | `#collabs` | Collaborations | — |
| Work | `#planner` | Content planner | — |
| Work | `#opps` | Opportunities | tag "Soon" |
| Work | `#money` | Money | — |
| Work | `#automations` | Instagram automations | tag "Soon" |
| Network | `#discover` | Discover creators | — |
| Network | `#network` | My network | `S.conn.incoming.length` |
| Network | `#requests` | Collaboration requests | incoming collab requests with status Pending |
| Presence | `#profile` | My profile | — |
| Presence | `#portfolio` | Portfolio | — |
| Presence | `#kit` | Media kit | — |
| Presence | `#insights` | Insights | — |
| Account | `#notifications` | Notifications | unread count; bell `#bell` shows a dot if any unread |
| Account | `#settings` | Settings | — |

- Sidebar (renderNav L558): logo → `#today`; `.me` card (initials, display name, "category · city", hard-coded badge "Public" **⚠ ignores real status**, Founding badge if `me.founding && vis['Show Founding Creator badge']`); grouped nav with `aria-current=page`; footer "Your public profile" `creator.grovyn.in/creators/<slug>` + "Copy" (`copy-link`) + "Share" (`share`) + "Send feedback".
- Top bar (L179–185): menu button (mobile), breadcrumb "Group / **Title**", **global search** `#q` (desktop, placeholder "Search brands, deals, creators, ideas  ( / )", `/` shortcut) searching new enquiries, creators (not blocked), brands, deals, collaborations, content items, invoices; first 8 results, "No results." (L1956–1972); "Feedback"; "Log an enquiry"; bell.
- Mobile tab bar (L573–577): Today · Discover · Deals · Money · More (opens the sidebar). Hidden ≥1024 px.
- FAB `+` → "Quick add" modal (L1529): Log an enquiry · Add a task · New invoice · New content idea · Share my profile · Send feedback.
- Share modal (L1526): link, "Copy link", WhatsApp `https://wa.me/?text=See my work on Grovyn: <link>`, "More" (Web Share), bio text "My work, links and brand enquiries, all in one place: <link>". Copy/WhatsApp mark the setup item "shared" **even if the copy fails** (L1708–1709).
- Toast `#toast` role=status (L609, 2.8 s). Modal = one `<dialog id=modal>` (`openModal` L622: focuses first field, closes unless handler returns `false`, `#merr` role=alert). Drawer `aside#drawer` (L638) **has no focus move or trap**. Escape closes drawer, nav and search (L1925). `confirmModal` (L637) title "Please confirm".

### 2.3 Enums (exact UI strings → API enum)
| UI source | UI values (exact) | API enum |
|---|---|---|
| `STAGES` L263 / `ACTIVE` L264 | Lead, Pitched, Talking, Negotiating, Won, Lost | LEAD, PITCHED, TALKING, NEGOTIATING, WON, LOST |
| `SOURCES` L265 | Instagram DM, WhatsApp, Email, Phone, Grovyn enquiry, Referral, Event, My pitch | INSTAGRAM_DM, WHATSAPP, EMAIL, PHONE, GROVYN_ENQUIRY, REFERRAL, EVENT, OWN_PITCH (+ AGENCY, OTHER API-only, ADR-004) |
| `REL` L266 | New, Active, Past client, Paused, Do not work with | NEW, ACTIVE, PAST_CLIENT, PAUSED, DO_NOT_WORK_WITH |
| `CSTATUS` L267 | Not started, In production, Waiting on brand, Completed, Cancelled | NOT_STARTED, IN_PRODUCTION, WAITING_ON_BRAND, COMPLETED, CANCELLED |
| `DSTATUS` L268 | To do, In progress, Submitted, Changes requested, Approved, Published | TO_DO, IN_PROGRESS, SUBMITTED, CHANGES_REQUESTED, APPROVED, PUBLISHED |
| `CONTRACT` L269 | Not discussed, Agreed on WhatsApp, Agreed by email, Draft sent, Signed | NOT_DISCUSSED, AGREED_WHATSAPP, AGREED_EMAIL, DRAFT_SENT, SIGNED |
| `PLATFORMS` L270 (deliverables, plan items) | Instagram, YouTube, Facebook, Delivery apps, Website, On location, Other | INSTAGRAM, YOUTUBE, FACEBOOK, DELIVERY_APPS, WEBSITE, ON_LOCATION, OTHER |
| Social platforms (sample data only, no picker exists) | Instagram, YouTube, Website | see Q23 |
| `PSTAGES` L271 | Ideas, Drafting, Scheduled, Published | IDEAS, DRAFTING, SCHEDULED, PUBLISHED |
| `CTYPES` L272 | Collab Reel or video, Joint shoot, Guest appearance, Event or meetup, Other | COLLAB_VIDEO, JOINT_SHOOT, GUEST_APPEARANCE, EVENT_OR_MEETUP, OTHER |
| `BUDGETS` L273 (collab request) | No budget, just for fun · We split costs · A brand is paying · I will pay you | NO_BUDGET, SPLIT_COSTS, BRAND_PAYING, REQUESTER_PAYS |
| `NETK` L274 (Today grouping) | Connection, Collab request, Brand enquiry | task kinds, not stored |
| Availability (p4, L1426) | Open to work · Limited availability · Not available right now | OPEN, LIMITED, NOT_AVAILABLE (DIR uses `Open/Limited/Not available`; SQL003 uses NOT_AVAILABLE; BUILD_SPEC said CLOSED → ADR-009) |
| Open to (L1427) | Paid, Barter, Affiliate, Events, Creator collaborations | PAID, BARTER, AFFILIATE, EVENTS, CREATOR_COLLABS |
| Formats (L1428) | Reels, Short video, Long video, Photos, Stories, Podcast (DIR/WS people also use "Editing") | REELS, SHORT_VIDEO, LONG_VIDEO, PHOTOS, STORIES, PODCAST (+ EDITING, Q32) |
| Deal activity (li1, L882) | Message, Call, Email, Meeting, Proposal sent, They replied | MESSAGE, CALL, EMAIL, MEETING, PROPOSAL_SENT, THEY_REPLIED |
| Deal activity (system) | Enquiry received, Enquiry accepted, Follow-up, Won, Lost | ENQUIRY_RECEIVED, ENQUIRY_ACCEPTED, FOLLOW_UP, WON, LOST (+ STAGE_CHANGED, REOPENED API-only) |
| Lost reasons (lr, L1770; default "No reply") | Budget too low, No reply, They chose someone else, Timing did not work, Not the right fit, Other | BUDGET_TOO_LOW, NO_REPLY, CHOSE_SOMEONE_ELSE, TIMING, NOT_RIGHT_FIT, OTHER |
| Inbox enquiry status | New, Accepted, Declined, Reported | NEW, ACCEPTED, DECLINED, REPORTED (spec had no REPORTED → ADR-009) |
| Enquiry decline reasons (ed1, L1735) | Not available on those dates, Budget too low, Not the right fit for my work, Other | NOT_AVAILABLE_ON_DATES, BUDGET_TOO_LOW, NOT_RIGHT_FIT, OTHER |
| Report reasons, in-app (rr1, L1546; default "Spam requests") | Fake or impersonated profile, Spam requests, Harassment, Asked for money upfront, Asked for personal documents, Inappropriate content, Something else | see Q21 (DIR has a different list) |
| Collab request status | Pending, Accepted, Declined, Cancelled | PENDING, ACCEPTED, DECLINED, WITHDRAWN (Cancelled), EXPIRED (API-only) |
| Invoice display status (`iSt` L442) | Paid, Overdue, Part-paid, Due | derived; stored status DRAFT, ISSUED, PARTIALLY_PAID, PAID, VOID |
| GST (in7, L1180) | "Not registered" (0) when not GST-registered, else "No GST on this one" (0); "18%" (18) | `gst_rate_bp` 0 or 1800 in the UI (Q7) |
| Payment modes (rp-m, L1197; default UPI) | UPI, Bank transfer, Cash, Cheque, Other | UPI, BANK_TRANSFER, CASH, CHEQUE, OTHER |
| Contact channels (brand drawer, L969; default WhatsApp) | WhatsApp, Email, Phone, Instagram | WHATSAPP, EMAIL, PHONE, INSTAGRAM |
| Portfolio kinds (wk1, L1534) | Reel, YouTube, Photo, Link | REEL, YOUTUBE, PHOTO, LINK (CASE_STUDY is a flag in the UI, not a kind) |
| Advance (w6, L917) | No advance (0), 25%, 50% (default), 100% upfront | `advance_pct` 0–100 integer (ct6 allows any value; sample has 33) |
| Rights status (`uSt` L452) | Starts <date>, Active, Ending soon, Expired | derived |
| Feedback kinds (fb1, L818; default "An idea") | An idea, Something is broken, Something is confusing, I love this | IDEA, BROKEN, CONFUSING, LOVE |
| Setup call (sc1/sc2) | mode: Phone call (default), WhatsApp video, In person in Raipur · time: Morning, Afternoon, Evening (default) | PHONE, WHATSAPP_VIDEO, IN_PERSON_RAIPUR · MORNING, AFTERNOON, EVENING |
| Automations survey (`o[]`, L1128) | Replying to common questions, Sending my media kit to brands, Reminders to post, Tracking brand mentions, Something else | feature_interest options |
| Notification types (`S.notify`, L408) | Brand enquiries routed by Grovyn · Connection and collaboration requests · Follow-up reminders · Deadlines, revisions and publish dates · Invoice due and overdue | BRAND_ENQUIRY, NETWORK_REQUEST, FOLLOW_UP, DEADLINE, INVOICE_DUE |
| Visibility toggles (`S.vis`, L404–407) | Listed in the creator directory · Allow brand enquiries · Allow connection requests · Allow collaboration requests · Show my languages · Show audience figures · Show previous brand collaborations · Show Founding Creator badge | `directoryListed, allowEnquiries, allowConnections, allowCollabRequests, showLanguages, showAudience, showPastCollabs, showFoundingBadge` (all default true) |

### 2.4 State shapes from `makeSample()` (L279–411) — become API response contracts
Money in the UI is **whole rupees** (numbers), never paise. Dates are JS `Date`.
```ts
S = { mode:'sample'|'fresh', acct:'live'|'pending'|'changes'|'rejected',
  gate: { ref:string; applied:Date; changes:string[]; reason:string; reapply:Date },               // L282–284
  me: { display; name; initials; email; slug; category; city; state; headline; about;
        languages:string[]; formats:string[]; openTo:string[]; availability /* label */;
        showRates:boolean; madeWith:boolean; emailConfirmed:Date; reviewed:Date; published:Date;
        founding:boolean; foundedAt:Date },                                                          // L285–289 (no district/country/subcategory/photo)
  socials: { p:'Instagram'|'YouTube'|'Website'; h:string; pub:boolean }[],                           // L290
  links: { id; t:string /* ≤60 */; u:string /* https */; on:boolean }[],                             // L291–295, MAX_LINKS 10
  services: { id; n:string; d:string; from:number /* ₹ */ }[],                                       // L296–300 (single "from", no max)
  audience: { src:string; at:Date; rows:[label:string, value:string][] },                            // L301 (one snapshot)
  work: { id; kind; title; views?:number|null; rec?:Date|null; feat:boolean; cs:boolean; c:colour; collab?:id }[], // L302–308 (no url field stored)
  brands: { id; name; industry; city; source; rel; notes; contacts:{ n; ch; v }[] }[],               // L309–318
  deals: { id; b; title; stage; value:number; services:string; created:Date; last:Date|null; next:Date|null;
           notes; links:{ n; u }[]; collab?:id; lost?:string }[],                                     // L319–328
  logs: { b; d; type; t:string; at:Date }[],                                                         // L329–334
  inbox: { id; brand; industry; city; ask; budget; when; at; status:'New'|'Accepted'|'Declined'|'Reported';
           contact:{ n; ch; v } }[],                                                                 // L335–338
  collabs: { id; b:brandId|null; p:personId|null; deal:id|null; title; value:number; status; brief;
             refs:{ n; u }[]; dels:Deliverable[]; contract:{ st; link };
             usage:{ scope; start:Date; months:number; excl:string; exclUntil:Date|null };
             terms:{ adv:number; days:number }; report:{ d:deliverableTitle; m:metric; v:number; at:Date }[];
             barter:{ item; value:number; received:boolean; at:Date|null } | null }[],                // L339–357 (one barter per collab)
  Deliverable = { id; t; qty; pl; due:Date|null; pub:Date|null; st; rev:number; rmax:number; link:string; notes:{ t; at }[] },
  invoices: { id; no:string; c:collabId|null; b:brandId|null; client?:string; desc; amt:number /* before GST */;
              gst:0|18; tds:number /* % */; issued:Date; due:Date; pays:{ a:number; at:Date; mode }[];
              rem:{ at:Date; ch:'Copied' }[] }[],                                                    // L358–363
  invSeq:number,                                                                                     // L364 (17 sample, 1 fresh)
  expenses: { id; d:Date; t; a:number; c:collabId|null }[],                                          // L365
  tasks: { id; t; due:Date|null; done:boolean }[],                                                   // L366
  plan: { id; t; st; pl; date:Date|null; cap; ref; c:collabId|null; inPortfolio?:boolean }[],         // L367–374
  people: { id; slug; name; ini; cat; city; state; langs; plat; formats; open:boolean; headline; c; joined }[], // L375–388 (12)
  conn: { connected:id[]; incoming:{ id; from; at; note }[]; outgoing:{ id; to; at; note }[]; saved:id[]; blocked:id[] }, // L389
  creq: { id; dir:'in'|'out'; who; type; idea; when; budget; status; at; collab?:id }[],              // L390–393
  notif: { id; t; b; at; read:boolean; to:routeKey }[],                                              // L394–398
  feedback: { k; m; ok:boolean; page:string; at }[],                                                 // L399
  views: number[90],                                                                                 // L400 synthetic
  setup: { shared; call; hidden; celebrated },                                                       // L401
  notifyMe: { opps:boolean; automations:boolean },                                                   // L402
  set: { followDays:3; payDays:15; prefix:'AC-'|'INV-'; gstReg:boolean;
         pay:{ upi; holder; bank; acct; ifsc; pan; gstin } },                                        // L403
  vis: Record<VisibilityLabel, boolean>,                                                             // L404–407
  notify: Record<NotificationTypeLabel, [email:boolean, inApp:boolean]>,                             // L408 — index 0 = Email, 1 = In the app (L1518)
  ui: { tf:'week'; dv:'board'; df:'active'; bq; cf:'active'; ctab:'overview'; mt:'inv'; ptab:'edit'; device:'m';
        wf:'All'; st:'account'; nf:'All'; dq; dcat; dcity; dlang; dplat; dopen:false; dsort:'new'; dshow:6;
        ntab:'conn'; rtab:'in'; pv:'board'; calM:0; ap:30 } }                                        // L409–410 (UI state, not API)
```
`makeFresh()` (L414–427) is the honest day-one reference: empties links, services, audience rows, work, brands, deals, logs, inbox, collabs, invoices, expenses, tasks, plan, conn, creq; `invSeq=1`, prefix `INV-`; one notification "Welcome to Grovyn! Your profile is live."; `views` = 90 zeros. It **keeps** the 12 invented `people`, `founding:true`, `madeWith:true`, city Raipur, category Food and Culinary (Q13, §2.8).

### 2.5 Forms (complete). All forms are `novalidate`; no field has a `required` attribute; validation is in JS and errors go to `#merr` (modals) or an error toast (inline forms).
| Where (line) | Title / form | Fields (id · label · type · limits · default) | Validation (exact) and effect |
|---|---|---|---|
| taskNew L773 | Add a task | tn1 What needs doing (text) · tn2 Due (date, default today) | "Describe the task." → task; blank date ⇒ undated. Toast "Task added." |
| logEnquiry L782 | Log an enquiry | le1 Brand (text + datalist, find-or-create) · le2 Where it came from (SOURCES minus My pitch, Grovyn enquiry; default Instagram DM) · le3 Budget, if mentioned (₹) (number ≥0) · le4 What they want (placeholder "e.g. 2 Reels for a menu launch") · le5 Paste their message (optional, textarea) | "Add the brand name." → brand (find-or-create, case-insensitive) + deal {stage Talking, value, title=what or "New enquiry", services=what, last=next=now} + activity "Enquiry received" (text = message or "Via <src>"). Toast `Saved. "Reply to <brand>" is on today's list.` (the Today item is actually titled "<brand>: <title>"). |
| setupCall L800 | Book your free setup call | sc1 How would you like to meet? · sc2 Best time · sc3 Phone or WhatsApp number (private, placeholder +91) · sc4 Anything you want help with? (optional) | phone rule as LP — "Add a valid phone or WhatsApp number so we can reach you." Only `setup.call=true` is stored (**fake**). |
| feedbackModal L815 | Send feedback | fb1 What kind? · fb2 Your message (textarea **maxlength 1500**) · checkbox "The Grovyn team can contact me about this" (checked) · note "We'll also note the page you were on: <route title or 'Application status'>." | <5 chars — "Write a few words so we understand." In-memory only (**fake**, toast "…(sample)"). |
| enq-decline L1733 | Decline <brand> | ed1 Reason (optional, private) (select, default "Not available on those dates") | Status Declined, toast "Declined." **Reason discarded.** |
| enq-accept L1718 | (no modal) | — | Brand find-or-create (source Grovyn enquiry, fills industry/city, adds contact), deal {stage Talking, value 0, title/services = ask, notes "Budget: … · When: …", next today}, activity "Enquiry accepted". Toast "Accepted. <brand>'s contact details are now in Brands. Reply today." |
| reportModal L1545 | Report <name> | rr1 Reason · rr2 Details (optional, textarea, no maxlength) · checkbox "Also block them" | Toast "Report sent. Thank you." **Nothing stored**; for people, "Also block them" calls `blockPerson`. Copy: "The other side is not told who reported them." |
| vDeals quick-add L851 | Lead column | `#qa-lead` "Brand to pitch" + Add (Enter works) | Deal {stage Lead, title "Pitch", next today+followDays}. Toast "Lead added." |
| dealNew L890 | New deal | nd1 Brand (datalist) · nd2 Stage (ACTIVE, default Lead) · nd3 Follow up on (date, default today+followDays) · nd4 Deal or idea · nd5 Value (₹, optional, ≥0) | "Add the brand name." → find-or-create (source My pitch); `last` = null for Lead else now. Toast "Deal added." |
| dealDrawer L866 | form `deal` | dd1 Stage (ACTIVE; disabled and single option when Won/Lost) · dd2 Next follow-up (date) · dd3 Deal title · dd4 Value (₹) · dd5 What you are offering · dd6 Notes (private, textarea) | Save → toast "Saved." Stage changes write **no** activity. |
| dealDrawer L882 | form `int` "Log a conversation" (open deals only) | li1 Type (6 activity types, default Message) · li2 Next follow-up (date, default today+followDays) · li3 What happened (placeholder "e.g. Sent rate card on WhatsApp") | "Write a short note about what happened." → activity, `last=now`, `next=li2`; Lead→Pitched; "They replied" moves Pitched→Talking. Toast "Logged." |
| dealDrawer L885 | Proposals and links | `#dl-n` Name · `#dl-u` https:// | `^https?://` (http accepted, message says https) — "Add a name and a full link starting with https://". No limit. |
| d-lost L1769 | Mark as lost | lr Why? (private) (select, default No reply) | Stage Lost, `lost`=reason, `next`=null, activity "Lost". No toast. |
| d-reopen L1778 | (button "Reopen") | — | Stage Talking, next today, lost cleared. No activity, no toast. |
| wonModal L905 | Confirm the deal: <brand> | w1 Agreed fee (₹, before GST) (default deal value) · w2 Collaboration name (default title) · w3 Deliverables, one per line (e.g. "2 x Reel") (prefilled by splitting `services` on `,` / ` and `) · w4 First submission due (default today+7) · w5 Publish by (optional) · w6 Advance (default 50%) · w7 Pay within (days) (default payDays) · w8 Usage rights (default "Organic on their pages") · w9 For how many months (default 3) · w10 Barter or products, if any · w11 Approximate barter value (₹) · checkbox "Create the advance invoice now" (checked) | Empty fee — "Add the agreed fee. Use 0 if it is barter only."; fee 0 without barter — "For a barter-only deal, add what you will receive." Effect in §2.7 "Win". Toast "Deal won! Collaboration created." + confetti; opens collab drawer on Deliverables. |
| brand-new L1781 | Add a brand | nb1 Brand · nb2 Industry · nb3 City · nb4 How you met (SOURCES, default My pitch) | "Add the brand name." / "You already have <name>." (case-insensitive). Toast "Brand added." |
| brandDrawer L963 | form `brand` | b1 Relationship (REL) · b2 How you met (SOURCES) · b3 Industry · b4 City · b5 Notes (private) | Toast "Saved." |
| brandDrawer L969 | form `contact` | n "Name and role" · ch (WhatsApp default, Email, Phone, Instagram) · v "Number, email or handle" | "Add a name and a number, email or handle." No format check; no edit/delete. |
| collabDrawer Brief | co0 Status (select CSTATUS, immediate) + form `c-over` | co1 Brief (textarea) · co2 Agreement (CONTRACT) · co3 Agreement link (no validation) | Completed → confetti + "Collaboration complete. Well done!", else "Status updated." Cancel only via this select, no confirmation. |
| collabDrawer Brief | References | `#cr-n` Name · `#cr-u` https:// | same rule as deal links. |
| collabDrawer Deliverables | per deliverable: status select (DSTATUS, immediate, no guard) · link `#lk-<id>` "Link to draft or published post" + "Save link" · "Log change request" | form `del-add`: da1 What · da2 How many (≥1, default 1) · da3 Submit by · da4 Publish on · da5 Platform (PLATFORMS) · da6 Revisions included (≥0, default 1) | Status: Not started → In production when leaving To do; all Published + fee → "All published. Time to invoice the balance." Link: `^https?://` or empty. Add: "Describe the deliverable." **Published does not require a link** (spec requires; ADR-009). |
| del-rev L1805 | Log a change request: <title> | rv1 What did they ask for? Copy "Revisions used: X of Y agreed." + beyond-limit warning when rev ≥ rmax | "Write what they asked for." → rev+1, status Changes requested, note; collab Waiting on brand → In production. No toast. |
| collabDrawer Rights and terms | form `c-terms` | ct1 What the brand can use the content for · ct2 Rights start (date) · ct3 Months (0–120) · ct4 Exclusivity (text, default "None") · ct5 Exclusive until (date) · ct6 Advance (%) (0–100) · ct7 Pay within (days) (≥0) | Clamped; empty start keeps old. Toast "Saved." |
| barterForm L1001 | Barter or products received | bt1 What you received · bt2 Approximate value (₹) · checkbox "I have received it" · note "Barter can count as income for tax. Check with your CA." | "Add what you received, or use Remove." Remove has no confirmation. |
| invNew L1167 | New invoice | in1 Client (brands + "Other client") · in2 Other client name · in3 Collaboration (optional) · in4 Description (default collab title) · in5 Amount before GST (₹) (≥1, default un-invoiced amount) · in6 Due date (default today + collab pay days or payDays) · in7 GST · in8 TDS the client deducts (%) (0–30, step 0.1, default 0) · tip if no payment details | "Choose a client or type their name." / "Add a description." / "Add the amount." / "Add a due date." → **numbered immediately** (no draft). Toast "Invoice <no> created." No over-invoicing check. |
| recordPayment L1189 | Record a payment: <no> | rp-a Amount received (₹) (≥1, default balance) · rp-d Received on (default today) · rp-m How (default UPI) · help "Check the money has reached your bank before recording it. Part payments are fine." | "Add the amount received." / "That is more than the balance of ₹X." Full → confetti "Fully paid. Nicely done!", else "Recorded. ₹X still to come." No TDS field; no edit/delete. |
| reminder L1204 | Payment reminder | read-only text + "Copy" + "Done"; "Last reminded <rel>." | Copy logs `{at, ch:'Copied'}` (logged on copy, not on send). Note "Grovyn does not send messages yet…". |
| exp-new L1851 | Add expense | ex1 What for · ex2 Amount (₹) (≥1) · ex3 Collaboration (None + collabs) | "Add a description and amount." Date is always today; no edit/delete; no toast. |
| planModal L1085 | New idea / Edit content | pl1 Title · pl2 Stage (PSTAGES) · pl3 Platform (PLATFORMS) · pl4 Publish date · pl5 For a brand collaboration (optional) · pl6 Caption draft · pl7 Reference link (no validation, placeholder "Inspiration, script, drive folder") · edit mode: "Delete" (no confirm) · Published + not in portfolio: "Add to portfolio" | "Add a title." Toast "Published! Open it to add it to your portfolio." or "Saved." |
| vPlanner quick-add L1841 | Ideas column | `#qa-idea` "New idea" | Ideas/Instagram item. No toast. |
| connectModal L1299 | Connect with <name> | cm1 Add a note (optional) (textarea **maxlength 200**) · "You can send up to 20 connection requests a day." | Outgoing request; toast "Request sent to <name>." Limit not enforced. |
| collabReqModal L1308 | Collaboration request to <name> | cq1 What kind of collaboration? (CTYPES, default first) · cq2 Your idea (textarea **maxlength 600**) · cq3 When (placeholder "e.g. Next month"; empty ⇒ "Flexible") · cq4 Budget (BUDGETS, default first) | idea < 10 — "Describe your idea in a sentence or two." Toast "Collaboration request sent." |
| creq-accept L1874 | Accept <name>'s idea | checkbox "Track it as a collaboration in my workspace" (checked) | Status Accepted, **adds a connection automatically** (Q24), optional trackCreq. |
| vProfile Edit L1422 | Your profile (live-bound, no Save button) | p1 Display name (maxlength 60) · p2 Headline (120) · p3 About (1500) · p4 Availability · Open to (checkboxes) · Formats (checkboxes) | Writes on every keystroke. **No fields for photo, cover, category, subcategory, city/district/state/country, languages, socials, slug** (slug is in Settings) — Q23. |
| vProfile Links L1395 | form `link-add` | lk1 Button text (maxlength 60) · lk2 Link (https) · help for WhatsApp `https://wa.me/<number>` | "Add the button text." / "Use a full link starting with https://" (`HTTPS` L234 = `/^https:\/\/[^\s.]+\.\S+/`) / "You can add up to 10 links." Toggle on/off, move up/down, delete (confirm). |
| vProfile Services L1412 | toggle "Show starting prices publicly" (off default) + form `svc` | sv1 Service · sv2 Starting price (₹) (≥0) · sv3 What is included | "Name the service." Delete without confirm. Toasts "Starting prices are now public." / "Rates are private." |
| vProfile Audience L1417 | form `aud` | au1 One per line, as "Label: value" (textarea) · au2 Where these came from · au3 Recorded on (date) | Parses `label: value` lines (first colon). No validation. Toast "Saved." |
| vProfile Visibility L1404 | 8 switches (labels = keys of `S.vis`) | — | Toast "Saved." each. |
| workNew L1532 | Add work | wk1 Type (default Reel) · wk3 Link (placeholder "https://instagram.com/reel/...") · wk4 Title (maxlength 100) · wk5 Views (optional, ≥0) · wk6 Recorded on (date) · checkbox Feature this (checked if <3 featured) | "Add a full link starting with https:// and a title." (`^https?://`) / "Add the date you recorded the views." Feature capped at 6 ("You can feature up to 6 pieces."). The URL is **not stored** on the work item. |
| vKit L1460 | toggle "Show "Made with Grovyn"" | — | — |
| vAutomations L1125 | form `auto-survey` "Help us build it: what would save you the most time?" | `o[]` checkboxes (5) · au9 Tell us more (optional) | "Pick at least one option or tell us more." Toast "Thank you!…" **Nothing stored.** |
| vSettings Account L1510 | Account | s1 Full name · s2 Email (disabled) · s3 Phone (private) · s4 Profile link (slug) · "Save" · "Change password" | Both buttons `data-act="fake"` → "Saved (sample)." **Nothing saved.** |
| vSettings Invoicing L1512 | form `invset` "These appear on your invoices… Never shown on your public profile." | iv1 Invoice prefix · iv2 Payment terms (days) (≥0) · iv5 UPI ID ("yourname@bank") · iv6 Name on your account · iv7 Bank name · iv8 Account number · iv9 IFSC (maxlength 11) · iv3 PAN (maxlength 10) · iv4 GSTIN, if registered (maxlength 15) · checkbox "I am GST-registered" · note "In the live product these are stored encrypted. Check GST and TDS with your CA." | UPI `/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/` "That UPI ID does not look right. It should look like name@bank." · account `/^\d{9,18}$/` "Account number should be 9 to 18 digits." · IFSC (required when account set) `/^[A-Z]{4}0[A-Z0-9]{6}$/` "Add a valid 11-character IFSC for bank transfers." · PAN `/^[A-Z]{5}[0-9]{4}[A-Z]$/` "PAN should look like ABCDE1234F." · GSTIN `/^[0-9]{2}[A-Z0-9]{13}$/` "GSTIN should be 15 characters." Defaults on blank: prefix `INV-`, payDays 15. |
| vSettings Notifications L1518 | form `remset` + table | rm1 Default follow-up after (days) (1–30, default 3) · table Event / Email / In the app | Toast "Saved." per toggle. |
| vSettings Your data L1519 | buttons | "Export everything (CSV)" · "Request a correction" · "Delete my account" (confirm "Request deletion of your account and data?") | Export downloads `grovyn-export-sample.csv`; the two requests toast "Request sent (sample)." (**fake**). |
| vGate changes L669 | Update your application | rs1–rs4 (§2.1) | §2.1 |

### 2.6 Screens, tabs, lists and actions
- **Today** (`vToday` L724). Day one (`isDayOne` = no work, deals, collabs) shows `welcomeCard` (3 steps: Build your profile [strength ≥60], Add your best work [≥3 featured], Share your link) instead of the hello card. Otherwise hello card "<greeting>, <first name> · <date>", "<n> thing(s) need you today." / "Nothing urgent today.", motto "Dikho. Judo. Kamao.", buttons Log an enquiry / Add a task; money strip (only if `hasMoney`): Received this month · Outstanding · Overdue · Won, not yet invoiced.
  "What needs you": segment `tf` = focus "Today" · week "This week" (default) · all "Everything". Groups: Overdue · Today · New for you (network kinds) · Next 7 days (week, all) · Later (all only) · Waiting on brands (undated, also catches undated manual tasks). Rows show kind badge, title, sub, when-label (New / relative date / Waiting) and actions; manual tasks have a done checkbox. Empty: day one "Your list is empty for now." / "When a brand messages you, a deadline comes up or a payment is due, it shows here automatically." + "Add your first task"; otherwise "You are all caught up." / "Follow-ups, deadlines, payments, enquiries and requests appear here automatically."
  Side cards: `setupCard` "Your founding setup" (5 items, progress "n of 5", Hide when done, real state only for deals; see §2.8); profile card (strength bar "<p>% complete", 30-day views/portfolio views/shares with "Sample numbers…", or "No views yet…"); network card (Connections, Requests to answer, Saved creators; empty "Find photographers, editors and creators near you to work with."); active collaborations card ("<name> · <done> of <n> approved").
- **Deals** (`vDeals` L838). Header buttons Log an enquiry / New deal. `enquiryInbox` card (only if New enquiries; no empty state): "New brand enquiries <n>", "Reviewed by the Grovyn team. The brand's contact details are shared with you only if you accept.", cards with brand, time, industry · city, ask, badges budget / when / "Reviewed by Grovyn", Accept / Decline / Report. Filter `df`: active "Active <n>" (default) · won "Won" · lost "Lost" · all "All". View `dv`: board (default) / list. Board columns follow the filter; header "Stage · count" + summed value; cards show brand, "Grovyn" badge if brand source is Grovyn enquiry, title, value, follow-up badge; Lead column quick-add; empty column "Empty". List columns: Brand and deal · Stage · Last contact · Next · Value; empty "Nothing here.". No search, sort or pagination. Empty banner "No deals yet. Add brands you want to pitch in **Lead**, or log an enquiry when a brand messages you."
  Deal drawer: banners (routed by Grovyn + "Report it"; Lost + "Reopen"; Won + "Open collaboration"), form, Mark as won / Mark as lost, Log a conversation, Message templates (Pitch / Follow-up / Quote, copy only — text in §2.7), Proposals and links, History (newest first, "Nothing logged yet.").
- **Brands** (`vBrands` L944). Search `#bq` "Search brands" (name + industry + city). Columns: Brand (industry · city) · Relationship · Open deals · Collaborations · Last contact · Paid you. Empty: "No brands match." or "No brands yet." / "Brands appear here when you log an enquiry or add a deal." + Log an enquiry. Drawer: "Paid you ₹X" / "Outstanding ₹Y" badges, edit form, Contacts (+ add), Deals, Collaborations, History, "New deal".
- **Collaborations** (`vCollabs` L989). Segment `cf`: active "Active" · done "Completed" (Completed + Cancelled) · rights "Usage rights". List rows: title, "₹paid of ₹value" or badge "Creator collaboration"/"Barter only", "+ barter ₹X", "<with> · status", step tracker `cSteps` (Submitted → Approved → Published → Invoiced → Paid). Rights table: With · What they can use it for · Rights end · Status (brand collabs only, not Cancelled). Empty: "Nothing completed yet." / "No active collaborations." / "Won deals and accepted creator collaborations appear here." + "Go to Deals"; rights "No usage rights to track yet.".
  Drawer (L1006) header "COLLABORATION · <with>" + Brand/Creator button + steps; tabs `ctab`: overview "Brief" · dels "Deliverables" · terms "Rights and terms" · money "Money and barter". Money tab KPIs: Agreed fee (Before GST) · Invoiced ("₹X not invoiced") · Received ("After TDS") · Barter; buttons "Invoice the <adv>% advance" (only if adv>0, fee>0 and no invoice description matches /advance/i) and "Invoice ₹<un-invoiced>"; invoice list "Due <d> · received ₹X of ₹net" + Record payment; barter form. **There is no campaign-report metric form**; `report[]` is seed data shown only in the media kit.
- **Content planner** (`vPlanner` L1049). Header "New idea". Card "Publishing next" (deliverable publish dates ≥ today not Published + Scheduled items ≥ today, first 6, badges Brand/Yours; empty "Nothing scheduled yet." / "Schedule an idea or a brand deliverable and it shows up here."). Segment `pv`: board "Board" / cal "Calendar". Board columns = PSTAGES ("Stage · count"); card badges platform, Brand, In portfolio, relative date (red if past and not Published). Calendar `calHTML` L1065: Monday-first month grid, ← / Today / →, events: your content, "Due: <deliverable>", "Publish: <deliverable>"; legend Your content / Brand deadline / Publish date. Stage changes only via the modal (no drag).
- **Opportunities** (`vOpps` L1119): "Real brand opportunities, reviewed by the Grovyn team before they reach you." Panel "Opportunities are coming soon", 3 bullets, "Notify me when it opens" ↔ "We'll notify you", footer "Until then, brand enquiries reviewed by Grovyn arrive in Deals."
- **Instagram automations** (`vAutomations` L1125): "Instagram Automations are coming soon", Notify me, survey (§2.5).
- **Money** (`vMoney` L1140). Header "Invoices, payments, barter and expenses. Grovyn keeps your records. It does not move money." + New invoice. Banner when no UPI and no account: "Add your UPI ID or bank details so every invoice shows how to pay you, with a UPI QR code." → Settings › Invoicing. KPIs (§2.7). Segment `mt`: inv "Invoices" (default) · barter "Barter" · exp "Expenses". Invoices columns: Invoice (no + desc) · Client · Total · TDS · Received · Balance · Due · Status · actions (Record payment, Reminder when balance > 0; view icon); newest first; footnote "Balance is what you should receive after any TDS. Check GST and TDS with your CA." Barter columns: From · What you received · Approx. value · Status (+ Mark received / not received, Open). Expenses columns: Date · What for · Collaboration · Amount. Empty states: whole page "No money records yet." / "Create your first invoice when a deal is confirmed, or add an expense. Barter you receive is tracked here too."; "No invoices yet."; "No barter recorded." / "When a brand pays with products, stays or meals…"; "No expenses yet.". No filters, search, period summary or CSV here.
  Invoice view (`invView` L1237): creator name, "display · city", PAN and GSTIN if set; INVOICE no, Issued, Due; Bill to; rows description/amount, GST, Invoice total, Less TDS, one row per payment, Balance due; `payBlock` (L1223: bank holder/bank/account (unmasked)/IFSC, UPI QR + UPI ID + "Pay on this phone" `upi://` link, "Payment goes directly to <name>. Grovyn does not process payments."); "Download PDF" = `window.print()` with `body.pi`.
- **Discover creators** (`vDiscover` L1273). Header link "Open the public directory". Search `#dq` "Search by name, niche, city or handle" (name + slug + category + headline + city). Filters: dcat "Any category" · dcity "Any city" · dlang "Any language" · dplat "Any platform" · checkbox dopen "Open to collaborations" (options derived from data); chips + "Clear all". Sort `dsort`: new "Recently joined" (default) · name "Name A to Z". Shows 6, "Show more (N more)" +6. Card: cover, initials, Save/Saved, name, "category · city[, state]", headline, platform badges, "Open to collaborations", connect button states (Connected (disabled) / Requested (disabled) / Accept request / Connect) + View. Empty "No creators match these filters." / "Try fewer filters, or invite a creator you know." Footnote "In the live product, search and filters run on the server and only show approved, published profiles." Person drawer: headline, Languages, Platforms "(added by creator)", Formats, Collaborations Open/Not right now, On Grovyn since; Connect, Request a collaboration (if open), Save, Public profile, Report, Block.
- **My network** (`vNetwork` L1321). Tabs `ntab`: conn "Connections <n>" · req "Requests <n incoming>" (sections Received with Accept/Decline and Sent with Cancel) · saved "Saved <n>" · blocked "Blocked". Actions: View, Collaborate, Remove (confirm "Remove this connection?"), Accept ("Connected with <name>."), Decline ("Declined. They are not told."), Cancel ("Request cancelled."), Unblock (no confirm). Empty: "No connections yet." / "Find creators to connect with."; "No requests waiting." / "Nothing sent."; "No saved creators." / "Save creators you might want to work with later."; "You have not blocked anyone. Blocked people cannot see your requests or send you new ones." Block (confirm "Block <name>? They will not be able to send you requests.") removes connection, saved, incoming and outgoing requests and cancels pending collab requests (`blockPerson` L1549).
- **Collaboration requests** (`vRequests` L1344). Tabs `rtab`: in "Received <pending>" · out "Sent". Card: who, category · city · time, status badge, Type/Idea/When/Budget, actions Accept / Decline / Cancel request / Track as a collaboration / Open collaboration / View profile; footer "Exchange contact details only when you are comfortable. Grovyn never shares your phone or email." Empty "No requests received." / "You have not sent any requests." + Discover.
- **My profile** (`vProfile` L1390). Header "Public at creator.grovyn.in/creators/<slug>…", View public profile, Share. Tabs `ptab`: edit "Edit and preview" · links "Links" · services "Services and rates" · aud "Audience" · vis "Visibility and trust". Edit tab: form + "Profile strength" list + live preview (`pp` L1372) with device toggle Mobile / Desktop. Preview buttons "Send an enquiry", "Connect", "Share" are **dead** (no action). Visibility tab: 8 switches, note "Your email, phone, PAN, bank details, invoices, deals and brand contacts are never public.", "What Grovyn has checked" (Email confirmed; Profile reviewed before publishing; one row per social with badge **"Not verified"** ⚠P Q19; "Account ownership checks come later. Grovyn will never claim follower counts are verified." ⚠P).
- **Portfolio** (`vPortfolio` L1433). Filter `wf`: All · Featured n/6 · Case studies · Reels · Photos · YouTube (no "Link" filter). Card: tile, ★ if featured, "<views> views · self-reported, <date>" or "No figures", "· case study"; actions Feature/Unfeature, Case study / Not a case study (only for items linked to a collaboration), move earlier/later, remove (confirm). Empty "Add your first piece of work." / "Link your best Instagram Reels, YouTube videos or photos. Feature 3 to start." Footer "Grovyn shows links and supported embeds. Figures you add are always labelled self-reported with the date you recorded them."
- **Media kit** (`vKit` L1460, `kit` L1447). Toolbar Download PDF (print `body.pk`), Share profile link, Made with Grovyn toggle. Content: name, category · city, Founding badge (gated), headline, about, Audience (**not gated by "Show audience figures"**, "Self-reported on <date>. Not verified." ⚠P), Services (prices only if showRates, else "Rates on request."), Brand work (case studies + campaign metrics "(self-reported, <date>)"), Selected work table (Piece / Format / Figures) + "All figures are self-reported by the creator on the dates shown.", "Profile and enquiries: creator.grovyn.in/creators/<slug>", footer "Made with Grovyn · creator.grovyn.in". No share-token link or revoke.
- **Insights** (`vInsights` L1474). Card "Your Grovyn profile" badge "Grovyn-tracked · sample numbers until launch"; period `ap`: **7 / 30 (default) / 90 days**; KPIs Profile views · Portfolio views · Shares · Enquiry button clicks (§2.7, fabricated ⚠P Q17); line chart (`lineSVG` L1466) or "No views yet…"; "Where visitors came from" (hard-coded split ⚠P) or "Appears once people visit your profile."; "Your business" badge "From your records" (Win rate, Average deal, Days to get paid, Open pipeline, Barter received); "Received by month" (last 6 months); Audience card "Self-reported" + "Update audience figures"; "Connected accounts" badge "Not available yet".
- **Notifications** (`vNotif` L1500). "Mark all as read"; filter `nf`: All / Unread; item: New/Read badge, title, body, relative time; click marks read and navigates to `to`. Empty "You are all caught up.".
- **Settings** (`vSettings` L1506). Tabs `st`: account "Account" · inv "Invoicing and payments" · notify "Notifications" · data "Your data" · later "Coming next". Account also shows "Founding Creator" card ("You joined in the founding batch on <date>…", setup call, feedback). Coming next lists Instagram Automations (Coming soon), Opportunities from brands (Coming soon), Connected Instagram and YouTube figures (Later, needs platform approval), Reminders sent from Grovyn by WhatsApp (Later); **no voting control** — interest is captured by the Notify me toggles and the automations survey; card "Help decide what comes next" with Send feedback and "You have sent N message(s)." No timezone, currency, sign out, sessions or email change UI.

### 2.7 Derived numbers (UI formulas; the server must reproduce or replace consciously)
- **Invoice** (L437–442, rupees, `Math.round`): `total = amt + round(amt·gst/100)`; `tds = round(amt·tds%/100)` (on the **pre-GST** amount); `net = total − tds`; `paid = Σ pays.a`; `balance = max(0, net − paid)`. Status order: balance 0 → **Paid**; `dd(due) < 0` → **Overdue**; paid > 0 → **Part-paid**; else **Due**.
- **Invoice number** (`createInvoice` L1134): `(prefix || 'INV-') + String(invSeq++).padStart(4,'0')`, one counter per creator, never resets, assigned at creation. Conflicts with FY numbering (Q6) and with DRAFT/ISSUE (Q25).
- **Collaboration**: `invoiced = Σ invoice.amt` (pre-GST); `uninvoiced = Cancelled ? 0 : max(0, value − invoiced)`; `paid = Σ invoice paid`. Steps: Submitted = every deliverable past To do/In progress; Approved = all Approved/Published; Published = all Published; Invoiced = value 0 or invoiced ≥ value; Paid = value 0 or (invoiced and Σ balance = 0).
- **Money KPIs** (`moneyNow` L465): Received this month = Σ payments with `at` in the current calendar month (label "Payments you recorded"); Overdue = Σ balance of Overdue invoices; Outstanding = Σ balance of all non-overdue invoices (label says "Invoiced, not yet due" but Part-paid counts too); Won, not invoiced = Σ collab `uninvoiced` (pre-GST); Barter received = Σ value of received barter.
- **Brand**: Paid you = Σ paid of its invoices; Outstanding = Σ balance; Open deals = active-stage deals; Last contact = max activity `at` for the brand (**activity log only**, `deal.last` ignored).
- **Usage rights** (L451–458): `end = start + months × 30 days` (**server: calendar months**); status Starts <date> (now < start) · Expired (end < now) · Ending soon (end − now < 45 days) · Active. Today task "Rights ending" when Ending soon, due = end − 30 days. Win sets `start = publishBy || firstDue || today`.
- **Win** (`wonModal` L920–940): each line of w3 matches `/^(\d+)\s*[x×]\s*(.+)$/i` → `{title: m[2], qty: Number(m[1])}` else `{title: line, qty: 1}`; every deliverable gets platform Instagram, due = w4, publish-by = w5, status To do, revision limit 1; no lines ⇒ one "First deliverable". Collab {status Not started, contract Not discussed, usage {scope w8, months w9, exclusivity "None"}, terms {adv w6, days w7}, barter from w10/w11 (received false)}. Deal → Won, value = fee, next = null; brand relationship → Active; activity "Won" "Confirmed at ₹X[ plus <item>]". Advance invoice if checked and adv > 0 and fee > 0: amount = `round(fee·adv/100)`, description "<title>: <adv>% advance", due = today + pay days.
- **Track collab request** (`trackCreq` L1359): collab {partner = person, title "<type> with <name>", value 0, brief = idea, one deliverable = type, due today+14, revision limit 0, usage "Shared between both creators" months 0, terms 0/0}.
- **Today tasks** (`allTasks` L496–534), push order: (1) New enquiries — "Brand enquiry", due = received at, Accept/Decline; (2) active-stage deals with `next` — "Follow up", "Done, remind me in <followDays> days" (`log-fu`: last = now, next = today + followDays, Lead → Pitched, activity "Follow-up"); (3) per non-cancelled collab: deliverables To do / In progress / Changes requested with due ("Deliverable" or "Revision"), Approved with publish date ("Publish"), Submitted ("Waiting", undated), Completed with uninvoiced > 0 ("Invoice", due today), rights Ending soon; (4) dated content items not Published ("Content"); (5) invoices with balance > 0 ("Payment due"/"Payment overdue", due = invoice due); (6) incoming connection requests; (7) pending incoming collab requests ("Respond"); (8) manual tasks not done. Buckets in §2.6 use `dd()` against the browser's local date (**server: creator timezone**).
- **Profile strength** (`strength` L683, 8 checks, `p = round(passed/8·100)`): Profile photo (**always true** ⚠), Headline set, About > 40 chars, ≥3 featured, ≥1 service, ≥1 link on, ≥1 case study, audience rows > 0 (date not checked).
- **Founding setup** (`setupItems` L688): Complete your profile (strength 100) · Feature 3 pieces of your best work · Share your profile link (`setup.shared`, client flag) · Add your first brand or deal (deals > 0) · Book your free setup call (`setup.call`). All done → confetti + "You're all set up. Welcome to the founding batch!"
- **Insights** (L1474–1484): views = last `ap` days of `S.views` (synthetic: `round(22 + v·0.42 + ((v·37) % 26) + (v % 7 === 5 ? 22 : 0))`, L400); Portfolio views = views × 0.24, Shares = × 0.036, Enquiry clicks = × 0.03 (**fabricated**); referrers fixed 46/22/17/15 % (**fabricated**). Business: win rate = won / (won + lost); average deal = mean won value; days to get paid = mean(last payment − issued) over fully paid invoices; open pipeline = Σ active-stage values; received by month = Σ payments per month, last 6 months. Today profile card uses 30-day views × 0.24 / × 0.036 (`profileStats` L471).
- **Message templates** (`TPL` L861): Pitch "Hi <brand> team, I am <me.name>, a creator from <city>. I would love to create <services or 'content'> for you. My work: <public link>" · Follow-up "Hi <brand> team, following up on my message about <services or 'a collaboration'>. Happy to adjust the plan to fit your goals." · Quote "Thanks for your interest! For <services or 'this work'> my fee is <value or '[fee]'>. Payment: 50% advance, 50% on publishing." (client-side only; no private data beyond the creator's own name/city/fee).
- **Reminder text** (L1206): "Hi <client> team, a gentle reminder that invoice <no> for ₹<balance> was due on <date>." (overdue) or "…a reminder that invoice <no> for ₹<balance> is due on <date>." + " You can pay by UPI to <upi>." if set + " Please let me know if you need anything. Thank you!"
- **UPI link** (L1213): `upi://pay?pa=<upi>&pn=<holder or name>&am=<balance.toFixed(2)>&cu=INR&tn=Invoice <no>`; QR from `qrcode-generator@1.4.4` CDN (L13), `qrcode(0,'M')`.
- **CSV export** (L1913): header `type,with,title,stage_or_status,value_inr`; rows deals, collaborations, invoices (status label, total), barter, content.

### 2.8 Mock data and fake-success points to remove (file + line)
| What | Where | Shape / behaviour |
|---|---|---|
| Sample state | WS L279–411 `makeSample()` | whole `S` (§2.4): invented brands, deals, invoices, 12 creators, notifications, audience figures |
| Day-one state | WS L414–427 `makeFresh()` | keeps 12 invented `people`, `founding:true`, welcome notification "Your profile is live." |
| Synthetic views | WS L400, L471–474, L1474–1484 | fabricated series and ×0.24/×0.036/×0.03 ratios, fixed referrer split |
| Prototype switches | WS L170–174, L1933–1951 | `#pmode`, `#pacct` |
| Fake buttons | WS L1510 `data-act="fake"` (Save, Change password), L1706 `fake-signout`, L1920 `dreq` | toast "(sample)" only |
| Toasts without a stored write | setup call L811, feedback L826, decline reason L1736, reports L1548, automations survey L1651, gate resubmit link/note L1656 | see §2.5 |
| Hard-coded "Public" badge | WS L562, L755 | ignores real profile status/visibility |
| Always-true check | WS L685 "Profile photo" | no photo exists |
| Export filename | WS L1916 `grovyn-export-sample.csv` | |
| Directory link | WS L233 `DIRECTORY = 'grovyn-creators-directory.html'` | becomes `/creators` |
| Confetti | WS L484, called at L700, L938, L1199, L1688 | cosmetic; keep only after a real 2xx |
| Word "verified" ⚠P | WS L1385 "Not verified by Grovyn.", L1408 "…not an endorsement or a verified badge.", L1409 badge "Not verified", L1410 "…follower counts are verified.", L1453 "Not verified." | Q19 |

---

## 3. Public directory (DIR)

### 3.1 Routes and URL state (`parseHash` L159, `render` L302)
- `#/?<query>` directory (any unknown path also renders the directory; no 404) · `#/c/<slug>` profile · `#/shortlist`.
- Query (`writeQuery` L165, `history.replaceState`): `q`; one key per filter, **multiple values joined with `|`**; `rmin`, `rmax` (rupees); `sort` only when not `new`. `shown` (paging) is not in the URL. Values are **display labels**, not slugs (the landing finder sends the same labels).
- Viewer switch `#as` (L90–93): `visitor` "A brand or visitor" / `creator` "A signed-in creator" — demo only; in production derived from the session. "Join as a creator" (L95) only toasts.
- Prototype banner (L86): "Design prototype. These creators are sample profiles, not real people. Enquiries and requests are not sent."

### 3.2 Filters, search, sort, paging
`FIELDS` (L145–148): `cat` Category · `sub` Subcategory · `country` Country · `state` State · `district` District · `city` City · `lang` Language · `plat` Platform · `format` Content format · `type` Collaboration type · `avail` Availability. Options and counts are derived from the sample data (`filterPanel` L208); **counts are static** (computed over all creators, they do not narrow). OR within a field, AND across fields, AND with `q` and rate.
Rate (L189): "Starting rate (public only)", `#rmin` "Min ₹", `#rmax` "Max ₹" (number ≥0, inclusive); creators without a public rate are excluded when either bound is set; help "Only creators who choose to show their rates appear when this is set." Chip "Rate ₹X to ₹Y/any".
Extra controls: category pills sorted by count (`data-act=cat`), Chhattisgarh city quick buttons, chips + "Clear all", mobile "Filters (n)" drawer (Escape closes).
Search (L186): lower-cased substring over name + handle + headline + category + subcategories + city (not about, languages, district, state, formats); 300 ms debounce, Enter applies. No accent folding, Devanagari or Hinglish handling. Suggestions (`suggest` L343): ≥2 chars, up to 8 = categories, cities, then ≤5 creators ("Name · @handle"); picking a category/city sets that filter and clears `q`; picking a creator opens the profile; none → `Press Enter to search for "<v>"`. Mouse-only selection.
Sort (L251): `new` "Recently joined" (default, joined desc) · `updated` "Recently updated" · `name` "Name A to Z". Page size `PAGE = 9`, "Show more (N more)" +9, end text "That is everyone matching your search."
Pristine view (no filters) adds three rows: "Featured by the Grovyn team" (featured), "Open to collaborations" (avail Open + type Creator collaborations, first 6), "Recently joined" (6 newest).
Loading: fake 180 ms skeleton (`update` L312). Empty: "No creators match these filters yet." / "Try removing a filter. Grovyn is growing city by city, so check back soon." + "Clear filters" + "Know a creator who should be here? Invite them" (dead `#/`). Footnote: "Creators are ordered by the option you choose, never by follower count. Only approved, published profiles appear here."

### 3.3 Card (`card` L199)
Cover colour, badge **"Featured by Grovyn"** if featured, first work title on the cover, initials, name, "category · city[, country | , state]", headline, platform badges, "Open to work" / "Limited availability", "From ₹X" if a public rate. Buttons: visitor "☆ Shortlist" / "★ Shortlisted"; creator "☆ Save" / "★ Saved"; "View profile".

### 3.4 Profile `#/c/<slug>` (`viewProfile` L260)
Not found: "This profile is not available." / "It may have been unpublished or the link is wrong." + "Browse creators". Sets `document.title` "<name> · <cat> creator in <city> · Grovyn" and meta description "<headline>. <cat> creator in <city>." (client-side; production does this in SSR).
Sections: back link "All creators", cover, initials, H1 name, "handle · category · subcategories", action bar, headline, badges (location, languages, availability "Open to work" / "Limited availability" / "Not available right now"), **Best work** tiles (kind badge, title, "<n> views · self-reported, <date>" or "No figures shared", link "Open on YouTube|Instagram" — always `https://instagram.com` in the prototype; note "Where a platform allows embeds, the post plays here. Otherwise you see a preview and a link."; empty "This creator has not added work yet."), **Previous collaborations** (if any and `showPast`; "Listed by the creator with their permission."), **About**. Aside "Working with <first name>": Formats, Open to, Platforms, Starting rate ("From ₹X" or "On request"); visitor-only "Send an enquiry" + "Your enquiry goes to the Grovyn team first, then to the creator. Contact details stay private." Aside "About this profile": "Profile reviewed by the Grovyn team on <date>. This is not an endorsement or a verified badge." ⚠P · "Social links (<platforms>) were added by the creator. Grovyn has not verified account ownership." ⚠P · "Views and other figures are self-reported by the creator, with the date they were recorded." · "On Grovyn since <joined> · last updated <updated>." · "Report this profile". No Founding badge on the public profile (WS shows one; Q13).
Actions: own profile (hard-coded `aarohi-cooks`) "Edit my profile" → WS `#profile`; other creator: "Connect" → disabled "Request sent", "Request a collaboration" (only if types include Creator collaborations), "☆ Save"; visitor: "Send an enquiry", "☆ Add to shortlist". "Share" modal (L412): `https://creator.grovyn.in/creators/<slug>`, Copy link, WhatsApp, More (Web Share), OG preview card "How the link looks when shared".

### 3.5 Shortlist `#/shortlist` (`viewShortlist` L293)
`localStorage['grovyn_shortlist']` = JSON array of slugs (L154–155), stays on the device. Floating tray "★ Shortlist (n)" for visitors. Page: "Your shortlist", "Saved on this device. Send one enquiry for everyone here, and the Grovyn team will help you reach them.", "Send an enquiry for N creator(s)", "Clear shortlist" (no confirm). Empty "Your shortlist is empty." / `Tap "Shortlist" on any creator to save them here.`

### 3.6 Enquiry modal (`enquiry(slugs)` L378–410)
Title "Send an enquiry", "About: <names>", "The Grovyn team reviews every enquiry and introduces you to the creators. No account needed."
| Id | name | Label | Rule (exact) |
|---|---|---|---|
| e1 | name | Your name | trim ≥2 — "Add your name." |
| e2 | company | Business or brand | non-empty — "Add your business or brand name." |
| e3 | email | Work email | `^[^@\s]+@[^@\s]+\.[^@\s]+$` — "Add a valid email so the team can reply." |
| e4 | phone | Phone (optional) | not validated |
| e5 | budget | Budget | required — "Choose a budget range." Options: Under ₹25,000 · ₹25,000 to ₹1,00,000 · ₹1,00,000 to ₹5,00,000 · Barter or product exchange · Not sure yet (**no "Above ₹5,00,000"**) |
| e6 | when | When | free text, placeholder "e.g. Before Diwali" (LP uses a 4-option select) |
| e7 | msg | What do you need? | trim ≥20 — "Tell us a little more about what you need (at least 20 characters)." |
| — | website_hp | honeypot | filled → silent no-op |
| — | consent | "I agree that Grovyn may contact me about this enquiry and share it with the creators named above." | required — "Please agree so we can share your enquiry with the creators." No consent version. |
Missing vs LP: city, industry, creatorCategory, website, consentVersion, timeline as an enum (Q22). Comment L404: "Production: POST /api/v1/brand-enquiries with submissionId = sid and creatorSlugs = slugs. Show success only after a 2xx." Today it **always fakes success** after 600 ms with reference `GRV-B-XXXX-XXXX` and "Prototype note: nothing was actually sent." Double-submit guard "Sending…".

### 3.7 Other modals (L447–466)
- Connect: cn1 "Add a note (optional)" maxlength 200, "They can accept or decline. You can send up to 20 requests a day." → fake "Request sent."; note discarded.
- Collaboration request: cr1 "Your idea" maxlength 600, ≥10 ("Describe your idea in a sentence or two."), cr2 "When". **No type or budget field** (WS and SQL003 require type) → fake toast "Request sent. It is in Collaboration requests in your workspace."
- Report: rp1 Reason = Fake or impersonated profile · Stolen content · Misleading figures or claims · Inappropriate content · Something else (first preselected); rp2 "Details (optional)" (no maxlength; SQL003 caps 2000); "The Grovyn team reviews every report." → fake "Report sent. Thank you." **Different list from WS** (Q21). No block action in DIR.

### 3.8 `CREATORS` sample (L128–143) — mock, delete in P8
13 entries (aarohi-cooks, meera-frames, om-films, rahul-eats-cg, neel-in-bastar, kriti-sketches, lata-sings, zoya-styles, arjun-teaches, isha-cooks, dev-edits, sana-podcasts, aisha-dubai). Shape: `{ slug, name, ini, handle, cat, sub[], city, district, state, country, langs[], plat[], formats[], types[], avail:'Open'|'Limited'|'Not available', rate:number|null /* single "from", rupees */, featured, joined, updated, reviewed, headline, about, c, work:{ t, k:'Reel'|'Photo'|'YouTube', v?, at? }[], past:{ b, w }[], showPast }`. Includes invented view counts (184,000 etc.) and "Sample bakery"/"Sample café" brands. No follower counts, testimonials or "verified" flags.

### 3.9 SQL003 (reference only)
Adds to `creator_profiles`: `directory_listed, allow_enquiries, allow_connections, allow_collab_requests, show_past_collabs` (bool, default true), `availability` OPEN|LIMITED|NOT_AVAILABLE, `public_rate_from_inr integer` (rupees — new schema uses paise), `search_vector`. Tables: profile categories (one primary), languages (by code), formats, collab types, `connections` (PENDING|ACCEPTED|DECLINED|CANCELLED|REMOVED, note ≤200, unique active pair via LEAST/GREATEST), `saved_creators`, `collaboration_requests` (type NOT NULL, idea 10–600, timing, budget_note, PENDING|ACCEPTED|DECLINED|CANCELLED, collaboration_id), `blocks` (user level), `reports` (subject PROFILE|CONNECTION_REQUEST|COLLAB_REQUEST|BRAND_ENQUIRY|PORTFOLIO_ITEM, details ≤2000, OPEN|IN_CASE|DISMISSED|ACTIONED, reporter_ip_hash), `featured_creators` (one row per profile, featured_by, reason NOT NULL, starts/ends), `brand_enquiry_creators`. Not encoded: rate limits, cooldowns, `updated_at`, `version`.

---

## 4. Admin panel (ADM)

### 4.1 Shell, roles and permissions
- Routes `ROUTES` (App.tsx L53–170), hash routing, unknown → overview, a route the role cannot see falls back to overview. Groups and nav:

| Group | Key | Title | Permission | Badge |
|---|---|---|---|---|
| Operate | overview | Overview | view | — |
| Operate | review | Review queue | review | SUBMITTED + INFO_REQUESTED with a creator reply (hot) |
| Operate | profiles | Profile checks | review | creators IN_REVIEW or with post-publish edits |
| Operate | creators | Creators | review | — |
| Operate | leads | Brand enquiries | leads | leads NEW (hot) |
| Trust | safety | Trust and safety | safety | cases OPEN · tag "Next" |
| Trust | privacy | Privacy requests | privacy | not COMPLETED |
| Platform | ops | Waiting room | admin | — |
| Platform | email | Emails and alerts | admin | FAILED + BOUNCED + COMPLAINED |
| Platform | audit | Audit log | admin | — |
| Insights | insights | Network insights | admin | tag "Next" |
| Admin | team | Team and roles | super | — |
| Admin | settings | Settings | admin | — |

- Roles (`ROLES`, helpers.ts): SUPER_ADMIN "Super admin", ADMIN "Admin", REVIEWER "Reviewer", LEAD_MANAGER "Lead manager", SUPPORT "Support". Permission map `PERM` (helpers.ts): view = all five · review = SUPER_ADMIN, ADMIN, REVIEWER, SUPPORT · decide = SUPER_ADMIN, ADMIN, REVIEWER · leads = SUPER_ADMIN, ADMIN, LEAD_MANAGER, SUPPORT · leadsW = SUPER_ADMIN, ADMIN, LEAD_MANAGER · safety = SUPER_ADMIN, ADMIN, REVIEWER · privacy, admin, export = SUPER_ADMIN, ADMIN · super = SUPER_ADMIN. A staff member can hold several roles (`StaffMember.roles[]`); effective permissions = union.
- **Step-up re-authentication** (`ReauthModal`, "Confirm it's you": password + 6-digit code, `^\d{6}$`, error "Enter your password and a 6-digit code.") before: creator CSV export, Emergency pause, Suspend creator, safety case with action "Suspend account", Invite staff. Today it checks nothing.
- Top bar: breadcrumb "Console / <title>", "Search Ctrl K" command palette (applications by name/ref/email, creators by name/slug/cid, enquiries by business/ref, cases if `safety`; with no query lists the allowed routes), **"Preview as" role switcher (demo only, remove)**. Sidebar footer hard-coded "Signed in as Neha · MFA on / Idle sessions end after 30 minutes". Banner "Design prototype. Sample data only…". 140 ms skeleton on every route change; no error states anywhere; `DataTable` empty "Nothing here." / "Try a different filter.". All actor names are hard-coded "Neha"; audit IP "ip·current".
- Keyboard (review route only, `decide`): J/K move, M assign to me, S start review, A approve, I request info, R reject, / search; Ctrl/Cmd+K palette; Escape closes drawer/nav.

### 4.2 Types (`types.ts`, verbatim enums)
- `AppStatus` = SUBMITTED | UNDER_REVIEW | INFO_REQUESTED | APPROVED | REJECTED. `ApplicationRecord` {id, ref ("GRV-A-…"), name, email, cat, loc, ig, link, intro, status, at, **verified (= email confirmed)**, assignee, decided, dup, rub: Record<index, boolean>, notes[], hist[], info?: {q, a, at}}.
- `CreatorProfileStatus` = PUBLISHED | IN_REVIEW | DRAFT | CHANGES_REQUESTED | UNPUBLISHED. `UserAccountStatus` = ACTIVE | SUSPENDED. `CreatorRecord` {id, cid ("CR-1001"), name, slug, cat, city, status, appId, featured, user, emailAt, reviewed: {by, at}|null, publishedAt, complete (%), socials: {p, h, ver: {m: method, by, at}|null}[], edits: {f, from, to, at}[], headline, joined, notes[], hist[]}.
- `LeadStatus` = NEW | REVIEWING | CONTACTED | QUALIFIED | IN_DISCUSSION | CONVERTED | CLOSED | NOT_QUALIFIED. `LeadRecord` {id, ref ("GRV-B-…"), biz, domain, industry, cat, loc, budget, cur, timeline, source, contact, email, phone, website, status, owner, follow, at, msg, notes[], routed: {c, at}[], hist[]}.
- `SafetyStatus` = OPEN | INVESTIGATING | ACTION_TAKEN | DISMISSED | APPEALED; `SafetySeverity` = LOW | MEDIUM | HIGH. `SafetyCaseRecord` {id, ref ("TS-0004"), type, sev, subject, reporter, owner, status, at, ev: string[], notes[], decision: {a, r, by, at}|null}.
- `PrivacyRecord` {id, ref ("PR-0003"), type: EXPORT | DELETE | CORRECT, email, at, status: OPEN | IN_PROGRESS | COMPLETED, idCheck, owner, hold, res}.
- `MailRecord` {id, tpl, v, to, status: SENT | FAILED | BOUNCED | COMPLAINED | SKIPPED, at, att, err, rec}. `AuditRecord` {at, actor, action, cat, subject, ip}. `LoginRecord` {who, at, ok, dev}. `StaffMember` {id, name, email, roles[], mfa, last, status: ACTIVE | SUSPENDED, sessions: {dev, at, cur?}[]}.
- `CategoryConfig` {label, active, subs[]}. `LocationConfig` {name, active}.
- **`PlatformSettings` (L238–250)**: `applications, onboarding, waitingRoom` (bool), `maxSessions, perMinute, perHour, batch` (number), **`cooldown`** (days, default 30), **`ageCheck`** (bool, default false), **`profileReview`** (bool, default true).
- Tab keys: `RangeKey` today | 7 | 30 | all · `RqTabKey` NEW | REVIEW | INFO | DONE · `CreatorTabKey` overview | verification | application | history | notes | privacy · `SettingsTabKey` cats | locs | rubric | tpl | pipe | guide | rules.

### 4.3 State machines encoded in helpers.ts
- Review tabs `GROUPS`: NEW = SUBMITTED · REVIEW = UNDER_REVIEW · INFO = INFO_REQUESTED · DONE = APPROVED + REJECTED. Sorting oldest first (DONE newest first).
- `NEXT_APP`: SUBMITTED → UNDER_REVIEW, APPROVED, INFO_REQUESTED, REJECTED · UNDER_REVIEW → APPROVED, INFO_REQUESTED, REJECTED · INFO_REQUESTED → UNDER_REVIEW, REJECTED · REJECTED → UNDER_REVIEW (reconsideration) · APPROVED → none. **Approval is blocked until the applicant's email is confirmed** ("Approval blocked" modal + "Resend confirmation link").
- Lead `LNEXT`: NEW → REVIEWING, CONTACTED, NOT_QUALIFIED, CLOSED · REVIEWING → CONTACTED, NOT_QUALIFIED, CLOSED · CONTACTED → QUALIFIED, IN_DISCUSSION, NOT_QUALIFIED, CLOSED · QUALIFIED → IN_DISCUSSION, CONVERTED, CLOSED · IN_DISCUSSION → CONVERTED, CLOSED, NOT_QUALIFIED · CONVERTED / CLOSED / NOT_QUALIFIED → REVIEWING (admins only). Terminal = CONVERTED, CLOSED, NOT_QUALIFIED; closing needs a reason (No response · Not a fit · Budget · Duplicate · Spam). "I contacted them just now" moves NEW/REVIEWING → CONTACTED. Board columns `LCOLS`: New, Reviewing, Contacted, Qualified, In discussion, Converted, Closed (= CLOSED + NOT_QUALIFIED).
- Email templates `TPL` (key, version): application_received 4 · application_approved 3 · info_requested 2 · application_rejected 3 · brand_enquiry_received 2 · enquiry_routed_to_creator 1 · profile_published 2 · password_reset 1 · internal_new_application 1. Missing for the spec: claim link, application email confirmation, email verification, email change, staff invite, enquiry accepted, connection/collab request, follow-up and invoice reminders, data export ready, deletion confirmation.

### 4.4 Views (file: key UI; lists; actions → permission)
- **OverviewView** — range today / 7 days (default) / 30 days / All time. Activity: Applications received · Decisions made · Median time to decision (takes the upper-middle value; server must compute a true median) · Enquiries received. Backlog: New applications · Under review · Awaiting creator info · Profile setup pending (DRAFT) · Profiles to check · Published profiles (counts suspended accounts too; fix) · Suspended · Overdue follow-ups. "Needs attention" rows (only when >0): applications waiting >48 h (Urgent), profiles waiting for a check, brand follow-ups overdue, new enquiries with no owner, high-severity safety cases open (OPEN only), emails failed/bounced/reported, privacy requests open; empty "Nothing needs attention.". Funnels: applications (Received, Reviewed, Approved, Profile published); enquiries (Received, Contacted, Qualified, Converted; closed leads drop out — fix). Supply vs demand by category (top 7, "Gap"); published creators by city.
- **ReviewQueueView** — tabs "New <n>", "In review <n>", "Info requested <n>", "Decided"; search "Name, email or reference"; category filter; bulk (NEW tab) "Assign to me" / "Start review" / "Clear" (decide). List badges: age (SUBMITTED only; >24 h wn, >48 h bd), assignee, "Email not confirmed", "Check duplicate", "Creator replied". Detail: assignee select (hard-coded Neha/Sakshi → staff list), Email + Confirmed/Not confirmed, Category, Location, What they make, Allowed next; Instagram and other link ("Links open the applicant's own pages. Nothing is verified automatically." ⚠P wording); duplicate flag copy "Same network as another applicant within 24 hours… Never reject on it alone."; resend confirmation; information request Q/A; **rubric** "Review checklist · x of n" (4 items: "Work samples open and look like the applicant's own", "Category and location make sense", "Content fits the community guidelines", "No signs of impersonation or a duplicate account"; not audited today); internal notes; status history; buttons Start review · Approve · Request info · Reject · Back to review · Reopen for reconsideration (all `decide`). Empty "The queue is clear." / "Nothing selected."
- **ProfilesView** — creators IN_REVIEW or with edits; banner "Approving an application and publishing a profile are separate steps…"; card with MiniProfile, "Verification states" ⚠P + `VerTable`; "What changed" table Field / Before / After / When; or "Check before publishing" checklist (4 unenforced items, one says "No misleading claims about verification or results"); actions Edits are fine · Publish profile · Request changes (`decide`) · Unpublish (`admin`, PUBLISHED only). No revert. Empty "No profiles waiting.".
- **CreatorsView** — filters All · Published · In review · Setup pending (DRAFT) · Featured · Suspended; search "Name, link or creator ID"; Export CSV (`export` + step-up; columns creator_id, name, slug, category, city, profile_status, account_status); columns Creator · Category · City · Profile (+ Edited) · Account · **"Ownership verified"** ⚠P · Complete · Joined; page size 8, "Previous/Next". Drawer tabs Overview · **Verification** ⚠P · Application · History · Notes · Privacy. Overview: Creator ID, Public link, Profile complete, Joined; `admin`: toggle "Feature on Grovyn" (no dates, no reason), Suspend account (reason + step-up) / Reinstate account. Verification: `VerTable` rows Email confirmation · <platform> ownership ("Verified" / "Not verified" badges ⚠P) · Profile quality review · Publication · Edits since last check · Account; `admin`: "Record ownership check" (free-text method ≥5 chars, placeholder "Code placed in bio on <date>") / "Remove verification" ⚠P (immediate, no reason); copy "Only record a check after real proof… This never verifies follower counts." Application: Reference, Submitted, Decision, Reviewer, "Open in review queue". Notes: add. Privacy: static text. **No Founding Creator control** (Q13).
- **LeadsView** — filters All · Mine · No owner · Overdue; Board / Table. Table: Reference · Brand (+ "Repeat" when another lead shares the domain) · Industry · Looking for · Budget · Status · Owner · Follow-up · Source · Received. Drawer: status, follow-up, source badges; same-organisation flag; Contact and request (contact, email, phone, website, industry, looking for, where, budget (currency), timeline, brief, received); Manage (`leadsW`): Move to (LNEXT), Owner, Next follow-up, Reason if closing, "I contacted them just now", Note, Save ("Choose a reason to close.", "Only admins can reopen a closed enquiry."); **Route to creators**: up to 6 PUBLISHED + ACTIVE creators with the same category or city as checkboxes, "Route to selected" (`leadsW`; "Tick at least one creator."), "Copy shortlist" (`- Name (cat, city): https://creator.grovyn.in/creators/<slug>`), "No published creators match yet. This is a supply gap worth noting."; History (+ notes).
- **SafetyView** — filter Open (OPEN, INVESTIGATING, APPEALED) / Closed / All; "New case" (type: Impersonation, Stolen content, Fake portfolio claim, Inappropriate content, Harassment, Suspicious enquiry, Other; severity Low/Medium (default)/High; subject required; evidence optional); banner "Every enforcement decision needs a recorded reason. Suspensions need a fresh confirmation…"; columns Case · Type · Severity · Subject · Owner · Status · Opened. Drawer: subject, reported by, opened, evidence list (read-only), decision; "Work the case" (`safety`): owner, status, action (No action, Warning, Remove content, Unpublish profile, Suspend account, Block brand), reason (≥10 chars for any action or for closing). Appeal is only a status. Reports from creators/visitors do not feed this view yet.
- **PrivacyView** — banner "The response target below is an internal working target, not a legal deadline… confirm with counsel."; columns Request · Type · From · Received · Identity check · Owner · Internal target (received + 15 days) · Status. Drawer: Identity check (Pending, Confirmed by email link, Confirmed by support call), Owner, Status, "Retention exception (if any data must be kept)", "What was done"; rules "Confirm the requester's identity before completing.", "Record what was done."; "Completing a request sends the requester a confirmation email and writes an audit entry."
- **OpsView (Waiting room)** — queue KPIs Waiting / Setting up now / Admitted, last hour / Expired, last hour (**hard-coded 0, 3, 7, 0**, fake); switches "New creator applications", "Profile setup for approved creators", "Waiting room"; "Emergency pause" (confirm "Pause everything?" + step-up → applications and onboarding off); limits Max creators setting up at once (50) · Admissions per minute (20) · Admissions per hour (400) · Batch size (10) + required "Reason for change"; "Release next batch"; System health table (Database "Response 14 ms" and Background worker are **fake**; Email delivery derived; File storage and API errors UNKNOWN) with caption "Unknown means not measured. Values are never estimated."
- **EmailView** — tabs Delivery log / Templates; filter All · Problems · Sent · Skipped; columns When · Template (vN) · To · Linked record · Status · Attempts · Detail; "Retry" (FAILED, `admin`) **always succeeds after 500 ms (fake)**; footer "…emails retry 5 times with back-off. Bounced and spam-reported addresses are not retried automatically." Templates: Template · Version · Updated (**fake**) · By (**fake**) · Preview · "Send test to me" (fake toast); "Wording changes go through code review and create a new version."
- **AuditView** — category All events, Auth, Decisions, Enquiries, Privacy, Settings, Exports, Team; search "Person, action or reference"; columns When · Who · Category · Action · Subject · Network (pseudonymised); first 60 rows, no paging. "Append-only. Never contains passwords, tokens or document contents."
- **InsightsView** — "Supply and demand by category" (Published creators, Brand enquiries, Approval rate, "Recruit here"); "Review backlog age" (<24 h, 24–48 h, >48 h); static "What this will answer"; "Creators are never ranked by follower count here."
- **TeamView** — columns Name (+ email) · Roles · Authenticator (On / Setup pending) · Last sign-in · Status · Sessions; "Invite" (name, email, roles, step-up); "Recent sign-ins" (Who, When, Device, Success/Failed); permission matrix (9 capability rows). Sessions modal: per-session "Sign out", "Sign out everywhere" (keeps current). No role edit, deactivate or MFA reset UI.
- **SettingsView** — tabs Categories · Locations · Review checklist · Templates · Enquiry pipeline · Guidelines · Rules and retention. Categories: label, subcategories, Active toggle, "Add category" (≥2 chars); warning "Category labels must match the landing page options exactly…". Locations: District, "Shown in forms" (12 seeded, 7 active). Review checklist: remove/add items. Templates: rejection messages per reason + 3 "Information request starters". Pipeline: read-only. Guidelines: textarea (saved on blur). Rules: "Require "I am 18 or older" on applications" (default **off**), "Check profiles before they go public" (on), "Days before a rejected creator can reapply" (0–365, default 30), retention table "Proposed · confirm with counsel" (rejected applications 12 months then anonymised; closed enquiries 24 months; audit log 3 years; access logs 12 months).

### 4.5 Admin modals (Modals.tsx) — fields and rules
reauth (above) · confirm · approve-blocked · **approve** (internal note required ≥5 chars when any rubric item is unticked: "Explain why you are approving with items unticked."; info "Nothing becomes public until they consent and the profile passes a check.") · **ask** (template select from 3 starters, message ≥10 = recorded reason) · **reject** (reason select: Insufficient portfolio, Unverifiable identity, Inappropriate content, Duplicate, Out of scope, Under age, Other; message to creator required, prefilled per reason; internal note required when duplicate flagged + Duplicate reason; checkbox "Allow them to reapply after <cooldown> days" default on; the message is currently ignored by the handler) · reconsider (reason ≥10) · changes (message to creator ≥10) · unpublish (reason to creator ≥10) · verify (method ≥5) · suspend (internal reason ≥3, then step-up) · new-case · tprev · sessions · invite (name, valid email, ≥1 role; "They receive a one-time link to set a password and connect an authenticator app."). No input has a maxlength.

### 4.6 Admin seed data (`initialData.ts`) — mock unless marked reference
Mock (delete in P8): 4 staff (Neha, Sakshi, Arpit, Imran), 16 applications (`NAMES`, `AST`, `HRS`, `INTRO`), 12 creators (`PUB`, `COMPLETE`, `HEADLINES`), 10 leads (`BIZ`, budgets like "₹25k to ₹1L" that match no form list), 4 safety cases, 3 privacy requests, 16 mail rows, 24 audit rows, 4 logins, application `LOCS` (mixes cities and "Another district in Chhattisgarh" / "Outside Chhattisgarh").
**Reference data to seed** (founder-authored, not invented): rubric (4 items), rejection reasons + messages (7 keys), information-request starters (3), community guidelines text, category list (`CATS`, 18), subcategories (Food and Culinary: Recipes, Street food, Restaurant reviews; Photography: Weddings, Portraits, Product), settings defaults (§4.2), retention placeholders.

### 4.7 Every "verif*" string in ADM (rename per ADR-006 / Q4 / Q19)
User-visible: App.tsx L86 "…their profile, verification and history." · App.tsx L640 "<p> ownership verification removed" · App.tsx L1687 "<p> ownership verified: <method>" · CreatorsView L74 column "Ownership verified" · ReviewQueueView L310 "Nothing is verified automatically." · ProfilesView L17 "No misleading claims about verification or results" · ProfilesView L63 "Verification states" · Primitives L215 badge "Verified" · Primitives L222 badge "Not verified" · Drawers L80 tab "Verification" · Drawers L156 "Remove verification" · Drawers L162 "This never verifies follower counts." · initialData L569 key UNVERIFIABLE_IDENTITY (shown "Unverifiable identity") · initialData L585 guidelines "…verification or results." Code identifiers: `verified` (= email confirmed), `SocialVerification`, `ver`, `onVerifySocial`, modal `verify`, audit action `social.verification`, TONE `VERIFIED`/`NOT_VERIFIED`, tab key `verification`.

---

## 5. Reference data: canonical sources and conflicts
| List | Canonical source | Conflicts |
|---|---|---|
| Categories (18) | LP L675 | ADM `CATS` order differs; DIR/WS samples use "Podcasts" (not a category) — Q32 |
| Subcategories | ADM initialData (6 items) | DIR samples imply more (Street food, Careers, Folk, Watercolour, …) — Q32 |
| Chhattisgarh districts | official source (BUILD_SPEC §6); LP L676 has 33 | ADM Settings has 12; ADM app `LOCS` mixes cities — Q31 |
| Location choice on apply | LP: "<District>, Chhattisgarh" · "Elsewhere in India" · "Outside India" | Q11 |
| Cities | free text everywhere; LP finder has 9 | — |
| Countries / Indian states (+ GST state codes) | seed (spec) | no UI picker exists — Q23 |
| Languages | display names in samples (Hindi, Chhattisgarhi, English, Halbi, Bengali, Marathi, Urdu) | no picker exists; SQL003 uses codes — Q23 |
| Formats | WS L1428 (6) | "Editing" in samples — Q32 |
| Collab types ("Open to") | WS L1427 (5) | DIR uses the same labels |
| Content platforms | WS `PLATFORMS` (7) | — |
| Social platforms | none (samples: Instagram, YouTube, Website) | Q23 |
| Industries | LP L678 | WS brand industry is free text; ADM lead samples use other labels |
| Budget ranges | LP L679 (6) | DIR omits "Above ₹5,00,000" (Q12); ADM samples "₹25k to ₹1L" |
| Timelines | LP L680 (4) | DIR free text (Q22) |
| Report reasons | WS L1546 (7) and DIR L462 (5) | Q21 |
| Lost / decline / lead-close / rejection / safety action lists | §2.3, §4.3, §4.5 | — |

---

## 6. Mock and localStorage source index (everything that must not reach production)
| # | File : lines | Symbol | Shape | Replaced by |
|---|---|---|---|---|
| M1 | WS L279–411 | `makeSample()` | `S` (§2.4) | API (all `/me/*`) |
| M2 | WS L414–427 | `makeFresh()` | `S` | API; empty states |
| M3 | WS L375–388 | `S.people` (12) | Person | `GET /me/network/discover` |
| M4 | WS L400, L471–474, L1474–1484 | `S.views`, `profileStats`, insight ratios, referrer split | number[90] | `GET /me/insights` (GROVYN_TRACKED) |
| M5 | WS L170–174, L1933–1951 | `#pmode`, `#pacct` | — | session + `GET /me/application` |
| M6 | WS L1510, L1706, L1920 | `fake`, `fake-signout`, `dreq` | — | settings, auth, privacy endpoints |
| M7 | WS L233, DIR L118 | `DIRECTORY`, `BASE` | URL | routes `/creators`, config |
| M8 | DIR L128–143 | `CREATORS` (13) | §3.8 | `GET /public/creators`, `/public/creators/:slug` |
| M9 | DIR L152–156 | `st.as`, `conn` | viewer, requested/saved | session; `/me/*` network endpoints |
| M10 | DIR L154–155 | `localStorage['grovyn_shortlist']` | string[] of slugs | **stays on-device** (by design) |
| M11 | DIR L378–410 | fake enquiry success | — | `POST /public/brand-enquiries` |
| M12 | DIR L447–466 | fake connect / collab / report | — | `/me/connection-requests`, `/me/collab-requests`, `/public/reports` |
| M13 | DIR L86, WS L171, ADM App banner | prototype banners | — | removed |
| M14 | ADM `src/data/initialData.ts` (whole file) | `createInitialState` | `ConsoleState` | `/admin/*` (reference parts seeded, §4.6) |
| M15 | ADM App.tsx role switcher, hard-coded "Neha", staff selects | — | — | staff session, `GET /admin/staff` |
| M16 | ADM OpsView queue KPIs, System health rows; EmailView retry + template Updated/By | — | — | `GET /admin/ops/summary`, `/admin/health`, `/admin/email-log/:id/retry`, `/admin/email-templates` |
| M17 | LP L664–667 | `CONFIG.endpoints` empty | — | `/api/v1/public/applications`, `/api/v1/public/brand-enquiries` |
| M18 | LP L420–480, L356–367 | labelled illustrations | — | keep (labelled), or real screenshots |

---

## 7. Screen → endpoints → tables matrix
All paths are under `/api/v1`. `/me/*` needs a creator session; `/admin/*` needs a staff session with MFA and the permission shown. **NEW** = endpoint not in BUILD_SPEC §8, required by the UI. "(API ready, no UI)" = in scope per spec but no screen calls it yet. Every write that changes a versioned aggregate sends `version`; writes marked † require `Idempotency-Key`.

### 7.1 Public and auth (apps/web)
| Screen / action | Endpoints | Tables |
|---|---|---|
| Landing: page data | `GET /public/reference` (categories, districts, location options, industries, budgets, timelines, consent version) | categories, locations, reference tables, policy_versions |
| Landing: apply | `POST /public/applications` † (body `submissionId` = idempotency key) | applications, application_events, consents, auth_tokens (purpose APPLICATION_CONFIRM, **NEW**), outbox, idempotency_keys, rate_limit_buckets |
| Applicant: confirm email link | **NEW** `POST /public/applications/confirm-email` {token} | auth_tokens, applications (`email_confirmed_at`), application_events |
| Applicant: status page before an account exists | **NEW, depends on Q18** `POST /public/applications/status-link` {email}, `GET /public/applications/status` (token) , `POST /public/applications/respond` (info response: name, city, link, note) | applications, application_events, auth_tokens |
| Landing / directory: brand enquiry | `POST /public/brand-enquiries` † (optional `creatorSlugs[]`, Q22) | brand_enquiries, brand_enquiry_creators (requested), consents, outbox |
| Login / logout / sessions | `POST /auth/login`, `POST /auth/logout`, `POST /auth/logout-all`, `GET /auth/session`, `GET /auth/csrf` | users, sessions |
| Claim account | `POST /auth/claim` {token, password} | auth_tokens (CLAIM), users, creators (DRAFT), applications (ACTIVATED), sessions |
| Password reset / change | `POST /auth/password/forgot`, `/auth/password/reset`, `/auth/password/change` | auth_tokens (PASSWORD_RESET), users, sessions, audit_log |
| Email verify / change | `POST /auth/email/verify`, `POST /auth/email/change` | auth_tokens (EMAIL_VERIFY, EMAIL_CHANGE), users, audit_log |
| Directory list, filters, facets | `GET /public/creators?q&cat&sub&country&state&district&city&lang&plat&format&type&avail&rmin&rmax&sort&cursor&limit=9`, `GET /public/facets` (same filters) | creators (+ join tables), social_accounts (show_on_profile), services (PUBLIC_RANGE only), featured_creators, portfolio_items (first featured title) |
| Directory rows "Featured by the Grovyn team", "Open to collaborations", "Recently joined" | `GET /public/creators?featured=true`, `?type=CREATOR_COLLABS&avail=OPEN`, `?sort=new` | as above |
| Search suggestions | `GET /public/search/suggest?q` | categories, locations, creators (trigram) |
| Public profile (SSR + JSON) | `GET /creators/:slug` (HTML), `GET /public/creators/:slug` | creators, portfolio_items, services, social_accounts, audience_snapshots (if showAudience), bio_links, collaborations (case studies, if showPastCollabs) |
| Profile analytics beacons | `POST /public/insights-events` {slug, kind: PROFILE_VIEW \| PORTFOLIO_VIEW \| SHARE \| ENQUIRY_CLICK, referrer bucket} | profile_view_daily (aggregate only) |
| Report a profile (visitor) | `POST /public/reports` | reports, rate_limit_buckets |
| Signed-in creator on a public profile: connect / collab request / save | `POST /me/connection-requests`, `POST /me/collab-requests`, `POST/DELETE /me/saved/:creatorId` | connections, collaboration_requests, saved_creators |
| Shortlist | none (localStorage, by design) | — |
| Shared media kit | `GET /public/media-kits/:token` (API ready, no UI) | media_kits, creators |
| Sitemap | `GET /sitemap.xml` | creators (PUBLISHED) |

### 7.2 Creator workspace (apps/web `/app/*`)
| Screen / action | Endpoints | Tables |
|---|---|---|
| Boot / shell (badges, sidebar card, public link) | `GET /me` (profile summary, status, founding badge, visibility), `GET /me/nav-counts` **NEW** (dueCount, new enquiries, incoming connections, pending collab requests, unread) | users, creators, tasks, brand_enquiry_creators, connections, collaboration_requests, notifications |
| Gate (pending / changes / rejected / waiting room / onboarding) | `GET /me/application`, `PATCH /me/application` (info response), `GET /me/onboarding` | applications, application_events, admission_settings, admission_slots |
| Publish profile + consent | `POST /me/profile/publish` {publicationConsent:true}, `POST /me/profile/unpublish` | creators, consents, profile_edits, audit_log |
| Global search (top bar) | **NEW** `GET /me/search?q` (enquiries, creators, brands, deals, collabs, content, invoices; ≤8) | the same tables, scoped by creator |
| Today | `GET /me/today?bucket=focus\|week\|all` (tasks grouped, KPIs, money strip, profile/network/collab cards), `GET /me/setup-checklist`, **NEW** `PATCH /me/setup-checklist` {hidden, shared}, `POST /me/tasks`, `POST /me/tasks/:id/complete\|snooze\|dismiss\|reopen` (snooze/dismiss/reopen: API ready, no UI) | tasks + reads of deals, deliverables, collaborations, usage_rights, invoices, payments, content_plan_items, connections, collaboration_requests, brand_enquiry_creators, profile_view_daily |
| Today: follow-up done | `POST /me/deals/:id/follow-up-done` | deals, deal_activities, tasks |
| Quick add / Log an enquiry | `POST /me/deals/quick` {brandName, source, value, title, message} | brands (find-or-create), deals, deal_activities, tasks |
| Deals board / list | `GET /me/deals?filter=active\|won\|lost\|all`, `GET /me/deals/pipeline` (column totals) | deals, brands |
| New deal, Lead quick-add | `POST /me/deals` | brands, deals, deal_activities, tasks |
| Deal drawer: edit, stage | `GET /me/deals/:id`, `PATCH /me/deals/:id` (title, value, services, notes, nextFollowUpOn, links[]), `POST /me/deals/:id/stage` | deals, deal_activities (stage change always written) |
| Deal drawer: log conversation | `POST /me/deals/:id/activities` | deal_activities, deals (last_contact_at, next_follow_up_on, auto stage), tasks |
| Mark as won | `POST /me/deals/:id/win` † | deals, collaborations, deliverables, usage_rights, exclusivity, barter_items, invoices (+ line items, advance), deal_activities, brands (relationship), tasks |
| Mark as lost / reopen | `POST /me/deals/:id/lose` {reason}, `POST /me/deals/:id/reopen` {stage} | deals, deal_activities, tasks |
| Report a routed deal's brand | `POST /me/brand-enquiries/:id/report` | reports |
| Enquiry inbox | `GET /me/brand-enquiries?status=NEW`, `POST /me/brand-enquiries/:id/accept` †, `/decline` {reason}, `/report` {reason, details, block} | brand_enquiry_creators, brand_enquiries (contact revealed on accept), brands, brand_contacts, deals, deal_activities, reports, tasks, notifications |
| Brands list / search | `GET /me/brands?q` (+ openDeals, collabCount, lastContactAt, paidPaise) | brands, deals, collaborations, deal_activities, invoices, payments |
| Add / edit brand | `POST /me/brands`, `PATCH /me/brands/:id`, `DELETE /me/brands/:id` (API ready, no UI) | brands |
| Brand drawer | `GET /me/brands/:id/summary`, `POST /me/brands/:id/contacts`, `PATCH/DELETE /me/brand-contacts/:id` (API ready, no UI) | brands, brand_contacts, deals, collaborations, deal_activities, invoices, payments |
| Collaborations list / rights | `GET /me/collaborations?filter=active\|done\|rights` (+ steps, paid, invoiced) | collaborations, deliverables, invoices, payments, usage_rights, barter_items |
| Collab drawer: brief, status, agreement, references | `GET/PATCH /me/collaborations/:id`, `POST /me/collaborations/:id/status` | collaborations, tasks |
| Deliverables | `POST /me/collaborations/:id/deliverables`, `PATCH /me/deliverables/:id` (live link), `POST /me/deliverables/:id/status`, `POST /me/deliverables/:id/revisions` | deliverables, deliverable_revisions, collaborations, tasks |
| Rights and terms | `PUT /me/collaborations/:id/usage-rights`, `PUT …/exclusivity`, `PUT …/terms` | usage_rights, exclusivity, collaborations, tasks |
| Money and barter (in drawer) | `PUT /me/collaborations/:id/barter`, `DELETE …/barter`, invoice endpoints below | barter_items, invoices |
| Campaign metrics | `CRUD /me/collaborations/:id/metrics` (API ready, no UI; shown in media kit) | campaign_metrics |
| Content planner | `GET /me/content-plan?view=board\|calendar&month`, `POST/PATCH/DELETE /me/content-plan/:id`, `POST /me/content-plan/:id/to-portfolio`, `GET /me/publishing-next` **NEW** | content_plan_items, deliverables, portfolio_items, tasks |
| Opportunities (flag off) | `GET /me/feature-flags`, `POST /me/feature-interest` {feature: OPPORTUNITIES}; when on: `GET /me/opportunities`, `/:id`, `POST /:id/apply`, `GET /me/opportunity-applications`, `POST …/:id/withdraw` (API ready, no UI) | feature_flags, feature_interest, opportunities, opportunity_applications |
| Instagram automations | `POST /me/feature-interest` {feature: INSTAGRAM_AUTOMATIONS, options[], note}; any automation call → 501 `NOT_IN_SCOPE` | feature_interest |
| Money overview | `GET /me/money/summary` (received this month, outstanding, overdue, won-not-invoiced, barter received; `?from&to&groupBy` API ready, no UI) | invoices, payments, collaborations, barter_items |
| Invoices list / new / view / print | `GET /me/invoices`, `POST /me/invoices` (+ `POST /me/invoices/:id/issue` †, Q25), `GET /me/invoices/:id`, `GET /me/invoices/:id/print`, `PATCH/DELETE` draft and `POST …/void` (API ready, no UI) | invoices, invoice_line_items, invoice_number_counters, creator_payment_details |
| Record payment | `POST /me/invoices/:id/payments` †, `DELETE /me/payments/:id` (API ready, no UI) | payments, invoices (status recomputed), tasks |
| Payment reminder | `GET /me/invoices/:id/reminder-text`, `POST /me/invoices/:id/reminders` {channel: COPIED} (logs the copy) | reminders |
| Barter tab | `GET /me/money/barter`, `PUT /me/collaborations/:id/barter` (received toggle) | barter_items |
| Expenses | `GET/POST /me/expenses`, `PATCH/DELETE /me/expenses/:id` (API ready, no UI) | expenses |
| Discover creators | `GET /me/network/discover?q&cat&city&lang&plat&open&sort&cursor&limit=6` | creators (excluding blocks both ways, unlisted, not published), connections, saved_creators |
| Person drawer | `GET /me/network/creators/:id` | creators, connections, saved_creators |
| Connect | `POST /me/connection-requests` {toCreatorId, note ≤200} | connections, rate_limit_buckets, notifications, tasks |
| My network tabs | `GET /me/connections`, `GET /me/connection-requests?direction=incoming\|outgoing`, `POST /me/connection-requests/:id/accept\|decline\|withdraw`, `DELETE /me/connections/:id`, `GET/POST/DELETE /me/saved`, `GET/POST/DELETE /me/blocks` | connections, saved_creators, blocks, collaboration_requests (block withdraws pending) |
| Report a person | `POST /me/reports` {targetType: CREATOR, reason, details, block} | reports, blocks |
| Collaboration requests | `GET /me/collab-requests?direction=in\|out`, `POST /me/collab-requests`, `POST /me/collab-requests/:id/accept\|decline\|withdraw\|track` | collaboration_requests, collaborations, deliverables, usage_rights, connections (Q24), notifications, tasks |
| My profile: edit + preview | `GET/PATCH /me/profile`, `GET /me/profile/preview` (exactly the public DTO) | creators, creator_* join tables, profile_edits |
| Links | `GET/POST /me/bio-links`, `PATCH/DELETE /me/bio-links/:id`, `PUT /me/bio-links/order` | bio_links |
| Services and rates | `GET/POST /me/services`, `PATCH/DELETE /me/services/:id`, `PATCH /me/profile` {showRates} | services, creators |
| Audience | `GET/POST /me/audience-snapshots`, `PATCH/DELETE /me/audience-snapshots/:id` | audience_snapshots |
| Socials | `CRUD /me/social-accounts` (no UI today, Q23) | social_accounts |
| Visibility and trust | `PATCH /me/profile` {visibility}, `GET /me/trust-summary` **NEW** (email confirmed at, reviewed at, socials with ownership status) | creators, users, social_accounts |
| Uploads (photo, cover, portfolio media) | `POST /me/uploads`, `POST /me/uploads/:id/confirm`, `DELETE /me/media/:id` (no UI today, Q23) | media_assets |
| Portfolio | `GET/POST /me/portfolio`, `PATCH/DELETE /me/portfolio/:id`, `PUT /me/portfolio/order` | portfolio_items, media_assets |
| Media kit | `GET/PATCH /me/media-kit` (madeWithGrovyn), `GET /me/media-kit/print`, `POST/DELETE /me/media-kit/share-link` (API ready, no UI) | media_kits, creators, portfolio_items, services, audience_snapshots, campaign_metrics |
| Insights | `GET /me/insights?days=7\|30\|90` (tracked counts + referrer buckets with source GROVYN_TRACKED; business stats from records) | profile_view_daily, deals, invoices, payments, barter_items, audience_snapshots |
| Notifications | `GET /me/notifications?filter=all\|unread`, `GET /me/notifications/unread-count`, `POST /me/notifications/:id/read`, `POST /me/notifications/read-all` | notifications |
| Settings › Account | `GET/PATCH /me/settings` (fullName, phone, slug, timezone, currency), `POST /auth/password/change`, `POST /auth/email/change`, `GET/DELETE /me/sessions/:id` (no UI today) | users, creators (phone_encrypted, slug), sessions |
| Settings › Invoicing and payments | `PATCH /me/settings` (invoicePrefix, payWithinDays, gstRegistered), `GET/PUT /me/payment-details` (UPI, holder, bank, account, IFSC, PAN, GSTIN) | creators, creator_payment_details (encrypted fields), audit_log |
| Settings › Notifications | `PATCH /me/settings` {followUpDays}, `GET/PUT /me/notification-preferences` | creators, notification_preferences |
| Settings › Your data | `POST /me/privacy/export`, `POST /me/privacy/delete`, **NEW** `POST /me/privacy/correction`, `GET /me/privacy/requests` | privacy_requests, jobs, outbox |
| Settings › Coming next / notify me | `POST /me/feature-interest`, `GET /me/feature-interest` | feature_interest |
| Feedback | `POST /me/feedback` {kind, message ≤1500, contactOk, route, appVersion, userAgent} | feedback |
| Setup call | `POST /me/setup-call` {mode, time, phone, note} | setup_call_requests (phone encrypted) |
| Share profile | `PATCH /me/setup-checklist` {shared:true} (the owner's own shares are not counted as SHARE events, ADR-009) | creators (setup state) |

### 7.3 Admin panel (apps/admin)
| View / action | Endpoints (permission) | Tables |
|---|---|---|
| Staff sign-in, MFA, step-up | `POST /admin/auth/login`, `POST /admin/auth/mfa/verify`, **NEW** `POST /admin/auth/step-up` (password + TOTP → short-lived elevation), `POST /admin/auth/logout`, `GET /admin/me` | users, staff_members, sessions, staff_login_events, audit_log |
| Command palette | **NEW** `GET /admin/search?q` (results filtered by permission) | applications, creators, brand_enquiries, safety_cases |
| Overview | `GET /admin/overview?range=today\|7\|30\|all` (view) | applications, creators, brand_enquiries, safety_cases, email_log, privacy_requests |
| Review queue | `GET /admin/applications?tab&q&category&cursor`, `GET /admin/applications/:id`, `POST …/:id/assign`, `/start-review`, `/approve` †, `/request-info`, `/reject`, `/back-to-review`, `/reconsider`, `/resend-confirmation`, `PUT …/:id/rubric`, `POST …/:id/notes`, `POST /admin/applications/bulk-assign`, `/bulk-start-review` (review to read, decide to write) | applications, application_events, application_notes, review_rubric, auth_tokens (CLAIM on approve), outbox, audit_log |
| Profile checks | `GET /admin/profile-checks`, `POST /admin/creators/:id/publish`, `/accept-edits`, `/request-changes`, `/unpublish` (decide; unpublish = admin) | creators, profile_edits, notifications, outbox, audit_log |
| Creators | `GET /admin/creators?filter&q&cursor`, `GET /admin/creators/:id`, `PUT /admin/creators/:id/featured` (admin), **NEW** `PUT /admin/creators/:id/founding-badge` (admin, Q13), `POST …/:id/suspend` (admin + step-up), `/reinstate`, `POST /admin/social-accounts/:id/ownership-check` {method}, `DELETE` same (admin), `POST …/:id/notes`, `GET /admin/creators/export.csv` (export + step-up) | creators, featured_creators, social_accounts, users, creator_notes **NEW**, audit_log |
| Brand enquiries | `GET /admin/brand-enquiries?filter&cursor`, `GET /admin/brand-enquiries/:id` (+ same-organisation list), `PATCH /admin/brand-enquiries/:id` (status, owner, followUpOn, closeReason, contacted, note, version) (leadsW), `GET …/:id/matching-creators`, `POST …/:id/route` {creatorIds} (leadsW) | brand_enquiries, brand_enquiry_notes, brand_enquiry_creators, notifications, outbox, tasks (creator side), audit_log |
| Trust and safety | `GET /admin/safety-cases?filter`, `POST /admin/safety-cases`, `GET/PATCH /admin/safety-cases/:id`, `POST …/:id/decision` (safety; suspend action + step-up), `GET /admin/reports` (API ready, no UI) | safety_cases, reports, creators, users, audit_log |
| Privacy requests | `GET /admin/privacy-requests`, `GET/PATCH /admin/privacy-requests/:id` (privacy) | privacy_requests, jobs, outbox, audit_log |
| Waiting room | `GET/PATCH /admin/admission-settings` {…, reason} (admin), `POST /admin/admission/pause` (step-up), `POST /admin/admission/release-batch`, `GET /admin/admission/summary`, `GET /admin/health` | admission_settings, admission_slots, applications, feature_flags (kill switches), audit_log |
| Emails and alerts | `GET /admin/email-log?filter&cursor`, `POST /admin/email-log/:id/retry`, `GET /admin/email-templates`, `GET /admin/email-templates/:key/preview`, `POST /admin/email-templates/:key/test` (admin) | email_log, email_templates, outbox |
| Audit log | `GET /admin/audit-log?category&q&cursor` (admin) | audit_log |
| Network insights | `GET /admin/insights` (admin) | creators, brand_enquiries, applications |
| Team and roles | `GET /admin/staff`, `POST /admin/staff/invitations` (super + step-up), `GET /admin/staff/:id/sessions`, `DELETE /admin/staff/:id/sessions/:sid`, `POST /admin/staff/:id/sessions/revoke-all`, `GET /admin/login-events`, `PATCH /admin/staff/:id` (roles, status; API ready, no UI) | staff_members, sessions, staff_login_events, auth_tokens (STAFF_INVITE), audit_log |
| Settings | `GET/POST/PATCH /admin/categories` (+ subcategories), `GET/PATCH /admin/locations`, `GET/PUT /admin/review-rubric`, `GET/PUT /admin/rejection-templates`, `GET/PUT /admin/info-request-templates`, `GET/PUT /admin/guidelines`, `GET/PATCH /admin/platform-rules` (cooldown, profileReview), `GET /admin/retention-policy` (admin) | categories, subcategories, locations, review_rubric, rejection_templates **NEW**, info_request_templates **NEW**, policy_versions (guidelines), admission_settings, audit_log |
| Opportunities (no admin UI exists) | `CRUD /admin/opportunities`, `GET /admin/opportunities/:id/applications` (API ready, no UI) | opportunities, opportunity_applications |
| Feedback, setup calls, interest (no admin UI exists) | `GET /admin/feedback`, `GET /admin/setup-call-requests`, `GET /admin/feature-interest` (API ready, no UI) | feedback, setup_call_requests, feature_interest |

New tables implied by the UI (beyond BUILD_SPEC §6): `creator_notes` (staff notes on creators), `rejection_templates`, `info_request_templates`, `deal_links` and `collaboration_references` (or `links[]`/`references[]` jsonb as in §6), `applications.email_confirmed_at`, `brand_enquiry_creators.creator_status` value REPORTED, `reminders.channel` value COPIED, `creators.setup_state` jsonb (shared, hidden, celebrated).

---

## 8. Scope diff vs BUILD_SPEC §3
### 8.1 In the UI, not in the original spec → added to scope
- Workspace: global search; Today welcome card, founding setup checklist and profile-strength meter; Lead quick-add and Ideas quick-add; deal message templates (client-side copy); deal "Proposals and links"; collaboration references; deliverable revision limit and change-request log with over-limit warning; collaboration step tracker; "Publishing next"; planner calendar; plan item → portfolio; creator-to-creator collaborations via "Track as a collaboration"; payment reminder text + "logged on copy"; UPI deep link and QR on invoices; Insights "Your business" stats and "Received by month"; links in bio (≤10); visibility toggles (8); "Made with Grovyn"; Founding badge display; setup-call booking; feedback with page context; notify-me and automations survey; report with "Also block them"; enquiry decline reasons.
- Directory: share modal with OG preview; on-device shortlist with one enquiry for many creators (`creatorSlugs[]`); featured / open-to-collabs / recently-joined rows; public rate range filter.
- Admin: command palette and keyboard shortcuts; step-up re-auth for sensitive actions; bulk assign / start review; duplicate flag; email-confirmed gate before approval; rubric; rejection message templates and info-request starters; reconsideration; profile publish checklist and post-publish edit diffs; suspend / reinstate account; repeat-organisation detection; lead close reasons; route-to-creators with "Copy shortlist"; safety actions list and recorded reasons; privacy identity check and retention exception; emergency pause and release batch; email retry and test send; community guidelines text; rules (cooldown, profile review); retention table (display).
### 8.2 In the spec, missing from the UI
Needs new UI before launch (cannot be API-only):
- Login, claim account, forgot/reset password, email confirmation pages, sign out (workspace has only a fake one), applicant status access (Q18, Q20).
- Waiting-room screen, onboarding + publication consent + "Publish my profile" (Q20).
- Profile fields: photo/cover upload, category + subcategories, city/district/state/country, languages, social accounts (Q23).
- Invoice drafts: "Draft" state and "Issue" action, or a decision that create = issue (Q25).
- Admin: Founding badge control (Q13); staff list instead of hard-coded names.
API ready, no UI yet (listed in PROGRESS.md):
- Sessions list and logout-all; email change; password change form (button is fake today).
- Task snooze / dismiss / reopen; deal delete; brand delete; contact edit/delete.
- Invoice edit/delete (draft) and void; payment delete; expense edit/delete and expense date; money summary by period/brand/status and money CSV export; scheduled reminders.
- Campaign metrics entry; usage-rights channels/territory/paid usage; exclusivity category; multiple barter items per collaboration (UI edits one).
- Media kit share link + revoke; profile preview DTO (preview is client-side today).
- Opportunities listing / apply / my applications (behind a flag) and the staff-side create UI (no admin view exists).
- Admin: reports queue, safety evidence upload, appeal flow, staff role edit / deactivate / MFA reset, audit pagination, feedback / setup-call / feature-interest inboxes.
- Timezone and currency settings (defaults Asia/Kolkata, INR).
### 8.3 Shown in the UI, out of scope (501 or display only)
Instagram automations (survey only); "Connected accounts" / OFFICIALLY_CONNECTED figures; "Reminders sent from Grovyn by WhatsApp"; any payment processing (the UPI link only opens the payer's app); server-generated PDFs (print view is in scope; "Download PDF" = browser print).

---

## 9. Principle conflicts found (summary)
| Conflict | Where | Handling |
|---|---|---|
| Word "verified" in public and creator UI | WS L1385, L1408–1410, L1453; DIR L285–286; ADM §4.7 | Q4, Q19 |
| Fabricated metrics (synthetic views, ratio-derived portfolio views/shares/clicks, fixed referrer split) | WS L400, L471–474, L1484–1490 | Q17 |
| Fake success (toasts with nothing stored) | §2.8, §3.6–3.7, ADM retry/test send | removed in P8; success only after 2xx |
| Fake operational numbers | ADM OpsView queue KPIs and health rows, EmailView template dates | Q27 |
| Founding badge granted to everyone / implied by applying | WS L289, L418; LP L519–527 | Q13 |
| Invented creators and brands | WS `people`, `brands`; DIR `CREATORS`; ADM seed | delete in P8; seed reference data only |
| Hard-coded "Public" badge | WS L562, L755 | show real profile status |
| Private data on invoices (PAN, GSTIN, full account number) | WS L1237–1246 (`invView`) | private print view for the creator only; never on a public endpoint (Q8) |
| Media kit shows audience regardless of "Show audience figures" | WS L1447–1458 | Q34 |
| Age check off by default in admin rules | ADM Settings › Rules | Q28 |

---

## 10. VERIFY markers from the first pass — resolution log
| First-pass marker | Resolution |
|---|---|
| Brand form timeline list | LP L680: This month · In 1 to 3 months · Later · Just exploring (§1.3). |
| Directory budget list omits "Above ₹5,00,000" | Confirmed (DIR L385). Directory form also lacks city, industry, category, website, consent version and uses free-text "When" (§3.6, Q12, Q22). |
| Deals filter active/won/lost | Confirmed plus "All": `df` = active (default) / won / lost / all (§2.6). |
| My network tab keys | `ntab` = conn / req / saved / blocked; "Requests" shows Received and Sent sections (no separate incoming/outgoing tabs) (§2.6). |
| Settings › Invoicing ids | iv1 prefix, iv2 payDays, iv5 UPI, iv6 holder, iv7 bank, iv8 account, iv9 IFSC, iv3 PAN, iv4 GSTIN, gstReg checkbox; follow-up days is rm1 in the Notifications tab (§2.5). |
| PlatformSettings lines 238–250 | Adds `cooldown` (30), `ageCheck` (false), `profileReview` (true) (§4.2). |
| Directory enquiry labels | e1–e7 exact labels and messages in §3.6. |
| Avatar upload | No file input exists anywhere; "Profile photo" strength check is always true (§2.7, Q23). |

Corrections to the first pass: landing size is 92,910 bytes (not 128 KB); `makeSample`/`makeFresh` are at L279–427 (not ~81–230); notification preferences are `[email, inApp]` (not `[inApp, email]`); Today has no "Publishing next" or enquiry inbox (those are in Planner and Deals); Quick add includes "Send feedback"; Insights has a 7/30/90 toggle; there is no campaign-metric form and no "Coming next" voting; the collaboration drawer tabs are Brief / Deliverables / Rights and terms / Money and barter.
