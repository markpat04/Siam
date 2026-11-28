# Siamburi Travel Tour — Website (V5)

Static website, ready to upload to any host. No build step needed.

## Pages
| File | Page |
|---|---|
| `index.html` | Home (V5, latest version from the canvas) |
| `tours.html` | All tours + filters |
| `tour.html` | Tour detail |
| `booking.html` | Booking / checkout |
| `booking-status.html` | Booking status + LINE OA tracking |
| `outing.html` | Corporate outing + quote request |
| `about.html` | About us |

## Folders
- `assets/img/` — photos, logo and icons
- `assets/js/` — `dc-core.js` + `dc-boot.js` (page interactivity: filters, tabs, steppers), `morphdom-umd.min.js` (MIT licence)
- `assets/css/site.css` — phone/tablet adjustments

## How to deploy
Upload the **whole folder** (keep the structure) to any static host:
- **Netlify** — drag the folder onto app.netlify.com/drop
- **Vercel** — `vercel` in this folder, or import the folder
- **GitHub Pages** — push to a repo, enable Pages on the main branch
- **cPanel / shared hosting** — upload everything into `public_html/`

Every page already contains its full HTML (good for SEO and for visitors without JavaScript); the scripts then make buttons and filters interactive.

## Before going live
- **Demo data:** tours, prices, dates, seats left, booking status and the order number (SBT-2570-0142) are written into each page's script. Connect them to the real back office / database before launch.
- **Forms:** booking, quote and payment buttons only move between demo screens. They do not send data or take payments yet: they need a back end (or a form service) and a payment gateway.
- **Fonts:** Anuphan and Bricolage Grotesque load from Google Fonts (needs internet).
- **Contact links** (LINE `MB_h090i9g`, Facebook, phone 086-318-7103) point to the real accounts; check they are still correct.
