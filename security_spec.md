# Security Specification & Payload-First TDD (`Pi Square StockOS`)

## 1. Data Invariants
1. **Default Deny**: Every unspecified path is denied (`match /{document=**} { allow read, write: if false; }`).
2. **PII Isolation**: `/users/{userId}` contains `email` and is readable/writable ONLY by `isOwner(userId)` or `isAdmin()`. No blanket `isSignedIn()` read exists on any collection.
3. **Master Gate Membership**: Access to any subcollection under `/workspaces/{workspaceId}/...` requires verified workspace ownership (`ownerId == request.auth.uid`), an active `/workspaces/{workspaceId}/members/{request.auth.uid}` document, or `isAdmin()`.
4. **Branch Isolation**: Sub-Branch users (`SUB_BRANCH_MANAGER`, `BRANCH_STOREKEEPER`) may only read `stockBalances`, `orders`, `ledgerEntries`, `discrepancies`, and `returns` where `resource.data.branchId` / `destinationBranchId` / `fromBranchId` matches their assigned `branchId`.
5. **Immutable Audit & Stock Ledger**: `ledgerEntries` and `auditLogs` are append-only (`allow update, delete: if false;`) to preserve financial and inventory reconciliation integrity.
6. **Terminal State Locking**: Orders in terminal states (`Closed`, `Cancelled`, `Rejected`) cannot be modified by non-admins.
7. **Strict Timestamps & Schema**: All `createdAt`/`updatedAt` timestamps must equal `request.time`; all string lengths, array sizes, enums, and ID regexes are strictly enforced via `isValid[Entity]`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unverified Admin Email Spoof**: Auth token with `email: "digicoyotes@gmail.com"`, `email_verified: false` attempts to read `/workspaces/ws-main/orders`.
2. **PII Snooping**: User B attempts `get` on `/users/userA`.
3. **Self-Assigned Role Escalation**: Non-admin user attempts `create` on `/workspaces/ws-main/members/userB` with `{ role: "SUPER_ADMIN" }`.
4. **Cross-Branch Stock Leak**: Sub-Branch A manager queries `/workspaces/ws-main/stockBalances` for Sub-Branch B's `branchId`.
5. **Shadow Field Injection**: Member attempts `create` on `/workspaces/ws-main/products/sku-1` with extra field `isApprovedBypass: true`.
6. **Oversized ID Poisoning**: Attacker attempts `create` with a 200-character document ID containing `$` and spaces.
7. **Timestamp Forgery**: Member attempts `create` on `orders` with client-backdated `createdAt`.
8. **Order Terminal State Tampering**: Non-admin attempts `update` on an order with `existing().status == "Closed"`.
9. **Ledger History Erasure**: Manager attempts `delete` or `update` on `/workspaces/ws-main/ledgerEntries/led-1`.
10. **Audit Trail Tampering**: Manager attempts `update` on `/workspaces/ws-main/auditLogs/aud-1`.
11. **Unbounded Array Bomb**: Attacker submits an order with 60 line items (exceeding `.size() <= 30`).
12. **Auditor Write Attempt**: User with `AUDITOR` role attempts `create` on `/workspaces/ws-main/orders/ord-99`.
