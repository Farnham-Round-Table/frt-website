# Hosting on Firebase

The site is served by [Firebase Hosting](https://firebase.google.com/docs/hosting) straight from `public/`.
There is no build step. `firebase.json` holds the hosting settings and `.firebaserc` names the Firebase project.

Deploys run from GitHub Actions (`.github/workflows/firebase-deploy.yml`):

- **Push to `main`** deploys to the live site.
- **Pull requests** get a temporary preview URL (kept for 7 days), posted as a comment on the PR.

The workflow does nothing until the setup below is done.

## One-time setup

### 1. Create the Firebase project

1. In the [Firebase console](https://console.firebase.google.com/), choose **Add project** and give it a name, for example `frt-website`.
   Google Analytics is not needed.
2. Note the **project ID** (shown under the name, for example `frt-website-1a2b3`).
3. In the left menu open **Build → Hosting** and click **Get started**. You can skip the CLI steps it shows.

Hosting on the free Spark plan is enough for this site.

### 2. Connect GitHub to the project

The easiest way is the Firebase CLI, which creates the service account and the GitHub secret for you:

```sh
npm install -g firebase-tools
firebase login
cd frt-website
firebase use --add            # pick the new project; this updates .firebaserc
firebase init hosting:github  # answer: repo Farnham-Round-Table/frt-website
```

When `init hosting:github` asks to set up workflow files, say **No** to overwriting:
the workflow in this repo already does the job. What you need from it is the secret it adds,
named `FIREBASE_SERVICE_ACCOUNT_<PROJECT_ID>`. Either rename it to `FIREBASE_SERVICE_ACCOUNT`
or create that secret by hand (below).

**By hand instead:** in Google Cloud console → IAM & Admin → Service accounts, for the Firebase project,
create a service account with the roles **Firebase Hosting Admin** and **API Keys Viewer**,
create a JSON key, and paste the whole JSON into a repository secret named `FIREBASE_SERVICE_ACCOUNT`
(GitHub → repo Settings → Secrets and variables → Actions → New repository secret).

### 3. Turn on deploys

Deploys go to the project named in `.firebaserc` (`farnham-round-table`). Once the
`FIREBASE_SERVICE_ACCOUNT` secret exists, the next push to `main` (or **Run workflow** on the
*Deploy to Firebase Hosting* action) publishes the site at `https://farnham-round-table.web.app`.
Until then the deploy step is skipped with a warning.

### 4. Custom domain

1. In Firebase console → Hosting → **Add custom domain**, enter `farnhamroundtable.org.uk`, then add
   `www.farnhamroundtable.org.uk` and choose to redirect it to the main domain (or the other way round).
2. Firebase shows the DNS records to add at the domain's DNS provider: a TXT record to prove ownership,
   then A records (for the bare domain) and a CNAME or A records (for `www`).
3. Remove the old A/AAAA/CNAME records that point at the WordPress host, or the domain will not verify.
4. Firebase issues the HTTPS certificate itself. It can take up to 24 hours after DNS updates.

## Deploying by hand

```sh
firebase deploy --only hosting
firebase hosting:channel:deploy test   # a throwaway preview URL
```

## Local preview with Firebase's rules

```sh
firebase emulators:start --only hosting   # serves on http://localhost:5000
```

## Contact form

The contact page (`public/about-us/contact/`) uses `public/contact.js` to save each message as a document
in the Firestore collection `contactMessages`. The Cloud Function `emailContactMessage` (`functions/index.js`,
region `europe-west2`) runs for each new document, looks up the chosen committee member's address in
`mailRecipients`, and emails the message over SMTP with *Reply-To* set to the sender. It then adds a
`delivery` field to the message: `state: "SUCCESS"`, or `state: "ERROR"` with the reason.

`firestore.rules` lets the website only *create* messages, in a fixed shape, to the five committee
recipients. Nobody can read anything from the browser, and the committee addresses never appear in the page
or this repository. The form only works when served by Firebase Hosting (live or a preview URL), because it
loads the project config from `/__/firebase/init.json`. Preview URLs use the real database and send real email.

The form uses a local copy of the Firebase SDK, `public/vendor/firebase.js` (Firestore Lite), built from
`tools/firebase-bundle` with `npm ci && npm run build` there. Rebuild it to update the SDK version.

Pushes to `main` deploy the function and the rules (the `backend` job in the workflow) after the website.

### Setup (one time)

Steps 1 to 5 are the console setup; 6 onwards are for the function.

1. **Blaze plan** (Firebase console → ⚙ → Usage and billing). Cloud Functions need it. At this site's volume
   everything stays inside the free allowances; add a budget alert (for example £5) anyway.
2. **Register a web app**: Project settings → General → Your apps → Add app → Web, linked to the Hosting site.
3. **Firestore database** in production mode, location **europe-west2 (London)**.
4. **Rules**: from now on the workflow publishes `firestore.rules`; the first time, paste it into
   Firestore → Rules, or let the first deploy below do it.
5. **Recipients**: collection `mailRecipients`, one document per recipient with a string field `email`:

   | Document ID | Form option |
   | --- | --- |
   | `chairman` | Chairman |
   | `vice-chair` | Vice-Chairman |
   | `treasurer` | Treasurer |
   | `membership` | Membership Secretary |
   | `fireworks` | Fireworks Committee |

6. **SMTP login, stored in Secret Manager.** For Gmail or Google Workspace: turn on 2-step verification
   for the sending account and create an [app password](https://myaccount.google.com/apppasswords). Then:

   ```sh
   firebase functions:secrets:set SMTP_USER      # the sending address, e.g. frt.website@gmail.com
   firebase functions:secrets:set SMTP_PASSWORD  # the 16-character app password
   ```

   Emails come from that address, named "Farnham Round Table website". The SMTP server and sender name
   are in `functions/.env` (Gmail by default); change them there for another provider
   (`SMTP_PORT` 465 = TLS, 587 = STARTTLS).
7. **First deploy, from your computer** (as project owner). The first functions deploy turns on Google
   Cloud APIs and grants roles to Google's own service agents, which the GitHub service account isn't
   allowed to do:

   ```sh
   git fetch origin && git checkout <this branch or main>
   cd functions && npm ci && cd ..
   firebase deploy --only functions,firestore:rules
   ```

   Say yes if it asks to enable APIs or set an artifact cleanup policy.
8. **Let GitHub deploy from then on.** In Google Cloud console → IAM, find the service account whose key is
   in the `FIREBASE_SERVICE_ACCOUNT` secret (`github-action-...@farnham-round-table.iam.gserviceaccount.com`)
   and add these roles:
   - Cloud Functions Admin
   - Service Account User
   - Secret Manager Viewer
   - Firebase Rules Admin
   - Service Usage Consumer
   - Artifact Registry Reader
   - Cloud Datastore Viewer
9. **Test**: submit the form, then check the new `contactMessages` document gets `delivery.state: "SUCCESS"`
   and the email arrives. Errors are also in Firebase console → Functions → Logs.

### Changing things

- **Recipients' addresses**: edit the `mailRecipients` documents. No deploy needed.
- **The list of recipients**: update the `<select>` in the contact page, `RECIPIENTS` in `public/contact.js`
  and `functions/index.js`, the list in `firestore.rules`, and the `mailRecipients` documents.
- **The SMTP password**: run `firebase functions:secrets:set SMTP_PASSWORD` again, then redeploy the function
  (push to `main` or `firebase deploy --only functions`).

### Testing locally

```sh
cd functions && npm ci && cd ..
firebase emulators:start --only firestore,functions,hosting
```

On `localhost` the form writes to the Firestore emulator. Put test values in `functions/.secret.local` (`SMTP_USER=...`, `SMTP_PASSWORD=...`) and an SMTP test server in
`functions/.env.local`; both files are git-ignored.

## Grant request form

The grant page (`public/grants/`) uses `public/grants.js` to check the answers in the browser and save each
request as a document in the Firestore collection `grantRequests`. The Cloud Function
`appendGrantRequestToSheet` (`functions/index.js`, region `europe-west2`) runs for each new document and adds
it as a row to a Google Sheet, then adds a `sheet` field to the request: `state: "SUCCESS"` with the range
it wrote, or `state: "ERROR"` with the reason. Firestore keeps every request even if the sheet step fails.

`firestore.rules` lets the website only *create* requests, in a fixed shape (names, organisation or
individual, email, phone, an amount of £1 to £100,000 stored as a number, purpose of 20 to 3,000 characters,
optional notes, and consent). Nobody can read requests from the browser.

The sheet's ID lives in Firestore, not this repository: document `settings/grantRequests`, string field
`sheetId`, and optionally `sheetName` (the tab to write to; the first tab if left out). If the tab is empty,
the function writes a header row first. Answers are written as plain text (`RAW`), so nothing typed into
the form can run as a formula.

### Setup (one time)

1. **Turn on the Google Sheets API** for the project:
   <https://console.cloud.google.com/apis/library/sheets.googleapis.com?project=farnham-round-table> → **Enable**.
2. **Create the sheet** in the shared drive, for example "Website grant requests". Leave the first tab empty.
3. **Find the function's service account.** Google Cloud console → IAM & Admin → IAM, the
   *Default compute service account*: `<project number>-compute@developer.gserviceaccount.com`.
   (Once the function is deployed, Firebase console → Functions → `appendGrantRequestToSheet` →
   *Details* shows the same address.)
4. **Share the sheet** with that address as **Editor** (untick *Notify people*). If Drive refuses because the
   address is outside the organisation, a shared drive manager must turn on *Allow people outside the
   organisation to access files* in the shared drive's settings, and the Google Workspace admin must allow
   sharing outside the organisation (at least with that address).
5. **Tell the function which sheet**: Firestore → Start collection `settings` → document ID `grantRequests`
   → string field `sheetId` = the long ID in the sheet's URL, between `/d/` and `/edit`.
6. **Deploy**: merging to `main` deploys the function and the rules. The GitHub service account already has
   the roles it needs (see the contact form setup, step 8).
7. **Test**: submit the form, then check the new `grantRequests` document gets `sheet.state: "SUCCESS"` and a
   row appears. Errors are also in Firebase console → Functions → Logs.

### Changing things

- **A different sheet or tab**: edit `settings/grantRequests`. No deploy needed.
- **Form fields or limits**: update `public/grants/index.html`, `public/grants.js`, the `grantRequests` rule in
  `firestore.rules`, and `GRANT_SHEET_HEADERS` / `grantRow` in `functions/index.js` together.
