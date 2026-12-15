# RR Cabs Chennai CRM

Simple 50/50 booking & enquiry dispatch board for **RR Cabs Chennai**, installable as an Android PWA.

## Publish Free on GitHub Pages

1. Create a new repository on [github.com/new](https://github.com/new) (e.g., `rr-cabs-crm`).
2. Click **uploading an existing file** and drag all files from this folder (`index.html`, `styles.css`, `app.js`, `seed-bookings.js`, `sw.js`, `manifest.webmanifest`, `google-apps-script.gs`, `logo.jpg`, `icon-192.png`, `icon-512.png`, `.nojekyll`).
3. Go to **Settings → Pages**, set **Branch** to `main` (`/ (root)`), and click **Save**.
4. Open your live `https://<your-username>.github.io/rr-cabs-crm/` URL in **Chrome on Android** and tap **📲 Install App**.

## Live Gmail Sync Setup

1. Open [script.google.com](https://script.google.com/) signed in as `bookings@rrcabschennai.com` and create a **New project**.
2. Paste `google-apps-script.gs` into `Code.gs` and click **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone*).
3. In the app, tap **🔄 Sync Gmail**, paste the Web App URL and Sync Key (`rrcabs2026`), and click **Save & Sync Now**.
