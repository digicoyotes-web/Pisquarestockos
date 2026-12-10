import {
  auth,
  db,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  handleFirestoreError,
  OperationType,
  type User,
} from '../firebase';
import type { WorkspaceState } from '../domain/types';

const STORAGE_KEY = 'pisquare_stockos_workspace_v1';
export const DEFAULT_WORKSPACE_ID = 'ws-pisquare-main';
const BOOTSTRAPPED_ADMIN_EMAIL = 'digicoyotes@gmail.com';

export function getWorkspaceIdForUser(user: User): string {
  if (user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
    return DEFAULT_WORKSPACE_ID;
  }
  const cleanUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  return cleanUid ? `ws-${cleanUid}` : DEFAULT_WORKSPACE_ID;
}

function sanitizeId(value: string, fallback: string): string {
  const clean = value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return clean.length >= 1 ? clean : fallback;
}

function sanitizeCode(value: string, fallback: string, maxLen = 40): string {
  const clean = value
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen);
  return clean.length >= 2 ? clean : fallback;
}

function clampString(value: string | undefined, fallback: string, minLen: number, maxLen: number): string {
  const trimmed = (value ?? '').trim().slice(0, maxLen);
  return trimmed.length >= minLen ? trimmed : fallback;
}

function clampNumber(value: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
}

function hasDataChanged(
  existing: Record<string, unknown> | undefined,
  mutableFields: Record<string, unknown>,
): boolean {
  if (!existing) return true;
  for (const [key, val] of Object.entries(mutableFields)) {
    if (JSON.stringify(existing[key]) !== JSON.stringify(val)) {
      return true;
    }
  }
  return false;
}

export function loadLocalWorkspace(): WorkspaceState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as WorkspaceState;
  } catch {
    return null;
  }
}

export function saveLocalWorkspace(state: WorkspaceState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export async function syncWorkspaceToFirestore(state: WorkspaceState): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;

  const workspaceId = getWorkspaceIdForUser(user);
  const userPath = `users/${user.uid}`;
  const workspacePath = `workspaces/${workspaceId}`;

  // 1. Ensure user profile exists; preserve immutable createdAt & email on update
  try {
    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);
    const displayName = clampString(user.displayName ?? undefined, 'Workspace Operator', 1, 120);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        email: clampString(user.email ?? undefined, 'user@pisquare-ops.in', 3, 200),
        defaultWorkspaceId: workspaceId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = userSnap.data() as Record<string, unknown>;
      const updates = { displayName, defaultWorkspaceId: workspaceId };
      if (hasDataChanged(existing, updates)) {
        await updateDoc(userRef, {
          ...updates,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  // 2. Ensure workspace root exists; preserve immutable ownerId & createdAt on update
  try {
    const wsRef = doc(db, 'workspaces', workspaceId);
    const wsSnap = await getDoc(wsRef);
    const wsMutable = {
      name: 'Pi Square Operations Network',
      code: 'PISQ-OPS',
    };
    if (!wsSnap.exists()) {
      await setDoc(wsRef, {
        ownerId: user.uid,
        ...wsMutable,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = wsSnap.data() as Record<string, unknown>;
      if (hasDataChanged(existing, wsMutable)) {
        await updateDoc(wsRef, {
          ...wsMutable,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, workspacePath);
  }

  // 3. Load existing document IDs & data to avoid overwriting immutable createdAt or issuing no-op writes
  let existingBranches = new Map<string, Record<string, unknown>>();
  let existingProducts = new Map<string, Record<string, unknown>>();
  let existingBalances = new Map<string, Record<string, unknown>>();
  let existingOrders = new Map<string, Record<string, unknown>>();

  try {
    const [bSnap, pSnap, sSnap, oSnap] = await Promise.all([
      getDocs(query(collection(db, `${workspacePath}/branches`), limit(100))),
      getDocs(query(collection(db, `${workspacePath}/products`), limit(100))),
      getDocs(query(collection(db, `${workspacePath}/stockBalances`), limit(100))),
      getDocs(query(collection(db, `${workspacePath}/orders`), limit(100))),
    ]);
    existingBranches = new Map(bSnap.docs.map((d) => [d.id, d.data() as Record<string, unknown>]));
    existingProducts = new Map(pSnap.docs.map((d) => [d.id, d.data() as Record<string, unknown>]));
    existingBalances = new Map(sSnap.docs.map((d) => [d.id, d.data() as Record<string, unknown>]));
    existingOrders = new Map(oSnap.docs.map((d) => [d.id, d.data() as Record<string, unknown>]));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, workspacePath);
  }

  // 4. Queue only creates (with createdAt) and genuine updates (mutable fields only)
  try {
    const batch = writeBatch(db);
    let opCount = 0;

    for (const b of state.branches.slice(0, 20)) {
      const id = sanitizeId(b.id, 'br-custom');
      const ref = doc(db, `${workspacePath}/branches`, id);
      const mutable = {
        code: sanitizeCode(b.code, 'BR-001', 32),
        name: clampString(b.name, 'Branch', 2, 120),
        type: b.type,
        address: clampString(b.address, 'Address Pending', 2, 250),
        contactName: clampString(b.contactName, 'Manager', 2, 100),
        contactPhone: clampString(b.contactPhone, '+91 00000 00000', 5, 32),
        orderCutoffHour: clampString(b.orderCutoffHour, '17:00', 4, 10),
        twoStepReceipt: Boolean(b.twoStepReceipt),
        active: Boolean(b.active),
        locations:
          b.locations.length > 0
            ? b.locations.slice(0, 10).map((loc) => clampString(loc, 'Main Store', 1, 80))
            : ['Main Store'],
      };

      const prev = existingBranches.get(id);
      if (!prev) {
        batch.set(ref, {
          id,
          ...mutable,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      } else if (hasDataChanged(prev, mutable)) {
        batch.update(ref, {
          ...mutable,
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      }
    }

    for (const p of state.products.slice(0, 50)) {
      const id = sanitizeId(p.id, 'prd-custom');
      const ref = doc(db, `${workspacePath}/products`, id);
      const mutable = {
        sku: sanitizeCode(p.sku, 'SKU-001', 40),
        name: clampString(p.name, 'Product', 2, 140),
        category: clampString(p.category, 'General', 2, 60),
        subcategory: clampString(p.subcategory, 'Standard', 1, 60),
        uom: clampString(p.uom, 'PCS', 1, 24),
        packSize: clampNumber(p.packSize, 1, 100000),
        variant: (p.variant ?? '').slice(0, 60),
        barcode: (p.barcode ?? '').slice(0, 64),
        unitCost: clampNumber(p.unitCost, 0, 10000000),
        minStock: clampNumber(p.minStock, 0, 10000000),
        reorderPoint: clampNumber(p.reorderPoint, 0, 10000000),
        targetStock: clampNumber(p.targetStock, 0, 10000000),
        active: Boolean(p.active),
      };

      const prev = existingProducts.get(id);
      if (!prev) {
        batch.set(ref, {
          id,
          ...mutable,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      } else if (hasDataChanged(prev, mutable)) {
        batch.update(ref, {
          ...mutable,
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      }
    }

    for (const bal of state.stockBalances.slice(0, 80)) {
      const id = sanitizeId(bal.id, 'bal-custom');
      const ref = doc(db, `${workspacePath}/stockBalances`, id);
      const mutable = {
        locationName: clampString(bal.locationName, 'Main Store', 1, 80),
        onHand: clampNumber(bal.onHand, 0, 10000000),
        reserved: clampNumber(bal.reserved, 0, 10000000),
        inTransit: clampNumber(bal.inTransit, 0, 10000000),
      };

      const prev = existingBalances.get(id);
      if (!prev) {
        batch.set(ref, {
          id,
          branchId: sanitizeId(bal.branchId, 'br-main'),
          productId: sanitizeId(bal.productId, 'prd-01'),
          ...mutable,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      } else if (hasDataChanged(prev, mutable)) {
        batch.update(ref, {
          ...mutable,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      }
    }

    for (const ord of state.orders.slice(0, 40)) {
      if (!ord.lines || ord.lines.length === 0) continue;
      const id = sanitizeId(ord.id, 'ord-custom');
      const ref = doc(db, `${workspacePath}/orders`, id);
      const mutable = {
        status: ord.status,
        priority: ord.priority,
        requiredByDate: clampString(ord.requiredByDate, '2026-12-31', 8, 32),
        remarks: (ord.remarks ?? '').slice(0, 500),
        decisionRemarks: (ord.decisionRemarks ?? '').slice(0, 500),
        dispatchRef: (ord.dispatchRef ?? '').slice(0, 64),
        transporter: (ord.transporter ?? '').slice(0, 100),
        trackingRef: (ord.trackingRef ?? '').slice(0, 100),
        lines: ord.lines.slice(0, 30).map((line) => ({
          productId: sanitizeId(line.productId, 'prd-01'),
          requestedQty: clampNumber(line.requestedQty, 0, 10000000),
          approvedQty: clampNumber(line.approvedQty, 0, 10000000),
          pickedQty: clampNumber(line.pickedQty, 0, 10000000),
          packedQty: clampNumber(line.packedQty, 0, 10000000),
          dispatchedQty: clampNumber(line.dispatchedQty, 0, 10000000),
          receivedQty: clampNumber(line.receivedQty, 0, 10000000),
          acceptedQty: clampNumber(line.acceptedQty, 0, 10000000),
          shortageQty: clampNumber(line.shortageQty, 0, 10000000),
          excessQty: clampNumber(line.excessQty, 0, 10000000),
          damagedQty: clampNumber(line.damagedQty, 0, 10000000),
          lineRemarks: (line.lineRemarks ?? '').slice(0, 200),
        })),
      };

      const prev = existingOrders.get(id);
      if (!prev) {
        batch.set(ref, {
          id,
          orderNumber: sanitizeCode(ord.orderNumber, 'ORD-2026-0001', 40),
          sourceBranchId: sanitizeId(ord.sourceBranchId, 'br-main'),
          destinationBranchId: sanitizeId(ord.destinationBranchId, 'br-west'),
          ...mutable,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      } else if (hasDataChanged(prev, mutable)) {
        batch.update(ref, {
          ...mutable,
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, workspacePath);
  }
}

export async function checkFirestoreWorkspaceCount(): Promise<number> {
  const user = auth.currentUser;
  if (!user) return 0;
  const workspaceId = getWorkspaceIdForUser(user);
  const path = `workspaces/${workspaceId}/orders`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
