// Contact form: stores each submission in Firestore (contactMessages) and queues
// an email for the Firebase "Trigger Email" extension (mail collection).
// The Firebase config comes from Hosting's reserved /__/firebase/init.json,
// so this only works when served by Firebase Hosting (including preview channels).
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getFirestore, collection, doc, writeBatch, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

// Must match the recipient documents in the mailRecipients collection
// and the list in firestore.rules.
const RECIPIENTS = {
  "Chairman": "chairman",
  "Vice-Chairman": "vice-chair",
  "Treasurer": "treasurer",
  "Membership Secretary": "membership",
  "Fireworks Committee": "fireworks",
};

const form = document.querySelector("form.contact-form");
const status = form.querySelector(".form-status");
const button = form.querySelector("button[type=submit]");

function show(message, kind) {
  status.textContent = message;
  status.className = "form-status " + kind;
}

let dbPromise;
function getDb() {
  dbPromise ??= fetch("/__/firebase/init.json")
    .then((r) => {
      if (!r.ok) throw new Error("Firebase config not available");
      return r.json();
    })
    .then((config) => getFirestore(initializeApp(config)));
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
  const uid = RECIPIENTS[recipient];
  if (!uid) {
    show("Please choose who the message is for.", "error");
    return;
  }

  button.disabled = true;
  show("Sending…", "pending");
  try {
    const db = await getDb();
    const batch = writeBatch(db);
    batch.set(doc(collection(db, "contactMessages")), {
      name, email, recipient, message, createdAt: serverTimestamp(),
    });
    batch.set(doc(collection(db, "mail")), {
      toUids: [uid],
      replyTo: email,
      message: {
        subject: `Website message for the ${recipient} from ${name}`,
        text: `From: ${name} <${email}>\nTo: ${recipient}\n\n${message || "(no message)"}\n\n` +
          "Sent from the contact form on farnhamroundtable.org.uk. Reply to this email to answer them.",
      },
    });
    await batch.commit();
    form.reset();
    show("Thanks, your message has been sent.", "ok");
  } catch (err) {
    console.error(err);
    show("Sorry, your message could not be sent. Please try again later or contact us on Facebook.", "error");
  } finally {
    button.disabled = false;
  }
});
