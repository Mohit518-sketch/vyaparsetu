# Report / PPT → implementation map

Everything promised in the Mid-Term Report II and the presentation, and where it lives in the code.
✅ = implemented and covered by an automated test or a browser test.

## Objectives (Report §1.2)

| Objective | Status | Where |
|---|---|---|
| Registration & login for **customer, shopkeeper, admin**; bcrypt; JWT; role checks | ✅ | `server/src/routes/auth.js`, `middleware/auth.js`, `routes/admin.js`; admin is created by `npm run seed` or `ADMIN_EMAIL`/`ADMIN_PASSWORD` (it cannot be self-registered) |
| Shop onboarding: name, address, profile info, coordinates | ✅ | `routes/shops.js`, `client/src/pages/ShopForm.jsx` (map pin, "use my location", place search, hours, description, phone, shop type) |
| Inventory: add / update / list with **SKU, barcode, price (INR), stock, tags** | ✅ | `routes/products.js`, `pages/Inventory.jsx` (SKU is auto-generated when empty) |
| **GIS discovery**: GeoJSON point + 2dsphere index, radius query, nearest first | ✅ | `models/index.js` (Shop.location), `routes/shops.js` (`$geoNear`) |
| **Real-time inventory** with Socket.io, one room per shop | ✅ | `server/src/socket.js` (`join-shop`, `leave-shop`, `inventory:update` + `inventory_update`), `client/src/lib/socket.js` |
| **Barcode lookup** for faster data entry | ✅ | `services/barcode.js`, `routes/products.js` (`GET /api/barcode/:code`), `components/BarcodeScanner.jsx` |

## Expected outcomes (Report §1.3) and PoC (§2)

| Item | Status | Where |
|---|---|---|
| Shopkeeper registers, creates shop, adds products, updates stock | ✅ | `ShopLayout.jsx`, `Inventory.jsx` |
| Customer page that detects location and lists shops in a radius with distance | ✅ | `pages/Discover.jsx` (live GPS, tap-map, area search, 1–10 km slider) |
| Billing flow with **OMR-based payment-mode selection** | ✅ | `omr/` (Python + OpenCV), `components/OmrPayment.jsx`, `pages/Billing.jsx` (counter billing), `pages/Cart.jsx` (customer checkout) |
| Spatial endpoint `GET /api/shops/near?lat&lon&maxDistance` (default 5000 m, max 50 results) | ✅ | `routes/shops.js` (`/near` alias) and `/nearby?lat&lng&radius` |
| Seed data `npm run seed` (demo shopkeeper, "Riya General Store", products) | ✅ | `server/src/seed.js` (+ 4 more shops, a customer, an admin and 14 days of sample sales) |
| Geolocation fallback with a message when permission is refused | ✅ | `lib/location.js`, `Discover.jsx` |
| Atomic stock reduction: the last unit cannot be sold twice (HTTP 409) | ✅ | `services/orders.js` (`reserveStock`), test "10 simultaneous buyers" |

## Test cases (Report Table 4) and error handling (Table 6)

All 13 test cases are automated in `server/test/*.test.js` (auth, authorisation, shop, product, stock, real-time, GIS, barcode, orders, client fallback). Table 6 (location denied, unauthorised edit, invalid token, overselling) is covered by `auth.test.js`, `products.test.js`, `orders.test.js`.

## Future work (Report §6.3 / PPT) — now implemented

| Future item | Status | Where |
|---|---|---|
| **Payment-gateway integration** | ✅ | `services/payments.js`, `routes/payments.js`, `components/PaymentModal.jsx`. Razorpay when keys are set (HMAC signature verified server-side); a clearly-labelled demo gateway otherwise. *Razorpay path needs your test keys to be exercised end-to-end.* |
| **Camera-based barcode scanning** | ✅ | `components/BarcodeScanner.jsx` (html5-qrcode: EAN/UPC/Code128/QR, manual-entry fallback) |
| **Category search** | ✅ | product categories + shop types; `category`/`inStock` filters on `/shops/nearby`; category chips on Discover |
| **Delivery support** | ✅ | shop delivery settings (radius, fee, free-above, minimum), delivery checkout, order flow `placed → accepted → out_for_delivery → completed` |
| **Route and travel-time (routing APIs)** | ✅ | `services/routing.js` (OSRM), `components/RouteCard.jsx` — walk / cycle / drive, with an offline straight-line estimate |
| **Shopkeeper analytics**: best sellers, stock trends | ✅ | `routes/analytics.js`, `pages/ShopOverview.jsx` (sales per day, best sellers, payment split, stock in/out, per-product stock trend, restock suggestions) |
| **Stronger privacy for stored location data** | ✅ | delivery address + coordinates encrypted with AES-256-GCM (`utils/crypto.js`), coordinates rounded to ~11 m, auto-erased after `LOCATION_RETENTION_DAYS`, customer position never stored, data export and account erasure (`routes/account.js`), rate limiting, Helmet/CSP, NoSQL-injection sanitising |

## System flows from the presentation (Flowchart A / B / C)

| Flow | Where |
|---|---|
| **A** Customer search: geolocation → JWT check → `$near`/`$geoNear` → 2dsphere → distance → React list | `Discover.jsx` → `routes/shops.js` |
| **B** Shopkeeper dashboard: total products, inventory value, low-stock and out-of-stock counts | `routes/analytics.js` → `ShopOverview.jsx` |
| **C** Inventory update & sync: add product, scan barcode, barcode API returns details, auto-fill, save, Socket.io emit, dashboards and customers refresh | `Inventory.jsx` → `services/barcode.js` → `routes/products.js` → `socket.js` |

## Additions beyond the documents

Multi-item cart; counter billing (POS) with printable bill; order tracking with live status; shop open/closed hours; admin console (stats, block/unblock/delete users, verify/suspend shops); CSV bulk import; price comparison across nearby shops; community barcode catalogue (a barcode one shop enters is auto-filled for others); dark mode and mobile layout.
