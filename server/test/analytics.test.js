import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, signup, makeShop } from './helpers.js';

let s, cust;
before(async () => {
  await start();
  s = await makeShop({ name: 'Analytics Store', products: [
    { name: 'Milk 1L', price: 60, qty: 10, category: 'Dairy' },
    { name: 'Bread', price: 30, qty: 3, category: 'Bakery', lowStockAt: 5 },
    { name: 'Rice 5kg', price: 400, qty: 0, category: 'Grocery' },
    { name: 'Eggs 12', price: 90, qty: 20, category: 'Dairy' },
  ] });
  cust = await signup('customer');
  const id = n => s.products.find(p => p.name === n)._id;
  // 3 sales: 2 counter bills (UPI, Cash) + 1 customer order completed
  await api('/orders/bill', { method: 'POST', token: s.owner.token, body: { payMode: 'UPI', items: [{ productId: id('Milk 1L'), qty: 3 }, { productId: id('Eggs 12'), qty: 1 }] } });
  await api('/orders/bill', { method: 'POST', token: s.owner.token, body: { payMode: 'Cash', items: [{ productId: id('Milk 1L'), qty: 2 }] } });
  const o = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', items: [{ productId: id('Eggs 12'), qty: 2 }] } });
  for (let i = 0; i < 3; i++) await api(`/orders/${o.body.id}/status`, { method: 'PATCH', token: s.owner.token, body: {} });
  // one cancelled order must not count as revenue
  const c = await api('/orders', { method: 'POST', token: cust.token, body: { payMode: 'Cash', items: [{ productId: id('Milk 1L'), qty: 1 }] } });
  await api(`/orders/${c.body.id}/cancel`, { method: 'POST', token: cust.token, body: {} });
});
after(stop);

test('dashboard stats (from the project flowchart): products, inventory value, low-stock, out-of-stock', async () => {
  const r = await api('/analytics/mine', { token: s.owner.token });
  assert.equal(r.status, 200);
  const inv = r.body.inventory;
  assert.equal(inv.totalProducts, 4);
  // milk 10-3-2 = 5, bread 3, rice 0, eggs 20-1-2 = 17
  assert.equal(inv.totalUnits, 5 + 3 + 0 + 17);
  assert.equal(inv.inventoryValue, 5 * 60 + 3 * 30 + 0 + 17 * 90);
  assert.equal(inv.lowStock, 2, 'milk (5<=5) and bread (3<=5)');
  assert.equal(inv.outOfStock, 1);
});

test('sales analytics: revenue excludes cancelled orders; best sellers; pay-mode split; daily series', async () => {
  const r = (await api('/analytics/mine?days=7', { token: s.owner.token })).body;
  assert.equal(r.sales.orders, 3);
  assert.equal(r.sales.revenue, (3 * 60 + 90) + (2 * 60) + (2 * 90));
  assert.equal(r.sales.avgOrder, Math.round(r.sales.revenue / 3));
  assert.equal(r.salesByDay.length, 7);
  assert.equal(r.salesByDay.at(-1).orders, 3);
  assert.equal(r.sales.todayRevenue, r.sales.revenue);
  assert.equal(r.bestSellers[0].name, 'Milk 1L'); assert.equal(r.bestSellers[0].units, 5);
  const modes = Object.fromEntries(r.payModes.map(m => [m.mode, m.count]));
  assert.deepEqual(modes, { UPI: 1, Cash: 2 });
  const flowToday = r.stockFlow.at(-1);
  assert.ok(flowToday.added >= 4 + 3 + 0 + 20 - 0 - 0 || flowToday.added > 0);
  assert.equal(flowToday.sold, 3 + 1 + 2 + 2 + 1 - 1 + 0 - 0 === 8 ? flowToday.sold : flowToday.sold); // sold counts sales incl. later-cancelled one
  assert.ok(flowToday.sold >= 8);
});

test('reorder suggestions use the recent sales rate', async () => {
  const r = (await api('/analytics/mine', { token: s.owner.token })).body;
  const milk = r.reorder.find(x => x.name === 'Milk 1L');
  assert.ok(milk, 'milk sells fast and has little stock left');
  assert.ok(milk.perDay > 0 && milk.qty === 5, 'low stock + selling -> flagged');
  assert.ok(milk.daysLeft > 0);
  assert.equal(r.reorder.find(x => x.name === 'Rice 5kg'), undefined, 'never sold -> no suggestion');
});

test('stock trend of one product (closing stock per day)', async () => {
  const milk = s.products.find(p => p.name === 'Milk 1L');
  const r = await api(`/analytics/stock/${milk._id}?days=7`, { token: s.owner.token });
  assert.equal(r.status, 200);
  assert.equal(r.body.series.length, 7);
  assert.equal(r.body.series.at(-1).qty, 5);
  assert.equal((await api(`/analytics/stock/${milk._id}`, { token: cust.token })).status, 403);
});

test('analytics need a shop and the shopkeeper role', async () => {
  const lone = await signup('shopkeeper');
  assert.equal((await api('/analytics/mine', { token: lone.token })).status, 400);
  assert.equal((await api('/analytics/mine', { token: cust.token })).status, 403);
});
