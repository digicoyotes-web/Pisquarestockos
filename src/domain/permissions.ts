import type { NavSection, UserRole, WorkspaceUser } from './types';

export interface RolePermissions {
  role: UserRole;
  label: string;
  shortLabel: string;
  description: string;
  scope: 'Organization-Wide' | 'Central Store' | 'Assigned Sub-Branch';
  canManageBranches: boolean;
  canManageCatalogue: boolean;
  canManageUsers: boolean;
  canCreateOrders: boolean;
  canApproveOrders: boolean;
  canPickPackDispatch: boolean;
  canRecordReceipt: boolean;
  canConfirmReceipt: boolean;
  canAdjustCentralStock: boolean;
  canAdjustBranchStock: boolean;
  canReverseLedger: boolean;
  canManageReturns: boolean;
  canCreateReturns: boolean;
  canResolveDiscrepancies: boolean;
  canExportReports: boolean;
  canViewAuditLogs: boolean;
  visibleNav: NavSection[];
}

export const ROLE_PERMISSION_MATRIX: Record<UserRole, RolePermissions> = {
  SUPER_ADMIN: {
    role: 'SUPER_ADMIN',
    label: 'Super Admin',
    shortLabel: 'Super Admin',
    description: 'Organization-wide configuration, branch/catalogue/user masters, overrides, and audit oversight.',
    scope: 'Organization-Wide',
    canManageBranches: true,
    canManageCatalogue: true,
    canManageUsers: true,
    canCreateOrders: true,
    canApproveOrders: true,
    canPickPackDispatch: true,
    canRecordReceipt: true,
    canConfirmReceipt: true,
    canAdjustCentralStock: true,
    canAdjustBranchStock: true,
    canReverseLedger: true,
    canManageReturns: true,
    canCreateReturns: true,
    canResolveDiscrepancies: true,
    canExportReports: true,
    canViewAuditLogs: true,
    visibleNav: [
      'dashboard',
      'orders',
      'fulfillment',
      'receipts',
      'inventory',
      'returns',
      'reports',
      'catalogue',
      'branches',
      'users',
      'audit',
    ],
  },
  MAIN_BRANCH_MANAGER: {
    role: 'MAIN_BRANCH_MANAGER',
    label: 'Main Branch Manager',
    shortLabel: 'Central Manager',
    description: 'Central inventory control, replenishment approvals, picking, packing, dispatch, and discrepancies.',
    scope: 'Central Store',
    canManageBranches: false,
    canManageCatalogue: false,
    canManageUsers: false,
    canCreateOrders: false,
    canApproveOrders: true,
    canPickPackDispatch: true,
    canRecordReceipt: false,
    canConfirmReceipt: false,
    canAdjustCentralStock: true,
    canAdjustBranchStock: false,
    canReverseLedger: false,
    canManageReturns: true,
    canCreateReturns: false,
    canResolveDiscrepancies: true,
    canExportReports: true,
    canViewAuditLogs: true,
    visibleNav: [
      'dashboard',
      'orders',
      'fulfillment',
      'inventory',
      'returns',
      'reports',
      'catalogue',
      'audit',
    ],
  },
  SUB_BRANCH_MANAGER: {
    role: 'SUB_BRANCH_MANAGER',
    label: 'Sub-Branch Manager',
    shortLabel: 'Branch Manager',
    description: 'Branch-isolated stock oversight, replenishment order creation, final receipt confirmation, and returns.',
    scope: 'Assigned Sub-Branch',
    canManageBranches: false,
    canManageCatalogue: false,
    canManageUsers: false,
    canCreateOrders: true,
    canApproveOrders: false,
    canPickPackDispatch: false,
    canRecordReceipt: true,
    canConfirmReceipt: true,
    canAdjustCentralStock: false,
    canAdjustBranchStock: true,
    canReverseLedger: false,
    canManageReturns: false,
    canCreateReturns: true,
    canResolveDiscrepancies: false,
    canExportReports: true,
    canViewAuditLogs: false,
    visibleNav: [
      'dashboard',
      'orders',
      'receipts',
      'inventory',
      'returns',
      'reports',
    ],
  },
  BRANCH_STOREKEEPER: {
    role: 'BRANCH_STOREKEEPER',
    label: 'Branch Storekeeper',
    shortLabel: 'Storekeeper',
    description: 'Inbound shipment receiving, physical count recording, and discrepancy logging for manager sign-off.',
    scope: 'Assigned Sub-Branch',
    canManageBranches: false,
    canManageCatalogue: false,
    canManageUsers: false,
    canCreateOrders: false,
    canApproveOrders: false,
    canPickPackDispatch: false,
    canRecordReceipt: true,
    canConfirmReceipt: false,
    canAdjustCentralStock: false,
    canAdjustBranchStock: false,
    canReverseLedger: false,
    canManageReturns: false,
    canCreateReturns: false,
    canResolveDiscrepancies: false,
    canExportReports: false,
    canViewAuditLogs: false,
    visibleNav: ['dashboard', 'receipts', 'inventory'],
  },
  AUDITOR: {
    role: 'AUDITOR',
    label: 'Read-Only Auditor',
    shortLabel: 'Auditor',
    description: 'Organization-wide visibility across stock ledgers, orders, reports, and audit logs with zero write access.',
    scope: 'Organization-Wide',
    canManageBranches: false,
    canManageCatalogue: false,
    canManageUsers: false,
    canCreateOrders: false,
    canApproveOrders: false,
    canPickPackDispatch: false,
    canRecordReceipt: false,
    canConfirmReceipt: false,
    canAdjustCentralStock: false,
    canAdjustBranchStock: false,
    canReverseLedger: false,
    canManageReturns: false,
    canCreateReturns: false,
    canResolveDiscrepancies: false,
    canExportReports: true,
    canViewAuditLogs: true,
    visibleNav: ['dashboard', 'orders', 'inventory', 'returns', 'reports', 'audit'],
  },
};

export function getPermissions(role: UserRole): RolePermissions {
  return ROLE_PERMISSION_MATRIX[role];
}

export function isBranchScopedUser(user: WorkspaceUser): boolean {
  return user.role === 'SUB_BRANCH_MANAGER' || user.role === 'BRANCH_STOREKEEPER';
}
