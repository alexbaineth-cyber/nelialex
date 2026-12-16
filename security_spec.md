# NeliPlay Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **User Profile Ownership**: A `users/{userId}` document can only be read, created, or updated by the verified authenticated user whose `request.auth.uid == userId` (`data.uid == request.auth.uid`), or by a verified administrator.
2. **Admin Isolation**: Only a bootstrapped verified admin (`alexbaineth@gmail.com` with `email_verified == true`) or an existing `/admins/{uid}` record grants admin privileges. Self-assigning admin role via `users` or `admins` writes is strictly denied.
3. **App Analytics Snapshots (`appAnalytics/{packageId}`)**: Only verified admins may create, update, or read aggregated app analytics rollups (`com.nelitv.app` / `com_nelitv_app`). All numeric KPI counts must be non-negative integers/numbers and `updatedAt == request.time`.
4. **App Client Presence (`appClients/{clientId}`)**: Only verified authenticated users may register or refresh their own device presence record (`ownerUid == request.auth.uid`), and `allow list` strictly enforces `resource.data.ownerUid == request.auth.uid` or `isAdmin()`.
5. **Temporal Integrity**: `createdAt` must equal `request.time` on creation and remain immutable on updates; `updatedAt` must equal `request.time` on every create/update.
6. **Bounded Payloads**: Every string enforces `.size()` bounds and ID fields enforce `^[a-zA-Z0-9_\\-]+$`; arrays (`savedIds`, `downloadedIds`, `watchProgress`) are strictly bounded (`<= 500` / `<= 200`).

## 2. The "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated User Read**: `GET /users/user123` with `auth == null` -> `PERMISSION_DENIED`.
2. **Cross-User Profile Read**: `GET /users/victimUid` signed in as `attackerUid` -> `PERMISSION_DENIED`.
3. **UID Spoofing on Create**: `CREATE /users/attackerUid` with `{ uid: "victimUid", ... }` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: `CREATE /users/user123` with extra ghost key `{ ..., isAdmin: true }` -> `PERMISSION_DENIED`.
5. **Unverified Email Write**: `CREATE /users/user123` with `email_verified: false` -> `PERMISSION_DENIED`.
6. **Oversized ID Poisoning**: `CREATE /users/<200-char-junk-id>` -> `PERMISSION_DENIED`.
7. **Unbounded Array / Denial-of-Wallet**: `UPDATE /users/user123` with `savedIds` exceeding 500 items -> `PERMISSION_DENIED`.
8. **Fake Client Timestamp**: `CREATE /users/user123` with `createdAt: 1700000000` instead of server `request.time` -> `PERMISSION_DENIED`.
9. **Immutable Timestamp Mutation**: `UPDATE /users/user123` changing `createdAt` -> `PERMISSION_DENIED`.
10. **Non-Admin Analytics Tampering**: `CREATE /appAnalytics/com_nelitv_app` by non-admin user -> `PERMISSION_DENIED`.
11. **Privilege Escalation on `/admins`**: `CREATE /admins/attackerUid` by regular user -> `PERMISSION_DENIED`.
12. **Unscoped List Scraping on `/appClients`**: `LIST /appClients` without `where('ownerUid', '==', auth.uid)` by non-admin -> `PERMISSION_DENIED`.
