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

The contact page (`public/about-us/contact/`) uses `public/contact.js` to save each message in
Cloud Firestore and email it to the chosen committee member through the
[Trigger Email extension](https://extensions.dev/extensions/firebase/firestore-send-email).
Each submission writes two documents in one go:

- `contactMessages/<id>`: the message itself (name, email, recipient, message, time). Browse these in
  Firebase console → Firestore Database.
- `mail/<id>`: the email for the extension to send, addressed by `toUids` to one of the documents in
  `mailRecipients`. The extension adds a `delivery` field showing whether it was sent.

`firestore.rules` lets the website only *create* these documents, in a fixed shape, and only to the five
committee recipients. Nobody can read anything from the browser, and the committee email addresses never
appear in the page. The form only works when served by Firebase Hosting (live or a preview URL), because it
loads the project config from `/__/firebase/init.json`.

### Setup (one time)

1. **Upgrade to the Blaze plan** (Firebase console → ⚙ → Usage and billing). Extensions need it.
   At this site's volume everything stays inside the free allowances, so the expected bill is £0,
   but add a budget alert (for example £5) in the same screen.
2. **Register a web app**: Project settings → General → Your apps → Add app → Web. Tick
   *Also set up Firebase Hosting* and pick the `farnham-round-table` site. This is what makes
   `/__/firebase/init.json` work.
3. **Create the Firestore database**: Build → Firestore Database → Create database, in **production mode**,
   location **europe-west2 (London)**. The location can't be changed later.
4. **Publish the rules**: either paste `firestore.rules` into Firestore → Rules and click Publish, or run
   `firebase deploy --only firestore:rules`. Do this again whenever `firestore.rules` changes.
5. **Add the recipients**: in Firestore → Start collection `mailRecipients`, then one document per recipient,
   using these **document IDs** with a string field `email`:

   | Document ID | Form option |
   | --- | --- |
   | `chairman` | Chairman |
   | `vice-chair` | Vice-Chairman |
   | `treasurer` | Treasurer |
   | `membership` | Membership Secretary |
   | `fireworks` | Fireworks Committee |

   Several can share the same address.
6. **Install the Trigger Email extension** (Build → Extensions → *Trigger Email from Firestore*) with:
   - Firestore location: the same as step 3 (`europe-west2`)
   - Email documents collection: `mail`
   - Users collection: `mailRecipients`
   - Default FROM address: the sending address, e.g. `Farnham Round Table <website@yourdomain>`
   - SMTP connection URI and password: from your email provider. For a Gmail or Google Workspace account,
     turn on 2-step verification, create an [app password](https://myaccount.google.com/apppasswords), and use
     URI `smtps://you@gmail.com@smtp.gmail.com:465` with the app password in the password field.
     A transactional provider (Brevo, Mailgun, SendGrid, Amazon SES) works the same way and is better for a
     shared `website@` sender.
7. **Test**: submit the form on the live site, check the new documents in Firestore and the `delivery.state`
   field on the `mail` document (`SUCCESS`, or `ERROR` with the reason).

Replies go straight to the person who wrote in, because each email sets `replyTo` to their address.

To change the list of recipients, update the `<select>` in the contact page, `RECIPIENTS` in
`public/contact.js`, the lists in `firestore.rules`, and the `mailRecipients` documents.
