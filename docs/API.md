# VyaparSetu REST API

All routes are under `/api`. Send `Authorization: Bearer <token>` unless marked *public*. Errors are `{ "error": "message" }`.
`401` = not logged in / expired token, `403` = wrong role or blocked account.

| Method & path | Role | Purpose |
|---|---|---|
| `GET /meta` | public | categories, shop types, pay modes, payment provider, OMR status |
| `POST /auth/register` `{name,email,password,role,phone?}` | public | role is `customer` or `shopkeeper` |
| `POST /auth/login` | public | returns `{token,user}` (JWT, 7 days) |
| `GET/PATCH /auth/me`, `POST /auth/password` | any | profile, change password |
| `GET /shops/mine` · `POST /shops` · `PATCH /shops/mine` | shopkeeper | own shop (name, address, phone, description, type, hours, `isOpen`, delivery settings, `lat`/`lng`) |
| `GET /shops/nearby?lat&lng&radius&q&category&inStock&shopType` | any | **GIS search**: `$geoNear` on the 2dsphere index, nearest first, `dist` in metres, products attached |
| `GET /shops/:id?lat&lng` | any | one shop with its full catalogue |
| `GET /products/mine?q&category` · `POST /products` · `PUT /products/:id` · `DELETE /products/:id` | shopkeeper | inventory (POST restocks if barcode/name exists) |
| `PATCH /products/:id/stock` `{delta}` or `{set}` | shopkeeper | stock change (never below 0), emits `inventory:update` |
| `POST /products/import` `{items:[…]}` | shopkeeper | bulk CSV import (max 300 rows) |
| `GET /barcode/:code` | shopkeeper | built-in catalogue → other shops → Open Food Facts |
| `POST /orders` `{items:[{productId,qty}] \| productId, payMode, fulfilment, delivery?, note?}` | customer | cart checkout; atomic stock reservation |
| `POST /orders/bill` `{items, payMode, customerName?}` | shopkeeper | counter billing for walk-in customers |
| `GET /orders/mine?status&limit` | customer / shopkeeper | own orders (customer) or the shop's orders (shopkeeper) |
| `GET /orders/:id` | buyer / owning shop / admin | order detail (delivery address decrypted for buyer + shop only) |
| `PATCH /orders/:id/status` | shopkeeper | next step of the flow |
| `POST /orders/:id/cancel` | customer (while `placed`) / shopkeeper | cancels, restocks, refunds paid online orders |
| `GET /payments/config` · `POST /payments/:id/start` · `POST /payments/:id/confirm` | customer | UPI/Card payment (Razorpay or demo gateway) |
| `GET /analytics/mine?days` · `GET /analytics/stock/:productId?days` | shopkeeper | dashboard stats, sales, best sellers, stock flow, reorder hints, stock trend |
| `GET /route?fromLat&fromLng&toLat&toLng&mode` | any | route geometry + travel time (OSRM, falls back to an estimate) |
| `GET /omr/status` · `GET /omr/sheet` · `POST /omr/scan` `{image}` | any / customer, shopkeeper | printable OMR sheet and photo scan (Python/OpenCV service) |
| `GET /account/export` · `DELETE /account` `{password}` | any | download my data / erase my account |
| `GET /admin/stats`, `GET/PATCH/DELETE /admin/users…`, `GET/PATCH /admin/shops…`, `GET /admin/orders` | admin | moderation |

## Socket.io

Connect with `io({ auth: { token } })`.

| Direction | Event | Payload |
|---|---|---|
| client → server | `join-shop`, `leave-shop` | shop id (one room per shop) |
| server → room | `inventory:update` (also `inventory_update`) | `{shop, product, qty, name, price, created?, deleted?}` |
| server → user | `order:new` (shop owner), `order:update` (buyer + shop owner) | `{id, orderNo, status, payment, shop}` |
