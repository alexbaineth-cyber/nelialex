/**
 * Firestore Security Rules TDD Specification (Phase 0)
 * Verifies that all 12 Dirty Dozen adversarial payloads are rejected (PERMISSION_DENIED)
 * and legitimate verified owner/admin operations are permitted against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid?: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
}

export const DIRTY_DOZEN_SECURITY_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read of user profile',
    operation: 'get',
    path: '/users/user_1',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user profile read',
    operation: 'get',
    path: '/users/victim_1',
    auth: { uid: 'attacker_1', email: 'a@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Identity spoofing in UserProfile uid field',
    operation: 'create',
    path: '/users/attacker_1',
    auth: { uid: 'attacker_1', email: 'a@example.com', email_verified: true },
    payload: { uid: 'victim_1', savedIds: [], downloadedIds: [], watchProgress: [] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow field privilege escalation (isAdmin: true)',
    operation: 'create',
    path: '/users/attacker_1',
    auth: { uid: 'attacker_1', email: 'a@example.com', email_verified: true },
    payload: { uid: 'attacker_1', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unverified email spoofing write',
    operation: 'create',
    path: '/users/spoof_1',
    auth: { uid: 'spoof_1', email: 'alexbaineth@gmail.com', email_verified: false },
    payload: { uid: 'spoof_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Path variable ID poisoning (>128 chars)',
    operation: 'create',
    path: `/users/${'a'.repeat(160)}`,
    auth: { uid: 'a'.repeat(160), email: 'a@example.com', email_verified: true },
    payload: { uid: 'a'.repeat(160) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unbounded savedIds array (>500 entries)',
    operation: 'update',
    path: '/users/user_1',
    auth: { uid: 'user_1', email: 'u@example.com', email_verified: true },
    payload: { savedIds: Array.from({ length: 505 }, (_, i) => `M${i}`) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Client-forged numeric timestamp instead of request.time',
    operation: 'create',
    path: '/users/user_1',
    auth: { uid: 'user_1', email: 'u@example.com', email_verified: true },
    payload: { uid: 'user_1', createdAt: 1700000000, updatedAt: 1700000000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Immutable createdAt tampering on update',
    operation: 'update',
    path: '/users/user_1',
    auth: { uid: 'user_1', email: 'u@example.com', email_verified: true },
    payload: { createdAt: 'request.time' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-admin write to appAnalytics rollup',
    operation: 'create',
    path: '/appAnalytics/com_nelitv_app',
    auth: { uid: 'user_1', email: 'u@example.com', email_verified: true },
    payload: { packageName: 'com.nelitv.app', totalAppUsers: 999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Self-assignment into /admins collection',
    operation: 'create',
    path: '/admins/attacker_1',
    auth: { uid: 'attacker_1', email: 'a@example.com', email_verified: true },
    payload: { uid: 'attacker_1', email: 'a@example.com', role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unscoped list query on /appClients by non-admin',
    operation: 'list',
    path: '/appClients',
    auth: { uid: 'user_1', email: 'u@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
