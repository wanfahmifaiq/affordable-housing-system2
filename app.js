/**
 * Affordable Housing System (AHS) — Main Application Logic
 * Aligned with SRS Version 1.0 (Universiti Putra Malaysia, 22 October 2026)
 * Scope: Rental properties in Selangor, Malaysia ONLY for undergraduate students.
 */

import { firebaseConfig, firebaseReady } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, updateProfile, sendPasswordResetEmail, deleteUser
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc,
  updateDoc, deleteDoc, query, where, serverTimestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  getStorage, ref, uploadBytes, getDownloadURL, deleteObject
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";

/* ==========================================================================
   1. CONSTANTS & CONFIGURATION (SRS v1.0)
   ========================================================================== */

const SELANGOR_AREAS = [
  "Serdang / Seri Kembangan",
  "Bandar Baru Bangi",
  "Bangi",
  "Kajang",
  "Cyberjaya",
  "Dengkil",
  "Sepang",
  "Puchong",
  "Balakong",
  "Cheras (Selangor)",
  "Semenyih",
  "Shah Alam",
  "Subang Jaya",
  "Petaling Jaya",
  "Ampang",
  "Klang",
  "Sungai Buloh",
  "Gombak",
  "Batu Caves",
  "Rawang"
];

const AMENITIES_LIST = [
  "Wi-Fi", "Air-conditioning", "Water heater", "Washing machine",
  "Fridge", "Kitchen / Cooking", "Bed & Wardrobe", "Study Desk",
  "Fully Furnished", "Partially Furnished"
];

const FACILITIES_LIST = [
  "24-hr Security", "Parking", "Lift", "Swimming Pool",
  "Gym", "Surau", "Mini Market", "CCTV", "Playground", "Access Card"
];

const TRANSPORT_LIST = [
  "MRT", "KTM", "LRT", "Bus / Smart Selangor", "Walking to Campus"
];

const HABITS_LIST = [
  "Quiet study", "Tidy & clean", "Non-smoker", "Early riser",
  "Night owl", "Cooks at home", "Pet-free", "Guest-friendly"
];

const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // SRS 4.3.3 REQ-3: max 5 MB per photo
const MAX_PHOTOS_PER_LISTING = 6;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_GROUP_SIZE = 6;                // SRS TBD-2 adjustable prototype cap
const BUDGET_TOLERANCE = 250;            // SRS TBD-1 adjustable budget closeness
const STALE_LISTING_DAYS = 60;           // SRS 5.2 outdated listing warning threshold
const IDLE_WARN_MS = 28 * 60 * 1000;     // SRS 5.3.6 warning at 28 min
const IDLE_LOGOUT_MS = 30 * 60 * 1000;   // SRS 5.3.6 auto-logout at 30 min

/* ==========================================================================
   2. HELPERS & SECURITY UTILITIES
   ========================================================================== */

const $ = (id) => document.getElementById(id);

const money = (value) =>
  new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" }).format(Number(value) || 0);

const moneyShort = (value) =>
  new Intl.NumberFormat("en-MY", {
    style: "currency", currency: "MYR", maximumFractionDigits: 0
  }).format(Number(value) || 0);

const escapeHTML = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

function makeSvgRoomPlaceholder(label, bgTop = "#e2ece3", bgBot = "#c9d9ca", accent = "#38614d") {
  const safeLabel = String(label || "Selangor Rental").slice(0, 32).replace(/[<>&"']/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgTop}"/>
        <stop offset="100%" stop-color="${bgBot}"/>
      </linearGradient>
    </defs>
    <rect width="800" height="500" fill="url(#g)"/>
    <rect x="90" y="290" width="620" height="145" rx="12" fill="rgba(255,255,255,0.45)"/>
    <rect x="135" y="135" width="210" height="165" rx="8" fill="#ffffff" opacity="0.82"/>
    <line x1="240" y1="135" x2="240" y2="300" stroke="${accent}" stroke-opacity="0.25" stroke-width="5"/>
    <line x1="135" y1="218" x2="345" y2="218" stroke="${accent}" stroke-opacity="0.25" stroke-width="5"/>
    <rect x="395" y="265" width="265" height="90" rx="14" fill="${accent}" opacity="0.88"/>
    <rect x="415" y="245" width="95" height="36" rx="10" fill="#ffffff" opacity="0.9"/>
    <rect x="520" y="245" width="120" height="36" rx="10" fill="#ffffff" opacity="0.72"/>
    <rect x="395" y="345" width="265" height="24" rx="6" fill="#233d30" opacity="0.85"/>
    <circle cx="195" cy="360" r="28" fill="${accent}" opacity="0.35"/>
    <rect x="187" y="330" width="16" height="45" rx="6" fill="${accent}" opacity="0.55"/>
    <text x="400" y="455" font-family="Georgia,serif" font-size="24" text-anchor="middle" fill="${accent}" font-weight="600">${safeLabel}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const FALLBACK_IMAGE = makeSvgRoomPlaceholder("Selangor Rental Unit");

function safeImageUrl(url) {
  const s = String(url || "").trim();
  if (!s) return FALLBACK_IMAGE;
  if (/^(https?:\/\/|blob:|data:image\/(jpeg|jpg|png|webp|svg\+xml);)/i.test(s)) return s;
  return FALLBACK_IMAGE;
}

/**
 * Formats Malaysian phone numbers cleanly for WhatsApp Click-to-Chat (https://wa.me/60...)
 */
function formatWhatsAppDigits(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = "60" + digits.slice(1);
  if (digits.length < 10 || digits.length > 15) return "";
  return digits;
}

function isDemoPhone(raw) {
  const s = String(raw || "").trim().toUpperCase();
  return !s ? false : (s.includes("DEMO") || s.includes("XXX") || s.includes("01X"));
}

function buildWhatsAppUrl(rawPhone, prefillText = "") {
  // Never generate live wa.me links in Demo Mode or for masked placeholder numbers
  if (isDemoMode || isDemoPhone(rawPhone)) return "";
  const digits = formatWhatsAppDigits(rawPhone);
  if (!digits) return "";
  const queryText = prefillText ? `?text=${encodeURIComponent(prefillText)}` : "";
  return `https://wa.me/${digits}${queryText}`;
}

function renderWhatsAppAction(rawPhone, recipientName, prefillText, label, extraClass = "") {
  const phone = String(rawPhone || "").trim();
  if (!phone) return "";
  const cls = `btn btn-whatsapp ${extraClass}`.trim();
  if (isDemoMode || isDemoPhone(phone)) {
    return `<button type="button" class="${escapeHTML(cls)}" data-demo-wa="${escapeHTML(phone)}" data-demo-wa-name="${escapeHTML(recipientName || "AHS Contact")}" data-demo-wa-msg="${escapeHTML(prefillText)}">${escapeHTML(label)}</button>`;
  }
  const url = buildWhatsAppUrl(phone, prefillText);
  if (!url) return "";
  return `<a class="${escapeHTML(cls)}" href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(label)}</a>`;
}

function openDemoWhatsAppPreview(phone, name, message) {
  $("demoWaRecipient").textContent = name || "AHS Demo Contact";
  $("demoWaNumber").textContent = phone || "Masked demo number";
  $("demoWaMessage").value = message || "";
  $("demoWaDialog").showModal();
}

function isValidPhone(raw) {
  if (isDemoMode && isDemoPhone(raw)) return true;
  return Boolean(formatWhatsAppDigits(raw));
}

function makePairId(uidA, uidB) {
  return [String(uidA), String(uidB)].sort().join("__");
}

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts === "number") return ts;
  if (typeof ts === "string") return Date.parse(ts) || 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts.seconds === "number") return ts.seconds * 1000;
  return 0;
}

function daysSince(ts) {
  const ms = toMillis(ts);
  if (!ms) return 0;
  return Math.max(0, Math.floor((Date.now() - ms) / (1000 * 60 * 60 * 24)));
}

function formatDate(ts) {
  const ms = toMillis(ts);
  if (!ms) return "Recently";
  return new Intl.DateTimeFormat("en-MY", {
    day: "numeric", month: "short", year: "numeric"
  }).format(new Date(ms));
}

function roleLabel(role) {
  if (role === "owner") return "Property Owner";
  if (role === "agent") return "Property Agent";
  return "Tenant";
}

function debounce(fn, delay = 220) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), delay);
  };
}

let toastTimer = null;
function toast(message, kind = "info") {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.className = "toast show" + (kind === "error" ? " error" : kind === "success" ? " success" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3600);
}

function setFormAlert(boxId, message, isSuccess = false) {
  const el = $(boxId);
  if (!el) return;
  if (!message) {
    el.classList.add("hidden");
    el.textContent = "";
    return;
  }
  el.textContent = message;
  el.classList.remove("hidden");
  el.classList.toggle("success", isSuccess);
}

function openConfirm(title, message, okText = "Confirm") {
  return new Promise((resolve) => {
    const dlg = $("confirmDialog");
    $("confirmTitle").textContent = title;
    $("confirmMessage").textContent = message;
    $("confirmOkBtn").textContent = okText;

    const cleanup = (result) => {
      $("confirmOkBtn").onclick = null;
      $("confirmCancelBtn").onclick = null;
      dlg.oncancel = null;
      if (dlg.open) dlg.close();
      resolve(result);
    };

    $("confirmOkBtn").onclick = () => cleanup(true);
    $("confirmCancelBtn").onclick = () => cleanup(false);
    dlg.oncancel = (e) => { e.preventDefault(); cleanup(false); };
    dlg.showModal();
  });
}

function isPosterRole(role) {
  return role === "owner" || role === "agent";
}

function normalizeImageList(prop) {
  if (Array.isArray(prop?.imageUrls) && prop.imageUrls.length) return prop.imageUrls;
  if (prop?.imageUrl) return [prop.imageUrl];
  return [FALLBACK_IMAGE];
}

function validateImageFile(file) {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return `"${file.name}" is unsupported. Please upload JPEG, PNG, or WebP images only.`;
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return `"${file.name}" exceeds the 5 MB per-photo limit (${(file.size / 1024 / 1024).toFixed(2)} MB).`;
  }
  return "";
}

/* ==========================================================================
   3. APPLICATION STATE & DEMO DATA
   ========================================================================== */

let app = null, auth = null, db = null, storage = null;
let isDemoMode = !firebaseReady;

let currentUser = null;        // { uid, email, displayName }
let currentProfile = null;     // public profile doc (`users/{uid}`)
let currentPrivate = null;     // private contact doc (`privateProfiles/{uid}`)

let allProperties = [];
let allHousemates = [];
let allRequests = [];          // housemateRequests involving currentUser
let sharedPhonesMap = {};      // { otherUid: phone } for accepted matches ONLY
let favoriteIds = new Set();
let selectedGroupUids = new Set();

let activeRequestTab = "incoming";
let activeDetailPropertyId = null;
let activeGalleryIndex = 0;
let activeCombinedFilterAmount = null;
let authMode = "login";

// Photo uploader staging array: { type: 'existing'|'new', url, file?, size?, previewUrl }
let stagedPhotos = [];
// Profile photo pending upload
let stagedProfilePhotoFile = null;
let stagedProfilePhotoRemoved = false;

// Demo Sandbox Seed Data (Strictly Selangor, Malaysia — Rental Only)
const nowMs = Date.now();
const daysAgo = (d) => new Date(nowMs - d * 86400 * 1000).toISOString();

const demoDb = {
  users: {
    "demo-tenant": {
      uid: "demo-tenant", username: "nurul_upm", name: "Nurul Aisyah", role: "tenant",
      budget: 550, location: "Serdang / Seri Kembangan", gender: "female", housing: "Apartment",
      habits: ["Quiet study", "Tidy & clean", "Non-smoker", "Cooks at home"],
      bio: "Year 2 Computer Science student at UPM looking for a calm, clean shared apartment near MRT UPM.",
      photoUrl: "", isLookingForHousemate: true
    },
    "demo-aina": {
      uid: "demo-aina", username: "aina_cs", name: "Aina Sofea", role: "tenant",
      budget: 500, location: "Serdang / Seri Kembangan", gender: "female", housing: "Apartment",
      habits: ["Quiet study", "Tidy & clean", "Non-smoker", "Early riser"],
      bio: "Undergraduate student at UPM seeking a neat housemate for a 2- or 3-bedroom rental near campus.",
      photoUrl: "", isLookingForHousemate: true
    },
    "demo-amir": {
      uid: "demo-amir", username: "amir_eng", name: "Amir Hakim", role: "tenant",
      budget: 600, location: "Bandar Baru Bangi", gender: "male", housing: "Condominium",
      habits: ["Tidy & clean", "Non-smoker", "Night owl"],
      bio: "Final-year engineering student preferring Bangi/Kajang with easy KTM or bus access.",
      photoUrl: "", isLookingForHousemate: true
    },
    "demo-danial": {
      uid: "demo-danial", username: "danial_it", name: "Danial Arif", role: "tenant",
      budget: 650, location: "Cyberjaya", gender: "male", housing: "Studio",
      habits: ["Quiet study", "Non-smoker", "Cooks at home"],
      bio: "Looking to split a condo unit near Cyberjaya MRT or shaft link bus route.",
      photoUrl: "", isLookingForHousemate: true
    },
    "demo-meiling": {
      uid: "demo-meiling", username: "meiling_upm", name: "Mei Ling Tan", role: "tenant",
      budget: 480, location: "Serdang / Seri Kembangan", gender: "female", housing: "Room",
      habits: ["Quiet study", "Tidy & clean", "Pet-free", "Early riser"],
      bio: "Dietetics undergrad looking near Serdang or Sri Serdang with reliable Wi-Fi.",
      photoUrl: "", isLookingForHousemate: true
    },
    "demo-faris": {
      uid: "demo-faris", username: "faris_agri", name: "Faris Iskandar", role: "tenant",
      budget: 450, location: "Kajang", gender: "male", housing: "Terrace House",
      habits: ["Cooks at home", "Guest-friendly", "Non-smoker"],
      bio: "Friendly final-year student looking for roommates to rent a terrace house near KTM Kajang.",
      photoUrl: "", isLookingForHousemate: true
    },
    "demo-owner": {
      uid: "demo-owner", username: "razak_owner", name: "Encik Razak", role: "owner",
      budget: 0, location: "Serdang / Seri Kembangan", gender: "any", housing: "Apartment",
      habits: [], bio: "Owner of student-friendly rentals around Serdang and Bangi.",
      photoUrl: "", isLookingForHousemate: false
    },
    "demo-agent": {
      uid: "demo-agent", username: "farah_agent", name: "Farah Nabila", role: "agent",
      budget: 0, location: "Kajang", gender: "any", housing: "Condominium",
      habits: [], bio: "Licensed Selangor rental negotiator specializing in university housing.",
      photoUrl: "", isLookingForHousemate: false
    }
  },
  privateProfiles: {
    "demo-tenant": { email: "nurul.demo@example.com",   phone: "01X-XXX-0001 (Demo)" },
    "demo-aina":   { email: "aina.demo@example.com",    phone: "01X-XXX-0002 (Demo)" },
    "demo-amir":   { email: "amir.demo@example.com",    phone: "01X-XXX-0003 (Demo)" },
    "demo-danial": { email: "danial.demo@example.com",  phone: "01X-XXX-0004 (Demo)" },
    "demo-meiling":{ email: "meiling.demo@example.com", phone: "01X-XXX-0005 (Demo)" },
    "demo-faris":  { email: "faris.demo@example.com",   phone: "01X-XXX-0006 (Demo)" },
    "demo-owner":  { email: "razak.demo@example.com",   phone: "01X-XXX-0101 (Demo)" },
    "demo-agent":  { email: "farah.demo@example.com",   phone: "01X-XXX-0201 (Demo)" }
  },
  passwords: {},
  properties: [
    {
      id: "prop-1",
      title: "Furnished Master Room at Univ 360 Place",
      price: 550, type: "Room", purpose: "Rent", state: "Selangor",
      area: "Serdang / Seri Kembangan",
      location: "Univ 360 Place, Jalan Raya 2, Seri Kembangan, Selangor",
      sqft: 240, bedrooms: 1, status: "Available",
      amenities: ["Wi-Fi", "Air-conditioning", "Water heater", "Bed & Wardrobe", "Study Desk", "Washing machine", "Fridge"],
      facilities: ["24-hr Security", "Lift", "Swimming Pool", "Gym", "Mini Market", "Access Card"],
      nearbyTransport: ["MRT", "Bus / Smart Selangor"],
      transportNote: "5-min drive to MRT UPM; Smart Selangor bus stops at gate.",
      description: "Clean private master room with attached bath and study table inside a student-friendly condo near UPM. Utilities shared equally among housemates. Standard 2+1 deposit applies.",
      imageUrls: [
        makeSvgRoomPlaceholder("Master Room · Univ 360", "#e4efe6", "#bfd4c4", "#2f5a45"),
        makeSvgRoomPlaceholder("Study Desk & Balcony View", "#ecf1eb", "#cdd9ce", "#3c6953"),
        makeSvgRoomPlaceholder("Shared Kitchen & Living", "#eef0e6", "#d4d8c4", "#546346")
      ],
      ownerId: "demo-owner", ownerName: "Encik Razak", ownerPhone: "01X-XXX-0101 (Demo)",
      createdAt: daysAgo(6), updatedAt: daysAgo(3)
    },
    {
      id: "prop-2",
      title: "2-Bedroom Shared Apartment near KTM Bangi",
      price: 980, type: "Apartment", purpose: "Rent", state: "Selangor",
      area: "Bandar Baru Bangi",
      location: "Jalan Bangi Avenue 1, Bandar Baru Bangi, Selangor",
      sqft: 820, bedrooms: 2, status: "Available",
      amenities: ["Wi-Fi", "Water heater", "Washing machine", "Fridge", "Kitchen / Cooking", "Partially Furnished"],
      facilities: ["24-hr Security", "Parking", "Surau", "Mini Market", "CCTV"],
      nearbyTransport: ["KTM", "Bus / Smart Selangor"],
      transportNote: "8-min walk to KTM Bangi feeder bus stop.",
      description: "Ideal for 2 housemates combining budgets! Bright corner unit with balcony, kitchen stove, ceiling fans in every room, and one covered parking bay.",
      imageUrls: [
        makeSvgRoomPlaceholder("2-Bed Apt · Bangi", "#e6ecf0", "#c3d1dc", "#2c4f69"),
        makeSvgRoomPlaceholder("Living Area & Balcony", "#e9eff2", "#cbd7e0", "#355d7a")
      ],
      ownerId: "demo-owner", ownerName: "Encik Razak", ownerPhone: "01X-XXX-0101 (Demo)",
      createdAt: daysAgo(12), updatedAt: daysAgo(8)
    },
    {
      id: "prop-3",
      title: "Cozy Studio Unit at Kajang East",
      price: 850, type: "Studio", purpose: "Rent", state: "Selangor",
      area: "Kajang",
      location: "Sentral Residence, Bandar Kajang, Selangor",
      sqft: 460, bedrooms: 1, status: "Available",
      amenities: ["Air-conditioning", "Water heater", "Bed & Wardrobe", "Study Desk", "Fridge", "Fully Furnished"],
      facilities: ["24-hr Security", "Lift", "Gym", "CCTV", "Access Card"],
      nearbyTransport: ["MRT", "KTM"],
      transportNote: "6-min walk to MRT Stadium Kajang station.",
      description: "Compact fully furnished studio perfect for solo undergraduate students or a pair sharing. High-speed fiber ready and strict access-card lobby.",
      imageUrls: [
        makeSvgRoomPlaceholder("Studio · Kajang", "#f1ece4", "#ddd1be", "#6b5034"),
        makeSvgRoomPlaceholder("Compact Pantry & Bath", "#f4efe8", "#dfd5c6", "#7a5e40")
      ],
      ownerId: "demo-agent", ownerName: "Farah Nabila", ownerPhone: "01X-XXX-0201 (Demo)",
      createdAt: daysAgo(19), updatedAt: daysAgo(10)
    },
    {
      id: "prop-4",
      title: "Single Room Walking Distance to UPM",
      price: 400, type: "Room", purpose: "Rent", state: "Selangor",
      area: "Serdang / Seri Kembangan",
      location: "Jalan Sri Serdang, Seri Kembangan, Selangor",
      sqft: 140, bedrooms: 1, status: "Available",
      amenities: ["Wi-Fi", "Bed & Wardrobe", "Study Desk", "Washing machine", "Kitchen / Cooking"],
      facilities: ["Parking", "CCTV", "Surau"],
      nearbyTransport: ["Walking to Campus", "Bus / Smart Selangor"],
      transportNote: "10-min walk to UPM Faculty of Computer Science gate.",
      description: "Affordable single non-aircond room inside a tidy terrace house with 4 quiet student tenants. Includes Wi-Fi and basic water bill.",
      imageUrls: [
        makeSvgRoomPlaceholder("Single Room · Sri Serdang", "#e5eee7", "#c4d6c8", "#355c44")
      ],
      ownerId: "demo-owner", ownerName: "Encik Razak", ownerPhone: "01X-XXX-0101 (Demo)",
      createdAt: daysAgo(90), updatedAt: daysAgo(74) // Intentionally >60 days to demonstrate SRS 5.2 stale warning
    },
    {
      id: "prop-5",
      title: "3-Bedroom Condo at Tamarind Cyberjaya",
      price: 1500, type: "Condominium", purpose: "Rent", state: "Selangor",
      area: "Cyberjaya",
      location: "Persiaran Multimedia, Cyberjaya, Selangor",
      sqft: 980, bedrooms: 3, status: "Available",
      amenities: ["Wi-Fi", "Air-conditioning", "Water heater", "Washing machine", "Fridge", "Kitchen / Cooking", "Fully Furnished"],
      facilities: ["24-hr Security", "Parking", "Lift", "Swimming Pool", "Gym", "Mini Market", "Access Card"],
      nearbyTransport: ["MRT", "Bus / Smart Selangor"],
      transportNote: "Direct shuttle bus to MRT Cyberjaya Utara.",
      description: "Spacious 3-bedroom condo great for 3–4 housemates pooling budgets (RM 375–500/person). Above cafes, study lounge, and 24-hr grocers.",
      imageUrls: [
        makeSvgRoomPlaceholder("3-Bed Condo · Cyberjaya", "#e9ece8", "#ccd3cb", "#385443"),
        makeSvgRoomPlaceholder("Dining & Study Corner", "#edf0ec", "#d2d9d1", "#41614e")
      ],
      ownerId: "demo-agent", ownerName: "Farah Nabila", ownerPhone: "01X-XXX-0201 (Demo)",
      createdAt: daysAgo(5), updatedAt: daysAgo(1)
    },
    {
      id: "prop-6",
      title: "Terrace House Share near LRT Subang / Puchong",
      price: 1350, type: "Terrace House", purpose: "Rent", state: "Selangor",
      area: "Puchong",
      location: "Bandar Puteri Puchong, Selangor",
      sqft: 1400, bedrooms: 4, status: "Pending",
      amenities: ["Water heater", "Washing machine", "Fridge", "Kitchen / Cooking", "Partially Furnished"],
      facilities: ["Parking", "Playground", "Mini Market"],
      nearbyTransport: ["LRT", "Bus / Smart Selangor"],
      transportNote: "10-min walk to LRT Bandar Puteri station.",
      description: "Double-storey terrace house with 4 rooms, fenced porch for motorcycles/cars, and quiet residential street. Currently viewing pending.",
      imageUrls: [
        makeSvgRoomPlaceholder("4-Bed Terrace · Puchong", "#f0e9e4", "#d9cbc1", "#684e3d")
      ],
      ownerId: "demo-agent", ownerName: "Farah Nabila", ownerPhone: "01X-XXX-0201 (Demo)",
      createdAt: daysAgo(22), updatedAt: daysAgo(14)
    }
  ],
  housemateRequests: [
    {
      id: makePairId("demo-aina", "demo-tenant"),
      fromUid: "demo-aina", toUid: "demo-tenant",
      participantIds: ["demo-aina", "demo-tenant"],
      status: "pending",
      createdAt: daysAgo(2), updatedAt: daysAgo(2)
    },
    {
      id: makePairId("demo-amir", "demo-tenant"),
      fromUid: "demo-tenant", toUid: "demo-amir",
      participantIds: ["demo-amir", "demo-tenant"],
      status: "accepted",
      createdAt: daysAgo(5), updatedAt: daysAgo(4)
    }
  ],
  reports: []
};

/* ==========================================================================
   4. INITIALISATION & POPULATING UI CONTROLS
   ========================================================================== */

function populateSelectOptions() {
  const areaOptions = SELANGOR_AREAS.map(
    (a) => `<option value="${escapeHTML(a)}">${escapeHTML(a)}</option>`
  ).join("");
  $("filterArea").innerHTML = `<option value="">All Selangor areas</option>${areaOptions}`;
  $("hmAreaFilter").innerHTML = `<option value="">All Selangor areas</option>${areaOptions}`;
  $("pArea").innerHTML = `<option value="">Select Selangor area…</option>${areaOptions}`;

  const renderChips = (containerId, name, list) => {
    $(containerId).innerHTML = list.map((item) => `
      <label class="chip-option">
        <input type="checkbox" name="${escapeHTML(name)}" value="${escapeHTML(item)}">
        <span>${escapeHTML(item)}</span>
      </label>
    `).join("");
  };
  renderChips("amenitiesChips", "amenities", AMENITIES_LIST);
  renderChips("facilitiesChips", "facilities", FACILITIES_LIST);
  renderChips("transportChips", "transport", TRANSPORT_LIST);
}

function getCheckedValues(containerId) {
  return [...$(containerId).querySelectorAll('input[type="checkbox"]:checked')].map((i) => i.value);
}

function setCheckedValues(containerId, values = []) {
  const set = new Set(values);
  $(containerId).querySelectorAll('input[type="checkbox"]').forEach((i) => {
    i.checked = set.has(i.value);
  });
}

function initialiseApp() {
  populateSelectOptions();
  setupConnectivityListeners();
  setupNavigationAndModals();
  setupPropertyEvents();
  setupHousemateEvents();
  setupCalculatorEvents();
  setupAuthEvents();
  setupInactivityMonitor();
  loadDemoLocalPrefs();

  if (isDemoMode) {
    $("demoBar").classList.remove("hidden");
    $("authDemoNote").classList.remove("hidden");
    setupDemoRoleSwitcher();
    switchDemoRole("tenant"); // Pre-load Nurul (Student) so every feature works right out of the box
  } else {
    initialiseFirebase();
  }

  calculateBudget();
}

/* ==========================================================================
   5. CONNECTIVITY & NAVIGATION
   ========================================================================== */

function setupConnectivityListeners() {
  const updateOnline = () => {
    $("offlineBanner").classList.toggle("hidden", navigator.onLine);
  };
  window.addEventListener("online", () => {
    updateOnline();
    toast("Back online. Refreshing data…", "success");
    if (!isDemoMode) {
      loadProperties();
      if (currentUser) loadHousematesAndRequests();
    }
  });
  window.addEventListener("offline", updateOnline);
  $("retryConnectionBtn").addEventListener("click", () => {
    updateOnline();
    if (!navigator.onLine) {
      toast("Still offline. Check your Wi-Fi or mobile data.", "error");
      return;
    }
    loadProperties();
    if (currentUser) loadHousematesAndRequests();
  });
  updateOnline();
}

function closeMobileNav() {
  $("mainNav").classList.remove("open");
  $("navBackdrop").classList.add("hidden");
  $("menuToggle").setAttribute("aria-expanded", "false");
}

function showView(name) {
  const target = $(name + "View");
  if (!target) return;

  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  target.classList.add("active");

  const activeNavKey = name === "propertyDetail" ? "properties" : name === "profile" ? "" : name;
  document.querySelectorAll(".nav-link").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === activeNavKey);
  });

  closeMobileNav();
  window.scrollTo({ top: 0, behavior: "smooth" });

  if (name === "properties") loadProperties();
  if (name === "housemates") loadHousematesAndRequests();
  if (name === "calculator") renderCombinedBudgetBuilder();
  if (name === "dashboard") renderDashboard();
  if (name === "profile") renderProfilePage();
}

function setupNavigationAndModals() {
  document.addEventListener("click", (e) => {
    const viewTrigger = e.target.closest("[data-view]");
    if (viewTrigger) {
      e.preventDefault();
      showView(viewTrigger.dataset.view);
      return;
    }
    const demoWaBtn = e.target.closest("[data-demo-wa]");
    if (demoWaBtn) {
      openDemoWhatsAppPreview(
        demoWaBtn.dataset.demoWa,
        demoWaBtn.dataset.demoWaName,
        demoWaBtn.dataset.demoWaMsg
      );
      return;
    }
    const closeTrigger = e.target.closest("[data-close-dialog]");
    if (closeTrigger) {
      const dlg = $(closeTrigger.dataset.closeDialog);
      if (dlg?.open) dlg.close();
      return;
    }
  });

  // Close dialogs on backdrop click
  document.querySelectorAll("dialog.modal").forEach((dlg) => {
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg && dlg.id !== "confirmDialog" && dlg.id !== "idleDialog") {
        dlg.close();
      }
    });
  });

  $("menuToggle").addEventListener("click", () => {
    const open = !$("mainNav").classList.contains("open");
    $("mainNav").classList.toggle("open", open);
    $("navBackdrop").classList.toggle("hidden", !open);
    $("menuToggle").setAttribute("aria-expanded", String(open));
  });
  $("navBackdrop").addEventListener("click", closeMobileNav);

  $("openHelpNavBtn").addEventListener("click", () => {
    closeMobileNav();
    $("helpDialog").showModal();
  });
  $("openHelpFooterBtn").addEventListener("click", () => $("helpDialog").showModal());
  $("demoWaCopyBtn").addEventListener("click", async () => {
    const text = $("demoWaMessage").value;
    try {
      await navigator.clipboard.writeText(text);
      toast("Preview message copied to clipboard.", "success");
    } catch {
      $("demoWaMessage").select();
      toast("Message selected — press Ctrl+C / Cmd+C to copy.");
    }
  });
}

/* ==========================================================================
   6. DEMO MODE ROLE SWITCHER & LOCAL PERSISTENCE
   ========================================================================== */

function loadDemoLocalPrefs() {
  try {
    const savedFavs = JSON.parse(localStorage.getItem("ahs_demo_favs") || "[]");
    if (Array.isArray(savedFavs)) favoriteIds = new Set(savedFavs);
    const savedGrp = JSON.parse(localStorage.getItem("ahs_demo_group") || "[]");
    if (Array.isArray(savedGrp)) selectedGroupUids = new Set(savedGrp);
  } catch { /* ignore storage errors */ }
}

function saveDemoLocalPrefs() {
  if (!isDemoMode) return;
  try {
    localStorage.setItem("ahs_demo_favs", JSON.stringify([...favoriteIds]));
    localStorage.setItem("ahs_demo_group", JSON.stringify([...selectedGroupUids]));
  } catch { /* ignore */ }
}

function setupDemoRoleSwitcher() {
  document.querySelectorAll("[data-demo-role]").forEach((btn) => {
    btn.addEventListener("click", () => switchDemoRole(btn.dataset.demoRole));
  });
}

function switchDemoRole(roleKey) {
  document.querySelectorAll("[data-demo-role]").forEach((b) => {
    b.classList.toggle("active", b.dataset.demoRole === roleKey);
  });

  if (roleKey === "guest") {
    currentUser = null;
    currentProfile = null;
    currentPrivate = null;
    allRequests = [];
    sharedPhonesMap = {};
  } else {
    const uid = `demo-${roleKey}`;
    currentProfile = demoDb.users[uid];
    currentPrivate = demoDb.privateProfiles[uid];
    currentUser = {
      uid,
      email: currentPrivate.email,
      displayName: currentProfile.name
    };
  }

  updateHeaderUI();
  resetIdleTimer();
  syncDemoDataToState();
  refreshActiveView();
}

function syncDemoDataToState() {
  allProperties = demoDb.properties.map((p) => ({ ...p }));
  allHousemates = Object.values(demoDb.users).filter(
    (u) => u.role === "tenant" && u.isLookingForHousemate !== false && Number(u.budget) > 0
  );
  if (currentUser) {
    allRequests = demoDb.housemateRequests
      .filter((r) => r.participantIds.includes(currentUser.uid))
      .map((r) => ({ ...r }));
    sharedPhonesMap = {};
    allRequests.forEach((r) => {
      if (r.status === "accepted") {
        const otherUid = r.fromUid === currentUser.uid ? r.toUid : r.fromUid;
        sharedPhonesMap[otherUid] = demoDb.privateProfiles[otherUid]?.phone || "";
      }
    });
  } else {
    allRequests = [];
    sharedPhonesMap = {};
  }
  updateNotificationBadge();
}

function refreshActiveView() {
  const active = document.querySelector(".view.active");
  if (!active) return;
  if (active.id === "propertiesView") loadProperties();
  if (active.id === "propertyDetailView" && activeDetailPropertyId) renderPropertyDetail(activeDetailPropertyId);
  if (active.id === "housematesView") loadHousematesAndRequests();
  if (active.id === "calculatorView") renderCombinedBudgetBuilder();
  if (active.id === "dashboardView") renderDashboard();
  if (active.id === "profileView") renderProfilePage();
}

/* ==========================================================================
   7. FIREBASE INITIALISATION & AUTHENTICATION (SRS 4.1 & 5.3)
   ========================================================================== */

function initialiseFirebase() {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    storage = getStorage(app);

    onAuthStateChanged(auth, async (user) => {
      if (user) {
        currentUser = user;
        await fetchCurrentUserDocs(user.uid);
        await fetchFavoritesFromFirestore();
        await loadHousematesAndRequests();
        resetIdleTimer();
      } else {
        currentUser = null;
        currentProfile = null;
        currentPrivate = null;
        allRequests = [];
        sharedPhonesMap = {};
        favoriteIds.clear();
        selectedGroupUids.clear();
        clearIdleTimers();
      }
      updateHeaderUI();
      updateNotificationBadge();
      refreshActiveView();
    });
    loadProperties();
  } catch (err) {
    console.error("Firebase init failed:", err);
    toast("Firebase configuration error. Check firebase-config.js and console.", "error");
  }
}

async function fetchCurrentUserDocs(uid) {
  try {
    const [pubSnap, privSnap] = await Promise.all([
      getDoc(doc(db, "users", uid)),
      getDoc(doc(db, "privateProfiles", uid))
    ]);
    currentProfile = pubSnap.exists() ? pubSnap.data() : null;
    currentPrivate = privSnap.exists() ? privSnap.data() : { email: currentUser?.email || "", phone: "" };
  } catch (err) {
    console.error(err);
    toast("Could not load your profile details. Please check your connection.", "error");
  }
}

function updateHeaderUI() {
  const signedIn = Boolean(currentUser);
  $("userChip").classList.toggle("hidden", !signedIn);
  $("authButton").textContent = signedIn ? "Log out" : "Sign in";

  if (signedIn) {
    const name = currentProfile?.name || currentUser.displayName || currentUser.email;
    $("userLabel").textContent = name;
    $("roleBadge").textContent = roleLabel(currentProfile?.role || "tenant");
    $("roleBadge").classList.remove("hidden");

    const avatarEl = $("headerAvatar");
    if (currentProfile?.photoUrl) {
      avatarEl.innerHTML = `<img src="${escapeHTML(safeImageUrl(currentProfile.photoUrl))}" alt="">`;
    } else {
      avatarEl.textContent = (name || "U").charAt(0).toUpperCase();
    }
  } else {
    $("roleBadge").classList.add("hidden");
  }
}

function updateNotificationBadge() {
  const badge = $("navRequestBadge");
  if (!currentUser) {
    badge.classList.add("hidden");
    return;
  }
  const incomingPending = allRequests.filter(
    (r) => r.toUid === currentUser.uid && r.status === "pending"
  ).length;
  badge.textContent = String(incomingPending);
  badge.classList.toggle("hidden", incomingPending === 0);
}

function openAuthDialog(mode = "login") {
  authMode = mode;
  setFormAlert("authErrorBox", "");
  updateAuthModeUI();
  $("authDialog").showModal();
}

function updateAuthModeUI() {
  const isReg = authMode === "register";
  $("authEyebrow").textContent = isReg ? "JOIN AHS SELANGOR" : "WELCOME BACK";
  $("authTitle").textContent = isReg ? "Create your AHS account" : "Sign in to AHS";
  $("authSub").textContent = isReg
    ? "Register as a student tenant, property owner, or agent."
    : "Use your registered Email or User ID and password.";
  $("loginIdLabel").classList.toggle("hidden", isReg);
  $("registerFields").classList.toggle("hidden", !isReg);
  $("loginHelpers").classList.toggle("hidden", isReg);
  $("authSubmit").textContent = isReg ? "Create account" : "Sign in";
  $("switchPrompt").textContent = isReg ? "Already have an account?" : "New to AHS?";
  $("switchAuth").textContent = isReg ? "Sign in" : "Create account";
  $("authPassword").setAttribute("autocomplete", isReg ? "new-password" : "current-password");
}

function mapAuthError(err) {
  const map = {
    "auth/email-already-in-use": "This email address is already registered.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/weak-password": "Password must be at least 6 characters long.",
    "auth/invalid-credential": "Invalid User ID / email or password.",
    "auth/user-not-found": "No account found with those credentials.",
    "auth/wrong-password": "Invalid User ID / email or password.",
    "auth/too-many-requests": "Too many attempts. Please wait a few minutes and try again.",
    "auth/network-request-failed": "Network error. Please check your internet connection."
  };
  return map[err?.code] || err?.message || "Authentication failed. Please try again.";
}

function setupAuthEvents() {
  $("authButton").addEventListener("click", () => {
    if (currentUser) doSignOut();
    else openAuthDialog("login");
  });

  $("switchAuth").addEventListener("click", () => {
    authMode = authMode === "login" ? "register" : "login";
    setFormAlert("authErrorBox", "");
    updateAuthModeUI();
  });

  $("togglePasswordBtn").addEventListener("click", () => {
    const inp = $("authPassword");
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    $("togglePasswordBtn").textContent = show ? "Hide" : "Show";
  });

  $("forgotPasswordBtn").addEventListener("click", async () => {
    setFormAlert("authErrorBox", "");
    const identifier = $("authIdentifier").value.trim();
    if (!identifier || !identifier.includes("@")) {
      setFormAlert("authErrorBox", "Enter your registered email address in the Email box first, then click Forgot password.");
      return;
    }
    if (isDemoMode) {
      setFormAlert("authErrorBox", "Demo mode does not send real emails. Use the top demo role switcher instead.", true);
      return;
    }
    try {
      await sendPasswordResetEmail(auth, identifier);
      setFormAlert("authErrorBox", "Password reset email sent. Check your inbox and spam folder.", true);
    } catch (err) {
      setFormAlert("authErrorBox", mapAuthError(err));
    }
  });

  $("authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    setFormAlert("authErrorBox", "");
    const password = $("authPassword").value;

    if (password.length < 6) {
      setFormAlert("authErrorBox", "Password must be at least 6 characters long.");
      return;
    }

    const submitBtn = $("authSubmit");
    submitBtn.disabled = true;

    try {
      if (authMode === "register") {
        await handleRegister(password);
      } else {
        await handleLogin(password);
      }
      $("authDialog").close();
      $("authForm").reset();
      $("authPassword").type = "password";
      $("togglePasswordBtn").textContent = "Show";
    } catch (err) {
      console.error(err);
      setFormAlert("authErrorBox", mapAuthError(err));
    } finally {
      submitBtn.disabled = false;
    }
  });

  $("housemateGateSignIn").addEventListener("click", () => openAuthDialog("login"));
}

async function handleRegister(password) {
  const name = $("authName").value.trim();
  const usernameRaw = $("authUserId").value.trim();
  const usernameLower = usernameRaw.toLowerCase();
  const email = $("authEmail").value.trim().toLowerCase();
  const phone = $("authPhone").value.trim();
  const role = $("authRole").value;

  if (!name) throw new Error("Please enter your full name.");
  if (!/^[a-z0-9_.-]{3,30}$/.test(usernameLower)) {
    throw new Error("User ID must be 3–30 characters (letters, numbers, _, ., - only).");
  }
  if (!email.includes("@")) throw new Error("Please enter a valid email address.");
  if (!isValidPhone(phone)) throw new Error("Please enter a valid Malaysian WhatsApp contact number (e.g. 01X-XXXXXXX).");

  if (isDemoMode) {
    const existing = Object.values(demoDb.users).find((u) => (u.username || "").toLowerCase() === usernameLower);
    if (existing) throw new Error("This User ID is already taken. Please choose a different User ID.");
    const uid = "demo-user-" + Date.now();
    demoDb.users[uid] = {
      uid, username: usernameLower, name, role,
      budget: role === "tenant" ? 500 : 0,
      location: "Serdang / Seri Kembangan",
      gender: "any", housing: "Room", habits: [], bio: "",
      photoUrl: "", isLookingForHousemate: role === "tenant"
    };
    demoDb.privateProfiles[uid] = { email, phone };
    demoDb.passwords[email] = password;
    currentProfile = demoDb.users[uid];
    currentPrivate = demoDb.privateProfiles[uid];
    currentUser = { uid, email, displayName: name };
    updateHeaderUI();
    syncDemoDataToState();
    resetIdleTimer();
    toast("Registration successful! Welcome to AHS (Demo Mode).", "success");
    showView(role === "tenant" ? "profile" : "dashboard");
    return;
  }

  // Live Firebase: check uniqueness of User ID first (SRS 4.1.2)
  const unameRef = doc(db, "usernames", usernameLower);
  const unameSnap = await getDoc(unameRef);
  if (unameSnap.exists()) {
    throw new Error("This User ID is already taken. Please choose a different User ID.");
  }

  const cred = await createUserWithEmailAndPassword(auth, email, password);
  try {
    await updateProfile(cred.user, { displayName: name });
    const pubProfile = {
      uid: cred.user.uid,
      username: usernameLower,
      name, role,
      budget: role === "tenant" ? 500 : 0,
      location: "Serdang / Seri Kembangan",
      gender: "any", housing: "Room", habits: [], bio: "",
      photoUrl: "", isLookingForHousemate: role === "tenant",
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    };
    const batch = writeBatch(db);
    batch.set(unameRef, { uid: cred.user.uid, email, createdAt: serverTimestamp() });
    batch.set(doc(db, "users", cred.user.uid), pubProfile);
    batch.set(doc(db, "privateProfiles", cred.user.uid), {
      email, phone, updatedAt: serverTimestamp()
    });
    await batch.commit();

    currentProfile = pubProfile;
    currentPrivate = { email, phone };
    toast("Registration successful! Welcome to AHS.", "success");
    showView(role === "tenant" ? "profile" : "dashboard");
  } catch (err) {
    // Roll back Auth account if profile/username reservation failed
    try { await deleteUser(cred.user); } catch { /* ignore */ }
    throw new Error("Could not complete registration (User ID may already be taken). Please try again.");
  }
}

async function handleLogin(password) {
  const identifier = $("authIdentifier").value.trim();
  if (!identifier) throw new Error("Please enter your Email or User ID.");

  if (isDemoMode) {
    const idLower = identifier.toLowerCase();
    const userObj = Object.values(demoDb.users).find(
      (u) => u.username?.toLowerCase() === idLower ||
        demoDb.privateProfiles[u.uid]?.email?.toLowerCase() === idLower
    );
    if (!userObj) throw new Error("No demo account found. Try nurul_upm or use the top Demo Role Switcher.");
    const priv = demoDb.privateProfiles[userObj.uid];
    if (demoDb.passwords[priv.email] && demoDb.passwords[priv.email] !== password) {
      throw new Error("Invalid User ID / email or password.");
    }
    currentProfile = userObj;
    currentPrivate = priv;
    currentUser = { uid: userObj.uid, email: priv.email, displayName: userObj.name };
    updateHeaderUI();
    syncDemoDataToState();
    resetIdleTimer();
    toast(`Signed in as ${userObj.name}.`, "success");
    showView("home");
    return;
  }

  let emailToUse = identifier;
  if (!identifier.includes("@")) {
    const unameSnap = await getDoc(doc(db, "usernames", identifier.toLowerCase()));
    if (!unameSnap.exists()) {
      throw new Error("Invalid User ID / email or password.");
    }
    emailToUse = unameSnap.data().email;
  }
  await signInWithEmailAndPassword(auth, emailToUse, password);
  toast("Signed in successfully.", "success");
  showView("home");
}

async function doSignOut(reason = "You have logged out safely.") {
  clearIdleTimers();
  if ($("idleDialog").open) $("idleDialog").close();

  if (isDemoMode) {
    switchDemoRole("guest");
    toast(reason);
    showView("home");
    return;
  }

  try {
    await signOut(auth);
    toast(reason);
    showView("home");
  } catch (err) {
    toast("Log out failed: " + err.message, "error");
  }
}

/* ==========================================================================
   8. INACTIVITY AUTO-LOGOUT (SRS 5.3.6)
   ========================================================================== */

let idleWarnTimer = null;
let idleLogoutTimer = null;
let idleCountdownInterval = null;
let lastActivityMark = 0;

function clearIdleTimers() {
  clearTimeout(idleWarnTimer);
  clearTimeout(idleLogoutTimer);
  clearInterval(idleCountdownInterval);
}

function resetIdleTimer() {
  if (!currentUser) return;
  const now = Date.now();
  if (now - lastActivityMark < 5000 && !$("idleDialog").open) return;
  lastActivityMark = now;

  clearIdleTimers();
  idleWarnTimer = setTimeout(() => {
    if (!currentUser) return;
    let remaining = 120;
    $("idleCountdown").textContent = String(remaining);
    $("idleDialog").showModal();
    idleCountdownInterval = setInterval(() => {
      remaining -= 1;
      $("idleCountdown").textContent = String(Math.max(0, remaining));
      if (remaining <= 0) clearInterval(idleCountdownInterval);
    }, 1000);
  }, IDLE_WARN_MS);

  idleLogoutTimer = setTimeout(() => {
    if (currentUser) doSignOut("Signed out automatically due to inactivity.");
  }, IDLE_LOGOUT_MS);
}

function setupInactivityMonitor() {
  ["click", "keydown", "mousemove", "scroll", "touchstart"].forEach((evt) => {
    document.addEventListener(evt, () => {
      if (currentUser && !$("idleDialog").open) resetIdleTimer();
    }, { passive: true });
  });
  $("idleStayBtn").addEventListener("click", () => {
    $("idleDialog").close();
    lastActivityMark = 0;
    resetIdleTimer();
    toast("Session extended.");
  });
  $("idleSignOutBtn").addEventListener("click", () => doSignOut());
}

/* ==========================================================================
   9. FAVORITES / BOOKMARKS
   ========================================================================== */

async function fetchFavoritesFromFirestore() {
  if (isDemoMode || !currentUser || !db) return;
  try {
    const snap = await getDocs(collection(db, "users", currentUser.uid, "favorites"));
    favoriteIds = new Set(snap.docs.map((d) => d.id));
  } catch (err) {
    console.error("Failed loading favorites:", err);
  }
}

async function toggleFavorite(propertyId) {
  if (!currentUser) {
    openAuthDialog("login");
    toast("Sign in to save favourite listings.");
    return;
  }
  const willSave = !favoriteIds.has(propertyId);
  if (willSave) favoriteIds.add(propertyId);
  else favoriteIds.delete(propertyId);

  if (isDemoMode) {
    saveDemoLocalPrefs();
    toast(willSave ? "Listing saved to your Dashboard." : "Removed from saved listings.");
  } else {
    try {
      const refDoc = doc(db, "users", currentUser.uid, "favorites", propertyId);
      if (willSave) await setDoc(refDoc, { savedAt: serverTimestamp() });
      else await deleteDoc(refDoc);
      toast(willSave ? "Listing saved to your Dashboard." : "Removed from saved listings.");
    } catch (err) {
      if (willSave) favoriteIds.delete(propertyId);
      else favoriteIds.add(propertyId);
      toast("Could not update saved listing: " + err.message, "error");
    }
  }
  renderPropertyCards(getFilteredProperties());
  if ($("propertyDetailView").classList.contains("active") && activeDetailPropertyId === propertyId) {
    updateDetailFavButton(propertyId);
  }
  if ($("dashboardView").classList.contains("active")) renderDashboard();
}

function updateDetailFavButton(propertyId) {
  const saved = favoriteIds.has(propertyId);
  $("detailFavoriteBtn").textContent = saved ? "♥ Saved" : "♡ Save listing";
}

/* ==========================================================================
   10. PROPERTIES DIRECTORY & FILTERING (SRS 4.2)
   ========================================================================== */

function setupPropertyEvents() {
  $("propertyFilterForm").addEventListener("submit", (e) => {
    e.preventDefault();
    applyPropertyFilters();
  });

  const debouncedFilter = debounce(applyPropertyFilters, 250);
  $("searchKeyword").addEventListener("input", debouncedFilter);
  ["filterArea", "propertyType", "filterBedrooms", "filterTransport", "sortProperties", "filterAvailableOnly"].forEach((id) => {
    $(id).addEventListener("change", applyPropertyFilters);
  });

  $("clearFilters").addEventListener("click", () => {
    $("filterArea").value = "";
    $("searchKeyword").value = "";
    $("minRent").value = "";
    $("maxRent").value = "";
    $("propertyType").value = "";
    $("filterBedrooms").value = "";
    $("filterTransport").value = "";
    $("sortProperties").value = "newest";
    $("filterAvailableOnly").checked = true;
    activeCombinedFilterAmount = null;
    $("combinedBudgetBanner").classList.add("hidden");
    applyPropertyFilters();
  });

  $("refreshPropertiesBtn").addEventListener("click", loadProperties);

  $("useCombinedBudgetBtn").addEventListener("click", () => {
    if (!currentUser) {
      openAuthDialog("login");
      toast("Sign in to use your saved or combined budget.");
      return;
    }
    const { total } = getCombinedBudgetStats();
    if (total <= 0) {
      toast("Set your monthly budget in Profile first.", "error");
      showView("profile");
      return;
    }
    $("maxRent").value = String(total);
    if (currentProfile?.location) $("filterArea").value = currentProfile.location;
    activeCombinedFilterAmount = total;
    $("combinedBudgetBannerText").textContent = `Filtering Selangor rentals up to your ${selectedGroupUids.size ? "combined group" : "monthly"} budget of ${moneyShort(total)}/month.`;
    $("combinedBudgetBanner").classList.remove("hidden");
    applyPropertyFilters();
  });

  $("dismissCombinedBannerBtn").addEventListener("click", () => {
    activeCombinedFilterAmount = null;
    $("combinedBudgetBanner").classList.add("hidden");
  });

  $("addPropertyBtn").addEventListener("click", () => openPropertyForm());
  $("homePostPropertyBtn").addEventListener("click", () => openPropertyForm());

  // Multi-photo uploader & drag/drop
  const dropzone = $("photoDropzone");
  const photoInput = $("pPhotos");

  photoInput.addEventListener("change", (e) => {
    addFilesToStaging([...e.target.files]);
    photoInput.value = "";
  });

  ["dragenter", "dragover"].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
    });
  });
  dropzone.addEventListener("drop", (e) => {
    addFilesToStaging([...e.dataTransfer.files]);
  });

  $("propertyForm").addEventListener("submit", handlePropertySubmit);

  // Property Detail controls
  $("backToListingsBtn").addEventListener("click", () => showView("properties"));
  $("detailFavoriteBtn").addEventListener("click", () => {
    if (activeDetailPropertyId) toggleFavorite(activeDetailPropertyId);
  });
  $("detailReportBtn").addEventListener("click", () => {
    if (!currentUser) {
      openAuthDialog("login");
      toast("Please sign in to report a listing.");
      return;
    }
    const p = allProperties.find((x) => x.id === activeDetailPropertyId);
    if (!p) return;
    $("reportPropertyId").value = p.id;
    $("reportListingName").textContent = p.title;
    $("reportForm").reset();
    $("reportDialog").showModal();
  });

  $("reportForm").addEventListener("submit", handleReportSubmit);
}

function renderPropertySkeletons() {
  const grid = $("propertyGrid");
  grid.innerHTML = Array.from({ length: 6 }).map(() => `
    <div class="skeleton-card" aria-hidden="true">
      <div class="skeleton skeleton-img"></div>
      <div class="skeleton skeleton-line"></div>
      <div class="skeleton skeleton-line short"></div>
      <div class="skeleton skeleton-line" style="height:24px;width:40%"></div>
    </div>
  `).join("");
}

async function loadProperties() {
  const grid = $("propertyGrid");
  if (isDemoMode) {
    allProperties = demoDb.properties.map((p) => ({ ...p }));
    applyPropertyFilters();
    return;
  }

  renderPropertySkeletons();
  try {
    const snap = await getDocs(collection(db, "properties"));
    allProperties = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    applyPropertyFilters();
  } catch (err) {
    console.error("Error loading listings:", err);
    $("propertyCount").textContent = "Unable to load listings";
    grid.innerHTML = `
      <div class="empty-state">
        <h3>Connection problem</h3>
        <p>Could not retrieve rental listings from the database. Please check your internet connection and Firestore rules.</p>
        <button type="button" class="btn btn-primary" id="retryLoadPropsBtn">Retry</button>
      </div>`;
    $("retryLoadPropsBtn")?.addEventListener("click", loadProperties);
  }
}

function getFilteredProperties() {
  const area = $("filterArea").value;
  const keyword = $("searchKeyword").value.trim().toLowerCase();
  const minVal = $("minRent").value !== "" ? Number($("minRent").value) : null;
  const maxVal = $("maxRent").value !== "" ? Number($("maxRent").value) : null;
  const type = $("propertyType").value;
  const minBeds = $("filterBedrooms").value ? Number($("filterBedrooms").value) : 0;
  const transport = $("filterTransport").value;
  const availOnly = $("filterAvailableOnly").checked;
  const sort = $("sortProperties").value;

  if (minVal !== null && maxVal !== null && minVal > maxVal) {
    toast("Minimum rent cannot exceed maximum rent.", "error");
    return [];
  }

  const filtered = allProperties.filter((p) => {
    if (p.purpose && p.purpose !== "Rent") return false;
    if (availOnly && (p.status || "Available") !== "Available") return false;
    if (area && (p.area || "") !== area && !String(p.location || "").toLowerCase().includes(area.toLowerCase())) {
      return false;
    }
    if (minVal !== null && Number(p.price) < minVal) return false;
    if (maxVal !== null && Number(p.price) > maxVal) return false;
    if (type && p.type !== type) return false;
    if (minBeds && Number(p.bedrooms || 0) < minBeds) return false;
    if (transport) {
      const list = Array.isArray(p.nearbyTransport) ? p.nearbyTransport : [];
      const hay = (list.join(" ") + " " + (p.transportNote || "")).toLowerCase();
      if (!hay.includes(transport.toLowerCase().split(" ")[0])) return false;
    }
    if (keyword) {
      const hay = [
        p.title, p.location, p.area, p.description, p.type,
        (p.amenities || []).join(" "),
        (p.facilities || []).join(" "),
        (p.nearbyTransport || []).join(" "),
        p.transportNote || ""
      ].join(" ").toLowerCase();
      if (!hay.includes(keyword)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === "price-asc") return Number(a.price) - Number(b.price);
    if (sort === "price-desc") return Number(b.price) - Number(a.price);
    if (sort === "size-desc") return Number(b.sqft || 0) - Number(a.sqft || 0);
    return toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt);
  });

  return filtered;
}

function applyPropertyFilters() {
  renderPropertyCards(getFilteredProperties());
}

function renderPropertyCards(items) {
  const grid = $("propertyGrid");
  $("propertyCount").textContent = `${items.length} Selangor rental ${items.length === 1 ? "property" : "properties"} found`;

  if (!items.length) {
    // SRS 4.2.3 REQ-4 exact message
    grid.innerHTML = `
      <div class="empty-state">
        <h3>No result was found</h3>
        <p>No Selangor rental listings match your current filters. Try widening your budget or clicking Reset.</p>
        <button type="button" class="btn btn-outline" id="emptyResetFiltersBtn">Reset filters</button>
      </div>`;
    $("emptyResetFiltersBtn")?.addEventListener("click", () => $("clearFilters").click());
    return;
  }

  const userBudget = currentUser ? getCombinedBudgetStats().total : 0;

  grid.innerHTML = items.map((p) => {
    const imgs = normalizeImageList(p);
    const status = p.status || "Available";
    const statusClass = status.toLowerCase();
    const isStale = daysSince(p.updatedAt || p.createdAt) > STALE_LISTING_DAYS;
    const isFav = favoriteIds.has(p.id);
    const isMine = currentUser && p.ownerId === currentUser.uid;
    const transportTag = (p.nearbyTransport || [])[0] || "";
    const waMsg = `Hi, I saw "${p.title}" (${moneyShort(p.price)}/month, ${p.area || p.location}) on AHS Selangor Student Rentals. Is it still available?`;
    const waBtn = renderWhatsAppAction(p.ownerPhone || p.whatsapp, p.ownerName || "Property Owner", waMsg, "WhatsApp");

    let fitHtml = "";
    if (userBudget > 0 && status === "Available") {
      const diff = userBudget - Number(p.price);
      if (diff >= 0) {
        fitHtml = `<div class="budget-fit-note">✓ Fits your ${selectedGroupUids.size ? "combined " : ""}budget (${moneyShort(diff)} spare)</div>`;
      } else {
        fitHtml = `<div class="budget-fit-note over">${moneyShort(Math.abs(diff))} above your ${selectedGroupUids.size ? "combined " : ""}budget</div>`;
      }
    }

    return `
      <article class="property-card">
        <div class="property-image" data-open-detail="${escapeHTML(p.id)}">
          <img src="${escapeHTML(safeImageUrl(imgs[0]))}" alt="${escapeHTML(p.title)}" loading="lazy">
          <div class="img-overlay-top">
            <div class="img-badges">
              <span class="status-pill ${escapeHTML(statusClass)}">${escapeHTML(status)}</span>
              ${isStale ? '<span class="status-pill warn">Verify date</span>' : ""}
            </div>
            <button type="button" class="fav-btn ${isFav ? "active" : ""}" data-fav="${escapeHTML(p.id)}" aria-label="${isFav ? "Remove bookmark" : "Save listing"}">
              ${isFav ? "♥" : "♡"}
            </button>
          </div>
          ${imgs.length > 1 ? `<span class="photo-count-pill">📷 ${imgs.length}</span>` : ""}
        </div>

        <div class="property-body">
          <div class="tag-row">
            <span class="tag">${escapeHTML(p.type || "Room")}</span>
            <span class="tag tag-muted">${escapeHTML(p.area || "Selangor")}</span>
            ${transportTag ? `<span class="tag tag-transport">🚆 ${escapeHTML(transportTag)}</span>` : ""}
          </div>
          <h3 data-open-detail="${escapeHTML(p.id)}">${escapeHTML(p.title)}</h3>
          <div class="property-location">⌖ ${escapeHTML(p.location)}</div>
          <div class="property-specs">
            <span>${p.bedrooms ?? 1} bed</span>
            <span>·</span>
            <span>${p.sqft ? `${Number(p.sqft).toLocaleString()} sqft` : "Size n/s"}</span>
            <span>·</span>
            <span>Updated ${escapeHTML(formatDate(p.updatedAt || p.createdAt))}</span>
          </div>
          <div class="property-price">${moneyShort(p.price)} <small>/ month</small></div>
          ${fitHtml}
          <p class="property-description">${escapeHTML(p.description || "No description provided.")}</p>
          <div class="card-actions">
            <button type="button" class="btn btn-outline" data-open-detail="${escapeHTML(p.id)}">View details</button>
            ${waBtn || `<button type="button" class="btn btn-primary" data-open-detail="${escapeHTML(p.id)}">Contact</button>`}
          </div>
          ${isMine ? `
            <div class="owner-card-bar">
              <button type="button" class="text-link" data-edit-prop="${escapeHTML(p.id)}">Edit listing</button>
              <button type="button" class="text-link" data-toggle-status="${escapeHTML(p.id)}">${status === "Available" ? "Mark Rented" : "Mark Available"}</button>
              <button type="button" class="text-link text-danger" data-delete-prop="${escapeHTML(p.id)}">Delete</button>
            </div>` : ""}
        </div>
      </article>`;
  }).join("");

  bindPropertyCardEvents(grid);
}

function bindPropertyCardEvents(root) {
  root.querySelectorAll("[data-open-detail]").forEach((el) => {
    el.addEventListener("click", () => openPropertyDetail(el.dataset.openDetail));
  });
  root.querySelectorAll("[data-fav]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFavorite(btn.dataset.fav);
    });
  });
  root.querySelectorAll("[data-edit-prop]").forEach((btn) => {
    btn.addEventListener("click", () => openPropertyForm(btn.dataset.editProp));
  });
  root.querySelectorAll("[data-toggle-status]").forEach((btn) => {
    btn.addEventListener("click", () => togglePropertyStatus(btn.dataset.toggleStatus));
  });
  root.querySelectorAll("[data-delete-prop]").forEach((btn) => {
    btn.addEventListener("click", () => confirmDeleteProperty(btn.dataset.deleteProp));
  });
}

/* ==========================================================================
   11. PROPERTY DETAILS VIEW (SRS 4.5 & 5.2)
   ========================================================================== */

function openPropertyDetail(propertyId) {
  activeDetailPropertyId = propertyId;
  activeGalleryIndex = 0;
  renderPropertyDetail(propertyId);
  showView("propertyDetail");
}

function renderPropertyDetail(propertyId) {
  const p = allProperties.find((x) => x.id === propertyId);
  const container = $("propertyDetailContent");
  if (!p) {
    container.innerHTML = `<div class="empty-state"><h3>Listing not found</h3><p>This property may have been removed by its owner.</p></div>`;
    return;
  }

  updateDetailFavButton(propertyId);
  const imgs = normalizeImageList(p);
  const status = p.status || "Available";
  const ageDays = daysSince(p.updatedAt || p.createdAt);
  const isStale = ageDays > STALE_LISTING_DAYS;
  const isMine = currentUser && p.ownerId === currentUser.uid;
  const phone = p.ownerPhone || p.whatsapp || "";
  const detWaMsg = `Hi ${p.ownerName || ""}, I'm interested in your Selangor rental listing "${p.title}" (${moneyShort(p.price)}/month at ${p.location}) on AHS. Could we arrange a viewing?`;
  const detWaBtn = renderWhatsAppAction(phone, p.ownerName || "Property Owner", detWaMsg, "💬 Chat Now on WhatsApp", "full-width");

  const thumbsHtml = imgs.length > 1 ? `
    <div class="gallery-thumbs">
      ${imgs.map((url, idx) => `
        <button type="button" class="gallery-thumb ${idx === activeGalleryIndex ? "active" : ""}" data-thumb-idx="${idx}" aria-label="Show photo ${idx + 1}">
          <img src="${escapeHTML(safeImageUrl(url))}" alt="">
        </button>
      `).join("")}
    </div>` : "";

  const chipList = (arr, cls = "") =>
    (Array.isArray(arr) && arr.length)
      ? `<div class="detail-chips">${arr.map((x) => `<span class="detail-chip ${cls}">${escapeHTML(x)}</span>`).join("")}</div>`
      : `<p class="muted tiny">Not specified by owner.</p>`;

  container.innerHTML = `
    <div>
      ${isStale ? `<div class="warning-callout">⚠ This listing was last updated ${ageDays} days ago. Please verify current availability and rental price directly before viewing.</div>` : ""}
      <div class="detail-gallery">
        <div class="gallery-stage">
          <img id="detailMainImg" src="${escapeHTML(safeImageUrl(imgs[activeGalleryIndex]))}" alt="${escapeHTML(p.title)}">
          ${imgs.length > 1 ? `
            <button type="button" class="gallery-nav gallery-prev" id="galleryPrevBtn" aria-label="Previous photo">‹</button>
            <button type="button" class="gallery-nav gallery-next" id="galleryNextBtn" aria-label="Next photo">›</button>
            <span class="gallery-counter" id="galleryCounter">${activeGalleryIndex + 1} / ${imgs.length}</span>
          ` : ""}
        </div>
        ${thumbsHtml}
      </div>

      <div class="detail-section">
        <h2>Property Overview</h2>
        <p style="margin:0;white-space:pre-line">${escapeHTML(p.description || "No description provided.")}</p>

        <div class="detail-specs-grid">
          <div class="spec-box"><span>House Type</span><strong>${escapeHTML(p.type || "Room")}</strong></div>
          <div class="spec-box"><span>Size</span><strong>${p.sqft ? `${Number(p.sqft).toLocaleString()} sqft` : "—"}</strong></div>
          <div class="spec-box"><span>Bedrooms</span><strong>${p.bedrooms ?? "—"}</strong></div>
          <div class="spec-box"><span>Status</span><strong>${escapeHTML(status)}</strong></div>
        </div>

        <h3>Amenities</h3>
        ${chipList(p.amenities)}

        <h3>Facilities</h3>
        ${chipList(p.facilities)}

        <h3>Nearby Public Transport</h3>
        ${chipList(p.nearbyTransport, "transport")}
        ${p.transportNote ? `<p class="muted" style="margin:10px 0 0">🚆 ${escapeHTML(p.transportNote)}</p>` : ""}
      </div>
    </div>

    <aside class="detail-sidebar">
      <div class="detail-price-card">
        <div class="tag-row">
          <span class="status-pill ${escapeHTML(status.toLowerCase())}">${escapeHTML(status)}</span>
          <span class="tag">${escapeHTML(p.area || "Selangor")}</span>
          <span class="tag tag-muted">Rental Only</span>
        </div>
        <h1>${escapeHTML(p.title)}</h1>
        <div class="property-location">⌖ ${escapeHTML(p.location)}</div>
        <div class="detail-price-big">${money(p.price)} <small>/ month</small></div>
        <p class="tiny muted" style="margin:0">Last updated: ${escapeHTML(formatDate(p.updatedAt || p.createdAt))}</p>

        <div class="owner-box">
          <div class="avatar">${escapeHTML((p.ownerName || "O").charAt(0).toUpperCase())}</div>
          <div>
            <strong style="display:block;font-size:13.5px">${escapeHTML(p.ownerName || "Property Owner")}</strong>
            <span class="owner-phone">${phone ? escapeHTML(phone) : "Contact not listed"}</span>
          </div>
        </div>

        <div class="stack-form">
          ${detWaBtn || `<button type="button" class="btn btn-outline full-width" disabled>WhatsApp number unavailable</button>`}
          <button type="button" class="btn btn-outline full-width" id="detailCalcBtn">Estimate with Budget Calculator</button>
          ${isMine ? `
            <div class="card-actions">
              <button type="button" class="btn btn-outline" id="detailEditBtn">Edit</button>
              <button type="button" class="btn btn-danger-outline" id="detailDeleteBtn">Delete</button>
            </div>` : ""}
        </div>
      </div>

      <div class="detail-safety-card">
        <h3>Safety &amp; Verification Checklist</h3>
        <ul>
          <li>Verify the property address, ownership, and monthly price before paying anything.</li>
          <li>Do not transfer booking deposits prior to an in-person viewing.</li>
          <li>Meet unknown owners/agents in safe, public places when possible.</li>
          <li>AHS displays listings for reference and does not guarantee legitimacy.</li>
        </ul>
      </div>
    </aside>
  `;

  const setSlide = (idx) => {
    activeGalleryIndex = (idx + imgs.length) % imgs.length;
    $("detailMainImg").src = safeImageUrl(imgs[activeGalleryIndex]);
    const counter = $("galleryCounter");
    if (counter) counter.textContent = `${activeGalleryIndex + 1} / ${imgs.length}`;
    container.querySelectorAll(".gallery-thumb").forEach((t) => {
      t.classList.toggle("active", Number(t.dataset.thumbIdx) === activeGalleryIndex);
    });
  };
  $("galleryPrevBtn")?.addEventListener("click", () => setSlide(activeGalleryIndex - 1));
  $("galleryNextBtn")?.addEventListener("click", () => setSlide(activeGalleryIndex + 1));
  container.querySelectorAll(".gallery-thumb").forEach((t) => {
    t.addEventListener("click", () => setSlide(Number(t.dataset.thumbIdx)));
  });

  $("detailCalcBtn")?.addEventListener("click", () => {
    $("rentCost").value = String(p.price);
    calculateBudget();
    showView("calculator");
  });
  $("detailEditBtn")?.addEventListener("click", () => openPropertyForm(p.id));
  $("detailDeleteBtn")?.addEventListener("click", () => confirmDeleteProperty(p.id));
}

async function handleReportSubmit(e) {
  e.preventDefault();
  const propertyId = $("reportPropertyId").value;
  const reason = $("reportReason").value;
  const details = $("reportDetails").value.trim();
  if (!reason) return;

  if (isDemoMode) {
    demoDb.reports.push({
      id: "rep-" + Date.now(), propertyId, reason, details,
      reporterUid: currentUser.uid, status: "open", createdAt: new Date().toISOString()
    });
    $("reportDialog").close();
    toast("Report submitted (Demo Mode). Thank you for keeping AHS safe.", "success");
    return;
  }

  try {
    await addDoc(collection(db, "reports"), {
      propertyId, reason, details,
      reporterUid: currentUser.uid, status: "open", createdAt: serverTimestamp()
    });
    $("reportDialog").close();
    toast("Report submitted. Thank you for helping keep AHS safe.", "success");
  } catch (err) {
    toast("Could not submit report: " + err.message, "error");
  }
}

/* ==========================================================================
   12. PROPERTY LISTING UPLOADER — CREATE / EDIT / DELETE (SRS 4.3 & RBAC)
   ========================================================================== */

function openPropertyForm(editId = null) {
  if (!currentUser) {
    openAuthDialog("login");
    toast("Please sign in as a Property Owner or Agent to post listings.");
    return;
  }
  // Strict RBAC check (SRS 4.1.2 / 4.1.3 REQ-4)
  if (!isPosterRole(currentProfile?.role)) {
    toast("Access denied: Posting rental properties is available only to Property Owner and Agent accounts.", "error");
    return;
  }

  setFormAlert("propertyErrorBox", "");
  $("propertyForm").reset();
  stagedPhotos = [];

  if (editId) {
    const p = allProperties.find((x) => x.id === editId);
    if (!p || p.ownerId !== currentUser.uid) {
      toast("You can only edit your own listings.", "error");
      return;
    }
    $("editPropertyId").value = p.id;
    $("propertyDialogTitle").textContent = "Edit rental listing";
    $("propertySubmitBtn").textContent = "Save changes";
    $("pTitle").value = p.title || "";
    $("pPrice").value = p.price || "";
    $("pType").value = p.type || "Room";
    $("pArea").value = p.area || "";
    $("pSqft").value = p.sqft || "";
    $("pBedrooms").value = p.bedrooms ?? 1;
    $("pAddress").value = p.location || "";
    $("pPhone").value = p.ownerPhone || p.whatsapp || currentPrivate?.phone || "";
    $("pStatus").value = p.status || "Available";
    $("pTransportNote").value = p.transportNote || "";
    $("pDescription").value = p.description || "";
    $("pConfirmGenuine").checked = true;
    setCheckedValues("amenitiesChips", p.amenities || []);
    setCheckedValues("facilitiesChips", p.facilities || []);
    setCheckedValues("transportChips", p.nearbyTransport || []);

    const existingUrls = normalizeImageList(p).filter((u) => u !== FALLBACK_IMAGE);
    stagedPhotos = existingUrls.map((url) => ({ type: "existing", url, previewUrl: url }));
  } else {
    $("editPropertyId").value = "";
    $("propertyDialogTitle").textContent = "Post a rental property";
    $("propertySubmitBtn").textContent = "Publish listing";
    $("pPhone").value = currentPrivate?.phone || "";
    $("pStatus").value = "Available";
    $("pConfirmGenuine").checked = false;
    setCheckedValues("amenitiesChips", []);
    setCheckedValues("facilitiesChips", []);
    setCheckedValues("transportChips", []);
  }

  renderStagedPhotoPreviews();
  $("propertyDialog").showModal();
}

function addFilesToStaging(files) {
  setFormAlert("propertyErrorBox", "");
  const errors = [];
  for (const file of files) {
    if (stagedPhotos.length >= MAX_PHOTOS_PER_LISTING) {
      errors.push(`Maximum ${MAX_PHOTOS_PER_LISTING} photos allowed per listing.`);
      break;
    }
    const err = validateImageFile(file);
    if (err) {
      errors.push(err);
      continue;
    }
    const previewUrl = URL.createObjectURL(file);
    stagedPhotos.push({ type: "new", file, size: file.size, previewUrl });
  }
  if (errors.length) setFormAlert("propertyErrorBox", errors.join(" "));
  renderStagedPhotoPreviews();
}

function renderStagedPhotoPreviews() {
  const grid = $("photoPreviewGrid");
  if (!stagedPhotos.length) {
    grid.innerHTML = "";
    return;
  }
  grid.innerHTML = stagedPhotos.map((item, idx) => `
    <div class="photo-thumb-item">
      <img src="${escapeHTML(safeImageUrl(item.previewUrl))}" alt="Preview ${idx + 1}">
      <button type="button" class="photo-remove-btn" data-remove-photo="${idx}" aria-label="Remove photo ${idx + 1}">×</button>
      ${item.size ? `<span class="photo-size-badge">${(item.size / 1024 / 1024).toFixed(1)} MB</span>` : `<span class="photo-size-badge">Saved</span>`}
    </div>
  `).join("");

  grid.querySelectorAll("[data-remove-photo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.removePhoto);
      const removed = stagedPhotos.splice(idx, 1)[0];
      if (removed?.type === "new" && removed.previewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(removed.previewUrl);
      }
      renderStagedPhotoPreviews();
    });
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });
}

async function handlePropertySubmit(e) {
  e.preventDefault();
  setFormAlert("propertyErrorBox", "");

  if (!currentUser || !isPosterRole(currentProfile?.role)) {
    setFormAlert("propertyErrorBox", "Only Property Owners and Agents can submit listings.");
    return;
  }

  const editId = $("editPropertyId").value;
  const title = $("pTitle").value.trim();
  const price = Number($("pPrice").value);
  const type = $("pType").value;
  const area = $("pArea").value;
  const sqft = Number($("pSqft").value);
  const bedrooms = Number($("pBedrooms").value);
  const rawAddress = $("pAddress").value.trim();
  const ownerPhone = $("pPhone").value.trim();
  const status = $("pStatus").value;
  const transportNote = $("pTransportNote").value.trim();
  const description = $("pDescription").value.trim();
  const amenities = getCheckedValues("amenitiesChips");
  const facilities = getCheckedValues("facilitiesChips");
  const nearbyTransport = getCheckedValues("transportChips");

  // Strict SRS 4.3.3 REQ-4 validation
  if (!title) return setFormAlert("propertyErrorBox", "Property title is required.");
  if (!price || price <= 0) return setFormAlert("propertyErrorBox", "Please enter a valid monthly rent in RM.");
  if (!area) return setFormAlert("propertyErrorBox", "Please select a Selangor town / area.");
  if (!sqft || sqft < 50) return setFormAlert("propertyErrorBox", "Please enter a valid property size (sq ft).");
  if (!rawAddress) return setFormAlert("propertyErrorBox", "Please enter the street or residence name.");
  if (!isValidPhone(ownerPhone)) return setFormAlert("propertyErrorBox", "Please enter a valid Malaysian WhatsApp contact number.");
  if (!stagedPhotos.length) {
    return setFormAlert("propertyErrorBox", "At least 1 property photo is required (SRS 4.3.3 REQ-4).");
  }
  if (!$("pConfirmGenuine").checked) {
    return setFormAlert("propertyErrorBox", "Please confirm this is a genuine Selangor rental property.");
  }

  // Ensure Selangor appears in displayed location string
  const location = rawAddress.toLowerCase().includes("selangor") ? rawAddress : `${rawAddress}, Selangor`;

  const submitBtn = $("propertySubmitBtn");
  submitBtn.disabled = true;
  submitBtn.textContent = "Uploading…";

  try {
    const finalUrls = [];
    for (let i = 0; i < stagedPhotos.length; i++) {
      const item = stagedPhotos[i];
      if (item.type === "existing") {
        finalUrls.push(item.url);
      } else if (isDemoMode) {
        finalUrls.push(await fileToDataUrl(item.file));
      } else {
        const cleanName = item.file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `property-images/${currentUser.uid}/${Date.now()}-${i}-${cleanName}`;
        const snap = await uploadBytes(ref(storage, path), item.file);
        finalUrls.push(await getDownloadURL(snap.ref));
      }
    }

    const payload = {
      title, price, type, purpose: "Rent", state: "Selangor", area, location,
      sqft, bedrooms, status, amenities, facilities, nearbyTransport, transportNote,
      description, ownerPhone,
      imageUrls: finalUrls,
      imageUrl: finalUrls[0],
      ownerId: currentUser.uid,
      ownerName: currentProfile?.name || currentUser.displayName || "Property Owner"
    };

    if (isDemoMode) {
      if (editId) {
        const idx = demoDb.properties.findIndex((x) => x.id === editId);
        if (idx >= 0) {
          demoDb.properties[idx] = { ...demoDb.properties[idx], ...payload, updatedAt: new Date().toISOString() };
        }
        toast("Listing updated (Demo Mode).", "success");
      } else {
        demoDb.properties.unshift({
          id: "prop-" + Date.now(), ...payload,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        });
        toast("Listing published (Demo Mode).", "success");
      }
      allProperties = demoDb.properties.map((p) => ({ ...p }));
    } else {
      if (editId) {
        await updateDoc(doc(db, "properties", editId), { ...payload, updatedAt: serverTimestamp() });
        toast("Listing updated successfully.", "success");
      } else {
        await addDoc(collection(db, "properties"), {
          ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
        });
        toast("Property listing published successfully.", "success");
      }
      await loadProperties();
    }

    $("propertyDialog").close();
    stagedPhotos.forEach((p) => { if (p.type === "new" && p.previewUrl?.startsWith("blob:")) URL.revokeObjectURL(p.previewUrl); });
    stagedPhotos = [];
    applyPropertyFilters();
    if ($("propertyDetailView").classList.contains("active") && editId) renderPropertyDetail(editId);
    if ($("dashboardView").classList.contains("active")) renderDashboard();
  } catch (err) {
    console.error(err);
    setFormAlert("propertyErrorBox", "Could not save listing: " + err.message);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = editId ? "Save changes" : "Publish listing";
  }
}

async function togglePropertyStatus(propertyId) {
  const p = allProperties.find((x) => x.id === propertyId);
  if (!p || !currentUser || p.ownerId !== currentUser.uid) return;
  const nextStatus = (p.status || "Available") === "Available" ? "Rented" : "Available";

  if (isDemoMode) {
    const idx = demoDb.properties.findIndex((x) => x.id === propertyId);
    if (idx >= 0) {
      demoDb.properties[idx].status = nextStatus;
      demoDb.properties[idx].updatedAt = new Date().toISOString();
    }
    allProperties = demoDb.properties.map((x) => ({ ...x }));
  } else {
    try {
      await updateDoc(doc(db, "properties", propertyId), { status: nextStatus, updatedAt: serverTimestamp() });
      await loadProperties();
    } catch (err) {
      toast("Could not update status: " + err.message, "error");
      return;
    }
  }
  toast(`Listing marked as ${nextStatus}.`, "success");
  refreshActiveView();
}

async function confirmDeleteProperty(propertyId) {
  const p = allProperties.find((x) => x.id === propertyId);
  if (!p || !currentUser || p.ownerId !== currentUser.uid) return;

  const ok = await openConfirm("Delete listing?", `Remove "${p.title}" permanently from AHS? This cannot be undone.`, "Delete");
  if (!ok) return;

  if (isDemoMode) {
    demoDb.properties = demoDb.properties.filter((x) => x.id !== propertyId);
    allProperties = demoDb.properties.map((x) => ({ ...x }));
  } else {
    try {
      await deleteDoc(doc(db, "properties", propertyId));
      // Best-effort cleanup of stored images
      for (const url of normalizeImageList(p)) {
        if (url.includes("firebasestorage.googleapis.com")) {
          try { await deleteObject(ref(storage, url)); } catch { /* ignore */ }
        }
      }
      await loadProperties();
    } catch (err) {
      toast("Could not delete listing: " + err.message, "error");
      return;
    }
  }
  favoriteIds.delete(propertyId);
  saveDemoLocalPrefs();
  toast("Listing deleted.", "success");
  if ($("propertyDetailView").classList.contains("active")) showView("properties");
  else refreshActiveView();
}

/* ==========================================================================
   13. HOUSEMATE FINDER, REQUESTS & MUTUAL-CONSENT CONTACT REVEAL (SRS 4.4)
   ========================================================================== */

function setupHousemateEvents() {
  $("editProfileFromHousematesBtn").addEventListener("click", () => {
    if (!currentUser) openAuthDialog("login");
    else showView("profile");
  });

  $("housemateFilterForm").addEventListener("submit", (e) => {
    e.preventDefault();
    renderHousemateGrid();
  });

  ["hmAreaFilter", "hmHousingFilter", "hmGenderFilter"].forEach((id) => {
    $(id).addEventListener("change", renderHousemateGrid);
  });

  $("hmResetBtn").addEventListener("click", () => {
    $("hmAreaFilter").value = "";
    $("hmMinBudget").value = "";
    $("hmMaxBudget").value = "";
    $("hmHousingFilter").value = "";
    $("hmGenderFilter").value = "";
    renderHousemateGrid();
  });

  document.querySelectorAll("[data-req-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      activeRequestTab = tab.dataset.reqTab;
      document.querySelectorAll("[data-req-tab]").forEach((t) => {
        t.classList.toggle("active", t.dataset.reqTab === activeRequestTab);
      });
      renderRequestsPanel();
    });
  });

  $("searchByGroupBudgetBtn").addEventListener("click", applyCombinedBudgetSearch);
  $("clearGroupSelectionBtn").addEventListener("click", () => {
    selectedGroupUids.clear();
    saveDemoLocalPrefs();
    renderCombinedGroupBar();
    renderHousemateGrid();
    renderCombinedBudgetBuilder();
  });
}

async function loadHousematesAndRequests() {
  const gated = !currentUser;
  $("housematesAuthGate").classList.toggle("hidden", !gated);
  $("housematesContent").classList.toggle("hidden", gated);
  if (gated) return;

  if (isDemoMode) {
    syncDemoDataToState();
    renderRequestsPanel();
    renderCombinedGroupBar();
    renderHousemateGrid();
    return;
  }

  try {
    const [usersSnap, reqSnap] = await Promise.all([
      getDocs(collection(db, "users")),
      getDocs(query(collection(db, "housemateRequests"), where("participantIds", "array-contains", currentUser.uid)))
    ]);

    allHousemates = usersSnap.docs
      .map((d) => ({ uid: d.id, ...d.data() }))
      .filter((u) => u.role === "tenant" && u.isLookingForHousemate !== false && Number(u.budget) > 0);

    allRequests = reqSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt));

    // Fetch mutual-consent shared phone numbers strictly for accepted pairs
    sharedPhonesMap = {};
    const accepted = allRequests.filter((r) => r.status === "accepted");
    await Promise.all(accepted.map(async (r) => {
      const otherUid = r.fromUid === currentUser.uid ? r.toUid : r.fromUid;
      try {
        const shareSnap = await getDoc(doc(db, "contactShares", `${otherUid}__${currentUser.uid}`));
        if (shareSnap.exists() && shareSnap.data().phone) {
          sharedPhonesMap[otherUid] = shareSnap.data().phone;
        }
      } catch { /* phone not yet shared or denied */ }
    }));

    updateNotificationBadge();
    renderRequestsPanel();
    renderCombinedGroupBar();
    renderHousemateGrid();
  } catch (err) {
    console.error(err);
    $("housemateGrid").innerHTML = `<div class="empty-state"><h3>Could not load housemates</h3><p>Check your connection and Firestore security rules.</p></div>`;
  }
}

function computeCompatibility(me, other) {
  if (!me || !other) return { score: 0, label: "" };
  let score = 0;
  if (me.location && other.location && me.location === other.location) score += 35;
  else if (me.location && other.location) score += 10;
  else score += 15;

  const myB = Number(me.budget) || 0;
  const otB = Number(other.budget) || 0;
  if (myB > 0 && otB > 0) {
    const diff = Math.abs(myB - otB);
    if (diff <= 100) score += 35;
    else if (diff <= BUDGET_TOLERANCE) score += 26;
    else if (diff <= 400) score += 14;
    else score += 5;
  } else score += 15;

  if (me.housing && other.housing && me.housing === other.housing) score += 15;
  else score += 5;

  const myH = new Set(me.habits || []);
  const otH = other.habits || [];
  if (myH.size && otH.length) {
    const overlap = otH.filter((h) => myH.has(h)).length;
    score += Math.min(15, Math.round((overlap / Math.max(1, Math.min(myH.size, otH.length))) * 15));
  } else score += 6;

  return { score: Math.min(100, score) };
}

function getRequestForUser(otherUid) {
  return allRequests.find(
    (r) => r.fromUid === otherUid || r.toUid === otherUid
  ) || null;
}

function renderRequestsPanel() {
  const panel = $("requestsBanner");
  if (!currentUser || !allRequests.length) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");

  const incoming = allRequests.filter((r) => r.toUid === currentUser.uid && r.status === "pending");
  const accepted = allRequests.filter((r) => r.status === "accepted");
  const sent = allRequests.filter((r) => r.fromUid === currentUser.uid && r.status !== "accepted");

  $("incomingCount").textContent = String(incoming.length);
  $("acceptedCount").textContent = String(accepted.length);
  $("sentCount").textContent = String(sent.length);

  const list = activeRequestTab === "incoming" ? incoming
    : activeRequestTab === "accepted" ? accepted : sent;

  const el = $("requestsList");
  if (!list.length) {
    el.innerHTML = `<p class="muted tiny" style="margin:4px 0">No ${escapeHTML(activeRequestTab)} requests right now.</p>`;
    return;
  }

  el.innerHTML = list.map((r) => {
    const otherUid = r.fromUid === currentUser.uid ? r.toUid : r.fromUid;
    const person = allHousemates.find((u) => u.uid === otherUid) || { name: "AHS Member", location: "Selangor", budget: 0 };
    const phone = sharedPhonesMap[otherUid] || "";
    const reqWaBtn = renderWhatsAppAction(
      phone,
      person.name || "Housemate Match",
      `Hi ${person.name}! We matched as potential housemates on AHS Selangor Student Rentals.`,
      "WhatsApp",
      "btn-small"
    );
    const inGroup = selectedGroupUids.has(otherUid);

    return `
      <div class="request-row">
        <div class="request-info">
          <div class="avatar">${escapeHTML((person.name || "?").charAt(0).toUpperCase())}</div>
          <div>
            <strong>${escapeHTML(person.name)}</strong>
            <div class="tiny muted">${escapeHTML(person.location || "Selangor")} · ${moneyShort(person.budget)}/mo</div>
          </div>
        </div>
        <div class="request-actions">
          ${activeRequestTab === "incoming" ? `
            <button type="button" class="btn btn-primary btn-small" data-req-accept="${escapeHTML(r.id)}">Accept</button>
            <button type="button" class="btn btn-outline btn-small" data-req-decline="${escapeHTML(r.id)}">Decline</button>
          ` : activeRequestTab === "accepted" ? `
            ${phone ? `<span class="owner-phone">📞 ${escapeHTML(phone)}</span>` : ""}
            ${reqWaBtn}
            <button type="button" class="btn ${inGroup ? "btn-primary" : "btn-outline"} btn-small" data-toggle-group="${escapeHTML(otherUid)}">
              ${inGroup ? "✓ In group" : "+ Group"}
            </button>
            <button type="button" class="text-link text-danger tiny" data-req-remove="${escapeHTML(r.id)}">Remove</button>
          ` : `
            <span class="tag ${r.status === "declined" ? "tag-warn" : ""}">${escapeHTML(r.status)}</span>
            <button type="button" class="text-link text-danger tiny" data-req-remove="${escapeHTML(r.id)}">${r.status === "pending" ? "Withdraw" : "Clear"}</button>
          `}
        </div>
      </div>`;
  }).join("");

  bindRequestActionHandlers(el);
}

function bindRequestActionHandlers(root) {
  root.querySelectorAll("[data-req-accept]").forEach((b) => {
    b.addEventListener("click", () => respondToRequest(b.dataset.reqAccept, "accepted"));
  });
  root.querySelectorAll("[data-req-decline]").forEach((b) => {
    b.addEventListener("click", () => respondToRequest(b.dataset.reqDecline, "declined"));
  });
  root.querySelectorAll("[data-req-remove]").forEach((b) => {
    b.addEventListener("click", () => removeHousemateRequest(b.dataset.reqRemove));
  });
  root.querySelectorAll("[data-toggle-group]").forEach((b) => {
    b.addEventListener("click", () => toggleGroupMember(b.dataset.toggleGroup));
  });
}

function renderHousemateGrid() {
  const grid = $("housemateGrid");
  if (!currentUser) return;

  const area = $("hmAreaFilter").value;
  const minB = $("hmMinBudget").value !== "" ? Number($("hmMinBudget").value) : null;
  const maxB = $("hmMaxBudget").value !== "" ? Number($("hmMaxBudget").value) : null;
  const housing = $("hmHousingFilter").value;
  const gender = $("hmGenderFilter").value;

  let people = allHousemates.filter((p) => p.uid !== currentUser.uid);
  people = people.filter((p) => {
    if (area && p.location !== area) return false;
    if (minB !== null && Number(p.budget) < minB) return false;
    if (maxB !== null && Number(p.budget) > maxB) return false;
    if (housing && p.housing !== housing) return false;
    if (gender && p.gender !== gender) return false;
    return true;
  });

  people = people.map((p) => ({
    ...p,
    compat: computeCompatibility(currentProfile, p).score
  })).sort((a, b) => b.compat - a.compat);

  $("housemateCount").textContent = `${people.length} potential ${people.length === 1 ? "housemate" : "housemates"} found`;

  if (!people.length) {
    grid.innerHTML = `<div class="empty-state"><h3>No matching housemates</h3><p>Try widening your budget range or selecting All Selangor areas.</p></div>`;
    return;
  }

  const isTenant = currentProfile?.role === "tenant";

  grid.innerHTML = people.map((p) => {
    const req = getRequestForUser(p.uid);
    const phone = req?.status === "accepted" ? (sharedPhonesMap[p.uid] || "") : "";
    const hmWaBtn = phone ? renderWhatsAppAction(phone, p.name || "Housemate Match", `Hi ${p.name}! We matched on AHS Selangor Student Rentals.`, "WhatsApp") : "";
    const inGroup = selectedGroupUids.has(p.uid);

    let actionHtml = "";
    if (!isTenant) {
      actionHtml = `<button type="button" class="btn btn-outline full-width" disabled>Tenant accounts only</button>`;
    } else if (!req) {
      actionHtml = `<button type="button" class="btn btn-primary full-width" data-send-req="${escapeHTML(p.uid)}">Send connect request</button>`;
    } else if (req.status === "pending" && req.fromUid === currentUser.uid) {
      actionHtml = `<button type="button" class="btn btn-outline full-width" disabled>Request sent (Pending)</button>`;
    } else if (req.status === "pending" && req.toUid === currentUser.uid) {
      actionHtml = `<div class="card-actions">
        <button type="button" class="btn btn-primary" data-req-accept="${escapeHTML(req.id)}">Accept</button>
        <button type="button" class="btn btn-outline" data-req-decline="${escapeHTML(req.id)}">Decline</button>
      </div>`;
    } else if (req.status === "declined") {
      actionHtml = `<button type="button" class="btn btn-outline full-width" data-req-remove="${escapeHTML(req.id)}">Declined · Clear to retry</button>`;
    } else if (req.status === "accepted") {
      actionHtml = `
        <div class="revealed-contact">
          <span>📞 ${escapeHTML(phone || "Phone not set")}</span>
          <strong>Accepted</strong>
        </div>
        <div class="card-actions">
          ${hmWaBtn}
          <button type="button" class="btn ${inGroup ? "btn-primary" : "btn-outline"}" data-toggle-group="${escapeHTML(p.uid)}">${inGroup ? "✓ In group" : "+ Group"}</button>
        </div>`;
    }

    return `
      <article class="match-card">
        <div class="match-top">
          <div class="avatar">
            ${p.photoUrl ? `<img src="${escapeHTML(safeImageUrl(p.photoUrl))}" alt="${escapeHTML(p.name)}">` : escapeHTML((p.name || "?").charAt(0).toUpperCase())}
          </div>
          <div class="match-top-grow">
            <h3>${escapeHTML(p.name || "AHS Student")}</h3>
            <span class="property-location">⌖ ${escapeHTML(p.location || "Selangor")}</span>
          </div>
          ${isTenant ? `<span class="compat-pill ${p.compat < 60 ? "mid" : ""}">${p.compat}% match</span>` : ""}
        </div>
        <p>${escapeHTML(p.bio || "No introduction added yet.")}</p>
        ${(p.habits || []).length ? `<div class="habits-row">${p.habits.map((h) => `<span class="habit-chip">${escapeHTML(h)}</span>`).join("")}</div>` : ""}
        <div class="match-details">
          <div class="budget-row"><span>Monthly budget</span><strong>${moneyShort(p.budget)}</strong></div>
          <div class="budget-row"><span>Preferred housing</span><strong>${escapeHTML(p.housing || "Any")}</strong></div>
          <div class="budget-row"><span>Gender preference</span><strong style="text-transform:capitalize">${escapeHTML(p.gender === "any" ? "No preference" : p.gender || "Any")}</strong></div>
        </div>
        ${actionHtml}
      </article>`;
  }).join("");

  grid.querySelectorAll("[data-send-req]").forEach((btn) => {
    btn.addEventListener("click", () => sendHousemateRequest(btn.dataset.sendReq));
  });
  bindRequestActionHandlers(grid);
}

async function sendHousemateRequest(toUid) {
  if (!currentUser) { openAuthDialog("login"); return; }
  if (currentProfile?.role !== "tenant") {
    toast("Access denied: Housemate requests are for Tenant (student) accounts only.", "error");
    return;
  }
  const myPhone = currentPrivate?.phone || "";
  if (!isValidPhone(myPhone)) {
    toast("Please save a valid WhatsApp contact number in your Profile before sending a request.", "error");
    showView("profile");
    return;
  }

  const pairId = makePairId(currentUser.uid, toUid);

  if (isDemoMode) {
    if (demoDb.housemateRequests.some((r) => r.id === pairId)) {
      toast("A request already exists for this housemate.");
      return;
    }
    demoDb.housemateRequests.unshift({
      id: pairId, fromUid: currentUser.uid, toUid,
      participantIds: [currentUser.uid, toUid].sort(),
      status: "pending", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    });
    toast("Connection request sent. Your phone stays hidden until they accept.", "success");
    syncDemoDataToState();
    renderRequestsPanel();
    renderHousemateGrid();
    return;
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "housemateRequests", pairId), {
      fromUid: currentUser.uid,
      toUid,
      participantIds: [currentUser.uid, toUid].sort(),
      status: "pending",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    // Store sender's phone in mutual-consent share doc (Firestore rules keep it hidden until status == 'accepted')
    batch.set(doc(db, "contactShares", `${currentUser.uid}__${toUid}`), {
      ownerUid: currentUser.uid,
      viewerUid: toUid,
      pairId,
      phone: myPhone
    });
    await batch.commit();
    toast("Connection request sent! Your WhatsApp stays private until accepted.", "success");
    await loadHousematesAndRequests();
  } catch (err) {
    toast("Could not send request: " + err.message, "error");
  }
}

async function respondToRequest(pairId, newStatus) {
  const req = allRequests.find((r) => r.id === pairId);
  if (!req || !currentUser || req.toUid !== currentUser.uid) return;

  const myPhone = currentPrivate?.phone || "";
  if (newStatus === "accepted" && !isValidPhone(myPhone)) {
    toast("Please save your WhatsApp number in Profile before accepting.", "error");
    showView("profile");
    return;
  }

  if (isDemoMode) {
    const target = demoDb.housemateRequests.find((r) => r.id === pairId);
    if (target) {
      target.status = newStatus;
      target.updatedAt = new Date().toISOString();
    }
    toast(newStatus === "accepted" ? "Request accepted! WhatsApp contact revealed for both users." : "Request declined.", newStatus === "accepted" ? "success" : "info");
    syncDemoDataToState();
    renderRequestsPanel();
    renderHousemateGrid();
    renderCombinedBudgetBuilder();
    if ($("dashboardView").classList.contains("active")) renderDashboard();
    return;
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "housemateRequests", pairId), {
      status: newStatus,
      updatedAt: serverTimestamp()
    });
    if (newStatus === "accepted") {
      batch.set(doc(db, "contactShares", `${currentUser.uid}__${req.fromUid}`), {
        ownerUid: currentUser.uid,
        viewerUid: req.fromUid,
        pairId,
        phone: myPhone
      });
    } else {
      batch.delete(doc(db, "contactShares", `${req.fromUid}__${currentUser.uid}`));
    }
    await batch.commit();
    toast(newStatus === "accepted" ? "Accepted! Both contact numbers are now visible." : "Request declined.", newStatus === "accepted" ? "success" : "info");
    await loadHousematesAndRequests();
  } catch (err) {
    toast("Could not update request: " + err.message, "error");
  }
}

async function removeHousemateRequest(pairId) {
  const req = allRequests.find((r) => r.id === pairId);
  if (!req || !currentUser) return;
  const otherUid = req.fromUid === currentUser.uid ? req.toUid : req.fromUid;

  if (isDemoMode) {
    demoDb.housemateRequests = demoDb.housemateRequests.filter((r) => r.id !== pairId);
    selectedGroupUids.delete(otherUid);
    saveDemoLocalPrefs();
    syncDemoDataToState();
    renderRequestsPanel();
    renderCombinedGroupBar();
    renderHousemateGrid();
    renderCombinedBudgetBuilder();
    toast("Connection removed.");
    return;
  }

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, "housemateRequests", pairId));
    batch.delete(doc(db, "contactShares", `${currentUser.uid}__${otherUid}`));
    batch.delete(doc(db, "contactShares", `${otherUid}__${currentUser.uid}`));
    await batch.commit();
    selectedGroupUids.delete(otherUid);
    toast("Connection removed.");
    await loadHousematesAndRequests();
  } catch (err) {
    toast("Could not remove connection: " + err.message, "error");
  }
}

/* ==========================================================================
   14. AFFORDABILITY & COMBINED BUDGET CALCULATOR (SRS 5.5 Rules 5–7)
   ========================================================================== */

function setupCalculatorEvents() {
  $("budgetForm").addEventListener("submit", (e) => {
    e.preventDefault();
    calculateBudget();
  });
  ["income", "expenses", "rentCost", "otherHousing", "splitCount"].forEach((id) => {
    $(id).addEventListener("input", calculateBudget);
  });

  $("findWithinAffordBtn").addEventListener("click", () => {
    const rent = Number($("rentCost").value) || 0;
    if (rent <= 0) return toast("Enter a valid expected rent first.", "error");
    $("maxRent").value = String(rent);
    showView("properties");
  });

  $("searchFromCalcCombinedBtn").addEventListener("click", applyCombinedBudgetSearch);
}

function calculateBudget() {
  const income = Math.max(0, Number($("income").value) || 0);
  const expenses = Math.max(0, Number($("expenses").value) || 0);
  const rent = Math.max(0, Number($("rentCost").value) || 0);
  const utilities = Math.max(0, Number($("otherHousing").value) || 0);
  const people = Math.max(1, Number($("splitCount").value) || 1);

  $("splitCountLabel").textContent = `${people} ${people === 1 ? "person" : "people"}`;
  const totalUnit = rent + utilities;
  const myHousingShare = totalUnit / people;
  const remaining = income - expenses - myHousingShare;

  $("remainingAmount").textContent = money(remaining);
  $("resultIncome").textContent = money(income);
  $("resultExpenses").textContent = money(expenses);
  $("resultTotalUnit").textContent = money(totalUnit);
  $("resultPeople").textContent = String(people);
  $("resultHousing").textContent = money(myHousingShare);

  const denom = Math.max(income, myHousingShare + expenses, 1);
  const hPct = Math.min(100, (myHousingShare / denom) * 100);
  const ePct = Math.min(100 - hPct, (expenses / denom) * 100);
  const bPct = remaining > 0 ? Math.max(0, 100 - hPct - ePct) : 0;
  $("barHousing").style.width = `${hPct}%`;
  $("barExpenses").style.width = `${ePct}%`;
  $("barBuffer").style.width = `${bPct}%`;

  const msg = $("affordabilityMessage");
  msg.classList.toggle("warning", remaining < 0);
  if (remaining < 0) {
    msg.textContent = `Shortfall of ${money(Math.abs(remaining))}/month. Try splitting with more housemates or lowering rent.`;
  } else {
    const sharePct = income > 0 ? Math.round((myHousingShare / income) * 100) : 0;
    msg.textContent = `Estimated monthly buffer: ${money(remaining)}. Your housing share uses ${sharePct}% of your monthly income.`;
  }
}

function getCombinedBudgetStats() {
  const myBudget = Number(currentProfile?.budget) || 0;
  let total = myBudget;
  let memberCount = currentUser && myBudget > 0 ? 1 : 0;
  const validUids = [];

  selectedGroupUids.forEach((uid) => {
    const p = allHousemates.find((u) => u.uid === uid);
    if (p && Number(p.budget) > 0) {
      total += Number(p.budget);
      memberCount += 1;
      validUids.push(uid);
    }
  });
  return { total, memberCount, myBudget, validUids };
}

function toggleGroupMember(uid) {
  if (selectedGroupUids.has(uid)) {
    selectedGroupUids.delete(uid);
  } else {
    if (selectedGroupUids.size >= MAX_GROUP_SIZE - 1) {
      toast(`Maximum ${MAX_GROUP_SIZE} members (including you) allowed in one group.`, "error");
      return;
    }
    selectedGroupUids.add(uid);
  }
  saveDemoLocalPrefs();
  renderCombinedGroupBar();
  renderHousemateGrid();
  renderRequestsPanel();
  renderCombinedBudgetBuilder();
}

function renderCombinedGroupBar() {
  const bar = $("combinedGroupBar");
  if (!currentUser || !selectedGroupUids.size) {
    bar.classList.add("hidden");
    return;
  }
  const { total, memberCount } = getCombinedBudgetStats();
  bar.classList.remove("hidden");
  $("combinedGroupTotal").textContent = `${moneyShort(total)} / month`;
  $("combinedGroupMeta").textContent = `Combined across ${memberCount} housemates (avg ${moneyShort(total / Math.max(1, memberCount))}/person)`;
}

function renderCombinedBudgetBuilder() {
  const box = $("combinedBudgetBuilder");
  const { total, myBudget } = getCombinedBudgetStats();
  $("calcCombinedTotal").textContent = money(total);

  if (!currentUser) {
    box.innerHTML = `<div class="empty-state" style="grid-column:1/-1;padding:28px"><p style="margin-bottom:12px">Sign in to combine your saved budget with accepted housemates.</p><button type="button" class="btn btn-primary" id="builderSignInBtn">Sign in</button></div>`;
    $("builderSignInBtn")?.addEventListener("click", () => openAuthDialog("login"));
    return;
  }

  const acceptedUids = allRequests
    .filter((r) => r.status === "accepted")
    .map((r) => (r.fromUid === currentUser.uid ? r.toUid : r.fromUid));

  const acceptedPeople = acceptedUids
    .map((uid) => allHousemates.find((u) => u.uid === uid))
    .filter(Boolean);

  if (!acceptedPeople.length) {
    box.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1;padding:26px">
        <p style="margin-bottom:10px">Your current budget: <strong>${money(myBudget)}</strong>. Accept housemate requests to add them to your combined budget group.</p>
        <button type="button" class="btn btn-outline" data-view="housemates">Find housemates</button>
      </div>`;
    return;
  }

  box.innerHTML = acceptedPeople.map((p) => {
    const checked = selectedGroupUids.has(p.uid);
    return `
      <label class="builder-member-card ${checked ? "selected" : ""}">
        <input type="checkbox" ${checked ? "checked" : ""} data-builder-uid="${escapeHTML(p.uid)}">
        <div>
          <strong style="display:block;font-size:13.5px">${escapeHTML(p.name)}</strong>
          <span class="tiny muted">${moneyShort(p.budget)}/mo · ${escapeHTML(p.location || "Selangor")}</span>
        </div>
      </label>`;
  }).join("");

  box.querySelectorAll("[data-builder-uid]").forEach((cb) => {
    cb.addEventListener("change", () => toggleGroupMember(cb.dataset.builderUid));
  });
}

function applyCombinedBudgetSearch() {
  const { total, memberCount } = getCombinedBudgetStats();
  if (total <= 0) {
    toast("Add your budget in Profile or select housemates first.", "error");
    return;
  }
  $("maxRent").value = String(total);
  $("minRent").value = "";
  if (currentProfile?.location) $("filterArea").value = currentProfile.location;
  activeCombinedFilterAmount = total;
  $("combinedBudgetBannerText").textContent = `Showing Selangor rentals up to ${moneyShort(total)}/month (combined across ${memberCount} ${memberCount === 1 ? "person" : "people"}).`;
  $("combinedBudgetBanner").classList.remove("hidden");
  showView("properties");
}

/* ==========================================================================
   15. DASHBOARD VIEW (ROLE-AWARE)
   ========================================================================== */

function renderDashboard() {
  const container = $("dashboardContent");
  const topActions = $("dashboardTopActions");

  if (!currentUser) {
    topActions.innerHTML = "";
    container.innerHTML = `
      <div class="auth-gate-card">
        <span class="eyebrow">GUEST MODE</span>
        <h2>Sign in to access your Dashboard</h2>
        <p>Manage your profile, housemate connection requests, saved Selangor rentals, and posted listings.</p>
        <div class="hero-actions">
          <button type="button" class="btn btn-primary" id="dashSignInBtn">Sign in / Register</button>
        </div>
      </div>`;
    $("dashSignInBtn").addEventListener("click", () => openAuthDialog("login"));
    return;
  }

  const p = currentProfile || {};
  const role = p.role || "tenant";
  const isPoster = isPosterRole(role);
  const myListings = allProperties.filter((x) => x.ownerId === currentUser.uid);
  const savedProps = allProperties.filter((x) => favoriteIds.has(x.id));
  const pendingIn = allRequests.filter((r) => r.toUid === currentUser.uid && r.status === "pending");
  const accepted = allRequests.filter((r) => r.status === "accepted");
  const { total: combinedTotal } = getCombinedBudgetStats();

  topActions.innerHTML = `
    <button type="button" class="btn btn-outline" data-view="profile">Edit profile</button>
    ${isPoster ? `<button type="button" class="btn btn-primary" id="dashPostBtn">＋ Post a property</button>` : `<button type="button" class="btn btn-primary" data-view="properties">Browse rentals</button>`}
  `;
  $("dashPostBtn")?.addEventListener("click", () => openPropertyForm());

  const statsHtml = isPoster ? `
    <div class="stats-grid">
      <div class="stat-card"><span>My Listings</span><strong>${myListings.length}</strong></div>
      <div class="stat-card"><span>Available</span><strong>${myListings.filter((x) => (x.status || "Available") === "Available").length}</strong></div>
      <div class="stat-card"><span>Rented / Pending</span><strong>${myListings.filter((x) => (x.status || "Available") !== "Available").length}</strong></div>
      <div class="stat-card"><span>Saved Units</span><strong>${savedProps.length}</strong></div>
    </div>` : `
    <div class="stats-grid">
      <div class="stat-card"><span>My Budget</span><strong>${moneyShort(p.budget || 0)}</strong></div>
      <div class="stat-card"><span>Combined Budget</span><strong>${moneyShort(combinedTotal)}</strong></div>
      <div class="stat-card"><span>Pending Requests</span><strong>${pendingIn.length}</strong></div>
      <div class="stat-card"><span>Saved Listings</span><strong>${savedProps.length}</strong></div>
    </div>`;

  const mainRightHtml = isPoster ? `
    <div class="panel">
      <div class="panel-header-inline">
        <div>
          <h2>My Rental Listings</h2>
          <p class="muted">Keep availability and pricing up to date for Selangor students.</p>
        </div>
        <button type="button" class="btn btn-primary btn-small" id="dashPanelPostBtn">＋ New</button>
      </div>
      <div class="dash-list">
        ${myListings.length ? myListings.map((item) => `
          <div class="dash-item">
            <div class="dash-item-main">
              <img class="dash-thumb" src="${escapeHTML(safeImageUrl(normalizeImageList(item)[0]))}" alt="">
              <div>
                <strong style="display:block;font-size:13.5px">${escapeHTML(item.title)}</strong>
                <span class="tiny muted">${moneyShort(item.price)}/mo · ${escapeHTML(item.area || "Selangor")} · <strong>${escapeHTML(item.status || "Available")}</strong></span>
              </div>
            </div>
            <div class="request-actions">
              <button type="button" class="btn btn-outline btn-small" data-edit-prop="${escapeHTML(item.id)}">Edit</button>
              <button type="button" class="btn btn-outline btn-small" data-toggle-status="${escapeHTML(item.id)}">${(item.status || "Available") === "Available" ? "Mark Rented" : "Re-open"}</button>
              <button type="button" class="btn btn-danger-outline btn-small" data-delete-prop="${escapeHTML(item.id)}">Delete</button>
            </div>
          </div>`).join("")
          : `<p class="muted">You haven't posted any rental listings yet.</p>`}
      </div>
    </div>` : `
    <div class="panel">
      <div class="panel-header-inline">
        <div>
          <h2>Housemate Connections</h2>
          <p class="muted">${pendingIn.length} incoming pending · ${accepted.length} accepted match${accepted.length === 1 ? "" : "es"}</p>
        </div>
        <button type="button" class="btn btn-outline btn-small" data-view="housemates">Open finder</button>
      </div>
      <div class="dash-list">
        ${pendingIn.map((r) => {
          const other = allHousemates.find((u) => u.uid === r.fromUid) || { name: "Student" };
          return `<div class="dash-item">
            <div><strong>${escapeHTML(other.name)}</strong><div class="tiny muted">Sent you a connection request</div></div>
            <div class="request-actions">
              <button type="button" class="btn btn-primary btn-small" data-req-accept="${escapeHTML(r.id)}">Accept</button>
              <button type="button" class="btn btn-outline btn-small" data-req-decline="${escapeHTML(r.id)}">Decline</button>
            </div>
          </div>`;
        }).join("")}
        ${accepted.map((r) => {
          const otherUid = r.fromUid === currentUser.uid ? r.toUid : r.fromUid;
          const other = allHousemates.find((u) => u.uid === otherUid) || { name: "Student", budget: 0 };
          const phone = sharedPhonesMap[otherUid] || "";
          const dashWaBtn = renderWhatsAppAction(phone, other.name || "Housemate Match", `Hi ${other.name}! Reaching out via AHS Selangor.`, "WhatsApp", "btn-small");
          return `<div class="dash-item">
            <div><strong>${escapeHTML(other.name)}</strong><div class="tiny muted">Accepted · ${moneyShort(other.budget)}/mo · ${phone ? escapeHTML(phone) : "No phone"}</div></div>
            <div class="request-actions">
              ${dashWaBtn}
              <button type="button" class="btn btn-outline btn-small" data-toggle-group="${escapeHTML(otherUid)}">${selectedGroupUids.has(otherUid) ? "✓ In group" : "+ Group"}</button>
            </div>
          </div>`;
        }).join("")}
        ${(!pendingIn.length && !accepted.length) ? `<p class="muted">No connections yet. Browse compatible students in Housemates.</p>` : ""}
      </div>
    </div>`;

  container.innerHTML = `
    ${statsHtml}
    <div class="dashboard-grid">
      <div class="panel">
        <div class="match-top">
          <div class="avatar avatar-lg">
            ${p.photoUrl ? `<img src="${escapeHTML(safeImageUrl(p.photoUrl))}" alt="">` : escapeHTML((p.name || "U").charAt(0).toUpperCase())}
          </div>
          <div>
            <h2 style="margin:0">${escapeHTML(p.name || currentUser.email)}</h2>
            <p class="muted" style="margin:2px 0">@${escapeHTML(p.username || "user")} · ${escapeHTML(roleLabel(role))}</p>
            <p class="tiny muted" style="margin:0">${escapeHTML(currentPrivate?.email || currentUser.email)}</p>
          </div>
        </div>
        <div class="result-divider"></div>
        <div class="budget-row"><span>WhatsApp contact</span><strong>${escapeHTML(currentPrivate?.phone || "Not set")}</strong></div>
        <div class="budget-row"><span>Preferred area</span><strong>${escapeHTML(p.location || "Not set")}</strong></div>
        ${!isPoster ? `<div class="budget-row"><span>Monthly budget</span><strong>${p.budget ? moneyShort(p.budget) : "Not set"}</strong></div>` : ""}
        <div class="card-actions" style="margin-top:16px">
          <button type="button" class="btn btn-primary" data-view="profile">Manage profile</button>
          <button type="button" class="btn btn-outline" id="dashLogoutBtn">Log out</button>
        </div>
      </div>

      <div style="display:grid;gap:20px">
        ${mainRightHtml}
        <div class="panel">
          <h2>Saved Selangor Rentals</h2>
          <div class="dash-list">
            ${savedProps.length ? savedProps.map((item) => `
              <div class="dash-item">
                <div class="dash-item-main" style="cursor:pointer" data-open-detail="${escapeHTML(item.id)}">
                  <img class="dash-thumb" src="${escapeHTML(safeImageUrl(normalizeImageList(item)[0]))}" alt="">
                  <div>
                    <strong style="display:block;font-size:13.5px">${escapeHTML(item.title)}</strong>
                    <span class="tiny muted">${moneyShort(item.price)}/mo · ${escapeHTML(item.area || "Selangor")}</span>
                  </div>
                </div>
                <div class="request-actions">
                  <button type="button" class="btn btn-outline btn-small" data-open-detail="${escapeHTML(item.id)}">View</button>
                  <button type="button" class="text-link text-danger tiny" data-fav="${escapeHTML(item.id)}">Remove</button>
                </div>
              </div>`).join("") : `<p class="muted">No bookmarked listings yet. Tap the heart icon on any Selangor rental to save it here.</p>`}
          </div>
        </div>
      </div>
    </div>
  `;

  $("dashPanelPostBtn")?.addEventListener("click", () => openPropertyForm());
  $("dashLogoutBtn")?.addEventListener("click", () => doSignOut());
  bindPropertyCardEvents(container);
  bindRequestActionHandlers(container);
}

/* ==========================================================================
   16. PROFILE MANAGEMENT VIEW (SRS 4.6)
   ========================================================================== */

function renderProfilePage() {
  const container = $("profilePageContent");
  stagedProfilePhotoFile = null;
  stagedProfilePhotoRemoved = false;

  if (!currentUser) {
    container.innerHTML = `
      <div class="auth-gate-card" style="grid-column:1/-1">
        <h2>Sign in to edit your profile</h2>
        <p>Update your name, profile photo, WhatsApp contact number, and Selangor housing preferences.</p>
        <div class="hero-actions"><button type="button" class="btn btn-primary" id="profSignInBtn">Sign in / Register</button></div>
      </div>`;
    $("profSignInBtn").addEventListener("click", () => openAuthDialog("login"));
    return;
  }

  const p = currentProfile || {};
  const priv = currentPrivate || {};
  const isTenant = (p.role || "tenant") === "tenant";
  const areaOpts = SELANGOR_AREAS.map(
    (a) => `<option value="${escapeHTML(a)}" ${p.location === a ? "selected" : ""}>${escapeHTML(a)}</option>`
  ).join("");
  const habitChips = HABITS_LIST.map((h) => `
    <label class="chip-option">
      <input type="checkbox" name="profileHabits" value="${escapeHTML(h)}" ${(p.habits || []).includes(h) ? "checked" : ""}>
      <span>${escapeHTML(h)}</span>
    </label>`).join("");

  container.innerHTML = `
    <div class="panel profile-preview-card">
      <div class="avatar avatar-lg" id="profileAvatarPreview">
        ${p.photoUrl ? `<img src="${escapeHTML(safeImageUrl(p.photoUrl))}" alt="">` : escapeHTML((p.name || "U").charAt(0).toUpperCase())}
      </div>
      <h2 style="margin:4px 0">${escapeHTML(p.name || "AHS User")}</h2>
      <p class="muted" style="margin:0">@${escapeHTML(p.username || "user")} · ${escapeHTML(roleLabel(p.role))}</p>
      <div class="profile-photo-actions">
        <label class="btn btn-outline btn-small file-btn">
          Upload photo
          <input type="file" id="profilePhotoInput" accept="image/jpeg,image/png,image/webp">
        </label>
        <button type="button" class="btn btn-outline btn-small" id="removeProfilePhotoBtn">Remove</button>
      </div>
      <p class="tiny muted">JPEG, PNG, or WebP · Max 5 MB</p>
      <div class="result-divider"></div>
      <p class="tiny muted" style="text-align:left;margin:0">
        <strong>Privacy notice:</strong> Your email and WhatsApp number are stored separately in your private account record. Other students only see your phone number after both of you accept a housemate request.
      </p>
    </div>

    <form id="profilePageForm" class="panel stack-form" novalidate>
      <div id="profileErrorBox" class="form-alert hidden" role="alert"></div>

      <div class="two-fields">
        <label>
          Full name <span class="req">*</span>
          <input id="profName" type="text" required maxlength="70" value="${escapeHTML(p.name || "")}">
        </label>
        <label>
          Unique User ID (locked)
          <input type="text" value="${escapeHTML(p.username || "")}" disabled>
        </label>
      </div>

      <div class="two-fields">
        <label>
          Email address (locked)
          <input type="email" value="${escapeHTML(priv.email || currentUser.email || "")}" disabled>
        </label>
        <label>
          WhatsApp contact number <span class="req">*</span>
          <input id="profPhone" type="tel" required placeholder="Enter your own number (e.g. 01X-XXXXXXX)" value="${escapeHTML(priv.phone || "")}">
        </label>
      </div>

      <div class="two-fields">
        <label>
          Preferred Selangor area
          <select id="profArea"><option value="">Select area…</option>${areaOpts}</select>
        </label>
        <label>
          Account role (locked)
          <input type="text" value="${escapeHTML(roleLabel(p.role))}" disabled>
        </label>
      </div>

      ${isTenant ? `
        <div class="three-fields">
          <label>
            Monthly budget (RM)
            <input id="profBudget" type="number" min="0" step="10" value="${escapeHTML(p.budget || 0)}">
          </label>
          <label>
            Housing preference
            <select id="profHousing">
              ${["Room", "Studio", "Apartment", "Condominium", "Terrace House", "Townhouse"].map((t) => `<option ${p.housing === t ? "selected" : ""}>${t}</option>`).join("")}
            </select>
          </label>
          <label>
            Gender preference
            <select id="profGender">
              <option value="any" ${p.gender === "any" ? "selected" : ""}>No preference</option>
              <option value="female" ${p.gender === "female" ? "selected" : ""}>Female</option>
              <option value="male" ${p.gender === "male" ? "selected" : ""}>Male</option>
            </select>
          </label>
        </div>

        <fieldset class="chip-fieldset">
          <legend>Lifestyle &amp; sharing habits</legend>
          <div class="chip-grid" id="profileHabitsGrid">${habitChips}</div>
        </fieldset>

        <label class="checkbox-inline">
          <input type="checkbox" id="profDiscoverable" ${p.isLookingForHousemate !== false ? "checked" : ""}>
          <span>Show my profile inside Housemate Finder</span>
        </label>
      ` : ""}

      <label>
        Short introduction / bio
        <textarea id="profBio" rows="3" maxlength="320" placeholder="Share a short intro for potential housemates or tenants.">${escapeHTML(p.bio || "")}</textarea>
      </label>

      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-view="home">Back to home</button>
        <button type="submit" class="btn btn-primary" id="saveProfileBtn">Save changes</button>
      </div>
    </form>
  `;

  $("profilePhotoInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const err = validateImageFile(file);
    if (err) { setFormAlert("profileErrorBox", err); return; }
    setFormAlert("profileErrorBox", "");
    stagedProfilePhotoFile = file;
    stagedProfilePhotoRemoved = false;
    const url = URL.createObjectURL(file);
    $("profileAvatarPreview").innerHTML = `<img src="${escapeHTML(url)}" alt="Preview">`;
  });

  $("removeProfilePhotoBtn").addEventListener("click", () => {
    stagedProfilePhotoFile = null;
    stagedProfilePhotoRemoved = true;
    $("profileAvatarPreview").textContent = (p.name || "U").charAt(0).toUpperCase();
  });

  $("profilePageForm").addEventListener("submit", handleSaveProfile);
}

async function handleSaveProfile(e) {
  e.preventDefault();
  setFormAlert("profileErrorBox", "");
  const name = $("profName").value.trim();
  const phone = $("profPhone").value.trim();
  const area = $("profArea").value;
  const bio = $("profBio").value.trim();
  const isTenant = (currentProfile?.role || "tenant") === "tenant";

  if (!name) return setFormAlert("profileErrorBox", "Full name is required.");
  if (!isValidPhone(phone)) return setFormAlert("profileErrorBox", "Please enter a valid Malaysian WhatsApp contact number.");

  const btn = $("saveProfileBtn");
  btn.disabled = true;
  btn.textContent = "Saving…";

  try {
    let photoUrl = stagedProfilePhotoRemoved ? "" : (currentProfile?.photoUrl || "");
    if (stagedProfilePhotoFile) {
      if (isDemoMode) {
        photoUrl = await fileToDataUrl(stagedProfilePhotoFile);
      } else {
        const clean = stagedProfilePhotoFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const snap = await uploadBytes(ref(storage, `profile-images/${currentUser.uid}/${Date.now()}-${clean}`), stagedProfilePhotoFile);
        photoUrl = await getDownloadURL(snap.ref);
      }
    }

    const updatedPub = {
      ...(currentProfile || {}),
      uid: currentUser.uid,
      name,
      location: area,
      bio,
      photoUrl,
      ...(isTenant ? {
        budget: Math.max(0, Number($("profBudget").value) || 0),
        housing: $("profHousing").value,
        gender: $("profGender").value,
        habits: getCheckedValues("profileHabitsGrid"),
        isLookingForHousemate: $("profDiscoverable").checked
      } : {})
    };
    // Ensure private fields are never stored on public profile doc
    delete updatedPub.phone;
    delete updatedPub.email;

    if (isDemoMode) {
      demoDb.users[currentUser.uid] = updatedPub;
      demoDb.privateProfiles[currentUser.uid] = { ...currentPrivate, phone };
      currentProfile = updatedPub;
      currentPrivate = demoDb.privateProfiles[currentUser.uid];
      syncDemoDataToState();
    } else {
      const batch = writeBatch(db);
      batch.set(doc(db, "users", currentUser.uid), { ...updatedPub, updatedAt: serverTimestamp() }, { merge: true });
      batch.set(doc(db, "privateProfiles", currentUser.uid), {
        email: currentPrivate?.email || currentUser.email, phone, updatedAt: serverTimestamp()
      }, { merge: true });
      await batch.commit();
      await updateProfile(auth.currentUser, { displayName: name });

      // Propagate updated phone to active mutual-consent share docs
      try {
        const sharesSnap = await getDocs(query(collection(db, "contactShares"), where("ownerUid", "==", currentUser.uid)));
        if (!sharesSnap.empty) {
          const shareBatch = writeBatch(db);
          sharesSnap.docs.forEach((d) => shareBatch.update(d.ref, { phone }));
          await shareBatch.commit();
        }
      } catch { /* ignore if none */ }

      currentProfile = updatedPub;
      currentPrivate = { ...currentPrivate, phone };
    }

    updateHeaderUI();
    stagedProfilePhotoFile = null;
    stagedProfilePhotoRemoved = false;
    toast("Your profile changes have been saved.", "success");
  } catch (err) {
    console.error(err);
    setFormAlert("profileErrorBox", "Could not save profile: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Save changes";
  }
}

/* ==========================================================================
   17. BOOTSTRAP
   ========================================================================== */

initialiseApp();
