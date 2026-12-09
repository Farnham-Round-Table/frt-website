# Farnham Round Table website

A flat, static copy of [farnhamroundtable.org.uk](https://farnhamroundtable.org.uk/), which previously ran on WordPress.
The site lives in `public/`. There is no build step: every page is a plain HTML file, and all pages share `public/style.css`.

## Layout

Inside `public/`, each page lives at the same path it had on the old site, as `<path>/index.html`, so old links keep working:

| Page | File |
| --- | --- |
| Home | `index.html` |
| Charity Events | `events/index.html` (+ one folder per event) |
| Blog | `blog/index.html`, posts under `YYYY/MM/DD/<slug>/` |
| About Us, Contact, Donate | `about-us/…` |
| Cookie, Privacy, Terms, Sitemap, Thank You | top-level folders |

Images are in `public/images/`. Internal links are relative and point at `index.html` files,
so the site works when opened straight from disk as well as from any static host
(GitHub Pages, Netlify, an ordinary web server).

## Previewing

Open `public/index.html` in a browser, or serve the folder:

```sh
python3 -m http.server 8000 --directory public
```

## Hosting

The site is hosted on Firebase Hosting and deploys automatically from `main`.
Setup steps (Firebase project, GitHub secret, custom domain) are in [FIREBASE.md](FIREBASE.md).

## Editing

- Page content is plain HTML inside each file's `<main>` element.
- The header navigation and footer are repeated in every page; when changing them, update every file.
- The contact form (`public/about-us/contact/index.html` + `public/contact.js`) saves messages to Firestore,
  and a Cloud Function (`functions/`) emails them; see the Contact form section of [FIREBASE.md](FIREBASE.md).
