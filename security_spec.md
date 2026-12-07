# Security Specification — Galeri PPT Firestore Rules

## 1. Data Invariants
1. **PII Isolation**: User email addresses are stored exclusively under `/users/{userId}/private/info` and are never readable by other users.
2. **Self-Assigned Role Prevention**: Standard users creating `/users/{userId}` must set `role == 'user'` and cannot elevate themselves to `admin` or write to `/admins/{userId}`.
3. **Presentation Ownership & Referential Integrity**: Every `/presentations/{presentationId}` document must belong to `request.auth.uid`, reference an existing `/categories/{categoryId}`, and use server-verified `request.time` timestamps.
4. **Menu & Theme Authority**: Only verified admins (`alqissyaputra@gmail.com` or members of `/admins/{uid}`) may create, update, or delete `/categories`, `/menus`, or `/siteSettings`.
5. **Bounded Arrays & Strings**: All string fields enforce `.size()` bounds and `tags` arrays are bounded to `<= 8` string entries.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Write**: Creating a presentation without `request.auth`.
2. **Role Self-Escalation**: User creating `/users/{uid}` with `role: 'admin'`.
3. **Ghost Field Injection (Shadow Update)**: Creating a presentation with an extra `extraAdminFlag: true` field not in `hasOnly(...)`.
4. **Email Spoofing**: Admin access attempt where `email == 'alqissyaputra@gmail.com'` but `email_verified == false`.
5. **PII Leak**: User A attempting `get` on `/users/userB/private/info`.
6. **ID Poisoning**: Creating a document with a 200-char or invalid-character ID (`../evil`).
7. **Orphan Presentation**: Creating a presentation referencing a non-existent `categoryId`.
8. **Ownership Spoofing**: User A creating a presentation with `ownerId: 'userB'`.
9. **Featured Escalation**: Non-admin creating a presentation with `isFeatured: true`.
10. **Immutable Field Mutation**: Owner updating `ownerId` or `createdAt` on an existing presentation.
11. **Timestamp Forgery**: Client sending a backdated `createdAt` instead of `request.time`.
12. **Blanket List Scrape**: Unauthenticated or non-owner user attempting to list `private` or `pending` presentations.
