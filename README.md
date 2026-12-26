# Affordable Housing System (AHS) — Improved Prototype (SRS v1.0)

Web-based rental housing and housemate matching prototype aligned with the **Software Requirements Specification for Affordable Housing System (AHS) Version 1.0** (Universiti Putra Malaysia, 22 October 2026).

Strictly scoped to **rental properties in Selangor, Malaysia** for **undergraduate students**.

---

## 1. Quick Start (No Firebase Required for Demo Mode)

1. Extract this folder and open it in **VS Code**.
2. Install the **Live Server** extension, right-click `index.html` → **Open with Live Server**.
3. Do not double-click `index.html` (`file://`), because ES module imports require HTTP.
4. Before Firebase is configured, the site launches in **Demo Mode** with realistic Selangor sample data and a top **Demo Role Switcher**:
   - **Guest** — browse rentals, open property details, test calculator.
   - **Student (`Nurul`)** — filter housemates, accept/decline incoming requests, view mutual-consent WhatsApp numbers, combine budgets, bookmark & report listings.
   - **Owner (`Razak`)** / **Agent (`Farah`)** — post new listings (1–6 photo preview, <= 5 MB, JPEG/PNG/WebP), edit listings, update availability status, delete listings.

---

## 2. Connecting Firebase (Production / Live Testing)

1. Go to https://console.firebase.google.com/ and create a project (e.g. `ahs-upm`).
2. Register a **Web App** and copy its config into `firebase-config.js` (replacing every `PASTE_...` placeholder). Never put service-account private keys in `firebase-config.js`.
3. In **Authentication → Sign-in method**, enable **Email/Password**.
4. Create a **Cloud Firestore** database (choose `asia-southeast1` Singapore if available for low latency in Malaysia).
   - Paste `firestore.rules` into the **Rules** tab and publish.
5. Enable **Firebase Storage** and paste `storage.rules` into the **Rules** tab and publish.
   *(If Storage prompts for a billing plan on new projects, follow Firebase Console guidance before testing image uploads.)*
6. Refresh the website via Live Server. Register a **Tenant**, **Owner**, and **Agent** account to verify role-based access control (RBAC) and mutual-consent contact sharing.

---

## 3. Firestore Collections & Privacy Architecture

- `usernames/{usernameLower}` — reserves unique User IDs (`get` allowed for handle checks and User ID sign-in; `list` disabled).
- `users/{uid}` — public-to-authenticated profile fields (`name`, `username`, `role`, `budget`, `location`, `housing`, `gender`, `habits`, `bio`, `photoUrl`, `isLookingForHousemate`). **Contains no email or phone number.**
- `privateProfiles/{uid}` — strictly owner-only record storing `email` and `phone`.
- `users/{uid}/favorites/{propertyId}` — user's bookmarked Selangor rentals.
- `properties/{propertyId}` — Selangor rental listings (`state: 'Selangor'`, `purpose: 'Rent'`, `imageUrls` array of 1–6 photos, `sqft`, `bedrooms`, `amenities`, `facilities`, `nearbyTransport`, `status`, `ownerPhone`, `updatedAt`).
- `housemateRequests/{pairId}` — deterministic pair ID (`sorted([uidA, uidB]).join('__')`) preventing duplicate requests, storing `status` (`pending` / `accepted` / `declined`).
- `contactShares/{ownerUid}__{viewerUid}` — enforces **true mutual-consent WhatsApp reveal** at the database layer: Firestore Rules deny reading the other person's phone number until `housemateRequests/{pairId}.status == 'accepted'`.
- `reports/{reportId}` — suspicious/misleading listing reports submitted from the Property Details page.

---

## 4. Key SRS Alignment Highlights

| SRS Section | Implemented Improvements |
| --- | --- |
| **1.4 & 2.5 Scope** | Strictly rental-only and Selangor-only (removed "Buy" options; Selangor town dropdown locked in UI & Firestore rules). |
| **2.6 User Docs** | Built-in **Online Help & Quick Start Guide** modal covering Tenants, Owners/Agents, and anti-scam tips. |
| **3.4 Comms** | Offline/online detection banner, error handling with retry button, pre-filled Malaysian WhatsApp Click-to-Chat (`https://wa.me/60...`). |
| **4.1 Auth & RBAC** | Unique User ID + Email login, registration with WhatsApp number & role, password reset, show/hide password, explicit RBAC denial for wrong roles, **30-min inactivity auto-logout** with 2-min warning. |
| **4.2 Filter** | Simultaneous filtering by Selangor area, keyword, **min & max rent**, house type, bedrooms, nearby transport (MRT/KTM/LRT/Bus/Campus), availability, sorting, exact `"No result was found"` state, **Reset**, and **Use my budget**. |
| **4.3 Listing Uploader** | Owners/Agents only; **1–6 photos** with drag-and-drop & live previews; strict **5 MB max** & JPEG/PNG/WebP validation; `sqft`, amenities, facilities, nearby transport, availability status; **Create, Edit, Status Toggle, & Delete** with in-app confirm modal. |
| **4.4 Housemate Finder** | Filters (area, budget range, housing, gender), transparent compatibility % badge, **Incoming / Accepted / Sent** notifications panel with header badge, Accept/Decline, mutual-consent phone reveal + WhatsApp link, **Combined Budget Group** builder (up to 6 members, SRS TBD-2/7). |
| **4.5 Property Details** | Full-page view (replacing browser `alert()`), multi-photo gallery, specs grid, amenities/facilities/transport chips, >60-day outdated listing warning, **Chat Now** WhatsApp button, Save/Bookmark, quick affordability check, **Report listing** modal, Back button. |
| **4.6 Profile Mgmt** | Dedicated Profile page with **profile photo upload** (<= 5 MB), contact number, budget, Selangor area, housing/gender preference, lifestyle habit chips, housemate discovery visibility toggle, save notification, Back to Home. |
| **5.2 & 5.3 Safety/Security** | Verification reminders, anti-scam checklist, XSS escaping & URL validation, `privateProfiles` + `contactShares` rules split, security headers in `firebase.json`. |

---

## 5. Known Prototype Considerations

- **Username Lookup Trade-off:** `usernames/{usernameLower}` allows single-document `get` so users can sign in with their User ID without Cloud Functions. For public production deployment, replace User ID → Email resolution with a Firebase Cloud Function so emails are never exposed on username lookup.
- **Client-side Filtering:** Listings and housemate profiles are filtered in the browser, which works smoothly for student class prototypes. For thousands of listings, add server-side indexed queries and pagination.
- **Verification:** Always verify tenancy contracts, identity, and ownership in person before transferring deposits.

---

## 6. Demo Privacy Safeguards

- All demo accounts and sample listings use masked, non-dialable placeholder numbers (`01X-XXX-0001 (Demo)`, etc.) and RFC 2606 reserved `@example.com` emails — no real person's phone number or university email is included.
- Clicking **WhatsApp** in Demo Mode (or on any masked placeholder number) opens an **in-app WhatsApp Preview dialog** showing the pre-filled message and a Copy button instead of redirecting to `https://wa.me/`.
- Live external `https://wa.me/60…` links activate only when Firebase is configured and registered users enter their own real contact numbers.
