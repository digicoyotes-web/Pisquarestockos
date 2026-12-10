import type {
  AppNotification,
  AuditLog,
  Branch,
  DiscrepancyCase,
  DiscrepancyStatus,
  LedgerMovementType,
  OrderLine,
  OrderPriority,
  OrderStatus,
  Product,
  ReplenishmentOrder,
  ReturnRequest,
  ReturnStatus,
  StockBalance,
  StockLedgerEntry,
  WorkspaceState,
  WorkspaceUser,
} from './types';
import { getPermissions, isBranchScopedUser } from './permissions';

export interface EngineResult<T = undefined> {
  ok: boolean;
  error?: string;
  state: WorkspaceState;
  data?: T;
}

export function makeId(prefix: string, seqHint?: number): string {
  const rand = Math.random().toString(36).slice(2, 7);
  const stamp = Date.now().toString(36);
  return `${prefix}-${seqHint ?? stamp}-${rand}`;
}

export function getAvailableQty(balance: Pick<StockBalance, 'onHand' | 'reserved'>): number {
  return Math.max(0, balance.onHand - balance.reserved);
}

export function findBalance(
  balances: StockBalance[],
  branchId: string,
  productId: string,
): StockBalance | undefined {
  return balances.find((b) => b.branchId === branchId && b.productId === productId);
}

export function getStockMetrics(
  balances: StockBalance[],
  branchId: string,
  productId: string,
): { onHand: number; reserved: number; available: number; inTransit: number } {
  const b = findBalance(balances, branchId, productId);
  if (!b) return { onHand: 0, reserved: 0, available: 0, inTransit: 0 };
  return {
    onHand: b.onHand,
    reserved: b.reserved,
    available: getAvailableQty(b),
    inTransit: b.inTransit,
  };
}

export function filterStateForUser(state: WorkspaceState, user: WorkspaceUser): WorkspaceState {
  if (!isBranchScopedUser(user)) {
    return state;
  }
  const branchId = user.branchId;
  return {
    ...state,
    stockBalances: state.stockBalances.filter((b) => b.branchId === branchId),
    orders: state.orders.filter((o) => o.destinationBranchId === branchId),
    ledgerEntries: state.ledgerEntries.filter((l) => l.branchId === branchId),
    discrepancies: state.discrepancies.filter((d) => d.branchId === branchId),
    returns: state.returns.filter((r) => r.fromBranchId === branchId),
    notifications: state.notifications.filter(
      (n) => !n.entityRef || state.orders.some((o) => o.orderNumber === n.entityRef && o.destinationBranchId === branchId) || n.targetView === 'inventory',
    ),
  };
}

function upsertBalance(
  balances: StockBalance[],
  branchId: string,
  productId: string,
  updater: (curr: StockBalance) => StockBalance,
  nowIso: string,
  defaultLocation = 'Main Store',
): { balances: StockBalance[]; updated: StockBalance } {
  const idx = balances.findIndex((b) => b.branchId === branchId && b.productId === productId);
  if (idx === -1) {
    const base: StockBalance = {
      id: `${branchId}__${productId}`,
      branchId,
      productId,
      locationName: defaultLocation,
      onHand: 0,
      reserved: 0,
      inTransit: 0,
      updatedAt: nowIso,
    };
    const next = updater(base);
    return { balances: [...balances, next], updated: next };
  }
  const next = updater(balances[idx]);
  const copy = [...balances];
  copy[idx] = next;
  return { balances: copy, updated: next };
}

function appendAudit(
  logs: AuditLog[],
  actor: WorkspaceUser,
  action: string,
  entityType: string,
  entityRef: string,
  details: string,
  nowIso: string,
): AuditLog[] {
  const entry: AuditLog = {
    id: makeId('aud'),
    actorName: actor.name,
    actorRole: actor.role,
    action,
    entityType,
    entityRef,
    details,
    createdAt: nowIso,
  };
  return [entry, ...logs];
}

function appendNotification(
  notifications: AppNotification[],
  title: string,
  message: string,
  severity: 'info' | 'warning' | 'critical',
  targetView: AppNotification['targetView'],
  entityRef: string,
  nowIso: string,
): AppNotification[] {
  const entry: AppNotification = {
    id: makeId('ntf'),
    title,
    message,
    severity,
    targetView,
    entityRef,
    read: false,
    createdAt: nowIso,
  };
  return [entry, ...notifications];
}

export interface CreateOrderInput {
  sourceBranchId: string;
  destinationBranchId: string;
  priority: OrderPriority;
  requiredByDate: string;
  remarks: string;
  submitImmediately: boolean;
  lines: Array<{ productId: string; requestedQty: number; lineRemarks?: string }>;
}

export function createReplenishmentOrder(
  state: WorkspaceState,
  actor: WorkspaceUser,
  input: CreateOrderInput,
  nowIso = new Date().toISOString(),
): EngineResult<ReplenishmentOrder> {
  const perms = getPermissions(actor.role);
  if (!perms.canCreateOrders) {
    return { ok: false, error: 'Your role is not authorized to create replenishment orders.', state };
  }

  if (isBranchScopedUser(actor) && actor.branchId !== input.destinationBranchId) {
    return { ok: false, error: 'You can only create replenishment orders for your assigned branch.', state };
  }

  const sourceBranch = state.branches.find((b) => b.id === input.sourceBranchId);
  const destBranch = state.branches.find((b) => b.id === input.destinationBranchId);
  if (!sourceBranch || !sourceBranch.active || sourceBranch.type !== 'MAIN_BRANCH') {
    return { ok: false, error: 'Selected source branch must be an active Main Branch.', state };
  }
  if (!destBranch || !destBranch.active || destBranch.type !== 'SUB_BRANCH') {
    return { ok: false, error: 'Destination branch must be an active Sub-Branch.', state };
  }
  if (!input.requiredByDate) {
    return { ok: false, error: 'Required-by date is mandatory.', state };
  }
  if (!input.lines.length) {
    return { ok: false, error: 'Add at least one SKU line item to the replenishment order.', state };
  }

  const seenSkus = new Set<string>();
  const normalizedLines: OrderLine[] = [];
  for (const item of input.lines) {
    const prod = state.products.find((p) => p.id === item.productId);
    if (!prod || !prod.active) {
      return { ok: false, error: 'One or more selected products are inactive or invalid.', state };
    }
    if (seenSkus.has(item.productId)) {
      return { ok: false, error: `Duplicate SKU (${prod.sku}) found in order lines.`, state };
    }
    if (!Number.isInteger(item.requestedQty) || item.requestedQty <= 0) {
      return { ok: false, error: `Quantity for ${prod.sku} must be a positive whole number.`, state };
    }
    seenSkus.add(item.productId);
    normalizedLines.push({
      productId: item.productId,
      requestedQty: item.requestedQty,
      approvedQty: 0,
      pickedQty: 0,
      packedQty: 0,
      dispatchedQty: 0,
      receivedQty: 0,
      acceptedQty: 0,
      shortageQty: 0,
      excessQty: 0,
      damagedQty: 0,
      lineRemarks: (item.lineRemarks ?? '').trim(),
    });
  }

  const nextNum = 1001 + state.orders.length;
  const orderNumber = `ORD-2026-${nextNum}`;
  const status: OrderStatus = input.submitImmediately ? 'Submitted' : 'Draft';
  const order: ReplenishmentOrder = {
    id: makeId('ord', nextNum),
    orderNumber,
    sourceBranchId: input.sourceBranchId,
    destinationBranchId: input.destinationBranchId,
    status,
    priority: input.priority,
    requiredByDate: input.requiredByDate,
    remarks: input.remarks.trim(),
    decisionRemarks: '',
    approverName: '',
    dispatchRef: '',
    dispatchDate: '',
    transporter: '',
    trackingRef: '',
    deliveryNotes: '',
    receiptPendingManagerConfirm: false,
    receiptSubmittedBy: '',
    lines: normalizedLines,
    createdBy: actor.name,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const nextAudit = appendAudit(
    state.auditLogs,
    actor,
    input.submitImmediately ? 'ORDER_SUBMITTED' : 'ORDER_DRAFT_SAVED',
    'Order',
    orderNumber,
    `${destBranch.name} created ${orderNumber} with ${normalizedLines.length} SKU line(s) (${status}).`,
    nowIso,
  );
  const nextNotifications = input.submitImmediately
    ? appendNotification(
        state.notifications,
        'New branch order submitted',
        `${destBranch.name} submitted ${orderNumber} (${normalizedLines.length} lines, ${input.priority} priority).`,
        input.priority === 'Urgent' ? 'warning' : 'info',
        'orders',
        orderNumber,
        nowIso,
      )
    : state.notifications;

  return {
    ok: true,
    data: order,
    state: {
      ...state,
      orders: [order, ...state.orders],
      auditLogs: nextAudit,
      notifications: nextNotifications,
    },
  };
}

export function submitOrCancelDraftOrder(
  state: WorkspaceState,
  actor: WorkspaceUser,
  orderId: string,
  action: 'SUBMIT' | 'CANCEL',
  nowIso = new Date().toISOString(),
): EngineResult<ReplenishmentOrder> {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, error: 'Order not found.', state };

  if (isBranchScopedUser(actor) && actor.branchId !== order.destinationBranchId) {
    return { ok: false, error: 'Access denied for this branch order.', state };
  }
  const editableStatuses: OrderStatus[] = ['Draft', 'Submitted', 'Revision Requested'];
  if (!editableStatuses.includes(order.status)) {
    return {
      ok: false,
      error: `Orders in ${order.status} status cannot be directly amended or cancelled without a controlled reversal.`,
      state,
    };
  }

  const nextStatus: OrderStatus = action === 'SUBMIT' ? 'Submitted' : 'Cancelled';
  const updated: ReplenishmentOrder = {
    ...order,
    status: nextStatus,
    updatedAt: nowIso,
  };

  const nextOrders = state.orders.map((o) => (o.id === orderId ? updated : o));
  const nextAudit = appendAudit(
    state.auditLogs,
    actor,
    action === 'SUBMIT' ? 'ORDER_SUBMITTED' : 'ORDER_CANCELLED',
    'Order',
    order.orderNumber,
    `${order.orderNumber} moved from ${order.status} to ${nextStatus}.`,
    nowIso,
  );

  return {
    ok: true,
    data: updated,
    state: {
      ...state,
      orders: nextOrders,
      auditLogs: nextAudit,
    },
  };
}

export interface ReviewDecisionInput {
  decision: 'APPROVE' | 'REJECT' | 'REVISION_REQUESTED' | 'ON_HOLD';
  decisionRemarks: string;
  approvedQuantities?: Record<string, number>; // productId -> approvedQty
}

export function reviewReplenishmentOrder(
  state: WorkspaceState,
  actor: WorkspaceUser,
  orderId: string,
  input: ReviewDecisionInput,
  nowIso = new Date().toISOString(),
): EngineResult<ReplenishmentOrder> {
  const perms = getPermissions(actor.role);
  if (!perms.canApproveOrders) {
    return { ok: false, error: 'Only Main Branch Managers or Super Admins can review replenishment orders.', state };
  }

  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, error: 'Order not found.', state };

  const reviewable: OrderStatus[] = ['Submitted', 'Under Review', 'On Hold'];
  if (!reviewable.includes(order.status)) {
    return { ok: false, error: `Order ${order.orderNumber} is in ${order.status} status and cannot be reviewed.`, state };
  }

  if (input.decision !== 'APPROVE') {
    if (!input.decisionRemarks.trim()) {
      return { ok: false, error: 'Remarks are required when rejecting, holding, or requesting revision.', state };
    }
    const nextStatus: OrderStatus =
      input.decision === 'REJECT'
        ? 'Rejected'
        : input.decision === 'ON_HOLD'
        ? 'On Hold'
        : 'Revision Requested';
    const updated: ReplenishmentOrder = {
      ...order,
      status: nextStatus,
      decisionRemarks: input.decisionRemarks.trim(),
      approverName: actor.name,
      updatedAt: nowIso,
    };
    return {
      ok: true,
      data: updated,
      state: {
        ...state,
        orders: state.orders.map((o) => (o.id === orderId ? updated : o)),
        auditLogs: appendAudit(
          state.auditLogs,
          actor,
          `ORDER_${input.decision}`,
          'Order',
          order.orderNumber,
          `${order.orderNumber} marked ${nextStatus}. Remarks: ${input.decisionRemarks.trim()}`,
          nowIso,
        ),
        notifications: appendNotification(
          state.notifications,
          `Order ${nextStatus}`,
          `${order.orderNumber} was marked ${nextStatus} by ${actor.name}.`,
          input.decision === 'REJECT' ? 'critical' : 'warning',
          'orders',
          order.orderNumber,
          nowIso,
        ),
      },
    };
  }

  // Approve or Partially Approve with Central ATP reservation check
  let balances = [...state.stockBalances];
  const ledgerAdds: StockLedgerEntry[] = [];
  let totalRequested = 0;
  let totalApproved = 0;
  const updatedLines: OrderLine[] = [];

  for (const line of order.lines) {
    const desired =
      input.approvedQuantities && input.approvedQuantities[line.productId] !== undefined
        ? input.approvedQuantities[line.productId]
        : line.requestedQty;
    if (!Number.isInteger(desired) || desired < 0 || desired > line.requestedQty) {
      return {
        ok: false,
        error: 'Approved quantity must be a whole number between 0 and requested quantity.',
        state,
      };
    }

    const centralMetrics = getStockMetrics(balances, order.sourceBranchId, line.productId);
    if (desired > centralMetrics.available) {
      const prod = state.products.find((p) => p.id === line.productId);
      return {
        ok: false,
        error: `Insufficient central Available-to-Promise stock for ${prod?.sku ?? line.productId} (ATP: ${centralMetrics.available}, requested approval: ${desired}).`,
        state,
      };
    }

    totalRequested += line.requestedQty;
    totalApproved += desired;

    if (desired > 0) {
      const res = upsertBalance(
        balances,
        order.sourceBranchId,
        line.productId,
        (curr) => ({
          ...curr,
          reserved: curr.reserved + desired,
          updatedAt: nowIso,
        }),
        nowIso,
        'Central Bulk Zone',
      );
      balances = res.balances;
      ledgerAdds.push({
        id: makeId('led'),
        reference: order.orderNumber,
        movementType: 'RESERVATION',
        productId: line.productId,
        branchId: order.sourceBranchId,
        counterpartyBranchId: order.destinationBranchId,
        quantityDelta: desired,
        balanceAfter: res.updated.onHand,
        reason: `Reserved for ${order.orderNumber} (${actor.name})`,
        linkedEntryId: '',
        createdBy: actor.name,
        createdAt: nowIso,
      });
    }

    updatedLines.push({
      ...line,
      approvedQty: desired,
      pickedQty: desired,
      packedQty: desired,
    });
  }

  if (totalApproved === 0) {
    return {
      ok: false,
      error: 'At least one SKU must have an approved quantity greater than 0. Use Reject instead.',
      state,
    };
  }

  const nextStatus: OrderStatus = totalApproved === totalRequested ? 'Approved' : 'Partially Approved';
  const updatedOrder: ReplenishmentOrder = {
    ...order,
    status: nextStatus,
    decisionRemarks: input.decisionRemarks.trim() || (nextStatus === 'Approved' ? 'Approved in full.' : 'Partially approved per central stock availability.'),
    approverName: actor.name,
    lines: updatedLines,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    data: updatedOrder,
    state: {
      ...state,
      stockBalances: balances,
      orders: state.orders.map((o) => (o.id === orderId ? updatedOrder : o)),
      ledgerEntries: [...ledgerAdds, ...state.ledgerEntries],
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        nextStatus === 'Approved' ? 'ORDER_APPROVED' : 'ORDER_PARTIALLY_APPROVED',
        'Order',
        order.orderNumber,
        `${order.orderNumber} ${nextStatus} (${totalApproved}/${totalRequested} units reserved at Central Store).`,
        nowIso,
      ),
      notifications: appendNotification(
        state.notifications,
        `Order ${nextStatus}`,
        `${order.orderNumber} approved for ${totalApproved} of ${totalRequested} units and queued for picking.`,
        'info',
        'fulfillment',
        order.orderNumber,
        nowIso,
      ),
    },
  };
}

export interface PickPackLineInput {
  productId: string;
  pickedQty: number;
  packedQty: number;
}

export function updateFulfillmentStage(
  state: WorkspaceState,
  actor: WorkspaceUser,
  orderId: string,
  stage: 'Picking' | 'Packed',
  lineUpdates: PickPackLineInput[],
  nowIso = new Date().toISOString(),
): EngineResult<ReplenishmentOrder> {
  const perms = getPermissions(actor.role);
  if (!perms.canPickPackDispatch) {
    return { ok: false, error: 'Only Main Branch Managers or Super Admins can pick and pack orders.', state };
  }
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, error: 'Order not found.', state };

  const validPrev: OrderStatus[] = ['Approved', 'Partially Approved', 'Picking'];
  if (!validPrev.includes(order.status)) {
    return { ok: false, error: `Order ${order.orderNumber} cannot transition to ${stage} from ${order.status}.`, state };
  }

  const nextLines = order.lines.map((line) => {
    const upd = lineUpdates.find((u) => u.productId === line.productId);
    if (!upd) return line;
    const picked = Math.max(0, Math.min(line.approvedQty, Math.floor(upd.pickedQty)));
    const packed = Math.max(0, Math.min(picked, Math.floor(upd.packedQty)));
    return { ...line, pickedQty: picked, packedQty: packed };
  });

  const updated: ReplenishmentOrder = {
    ...order,
    status: stage,
    lines: nextLines,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    data: updated,
    state: {
      ...state,
      orders: state.orders.map((o) => (o.id === orderId ? updated : o)),
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        stage === 'Picking' ? 'ORDER_PICKING_RECORDED' : 'ORDER_PACKED',
        'Order',
        order.orderNumber,
        `${order.orderNumber} moved to ${stage} stage.`,
        nowIso,
      ),
    },
  };
}

export interface DispatchOrderInput {
  dispatchDate: string;
  transporter: string;
  trackingRef: string;
  deliveryNotes: string;
  packedQuantities?: Record<string, number>;
}

export function dispatchOrder(
  state: WorkspaceState,
  actor: WorkspaceUser,
  orderId: string,
  input: DispatchOrderInput,
  nowIso = new Date().toISOString(),
): EngineResult<ReplenishmentOrder> {
  const perms = getPermissions(actor.role);
  if (!perms.canPickPackDispatch) {
    return { ok: false, error: 'Only authorized Main Branch users can record dispatch.', state };
  }
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, error: 'Order not found.', state };

  const dispatchable: OrderStatus[] = ['Approved', 'Partially Approved', 'Picking', 'Packed'];
  if (!dispatchable.includes(order.status)) {
    return { ok: false, error: `Order ${order.orderNumber} is ${order.status} and cannot be dispatched.`, state };
  }
  if (!input.transporter.trim()) {
    return { ok: false, error: 'Transporter / carrier name is required for dispatch.', state };
  }

  const dispatchRef = `DSP-2026-${3001 + state.orders.filter((o) => o.dispatchRef).length}`;
  let balances = [...state.stockBalances];
  const ledgerAdds: StockLedgerEntry[] = [];
  let totalDispatched = 0;

  const updatedLines: OrderLine[] = [];
  for (const line of order.lines) {
    const qtyToDispatch =
      input.packedQuantities && input.packedQuantities[line.productId] !== undefined
        ? Math.floor(input.packedQuantities[line.productId])
        : line.packedQty > 0
        ? line.packedQty
        : line.approvedQty;

    if (qtyToDispatch < 0 || qtyToDispatch > line.approvedQty) {
      return { ok: false, error: 'Dispatched quantity cannot exceed approved quantity.', state };
    }

    const central = getStockMetrics(balances, order.sourceBranchId, line.productId);
    if (qtyToDispatch > central.onHand) {
      return { ok: false, error: 'Insufficient central On-Hand stock to dispatch.', state };
    }

    totalDispatched += qtyToDispatch;

    // Deduct Main Branch On-Hand by qtyToDispatch and release entire approvedQty from Reserved
    const centralUpd = upsertBalance(
      balances,
      order.sourceBranchId,
      line.productId,
      (curr) => ({
        ...curr,
        onHand: Math.max(0, curr.onHand - qtyToDispatch),
        reserved: Math.max(0, curr.reserved - line.approvedQty),
        updatedAt: nowIso,
      }),
      nowIso,
      'Central Bulk Zone',
    );
    balances = centralUpd.balances;

    // Add qtyToDispatch to destination branch In-Transit (not On-Hand yet -> prevents double counting!)
    if (qtyToDispatch > 0) {
      const destUpd = upsertBalance(
        balances,
        order.destinationBranchId,
        line.productId,
        (curr) => ({
          ...curr,
          inTransit: curr.inTransit + qtyToDispatch,
          updatedAt: nowIso,
        }),
        nowIso,
        'Receiving Dock',
      );
      balances = destUpd.balances;

      ledgerAdds.push({
        id: makeId('led'),
        reference: dispatchRef,
        movementType: 'DISPATCH_OUT',
        productId: line.productId,
        branchId: order.sourceBranchId,
        counterpartyBranchId: order.destinationBranchId,
        quantityDelta: -qtyToDispatch,
        balanceAfter: centralUpd.updated.onHand,
        reason: `Dispatched against ${order.orderNumber} via ${input.transporter.trim()}`,
        linkedEntryId: '',
        createdBy: actor.name,
        createdAt: nowIso,
      });

      ledgerAdds.push({
        id: makeId('led'),
        reference: dispatchRef,
        movementType: 'IN_TRANSIT_IN',
        productId: line.productId,
        branchId: order.destinationBranchId,
        counterpartyBranchId: order.sourceBranchId,
        quantityDelta: qtyToDispatch,
        balanceAfter: destUpd.updated.onHand,
        reason: `In-transit shipment ${dispatchRef} from Main Branch (${order.orderNumber})`,
        linkedEntryId: '',
        createdBy: actor.name,
        createdAt: nowIso,
      });
    }

    updatedLines.push({
      ...line,
      pickedQty: qtyToDispatch,
      packedQty: qtyToDispatch,
      dispatchedQty: qtyToDispatch,
    });
  }

  if (totalDispatched === 0) {
    return { ok: false, error: 'Total dispatched quantity must be greater than zero.', state };
  }

  const updatedOrder: ReplenishmentOrder = {
    ...order,
    status: 'In Transit',
    dispatchRef,
    dispatchDate: input.dispatchDate || nowIso.slice(0, 10),
    transporter: input.transporter.trim(),
    trackingRef: input.trackingRef.trim() || `TRK-${dispatchRef.slice(-4)}`,
    deliveryNotes: input.deliveryNotes.trim(),
    lines: updatedLines,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    data: updatedOrder,
    state: {
      ...state,
      stockBalances: balances,
      orders: state.orders.map((o) => (o.id === orderId ? updatedOrder : o)),
      ledgerEntries: [...ledgerAdds, ...state.ledgerEntries],
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        'ORDER_DISPATCHED',
        'Dispatch',
        dispatchRef,
        `Dispatched ${totalDispatched} units for ${order.orderNumber} via ${updatedOrder.transporter} (Challan ${dispatchRef}).`,
        nowIso,
      ),
      notifications: appendNotification(
        state.notifications,
        'Shipment dispatched',
        `${order.orderNumber} dispatched under challan ${dispatchRef}. Ready for branch goods receipt.`,
        'info',
        'receipts',
        order.orderNumber,
        nowIso,
      ),
    },
  };
}

export interface ReceiptLineInput {
  productId: string;
  receivedQty: number;
  damagedQty: number;
  remarks?: string;
}

export function recordGoodsReceipt(
  state: WorkspaceState,
  actor: WorkspaceUser,
  orderId: string,
  receiptLines: ReceiptLineInput[],
  nowIso = new Date().toISOString(),
): EngineResult<{ order: ReplenishmentOrder; newDiscrepancies: DiscrepancyCase[] }> {
  const perms = getPermissions(actor.role);
  if (!perms.canRecordReceipt) {
    return { ok: false, error: 'Your role cannot record branch goods receipts.', state };
  }

  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, error: 'Order not found.', state };

  if (isBranchScopedUser(actor) && actor.branchId !== order.destinationBranchId) {
    return { ok: false, error: 'You can only receive shipments assigned to your branch.', state };
  }

  const receivable: OrderStatus[] = ['Dispatched', 'In Transit', 'Partially Received'];
  if (!receivable.includes(order.status)) {
    return { ok: false, error: `Order ${order.orderNumber} is in ${order.status} status and cannot be received.`, state };
  }

  const destBranch = state.branches.find((b) => b.id === order.destinationBranchId);
  const requiresManagerSignoff = Boolean(destBranch?.twoStepReceipt) && !perms.canConfirmReceipt;

  // Two-step receipt: Storekeeper saves physical count for Branch Manager confirmation
  if (requiresManagerSignoff) {
    const stagedLines = order.lines.map((line) => {
      const inp = receiptLines.find((r) => r.productId === line.productId);
      if (!inp) return line;
      const received = Math.max(0, Math.floor(inp.receivedQty));
      const damaged = Math.max(0, Math.min(received, Math.floor(inp.damagedQty)));
      const accepted = Math.max(0, received - damaged);
      const remainingExpected = Math.max(0, line.dispatchedQty - line.receivedQty);
      const shortage = Math.max(0, remainingExpected - received);
      const excess = Math.max(0, received - remainingExpected);
      return {
        ...line,
        receivedQty: line.receivedQty + received,
        acceptedQty: line.acceptedQty + accepted,
        damagedQty: line.damagedQty + damaged,
        shortageQty: line.shortageQty + shortage,
        excessQty: line.excessQty + excess,
        lineRemarks: inp.remarks?.trim() || line.lineRemarks,
      };
    });

    const stagedOrder: ReplenishmentOrder = {
      ...order,
      receiptPendingManagerConfirm: true,
      receiptSubmittedBy: actor.name,
      lines: stagedLines,
      updatedAt: nowIso,
    };

    return {
      ok: true,
      data: { order: stagedOrder, newDiscrepancies: [] },
      state: {
        ...state,
        orders: state.orders.map((o) => (o.id === orderId ? stagedOrder : o)),
        auditLogs: appendAudit(
          state.auditLogs,
          actor,
          'RECEIPT_SUBMITTED_FOR_CONFIRMATION',
          'Receipt',
          order.dispatchRef || order.orderNumber,
          `${actor.name} recorded physical counts for ${order.orderNumber}; awaiting Branch Manager confirmation.`,
          nowIso,
        ),
        notifications: appendNotification(
          state.notifications,
          'Receipt confirmation pending',
          `${actor.name} submitted physical receipt counts for ${order.orderNumber} for manager approval.`,
          'warning',
          'receipts',
          order.orderNumber,
          nowIso,
        ),
      },
    };
  }

  let balances = [...state.stockBalances];
  const ledgerAdds: StockLedgerEntry[] = [];
  const newDiscrepancies: DiscrepancyCase[] = [];
  let hasOpenDiscrepancyOrPartial = false;

  const updatedLines = order.lines.map((line) => {
    const inp = receiptLines.find((r) => r.productId === line.productId);
    const alreadyStaged = order.receiptPendingManagerConfirm;

    let deltaReceived: number;
    let deltaDamaged: number;
    let deltaAccepted: number;
    let deltaShortage: number;
    let deltaExcess: number;
    const notes = inp?.remarks?.trim() || line.lineRemarks || '';

    if (alreadyStaged && !inp) {
      deltaReceived = line.receivedQty;
      deltaDamaged = line.damagedQty;
      deltaAccepted = line.acceptedQty;
      deltaShortage = line.shortageQty;
      deltaExcess = line.excessQty;
    } else {
      const received = Math.max(0, Math.floor(inp ? inp.receivedQty : line.dispatchedQty));
      const damaged = Math.max(0, Math.min(received, Math.floor(inp ? inp.damagedQty : 0)));
      const accepted = Math.max(0, received - damaged);
      const expected = alreadyStaged ? line.dispatchedQty : Math.max(0, line.dispatchedQty - line.receivedQty);
      deltaReceived = received;
      deltaDamaged = damaged;
      deltaAccepted = accepted;
      deltaShortage = Math.max(0, expected - received);
      deltaExcess = Math.max(0, received - expected);
    }

    const clearTransitQty = Math.min(line.dispatchedQty, deltaReceived + deltaShortage);
    const destUpd = upsertBalance(
      balances,
      order.destinationBranchId,
      line.productId,
      (curr) => ({
        ...curr,
        onHand: curr.onHand + deltaAccepted,
        inTransit: Math.max(0, curr.inTransit - clearTransitQty),
        updatedAt: nowIso,
      }),
      nowIso,
      'Branch Store',
    );
    balances = destUpd.balances;

    if (deltaAccepted > 0) {
      ledgerAdds.push({
        id: makeId('led'),
        reference: order.dispatchRef || order.orderNumber,
        movementType: 'RECEIPT_IN',
        productId: line.productId,
        branchId: order.destinationBranchId,
        counterpartyBranchId: order.sourceBranchId,
        quantityDelta: deltaAccepted,
        balanceAfter: destUpd.updated.onHand,
        reason: `Goods receipt confirmed for ${order.orderNumber}`,
        linkedEntryId: '',
        createdBy: actor.name,
        createdAt: nowIso,
      });
    }

    if (deltaShortage > 0) {
      hasOpenDiscrepancyOrPartial = true;
      newDiscrepancies.push({
        id: makeId('dsc'),
        orderId: order.id,
        orderNumber: order.orderNumber,
        dispatchRef: order.dispatchRef || order.orderNumber,
        branchId: order.destinationBranchId,
        productId: line.productId,
        type: 'Shortage',
        quantity: deltaShortage,
        status: 'Open',
        notes: notes || `Shortage of ${deltaShortage} units reported on receipt.`,
        createdBy: actor.name,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    if (deltaDamaged > 0) {
      hasOpenDiscrepancyOrPartial = true;
      newDiscrepancies.push({
        id: makeId('dsc'),
        orderId: order.id,
        orderNumber: order.orderNumber,
        dispatchRef: order.dispatchRef || order.orderNumber,
        branchId: order.destinationBranchId,
        productId: line.productId,
        type: 'Damage',
        quantity: deltaDamaged,
        status: 'Open',
        notes: notes || `${deltaDamaged} damaged units excluded from accepted stock.`,
        createdBy: actor.name,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    if (deltaExcess > 0) {
      newDiscrepancies.push({
        id: makeId('dsc'),
        orderId: order.id,
        orderNumber: order.orderNumber,
        dispatchRef: order.dispatchRef || order.orderNumber,
        branchId: order.destinationBranchId,
        productId: line.productId,
        type: 'Excess',
        quantity: deltaExcess,
        status: 'Open',
        notes: notes || `Excess of ${deltaExcess} units received above dispatch challan.`,
        createdBy: actor.name,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    return {
      ...line,
      receivedQty: alreadyStaged ? deltaReceived : line.receivedQty + deltaReceived,
      acceptedQty: alreadyStaged ? deltaAccepted : line.acceptedQty + deltaAccepted,
      damagedQty: alreadyStaged ? deltaDamaged : line.damagedQty + deltaDamaged,
      shortageQty: alreadyStaged ? deltaShortage : line.shortageQty + deltaShortage,
      excessQty: alreadyStaged ? deltaExcess : line.excessQty + deltaExcess,
      lineRemarks: notes,
    };
  });

  const nextStatus: OrderStatus = hasOpenDiscrepancyOrPartial ? 'Partially Received' : 'Received';
  const updatedOrder: ReplenishmentOrder = {
    ...order,
    status: nextStatus,
    receiptPendingManagerConfirm: false,
    lines: updatedLines,
    updatedAt: nowIso,
  };

  let nextNotifications = state.notifications;
  if (newDiscrepancies.length > 0) {
    nextNotifications = appendNotification(
      nextNotifications,
      'Receipt discrepancy reported',
      `${newDiscrepancies.length} discrepancy case(s) logged against ${order.orderNumber} (${order.dispatchRef}).`,
      'critical',
      'receipts',
      order.orderNumber,
      nowIso,
    );
  }

  return {
    ok: true,
    data: { order: updatedOrder, newDiscrepancies },
    state: {
      ...state,
      stockBalances: balances,
      orders: state.orders.map((o) => (o.id === orderId ? updatedOrder : o)),
      ledgerEntries: [...ledgerAdds, ...state.ledgerEntries],
      discrepancies: [...newDiscrepancies, ...state.discrepancies],
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        'GOODS_RECEIPT_CONFIRMED',
        'Receipt',
        order.dispatchRef || order.orderNumber,
        `Confirmed goods receipt for ${order.orderNumber} -> ${nextStatus} (${newDiscrepancies.length} discrepancy cases).`,
        nowIso,
      ),
      notifications: nextNotifications,
    },
  };
}

export function closeOrder(
  state: WorkspaceState,
  actor: WorkspaceUser,
  orderId: string,
  nowIso = new Date().toISOString(),
): EngineResult<ReplenishmentOrder> {
  const perms = getPermissions(actor.role);
  if (!perms.canApproveOrders) {
    return { ok: false, error: 'Only Main Branch Managers or Super Admins can close orders.', state };
  }
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, error: 'Order not found.', state };
  if (order.status !== 'Received' && order.status !== 'Partially Received') {
    return { ok: false, error: 'Only received orders can be closed.', state };
  }
  const updated: ReplenishmentOrder = { ...order, status: 'Closed', updatedAt: nowIso };
  return {
    ok: true,
    data: updated,
    state: {
      ...state,
      orders: state.orders.map((o) => (o.id === orderId ? updated : o)),
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        'ORDER_CLOSED',
        'Order',
        order.orderNumber,
        `Closed order ${order.orderNumber} after reconciliation.`,
        nowIso,
      ),
    },
  };
}

export interface StockAdjustmentInput {
  branchId: string;
  productId: string;
  movementType: Extract<
    LedgerMovementType,
    'OPENING_STOCK' | 'CENTRAL_INWARD' | 'ADJUSTMENT_DAMAGE' | 'ADJUSTMENT_LOSS' | 'ADJUSTMENT_EXPIRY'
  >;
  quantity: number;
  reference: string;
  reason: string;
}

export function postStockAdjustment(
  state: WorkspaceState,
  actor: WorkspaceUser,
  input: StockAdjustmentInput,
  nowIso = new Date().toISOString(),
): EngineResult<StockLedgerEntry> {
  const perms = getPermissions(actor.role);
  const branch = state.branches.find((b) => b.id === input.branchId);
  if (!branch) return { ok: false, error: 'Branch not found.', state };

  if (branch.type === 'MAIN_BRANCH' && !perms.canAdjustCentralStock) {
    return { ok: false, error: 'You do not have permission to post Central Store stock adjustments.', state };
  }
  if (branch.type === 'SUB_BRANCH' && !perms.canAdjustBranchStock) {
    return { ok: false, error: 'You do not have permission to post Sub-Branch stock adjustments.', state };
  }
  if (isBranchScopedUser(actor) && actor.branchId !== input.branchId) {
    return { ok: false, error: 'Cannot adjust inventory for another branch.', state };
  }
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    return { ok: false, error: 'Adjustment quantity must be a positive whole number.', state };
  }
  if (!input.reason.trim()) {
    return { ok: false, error: 'A reason is required for all stock adjustments.', state };
  }

  const isInward = input.movementType === 'OPENING_STOCK' || input.movementType === 'CENTRAL_INWARD';
  const delta = isInward ? input.quantity : -input.quantity;

  const current = getStockMetrics(state.stockBalances, input.branchId, input.productId);
  if (!isInward && current.available < input.quantity) {
    return {
      ok: false,
      error: `Cannot write off ${input.quantity} units; only ${current.available} unreserved units are available.`,
      state,
    };
  }

  const upd = upsertBalance(
    state.stockBalances,
    input.branchId,
    input.productId,
    (curr) => ({
      ...curr,
      onHand: Math.max(0, curr.onHand + delta),
      updatedAt: nowIso,
    }),
    nowIso,
    branch.locations[0] ?? 'Main Store',
  );

  const ref = input.reference.trim() || `ADJ-${Date.now().toString().slice(-5)}`;
  const entry: StockLedgerEntry = {
    id: makeId('led'),
    reference: ref,
    movementType: input.movementType,
    productId: input.productId,
    branchId: input.branchId,
    counterpartyBranchId: '',
    quantityDelta: delta,
    balanceAfter: upd.updated.onHand,
    reason: input.reason.trim(),
    linkedEntryId: '',
    createdBy: actor.name,
    createdAt: nowIso,
  };

  return {
    ok: true,
    data: entry,
    state: {
      ...state,
      stockBalances: upd.balances,
      ledgerEntries: [entry, ...state.ledgerEntries],
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        `STOCK_${input.movementType}`,
        'StockLedger',
        ref,
        `${input.movementType} of ${delta > 0 ? `+${delta}` : delta} units at ${branch.name}. Reason: ${input.reason.trim()}`,
        nowIso,
      ),
    },
  };
}

export function reverseLedgerEntry(
  state: WorkspaceState,
  actor: WorkspaceUser,
  entryId: string,
  reason: string,
  nowIso = new Date().toISOString(),
): EngineResult<StockLedgerEntry> {
  const perms = getPermissions(actor.role);
  if (!perms.canReverseLedger) {
    return { ok: false, error: 'Only Super Admins can post linked ledger reversals.', state };
  }
  const original = state.ledgerEntries.find((e) => e.id === entryId);
  if (!original) return { ok: false, error: 'Ledger entry not found.', state };
  if (original.movementType === 'REVERSAL') {
    return { ok: false, error: 'Cannot reverse an existing reversal entry.', state };
  }
  if (state.ledgerEntries.some((e) => e.linkedEntryId === entryId && e.movementType === 'REVERSAL')) {
    return { ok: false, error: 'This ledger entry has already been reversed.', state };
  }
  if (!reason.trim()) {
    return { ok: false, error: 'Reversal reason is mandatory for audit compliance.', state };
  }

  const inverseDelta = -original.quantityDelta;
  const current = getStockMetrics(state.stockBalances, original.branchId, original.productId);
  if (current.onHand + inverseDelta < 0) {
    return { ok: false, error: 'Reversal would drive On-Hand balance negative.', state };
  }

  const upd = upsertBalance(
    state.stockBalances,
    original.branchId,
    original.productId,
    (curr) => ({
      ...curr,
      onHand: Math.max(0, curr.onHand + inverseDelta),
      updatedAt: nowIso,
    }),
    nowIso,
  );

  const reversal: StockLedgerEntry = {
    id: makeId('led'),
    reference: `REV-${original.reference}`,
    movementType: 'REVERSAL',
    productId: original.productId,
    branchId: original.branchId,
    counterpartyBranchId: original.counterpartyBranchId,
    quantityDelta: inverseDelta,
    balanceAfter: upd.updated.onHand,
    reason: `Reversal of ${original.reference}: ${reason.trim()}`,
    linkedEntryId: original.id,
    createdBy: actor.name,
    createdAt: nowIso,
  };

  return {
    ok: true,
    data: reversal,
    state: {
      ...state,
      stockBalances: upd.balances,
      ledgerEntries: [reversal, ...state.ledgerEntries],
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        'LEDGER_REVERSAL',
        'StockLedger',
        reversal.reference,
        `Linked reversal posted against ${original.reference} (${inverseDelta > 0 ? `+${inverseDelta}` : inverseDelta}).`,
        nowIso,
      ),
    },
  };
}

export function createReturnRequest(
  state: WorkspaceState,
  actor: WorkspaceUser,
  input: { fromBranchId: string; toBranchId: string; productId: string; quantity: number; reason: string },
  nowIso = new Date().toISOString(),
): EngineResult<ReturnRequest> {
  const perms = getPermissions(actor.role);
  if (!perms.canCreateReturns) {
    return { ok: false, error: 'Your role cannot initiate branch return requests.', state };
  }
  if (isBranchScopedUser(actor) && actor.branchId !== input.fromBranchId) {
    return { ok: false, error: 'You can only initiate returns from your assigned branch.', state };
  }
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    return { ok: false, error: 'Return quantity must be a positive whole number.', state };
  }
  const metrics = getStockMetrics(state.stockBalances, input.fromBranchId, input.productId);
  if (input.quantity > metrics.available) {
    return { ok: false, error: `Insufficient available stock (${metrics.available}) at branch to return.`, state };
  }
  if (!input.reason.trim()) {
    return { ok: false, error: 'Return reason is required.', state };
  }

  const seq = 501 + state.returns.length;
  const req: ReturnRequest = {
    id: makeId('ret', seq),
    returnNumber: `RET-2026-${seq}`,
    fromBranchId: input.fromBranchId,
    toBranchId: input.toBranchId,
    productId: input.productId,
    quantity: input.quantity,
    reason: input.reason.trim(),
    status: 'Requested',
    createdBy: actor.name,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    data: req,
    state: {
      ...state,
      returns: [req, ...state.returns],
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        'RETURN_REQUESTED',
        'Return',
        req.returnNumber,
        `Return ${req.returnNumber} requested for ${input.quantity} units. Reason: ${req.reason}`,
        nowIso,
      ),
    },
  };
}

export function transitionReturnRequest(
  state: WorkspaceState,
  actor: WorkspaceUser,
  returnId: string,
  nextStatus: ReturnStatus,
  nowIso = new Date().toISOString(),
): EngineResult<ReturnRequest> {
  const perms = getPermissions(actor.role);
  const ret = state.returns.find((r) => r.id === returnId);
  if (!ret) return { ok: false, error: 'Return request not found.', state };

  if (nextStatus === 'Authorized' || nextStatus === 'Rejected' || nextStatus === 'Received') {
    if (!perms.canManageReturns) {
      return { ok: false, error: 'Only Main Branch Managers or Super Admins can authorize/receive returns.', state };
    }
  }
  if (nextStatus === 'Dispatched' && !perms.canCreateReturns && !perms.canManageReturns) {
    return { ok: false, error: 'Unauthorized to dispatch return shipment.', state };
  }

  let balances = [...state.stockBalances];
  const ledgerAdds: StockLedgerEntry[] = [];

  if (nextStatus === 'Dispatched' && ret.status === 'Authorized') {
    const fromUpd = upsertBalance(
      balances,
      ret.fromBranchId,
      ret.productId,
      (curr) => ({
        ...curr,
        onHand: Math.max(0, curr.onHand - ret.quantity),
        updatedAt: nowIso,
      }),
      nowIso,
    );
    balances = fromUpd.balances;
    ledgerAdds.push({
      id: makeId('led'),
      reference: ret.returnNumber,
      movementType: 'RETURN_OUT',
      productId: ret.productId,
      branchId: ret.fromBranchId,
      counterpartyBranchId: ret.toBranchId,
      quantityDelta: -ret.quantity,
      balanceAfter: fromUpd.updated.onHand,
      reason: `Branch return dispatched: ${ret.reason}`,
      linkedEntryId: '',
      createdBy: actor.name,
      createdAt: nowIso,
    });
  }

  if (nextStatus === 'Received' && ret.status === 'Dispatched') {
    const toUpd = upsertBalance(
      balances,
      ret.toBranchId,
      ret.productId,
      (curr) => ({
        ...curr,
        onHand: curr.onHand + ret.quantity,
        updatedAt: nowIso,
      }),
      nowIso,
      'Central Bulk Zone',
    );
    balances = toUpd.balances;
    ledgerAdds.push({
      id: makeId('led'),
      reference: ret.returnNumber,
      movementType: 'RETURN_IN',
      productId: ret.productId,
      branchId: ret.toBranchId,
      counterpartyBranchId: ret.fromBranchId,
      quantityDelta: ret.quantity,
      balanceAfter: toUpd.updated.onHand,
      reason: `Central return receipt confirmed (${ret.returnNumber})`,
      linkedEntryId: '',
      createdBy: actor.name,
      createdAt: nowIso,
    });
  }

  const updated: ReturnRequest = { ...ret, status: nextStatus, updatedAt: nowIso };
  return {
    ok: true,
    data: updated,
    state: {
      ...state,
      stockBalances: balances,
      returns: state.returns.map((r) => (r.id === returnId ? updated : r)),
      ledgerEntries: [...ledgerAdds, ...state.ledgerEntries],
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        `RETURN_${nextStatus.toUpperCase()}`,
        'Return',
        ret.returnNumber,
        `Return ${ret.returnNumber} moved to ${nextStatus}.`,
        nowIso,
      ),
    },
  };
}

export function resolveDiscrepancy(
  state: WorkspaceState,
  actor: WorkspaceUser,
  discrepancyId: string,
  status: DiscrepancyStatus,
  notes: string,
  nowIso = new Date().toISOString(),
): EngineResult<DiscrepancyCase> {
  const perms = getPermissions(actor.role);
  if (!perms.canResolveDiscrepancies) {
    return { ok: false, error: 'Only Main Branch Managers or Super Admins can update discrepancy cases.', state };
  }
  const existing = state.discrepancies.find((d) => d.id === discrepancyId);
  if (!existing) return { ok: false, error: 'Discrepancy case not found.', state };

  const updated: DiscrepancyCase = {
    ...existing,
    status,
    notes: notes.trim() || existing.notes,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    data: updated,
    state: {
      ...state,
      discrepancies: state.discrepancies.map((d) => (d.id === discrepancyId ? updated : d)),
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        'DISCREPANCY_UPDATED',
        'Discrepancy',
        existing.dispatchRef,
        `Discrepancy ${existing.type} (${existing.quantity} units) set to ${status}.`,
        nowIso,
      ),
    },
  };
}

export function saveBranch(
  state: WorkspaceState,
  actor: WorkspaceUser,
  branch: Omit<Branch, 'id' | 'createdAt'> & { id?: string },
  nowIso = new Date().toISOString(),
): EngineResult<Branch> {
  if (!getPermissions(actor.role).canManageBranches) {
    return { ok: false, error: 'Only Super Admins can configure branches.', state };
  }
  const code = branch.code.trim().toUpperCase();
  if (!code || !branch.name.trim()) {
    return { ok: false, error: 'Branch code and name are required.', state };
  }
  const duplicate = state.branches.find((b) => b.code.toUpperCase() === code && b.id !== branch.id);
  if (duplicate) {
    return { ok: false, error: `Branch code ${code} is already assigned to ${duplicate.name}.`, state };
  }

  if (branch.id) {
    const existing = state.branches.find((b) => b.id === branch.id);
    if (!existing) return { ok: false, error: 'Branch not found.', state };
    const updated: Branch = { ...existing, ...branch, code };
    return {
      ok: true,
      data: updated,
      state: {
        ...state,
        branches: state.branches.map((b) => (b.id === branch.id ? updated : b)),
        auditLogs: appendAudit(
          state.auditLogs,
          actor,
          'BRANCH_UPDATED',
          'Branch',
          code,
          `Updated branch ${updated.name} (Active: ${updated.active ? 'Yes' : 'No'}).`,
          nowIso,
        ),
      },
    };
  }

  const created: Branch = {
    ...branch,
    id: makeId('br'),
    code,
    createdAt: nowIso,
  };
  return {
    ok: true,
    data: created,
    state: {
      ...state,
      branches: [...state.branches, created],
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        'BRANCH_CREATED',
        'Branch',
        code,
        `Created ${created.type === 'MAIN_BRANCH' ? 'Main Branch' : 'Sub-Branch'} ${created.name} (${code}).`,
        nowIso,
      ),
    },
  };
}

export function saveProduct(
  state: WorkspaceState,
  actor: WorkspaceUser,
  product: Omit<Product, 'id' | 'createdAt'> & { id?: string },
  nowIso = new Date().toISOString(),
): EngineResult<Product> {
  if (!getPermissions(actor.role).canManageCatalogue) {
    return { ok: false, error: 'Only Super Admins can manage product master data.', state };
  }
  const sku = product.sku.trim().toUpperCase();
  if (!sku || !product.name.trim()) {
    return { ok: false, error: 'Unique SKU and product name are required.', state };
  }
  const dup = state.products.find((p) => p.sku.toUpperCase() === sku && p.id !== product.id);
  if (dup) {
    return { ok: false, error: `SKU ${sku} already exists (${dup.name}).`, state };
  }

  if (product.id) {
    const existing = state.products.find((p) => p.id === product.id);
    if (!existing) return { ok: false, error: 'Product not found.', state };
    const updated: Product = { ...existing, ...product, sku };
    return {
      ok: true,
      data: updated,
      state: {
        ...state,
        products: state.products.map((p) => (p.id === product.id ? updated : p)),
        auditLogs: appendAudit(
          state.auditLogs,
          actor,
          'PRODUCT_UPDATED',
          'Product',
          sku,
          `Updated SKU ${sku} — ${updated.name}.`,
          nowIso,
        ),
      },
    };
  }

  const created: Product = {
    ...product,
    id: makeId('prd'),
    sku,
    createdAt: nowIso,
  };
  return {
    ok: true,
    data: created,
    state: {
      ...state,
      products: [created, ...state.products],
      auditLogs: appendAudit(
        state.auditLogs,
        actor,
        'PRODUCT_CREATED',
        'Product',
        sku,
        `Added SKU ${sku} (${created.name}) to central catalogue.`,
        nowIso,
      ),
    },
  };
}
