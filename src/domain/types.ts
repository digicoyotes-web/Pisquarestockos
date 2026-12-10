export type UserRole =
  | 'SUPER_ADMIN'
  | 'MAIN_BRANCH_MANAGER'
  | 'SUB_BRANCH_MANAGER'
  | 'BRANCH_STOREKEEPER'
  | 'AUDITOR';

export type BranchType = 'MAIN_BRANCH' | 'SUB_BRANCH';

export type OrderStatus =
  | 'Draft'
  | 'Submitted'
  | 'Under Review'
  | 'Approved'
  | 'Partially Approved'
  | 'Rejected'
  | 'Revision Requested'
  | 'Picking'
  | 'Packed'
  | 'Dispatched'
  | 'In Transit'
  | 'Partially Received'
  | 'Received'
  | 'Closed'
  | 'Cancelled'
  | 'On Hold';

export type OrderPriority = 'Normal' | 'High' | 'Urgent';

export type LedgerMovementType =
  | 'OPENING_STOCK'
  | 'CENTRAL_INWARD'
  | 'RESERVATION'
  | 'RELEASE_RESERVATION'
  | 'DISPATCH_OUT'
  | 'IN_TRANSIT_IN'
  | 'RECEIPT_IN'
  | 'ADJUSTMENT_DAMAGE'
  | 'ADJUSTMENT_LOSS'
  | 'ADJUSTMENT_EXPIRY'
  | 'RETURN_OUT'
  | 'RETURN_IN'
  | 'REVERSAL';

export type DiscrepancyType = 'Shortage' | 'Excess' | 'Damage';
export type DiscrepancyStatus = 'Open' | 'Under Investigation' | 'Resolved';
export type ReturnStatus = 'Requested' | 'Authorized' | 'Dispatched' | 'Received' | 'Rejected';

export interface WorkspaceUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  branchId: string; // 'ALL' for org-wide roles, or branch ID
  active: boolean;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  type: BranchType;
  address: string;
  contactName: string;
  contactPhone: string;
  orderCutoffHour: string;
  twoStepReceipt: boolean;
  active: boolean;
  locations: string[];
  createdAt: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  subcategory: string;
  uom: string;
  packSize: number;
  variant: string;
  barcode: string;
  unitCost: number;
  minStock: number;
  reorderPoint: number;
  targetStock: number;
  active: boolean;
  createdAt: string;
}

export interface StockBalance {
  id: string; // `${branchId}__${productId}`
  branchId: string;
  productId: string;
  locationName: string;
  onHand: number;
  reserved: number;
  inTransit: number;
  updatedAt: string;
}

export interface OrderLine {
  productId: string;
  requestedQty: number;
  approvedQty: number;
  pickedQty: number;
  packedQty: number;
  dispatchedQty: number;
  receivedQty: number;
  acceptedQty: number;
  shortageQty: number;
  excessQty: number;
  damagedQty: number;
  lineRemarks: string;
}

export interface ReplenishmentOrder {
  id: string;
  orderNumber: string;
  sourceBranchId: string;
  destinationBranchId: string;
  status: OrderStatus;
  priority: OrderPriority;
  requiredByDate: string;
  remarks: string;
  decisionRemarks: string;
  approverName: string;
  dispatchRef: string;
  dispatchDate: string;
  transporter: string;
  trackingRef: string;
  deliveryNotes: string;
  receiptPendingManagerConfirm: boolean;
  receiptSubmittedBy: string;
  lines: OrderLine[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StockLedgerEntry {
  id: string;
  reference: string;
  movementType: LedgerMovementType;
  productId: string;
  branchId: string;
  counterpartyBranchId: string;
  quantityDelta: number;
  balanceAfter: number;
  reason: string;
  linkedEntryId: string;
  createdBy: string;
  createdAt: string;
}

export interface DiscrepancyCase {
  id: string;
  orderId: string;
  orderNumber: string;
  dispatchRef: string;
  branchId: string;
  productId: string;
  type: DiscrepancyType;
  quantity: number;
  status: DiscrepancyStatus;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReturnRequest {
  id: string;
  returnNumber: string;
  fromBranchId: string;
  toBranchId: string;
  productId: string;
  quantity: number;
  reason: string;
  status: ReturnStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityRef: string;
  details: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  targetView: NavSection;
  entityRef: string;
  read: boolean;
  createdAt: string;
}

export type NavSection =
  | 'dashboard'
  | 'orders'
  | 'fulfillment'
  | 'receipts'
  | 'inventory'
  | 'returns'
  | 'reports'
  | 'catalogue'
  | 'branches'
  | 'users'
  | 'audit';

export interface WorkspaceState {
  branches: Branch[];
  products: Product[];
  users: WorkspaceUser[];
  stockBalances: StockBalance[];
  orders: ReplenishmentOrder[];
  ledgerEntries: StockLedgerEntry[];
  discrepancies: DiscrepancyCase[];
  returns: ReturnRequest[];
  auditLogs: AuditLog[];
  notifications: AppNotification[];
}
