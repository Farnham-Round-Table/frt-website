// Contact form: stores each submission in Firestore (contactMessages). The
// emailContactMessage Cloud Function (functions/index.js) then emails it.
// The Firebase config comes from Hosting's reserved /__/firebase/init.json,
// so this only works when served by Firebase Hosting (including preview channels).
// vendor/firebase.js is a local build of the Firebase SDK (see tools/firebase-bundle).
import {
  initializeApp, getFirestore, connectFirestoreEmulator, collection, addDoc, serverTimestamp,
} from "./vendor/firebase.js";

// Must match the form's <select>, firestore.rules and functions/index.js.
const RECIPIENTS = [
  "Chairman", "Vice-Chairman", "Treasurer", "Membership Secretary", "Fireworks Committee",
];

const form = document.querySelector("form.contact-form");
const status = form.querySelector(".form-status");
const button = form.querySelector("button[type=submit]");

function show(message, kind) {
  status.textContent = message;
  status.className = "form-status " + kind;
  status.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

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
  const data = new FormData(form);

  // Honeypot: people never see this field, bots fill it in.
  if (data.get("website")) {
    form.reset();
    show("Thanks, your message has been sent.", "ok");
    return;
  }

  const name = data.get("name").trim();
  const email = data.get("email").trim();
  const recipient = data.get("recipient");
  const message = data.get("message").trim();
  if (!RECIPIENTS.includes(recipient)) {
    show("Please choose who the message is for.", "error");
    return;
  }

  button.disabled = true;
  show("Sending…", "pending");
  try {
    const db = await getDb();
    await addDoc(collection(db, "contactMessages"), {
      name, email, recipient, message, createdAt: serverTimestamp(),
    });
    form.reset();
    show("Thanks, your message has been sent.", "ok");
  } catch (err) {
    console.error(err);
    const code = err.code || err.message || "unknown error";
    show(`Sorry, your message could not be sent (${code}). Please try again later or contact us on Facebook.`, "error");
  } finally {
    button.disabled = false;
  }
});
