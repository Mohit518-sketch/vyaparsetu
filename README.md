# VyaparSetu v2: nearby shops, live stock

A MERN + GIS platform that connects neighbourhood (kirana) shops with customers around them.
Customers see which nearby shop has a product, at what price, and can order for pickup or delivery.
Shopkeepers manage inventory, bill walk-in customers and see analytics.

**Stack:** React 18 + Vite + Leaflet · Node/Express · MongoDB (2dsphere) · Socket.io · Python/OpenCV (OMR) · Razorpay (optional)

## Quick start

You need **Node 18+**, **MongoDB** (local, Docker or Atlas) and, optionally, **Python 3.9+** for the OMR scanner.

```bash
npm install                      # installs the root helper (concurrently)
npm run setup                    # installs server, client and Python dependencies
cp server/.env.example server/.env   # then edit JWT_SECRET (any long random string) and MONGO_URI
npm run seed                     # demo data
npm run dev                      # API :5000 + web :5173 + OMR :8001
```

Open **http://localhost:5173**. No Python? Use `npm run dev:no-omr`: everything works, and the OMR screen falls back to tapping a bubble.

| Demo account | Email | Password |
|---|---|---|
| Customer | aman@example.com | Aman@1234 |
| Shopkeeper (Riya General Store, with 14 days of sales) | riya@example.com | Riya@1234 |
| Admin | admin@vyaparsetu.in | Admin@123 |

The seed places five shops around Sector 14, Gurugram (28.4595, 77.0266). Allow location in the browser, or tap that spot on the map.

### One server, production style
```bash
npm run build && npm start       # Express serves the built client on :5000
```
### Docker
```bash
echo "JWT_SECRET=$(openssl rand -hex 24)" > .env
docker compose up --build        # MongoDB + OMR service + API/web on http://localhost:5000
docker compose exec api node src/seed.js
```

> Camera barcode scanning and live location need **https://** or **localhost**.

## What you can do

**Customer**: find shops within 1–10 km (live GPS, tap the map, or search an area) · filter by category, in-stock · compare prices across shops · live stock · cart · pickup or home delivery · pay by UPI / card / cash · track the order live · directions and travel time · download or delete my data.

**Shopkeeper**: register the shop (map pin, hours, delivery rules) · inventory with barcode auto-fill, **camera scanning**, CSV import, stock +/- · **counter billing** with printable bill · order board (accept → ready / out for delivery → complete) · analytics (sales, best sellers, payment mix, stock in/out, stock trend, restock suggestions) · open/closed switch.

**Admin**: platform stats · block/unblock/delete users · verify or suspend shops · recent orders.

**OMR payment mode**: print the sheet, fill one bubble, photograph it. The Python service finds the 4 corner squares, corrects perspective and lighting, measures each bubble and shows what it read. The user confirms before it is used. A big corner square fixes the orientation, so upside-down photos do not swap UPI and Card.

## Configuration (`server/.env`)

| Variable | Purpose |
|---|---|
| `MONGO_URI`, `JWT_SECRET`, `PORT` | required basics |
| `DATA_KEY` | key for encrypting delivery addresses (defaults to a value derived from `JWT_SECRET`) |
| `LOCATION_RETENTION_DAYS` | days after which finished orders lose their delivery address (default 7) |
| `OMR_URL` | Python OMR service (default `http://127.0.0.1:8001`) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | enable real UPI/Card payments. Leave empty for the **demo gateway** (no money moves; test card `4111 1111 1111 1111`, decline card `4000 0000 0000 0002`) |
| `OSRM_*_URL` | routing servers (defaults to the free public OpenStreetMap ones) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | create an admin on first start |
| `SHOP_TIMEZONE`, `UNPAID_ORDER_MINUTES` | opening-hours timezone (default Asia/Kolkata); minutes before an unpaid online order is released (default 15) |

## Tests

```bash
npm test                      # 75 server tests (need MongoDB; they use a separate vyaparsetu_test database) + 13 OMR tests
```
The server tests cover auth and roles, the GIS search (ordering, radius, filters), the "last unit sold twice" race with 10 simultaneous buyers, multi-item rollback, payments, delivery rules, encryption at rest, location erasure, analytics, admin, privacy export/erase and Socket.io rooms. The OMR tests use simulated phone photos (rotation, perspective, shadows, noise, JPEG, upside-down).

## Things to know

- **Razorpay** is implemented (order creation, checkout, HMAC signature verification, refunds) but needs your Razorpay *test* keys to try end-to-end. Without keys the demo gateway is used.
- **Routing** uses OpenStreetMap's public OSRM servers, which are for light use. For production run your own OSRM or set `OSRM_*_URL`. If a server is unreachable the app shows a straight-line estimate.
- **Barcode API**: built-in samples → barcodes other VyaparSetu shops entered → Open Food Facts (food items only, no prices, needs internet).
- Mongoose 8.5+ needs **MongoDB 4.2+** (Docker `mongo:7` or Atlas are fine).
- Orders notify through the open browser tab (Socket.io); there is no email/SMS/push yet.

See `docs/FEATURE_MAP.md` (report/PPT → code) and `docs/API.md`.
