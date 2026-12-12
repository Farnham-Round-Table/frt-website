// emailContactMessage: emails each new contact-form message to the committee member
// chosen on the form.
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
import { sheets as sheetsApi, auth as googleAuth } from "@googleapis/sheets";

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

// appendGrantRequestToSheet: adds each new grant request (written by public/grants.js
// to grantRequests) as a row in the committee's Google Sheet.
//
// Sheet: the spreadsheet ID is in the Firestore document settings/grantRequests,
// field "sheetId" (and optionally "sheetName", the tab; the first tab if missing),
// so it never appears in this repository. The sheet must be shared, as Editor, with
// the service account this function runs as. A header row is added if the sheet is empty.
// Result: written back to the request as sheet.state = SUCCESS or ERROR.
export const GRANT_SHEET_HEADERS = [
  "Received", "Reference", "First name", "Last name", "Applying as", "Organisation",
  "Email", "Phone", "Amount (GBP)", "Purpose / planned use", "Notes",
];

const londonTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

// "2026-12-12 14:03", UK time, so the column sorts as text too.
export function formatReceived(date) {
  const p = Object.fromEntries(londonTime.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export function grantRow(id, req, received) {
  const s = (v) => String(v ?? "").trim();
  return [
    formatReceived(received), id, s(req.firstName), s(req.lastName), s(req.applicantType),
    s(req.organisation), s(req.email), s(req.phone),
    typeof req.amount === "number" ? req.amount : s(req.amount),
    s(req.purpose), s(req.notes),
  ];
}

// A1 notation for a tab name: 'Tab name'!A1, with quotes doubled.
const tabRange = (sheetName, cells) => (sheetName ? `'${String(sheetName).replace(/'/g, "''")}'!${cells}` : cells);

export const appendGrantRequestToSheet = onDocumentCreated(
  { document: "grantRequests/{requestId}", retry: false },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const req = snap.data();
    try {
      const settings = await getFirestore().doc("settings/grantRequests").get();
      const sheetId = settings.get("sheetId");
      const sheetName = settings.get("sheetName") || "";
      if (!sheetId) throw new Error("settings/grantRequests has no sheetId field");

      const client = sheetsApi({
        version: "v4",
        auth: new googleAuth.GoogleAuth({ scopes: ["https://www.googleapis.com/auth/spreadsheets"] }),
      });
      const received = req.createdAt?.toDate?.() ?? new Date();
      const rows = [grantRow(event.params.requestId, req, received)];

      const first = await client.spreadsheets.values.get({ spreadsheetId: sheetId, range: tabRange(sheetName, "A1") });
      if (!first.data.values?.length) rows.unshift(GRANT_SHEET_HEADERS);

      // RAW: answers are stored exactly as typed, so text such as "=SUM(...)" is never run as a formula.
      const result = await client.spreadsheets.values.append({
        spreadsheetId: sheetId,
        range: tabRange(sheetName, "A1"),
        valueInputOption: "RAW",
        insertDataOption: "INSERT_ROWS",
        requestBody: { values: rows },
      });
      await snap.ref.update({
        sheet: { state: "SUCCESS", range: result.data.updates?.updatedRange ?? null, at: FieldValue.serverTimestamp() },
      });
      logger.info("Grant request added to sheet", { id: event.params.requestId });
    } catch (err) {
      logger.error("Grant request sheet append failed", { id: event.params.requestId, error: err.message });
      await snap.ref.update({
        sheet: { state: "ERROR", error: String(err.message), at: FieldValue.serverTimestamp() },
      });
    }
  },
);
