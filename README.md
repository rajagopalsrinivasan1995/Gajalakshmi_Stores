# Gajalakshmi Stores

Buy a products

A mobile-friendly grocery store with a customer storefront and an admin dashboard in English and Tamil. The initial catalog contains eight sample products, with illustrative photos and sample prices.

## Run locally on Windows

Use Node.js 22.13 or later. The app uses Node’s built-in SQLite support and requires no package installation.

```powershell
npm.cmd start
```

Open [Gajalakshmi Stores](http://127.0.0.1:3000/). The **English / தமிழ்** control switches the interface and product names.

## Create the store admin

Run this once from the project folder in a second terminal.

```powershell
npm.cmd run admin:create
```

Open [Admin Login](http://127.0.0.1:3000/admin). Sign in as `admin` with the generated password shown in the terminal. Save the password somewhere private. To generate a replacement password and sign out existing admin sessions, run `npm.cmd run admin:reset`.

In **Products**, add or edit the English and Tamil names, pack sizes and descriptions. Set one selling price and an optional MRP in rupees. Upload or replace the shared product photo with a JPG, PNG or WebP file up to 4 MB. Product deletions require confirmation. In **Orders**, view cash-on-delivery orders and mark them completed.

The catalog, image uploads and orders are stored in `data/store.sqlite`. The storefront currently applies ₹39 delivery below ₹499 and free delivery from ₹499. The local checkout uses cash on delivery.

## Customer accounts

Customers select **Account → Create account** and enter an email address, username, Indian mobile number and date of birth. The setup email verifies ownership of the email address. Customers then choose a password and log in with their email and password.

1. In Supabase Auth, enable the email provider and **Confirm email**. Set **Site URL** to the store origin, for example `http://127.0.0.1:3000` when testing locally.
2. Use [the store’s email template](supabase/templates/confirm-signup.html) for both **Confirm signup** and **Reset password**. Use `Gajalakshmi Stores — Set your password` as the subject. Both emails open the password form. The one-time token is exchanged when the customer submits it.
3. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in the app environment. For local testing, copy `.env.example` to `.env` and fill in those two fields. Restart the store.
4. To send to customer addresses outside the Supabase project team, connect a [custom SMTP provider](https://supabase.com/docs/guides/auth/auth-smtp) in Supabase. Disable email click tracking for setup messages so the original link reaches the customer.

## Public demo with GitHub Codespaces and Supabase

1. Push the source to a private GitHub repository. In the repository, open **Code → Codespaces → New with options** and select the `main` branch. Add the Supabase settings from the table below as Codespaces secrets. Use your personal account’s included usage for a free demo.
2. From the Codespaces terminal, run `npm run admin:create` to create the demo admin securely against the connected database. Save the generated password privately. Run `npm start` to launch the store.
3. In **Ports**, find port `3000` and select **Port Visibility → Public**. Copy its `https://…app.github.dev` URL. Use this URL as **Site URL** in Supabase Auth before testing password setup emails.

The forwarded link works while the Codespace runs. After restarting a Codespace, start the app and check the port visibility again. The repo can stay private while the forwarded app is public.

## Public demo with GitHub, Supabase and Render

Push the source to a private GitHub repository and connect it to a Render Blueprint using `render.yaml`. Use a dedicated Supabase project for this store. Fill in the following environment settings in Render.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Supabase **Connect → Session pooler** Postgres connection string with the database password filled in |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |
| `DATABASE_SSL_CA` | Optional CA override in PEM format. Supabase database endpoints use the bundled Supabase CA by default. |

At first startup the app creates its own `gajalakshmi_store` schema and seeds the demo catalog. The deployed catalog, uploaded images, orders and admin sessions are stored in Supabase Postgres. The demo starts with a fresh catalog database. The local SQLite file stays outside Git and can be used for local testing.

The bundled [Supabase CA certificate](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt) validates TLS connections to Supabase’s database and pooler hosts.

The Blueprint generates a password for the initial live `admin` account. Find `STORE_ADMIN_PASSWORD` in the Render service’s environment settings and keep it private. After Render assigns the public HTTPS URL, use that origin as the Supabase Auth **Site URL** before sending setup emails.

## Sample imagery

The banner and sample product photos were made with the built-in ImageGen tool. The banner is saved at `public/assets/hero.jpg`. The eight catalog photos are saved in the same folder as `rice.jpg`, `tomatoes.jpg`, `milk.jpg`, `bananas.jpg`, `oil.jpg`, `chilli.jpg`, `biscuits.jpg`, and `soap.jpg`.

<details>
<summary>Image generation prompts</summary>

**Banner**

> Use case ads-marketing. Website hero backdrop for a premium Tamil Nadu neighbourhood grocery store. Generate a very wide landscape photographic banner, 3:1 proportions if possible. Entire LEFT 49% is empty uninterrupted dark rich aubergine-purple studio backdrop (#261637), because white website text will be overlaid there separately. The right half features a large beautifully arranged overflowing golden yellow kraft grocery bag or vintage wicker shopping basket full of colorful fresh green spinach, lush coriander, yellow bananas, red tomatoes on vine, carrots, one simple paper packet of rice and red onions, with a few ingredients at the base. Bag slightly right of center of the right half, well within frame. Soft punchy commercial photography, saturated colors, subtly lit purple studio backdrop and purple floor, art-directed editorial feel, authentic realistic grocery textures. A barely visible purple glow behind produce. Keep main subjects on the right, generous vertical breathing room above the tops, visually arresting mid-distance shot. No typography, no letters, no logos, no numbers, no graphic frames.

**Catalog photos**

> Use case product-mockup. Make a single professional e-commerce grocery photo contact sheet containing exactly eight equal rectangular tiles in a seamless 4 columns by 2 rows grid. Landscape 2:1 overall aspect ratio if possible. No gaps, gutters, borders, visible division lines, or labels. All eight tiles share a very light warm cream off-white flat backdrop, each has an independently centered, isolated, realistically lit grocery product, fully contained within the middle 63 percent of the tile and with plenty of space around it for cropping. Clear independent subjects, NO decorative props. Row one left to right: (1) filled khaki burlap sack of polished white raw long-grain rice with a heap of visible grains at the mouth; (2) a cluster of bright red fresh tomatoes on their green vine; (3) a glass bottle full of white fresh milk with a small matching glass next to it; (4) large bunch of small ripe golden yellow bananas with a few faint freckles. Row two left to right: (5) a small glass bottle full of golden cooking oil with a brass lid; (6) short stone bowl heaped with red chilli powder and 2 dry red chillies; (7) a neat stack of three golden round butter biscuits and one lying in front; (8) a natural beige rectangular handmade soap bar and soft folded cream cloth. Rich, plausible organic textures, soft grounded shadows, simple high end studio product photography, lightly warm white backgrounds. Do not render any text, branding or watermark anywhere.

</details>
