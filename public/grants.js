// Grant request form (public/grants/): checks the answers, then stores each request in
// Firestore (grantRequests). The appendGrantRequestToSheet Cloud Function
// (functions/index.js) then adds it as a row in the committee's Google Sheet.
// firestore.rules checks the same limits again on the server: keep them in step.
// The Firebase config comes from Hosting's reserved /__/firebase/init.json, so this
// only works when served by Firebase Hosting (including preview channels).
import {
  initializeApp, getFirestore, connectFirestoreEmulator, collection, addDoc, serverTimestamp,
} from "./vendor/firebase.js";

const MAX_AMOUNT = 100000; // pounds; keep in step with firestore.rules
const APPLICANT_TYPES = ["Organisation", "Individual"];

const form = document.querySelector("form.grant-form");
const status = form.querySelector(".form-status");
const button = form.querySelector("button[type=submit]");
const orgField = form.querySelector("#organisation-field");
const orgInput = form.elements.organisation;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// UK numbers: 0 or +44 / 0044, then 9 or 10 digits, ignoring spaces, dashes, dots and brackets.
const PHONE_RE = /^(?:\+44|0044|0)\d{9,10}$/;
const AMOUNT_RE = /^\d+(?:\.\d{1,2})?$/;

const text = (name) => String(form.elements[name].value ?? "").trim();
const applicantType = () => form.elements.applicantType.value;

export function parseAmount(raw) {
  const cleaned = String(raw).replace(/[£,\s]/g, "");
  if (!AMOUNT_RE.test(cleaned)) return NaN;
  return Math.round(Number(cleaned) * 100) / 100;
}

// Each check returns an error message, or "" when the answer is fine.
const checks = {
  firstName: () => (text("firstName") ? "" : "Enter your first name."),
  lastName: () => (text("lastName") ? "" : "Enter your last name."),
  applicantType: () => (APPLICANT_TYPES.includes(applicantType()) ? "" : "Choose an organisation or an individual."),
  organisation: () =>
    applicantType() !== "Organisation" || text("organisation") ? "" : "Enter the name of your organisation.",
  email: () => {
    const v = text("email");
    if (!v) return "Enter your email address.";
    return EMAIL_RE.test(v) ? "" : "Enter an email address like name@example.com.";
  },
  phone: () => {
    const v = text("phone");
    if (!v) return "Enter a contact number.";
    return PHONE_RE.test(v.replace(/[\s\-().]/g, "")) ? "" : "Enter a UK phone number, like 07700 900123 or 01252 123456.";
  },
  amount: () => {
    const v = text("amount");
    if (!v) return "Enter the amount you are asking for.";
    const n = parseAmount(v);
    if (Number.isNaN(n)) return "Enter the amount in pounds, using numbers only, like 250 or 1200.50.";
    if (n < 1) return "The amount must be at least £1.";
    if (n > MAX_AMOUNT) return `The amount must be £${MAX_AMOUNT.toLocaleString("en-GB")} or less.`;
    return "";
  },
  purpose: () => {
    const v = text("purpose");
    if (!v) return "Tell us what the money is for.";
    if (v.length < 20) return "Please tell us a little more about what the money is for (at least 20 characters).";
    return v.length > 3000 ? "Please keep this to 3,000 characters or fewer." : "";
  },
  notes: () => (text("notes").length > 2000 ? "Please keep this to 2,000 characters or fewer." : ""),
  consent: () => (form.elements.consent.checked ? "" : "Tick the box to agree, so that we can process your request."),
};

const errorIds = {
  firstName: "first-name-error", lastName: "last-name-error", applicantType: "applicant-type-error",
  organisation: "organisation-error", email: "email-error", phone: "phone-error", amount: "amount-error",
  purpose: "purpose-error", notes: "notes-error", consent: "consent-error",
};

function fieldElement(name) {
  const el = form.elements[name];
  return el instanceof RadioNodeList ? el[0] : el;
}

function validate(name) {
  const message = checks[name]();
  document.getElementById(errorIds[name]).textContent = message;
  const el = form.elements[name];
  const targets = el instanceof RadioNodeList ? [...el] : [el];
  targets.forEach((t) => (message ? t.setAttribute("aria-invalid", "true") : t.removeAttribute("aria-invalid")));
  return !message;
}

function syncOrganisation() {
  const isOrg = applicantType() === "Organisation";
  orgField.hidden = !isOrg;
  orgInput.required = isOrg;
  if (!isOrg) validate("organisation");
}

function show(message, kind) {
  status.textContent = message;
  status.className = "form-status " + kind;
  status.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// Re-check a field as the person corrects it, once it has been checked (left or submitted).
const touched = new Set();
for (const name of Object.keys(checks)) {
  const el = form.elements[name];
  const targets = el instanceof RadioNodeList ? [...el] : [el];
  for (const t of targets) {
    t.addEventListener("blur", () => { if (t.value || touched.has(name)) { touched.add(name); validate(name); } });
    t.addEventListener("input", () => { if (touched.has(name)) validate(name); });
    t.addEventListener("change", () => { if (touched.has(name)) validate(name); });
  }
}
for (const radio of form.elements.applicantType) radio.addEventListener("change", syncOrganisation);
syncOrganisation();

let dbPromise;
function getDb() {
  dbPromise ??= fetch("/__/firebase/init.json")
    .then((r) => {
      if (!r.ok) throw new Error(`Firebase config not available (HTTP ${r.status})`);
      return r.json();
    })
    .then((config) => {
      const db = getFirestore(initializeApp(config));
      // `firebase emulators:start` serves the site on localhost: use the local Firestore.
      if (["localhost", "127.0.0.1"].includes(location.hostname)) {
        connectFirestoreEmulator(db, "127.0.0.1", 8080);
      }
      return db;
    });
  return dbPromise;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  // Honeypot: people never see this field, bots fill it in.
  if (form.elements.website.value) {
    form.reset();
    syncOrganisation();
    show("Thank you, your request has been sent.", "ok");
    return;
  }

  const invalid = Object.keys(checks).filter((name) => {
    touched.add(name);
    return !validate(name);
  });
  if (invalid.length) {
    show(
      invalid.length === 1 ? "Please correct the highlighted answer." : `Please correct the ${invalid.length} highlighted answers.`,
      "error",
    );
    fieldElement(invalid[0]).focus();
    return;
  }

  const isOrg = applicantType() === "Organisation";
  const request = {
    firstName: text("firstName"),
    lastName: text("lastName"),
    applicantType: applicantType(),
    organisation: isOrg ? text("organisation") : "",
    email: text("email"),
    phone: text("phone"),
    amount: parseAmount(text("amount")),
    purpose: text("purpose"),
    notes: text("notes"),
    consent: true,
    createdAt: serverTimestamp(),
  };

  button.disabled = true;
  show("Sending…", "pending");
  try {
    const db = await getDb();
    await addDoc(collection(db, "grantRequests"), request);
    form.reset();
    touched.clear();
    syncOrganisation();
    show("Thank you, your request has been sent. We will be in touch.", "ok");
  } catch (err) {
    console.error(err);
    const code = err.code || err.message || "unknown error";
    show(`Sorry, your request could not be sent (${code}). Please try again later or use our Contact Us page.`, "error");
  } finally {
    button.disabled = false;
  }
});
