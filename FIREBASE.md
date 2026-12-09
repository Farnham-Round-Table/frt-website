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

In GitHub → repo **Settings → Secrets and variables → Actions → Variables**, add a repository variable
`FIREBASE_PROJECT_ID` set to the project ID. The next push to `main` (or **Run workflow** on the
*Deploy to Firebase Hosting* action) publishes the site at `https://<project-id>.web.app`.

Also commit the real project ID into `.firebaserc` so the CLI picks it up locally.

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
