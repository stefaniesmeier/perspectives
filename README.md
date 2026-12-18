# Perspectives

A minimal photo website for **steffi.ee**. Every hour it checks the shared
Google Photos album and adds new photos (and removes ones taken out of the album).

## How it works

- `site/` is the website itself: `index.html`, `style.css`, `app.js`, and the photos.
- `scripts/sync.mjs` reads the public album link, downloads any new photo and saves it in
  `site/img/` as WebP in three sizes: two grid thumbnails cropped to 4:5 (480 and 800 px wide;
  each browser picks the one its screen needs) and a 2000 px version for full screen.
  It also updates `site/photos.json`. It uses the image library sharp (`npm ci` installs it).
- `.github/workflows/sync.yml` runs that script every hour on GitHub, saves the new photos
  and publishes the site with GitHub Pages.

Why not the official Google Photos API? Since March 2025 Google only lets apps read
albums the app itself created, so an album made in the Photos app can't be read that way.
The script reads the album's public share page instead. If Google changes that page,
the sync stops adding photos (the site stays as it is) and GitHub emails you that the run failed.

## Likes

Each photo has a heart. Counts are kept by the free counter service abacus.jasoncameron.dev,
which allows each visitor only 30 requests every 10 seconds. So the hourly run also writes
`site/likes.json` (`scripts/likes.mjs`), a snapshot of every count that the page shows at once,
and the page asks the service, a few requests a second, only about photos on screen and about taps.

## Speed and space

Each photo takes about 0.5 MB on the site. GitHub Pages allows a site of up to 1 GB, so there
is room for roughly 2,000 photos. Past about 1,000 photos it is worth showing the grid in batches
and moving the image files to dedicated image storage.

## Adding photos

Add them to the "Perspective" album in Google Photos. They appear on the site within about an hour.
For an instant update: GitHub repository, **Actions**, **Sync photos and publish**, **Run workflow**.

## Changing the album

Set `ALBUM_URL` at the top of `scripts/sync.mjs` to a different shared-album link.
The album must stay shared by link.

## One-time setup (GitHub Pages + steffi.ee)

1. Put this folder in a **public** GitHub repository (GitHub Pages is free for public repos).
2. Repository **Settings → Pages → Source: GitHub Actions**.
3. Repository **Settings → Actions → General → Workflow permissions: Read and write**.
4. **Actions → Sync photos and publish → Run workflow** once.
5. **Settings → Pages → Custom domain:** `steffi.ee`, then tick **Enforce HTTPS** once offered.
6. At the company where you bought steffi.ee, set these DNS records:

| Type  | Name | Value |
|-------|------|-------|
| A     | @    | 185.199.108.153 |
| A     | @    | 185.199.109.153 |
| A     | @    | 185.199.110.153 |
| A     | @    | 185.199.111.153 |
| AAAA  | @    | 2606:50c0:8000::153 |
| AAAA  | @    | 2606:50c0:8001::153 |
| AAAA  | @    | 2606:50c0:8002::153 |
| AAAA  | @    | 2606:50c0:8003::153 |
| CNAME | www  | YOUR-GITHUB-USERNAME.github.io |

Note: GitHub pauses scheduled runs in a repository with no activity for 60 days.
Adding photos counts as activity; if it does pause, GitHub emails you and one click re-enables it.

## Test

`node test/parse.test.mjs` checks the album reader against a saved sample page.
