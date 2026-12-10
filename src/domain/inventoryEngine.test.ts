import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedWorkspace } from './seedData';
import {
  createReplenishmentOrder,
  dispatchOrder,
  filterStateForUser,
  getStockMetrics,
  postStockAdjustment,
  recordGoodsReceipt,
  reverseLedgerEntry,
  reviewReplenishmentOrder,
} from './inventoryEngine';

test('branch data isolation restricts Sub-Branch Manager to assigned branch only', () => {
  const seed = createSeedWorkspace();
  const westMgr = seed.users.find((u) => u.id === 'usr-west-mgr')!;
  const scoped = filterStateForUser(seed, westMgr);

  assert.ok(scoped.stockBalances.length > 0);
  assert.ok(scoped.stockBalances.every((b) => b.branchId === 'br-west'));
  assert.ok(scoped.orders.every((o) => o.destinationBranchId === 'br-west'));
  assert.ok(scoped.ledgerEntries.every((l) => l.branchId === 'br-west'));
});

test('order creation validates inactive products, duplicates, and deactivated branches', () => {
  const seed = createSeedWorkspace();
  const westMgr = seed.users.find((u) => u.id === 'usr-west-mgr')!;

  // Inactive product prd-10 must fail
  const inactiveRes = createReplenishmentOrder(seed, westMgr, {
    sourceBranchId: 'br-main',
    destinationBranchId: 'br-west',
    priority: 'Normal',
    requiredByDate: '2026-12-15',
    remarks: 'Test',
    submitImmediately: true,
    lines: [{ productId: 'prd-10', requestedQty: 10 }],
  });
  assert.equal(inactiveRes.ok, false);

  // Duplicate SKU in same order must fail
  const dupRes = createReplenishmentOrder(seed, westMgr, {
    sourceBranchId: 'br-main',
    destinationBranchId: 'br-west',
    priority: 'Normal',
    requiredByDate: '2026-12-15',
    remarks: 'Test',
    submitImmediately: true,
    lines: [
      { productId: 'prd-01', requestedQty: 5 },
      { productId: 'prd-01', requestedQty: 8 },
    ],
  });
  assert.equal(dupRes.ok, false);

  // Deactivated branch must fail even for Super Admin
  const admin = seed.users.find((u) => u.id === 'usr-admin')!;
  const inactiveBranchRes = createReplenishmentOrder(seed, admin, {
    sourceBranchId: 'br-main',
    destinationBranchId: 'br-east',
    priority: 'Normal',
    requiredByDate: '2026-12-15',
    remarks: 'Test',
    submitImmediately: true,
    lines: [{ productId: 'prd-01', requestedQty: 5 }],
  });
  assert.equal(inactiveBranchRes.ok, false);
});

test('full replenishment lifecycle prevents double counting across approval, dispatch, and goods receipt with shortage', () => {
  const seed = createSeedWorkspace();
  const westMgr = seed.users.find((u) => u.id === 'usr-west-mgr')!;
  const centralMgr = seed.users.find((u) => u.id === 'usr-central')!;

  const initialCentral = getStockMetrics(seed.stockBalances, 'br-main', 'prd-04');
  const initialWest = getStockMetrics(seed.stockBalances, 'br-west', 'prd-04');

  // 1. Sub-Branch submits order for 50 units of prd-04
  const created = createReplenishmentOrder(seed, westMgr, {
    sourceBranchId: 'br-main',
    destinationBranchId: 'br-west',
    priority: 'High',
    requiredByDate: '2026-12-16',
    remarks: 'Relay restock',
    submitImmediately: true,
    lines: [{ productId: 'prd-04', requestedQty: 50 }],
  });
  assert.equal(created.ok, true);
  assert.equal(created.data!.status, 'Submitted');

  // 2. Main Branch partially approves 40 of 50 -> reserves 40 at central without changing On-Hand
  const reviewed = reviewReplenishmentOrder(created.state, centralMgr, created.data!.id, {
    decision: 'APPROVE',
    decisionRemarks: 'Approved 40 per batch size.',
    approvedQuantities: { 'prd-04': 40 },
  });
  assert.equal(reviewed.ok, true);
  assert.equal(reviewed.data!.status, 'Partially Approved');
  const afterApprovalCentral = getStockMetrics(reviewed.state.stockBalances, 'br-main', 'prd-04');
  assert.equal(afterApprovalCentral.onHand, initialCentral.onHand);
  assert.equal(afterApprovalCentral.reserved, initialCentral.reserved + 40);
  assert.equal(afterApprovalCentral.available, initialCentral.available - 40);

  // 3. Dispatch 40 units -> deducts Central On-Hand & Reserved, adds West In-Transit (not West On-Hand!)
  const dispatched = dispatchOrder(reviewed.state, centralMgr, created.data!.id, {
    dispatchDate: '2026-12-10',
    transporter: 'SafeExpress',
    trackingRef: 'SE-9901',
    deliveryNotes: 'Handle with care',
  });
  assert.equal(dispatched.ok, true);
  assert.equal(dispatched.data!.status, 'In Transit');
  const afterDispatchCentral = getStockMetrics(dispatched.state.stockBalances, 'br-main', 'prd-04');
  const afterDispatchWest = getStockMetrics(dispatched.state.stockBalances, 'br-west', 'prd-04');
  assert.equal(afterDispatchCentral.onHand, initialCentral.onHand - 40);
  assert.equal(afterDispatchCentral.reserved, initialCentral.reserved);
  assert.equal(afterDispatchWest.onHand, initialWest.onHand);
  assert.equal(afterDispatchWest.inTransit, initialWest.inTransit + 40);

  // 4. West Branch receives 38 units, 1 damaged (37 accepted, 2 shortage, 1 damage)
  const received = recordGoodsReceipt(dispatched.state, westMgr, created.data!.id, [
    { productId: 'prd-04', receivedQty: 38, damagedQty: 1, remarks: 'Box torn' },
  ]);
  assert.equal(received.ok, true);
  assert.equal(received.data!.order.status, 'Partially Received');
  assert.equal(received.data!.newDiscrepancies.length, 2); // Shortage + Damage

  const afterReceiptWest = getStockMetrics(received.state.stockBalances, 'br-west', 'prd-04');
  assert.equal(afterReceiptWest.onHand, initialWest.onHand + 37);
  assert.equal(afterReceiptWest.inTransit, initialWest.inTransit);
});

test('stock adjustment and linked reversal preserve posted ledger history', () => {
  const seed = createSeedWorkspace();
  const admin = seed.users.find((u) => u.id === 'usr-admin')!;
  const before = getStockMetrics(seed.stockBalances, 'br-main', 'prd-06');

  const adj = postStockAdjustment(seed, admin, {
    branchId: 'br-main',
    productId: 'prd-06',
    movementType: 'ADJUSTMENT_DAMAGE',
    quantity: 10,
    reference: 'ADJ-TEST-01',
    reason: 'Water leak on pallet 3',
  });
  assert.equal(adj.ok, true);
  assert.equal(getStockMetrics(adj.state.stockBalances, 'br-main', 'prd-06').onHand, before.onHand - 10);

  const rev = reverseLedgerEntry(adj.state, admin, adj.data!.id, 'Pallet salvaged after inspection');
  assert.equal(rev.ok, true);
  assert.equal(getStockMetrics(rev.state.stockBalances, 'br-main', 'prd-06').onHand, before.onHand);
  assert.ok(rev.state.ledgerEntries.some((e) => e.id === adj.data!.id));
  assert.ok(rev.state.ledgerEntries.some((e) => e.linkedEntryId === adj.data!.id && e.movementType === 'REVERSAL'));
});
