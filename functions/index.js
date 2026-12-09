// Emails each new contact-form message to the committee member chosen on the form.
//
// Trigger: a new document in contactMessages (written by public/contact.js).
// Recipient: looked up in mailRecipients/<id> (field "email"), so addresses
// never appear in the website or this repository.
// Result: written back to the message as delivery.state = SUCCESS or ERROR.
import { setGlobalOptions, logger } from "firebase-functions/v2";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { defineSecret, defineString, defineInt } from "firebase-functions/params";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import nodemailer from "nodemailer";

setGlobalOptions({ region: "europe-west2", maxInstances: 2 });
initializeApp();

// Set with: firebase functions:secrets:set SMTP_USER  (and SMTP_PASSWORD)
const SMTP_USER = defineSecret("SMTP_USER");
const SMTP_PASSWORD = defineSecret("SMTP_PASSWORD");
// Gmail / Google Workspace by default; override in functions/.env for another provider.
const SMTP_HOST = defineString("SMTP_HOST", { default: "smtp.gmail.com" });
const SMTP_PORT = defineInt("SMTP_PORT", { default: 465 });
const MAIL_FROM_NAME = defineString("MAIL_FROM_NAME", { default: "Farnham Round Table website" });

// Form option -> mailRecipients document ID. Keep in step with firestore.rules.
export const RECIPIENTS = {
  "Chairman": "chairman",
  "Vice-Chairman": "vice-chair",
  "Treasurer": "treasurer",
  "Membership Secretary": "membership",
  "Fireworks Committee": "fireworks",
};

const oneLine = (s) => String(s ?? "").replace(/[\r\n]+/g, " ").trim();

export function buildEmail(msg, to, fromAddress, fromName) {
  const name = oneLine(msg.name);
  const email = oneLine(msg.email);
  const recipient = oneLine(msg.recipient);
  return {
    from: { name: fromName, address: fromAddress },
    to,
    replyTo: { name, address: email },
    subject: `Website message for the ${recipient} from ${name}`,
    text:
      `From: ${name} <${email}>\nFor: ${recipient}\n\n${msg.message || "(no message)"}\n\n` +
      "Sent from the contact form on farnhamroundtable.org.uk. Reply to this email to answer them.",
  };
}

export const emailContactMessage = onDocumentCreated(
  { document: "contactMessages/{messageId}", secrets: [SMTP_USER, SMTP_PASSWORD], retry: false },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const msg = snap.data();
    try {
      const recipientId = RECIPIENTS[msg.recipient];
      if (!recipientId) throw new Error(`Unknown recipient "${msg.recipient}"`);
      const recipientDoc = await getFirestore().doc(`mailRecipients/${recipientId}`).get();
      const to = recipientDoc.get("email");
      if (!to) throw new Error(`mailRecipients/${recipientId} has no email field`);

      const transport = nodemailer.createTransport({
        host: SMTP_HOST.value(),
        port: SMTP_PORT.value(),
        secure: SMTP_PORT.value() === 465,
        auth: { user: SMTP_USER.value(), pass: SMTP_PASSWORD.value() },
      });
      const info = await transport.sendMail(
        buildEmail(msg, to, SMTP_USER.value(), MAIL_FROM_NAME.value()),
      );
      await snap.ref.update({
        delivery: { state: "SUCCESS", messageId: info.messageId ?? null, at: FieldValue.serverTimestamp() },
      });
      logger.info("Contact message emailed", { id: event.params.messageId, recipientId });
    } catch (err) {
      logger.error("Contact message email failed", { id: event.params.messageId, error: err.message });
      await snap.ref.update({
        delivery: { state: "ERROR", error: String(err.message), at: FieldValue.serverTimestamp() },
      });
    }
  },
);
