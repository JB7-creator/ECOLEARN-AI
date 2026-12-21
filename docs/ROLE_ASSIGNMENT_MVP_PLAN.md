# EcoLearn AI — Professional Role Assignment Plan

**Status:** Planning only — no admin role-assignment UI or authorization changes are made by this document.

## Decision

Do not ask users to choose a role during sign-in. Sign-in establishes identity; it must not grant permissions. New self-service accounts stay `student` until an authorized administrator changes their server-side role. The role shown after login must come from the backend profile, never from a browser selection or editable Supabase user metadata.

## Current baseline and gaps

- `/api/auth/bootstrap` provisions new accounts as `student` and does not trust a client-supplied role.
- `/api/admin/users` and `PATCH /api/admin/users/{user_id}` already exist and require the `admin` role. Updates are audited with before/after state.
- The current user list and update lookup are global rather than institution-scoped. The update request has no reason field, and the admin UI is not implemented.
- New accounts are currently attached to the first institution returned by the database. Institution selection and membership onboarding are not implemented.
- `scripts/set_user_role.py` is a bootstrap/operations path, not a substitute for a normal in-product admin workflow.

These gaps mean the existing endpoints should not be treated as a finished multi-institution administration system.

## Recommended MVP workflow

1. A user registers with any valid email address and is assigned `student` by the backend.
2. An institution administrator opens **People & access**, searches for the verified account, and reviews its name, email, current role, institution, and active status.
3. The administrator chooses a role from the defined role list and enters a required reason (for example, approved staff appointment or correction).
4. A confirmation step summarizes the target account, old role, new role, and impact before submission. The UI clearly distinguishes staff roles from student access.
5. The backend verifies the actor is an active administrator for that institution, verifies the target belongs to that institution, validates the requested role, applies the change, and writes an immutable audit event in the same transaction.
6. The user sees the new role after the next profile refresh. Every API request continues to authorize against the database, so changing a role in the browser cannot grant access.
7. Administrators can deactivate accounts. Deactivation and role changes are audited; the system prevents accidental removal or demotion of the last active institution administrator.

## Security and product rules

- No self-service role selection, self-promotion, client role metadata, or role encoded in a redirect/query string.
- Do not use email domain as proof of staff status. Institutional email can support identity matching, but role assignment requires an administrator's decision.
- Scope every admin list, detail, update, and audit query by the administrator's institution, derived from the authenticated server-side user—not a client-supplied institution ID.
- Keep an explicit permission matrix for the six roles (`student`, `educator`, `waste_staff`, `facilities_staff`, `management`, `admin`) and enforce it on the backend. The UI only reflects those permissions.
- Record actor, target, institution, action, previous/new role or status, reason, timestamp, and request ID. Never store passwords, tokens, or other secrets in audit details.
- Keep first-admin creation as a controlled, one-time operational bootstrap with a documented owner and audit trail; never expose it as public signup or a browser action.

## Before implementation

Confirm the institutional policy for who may be an `admin`, whether there may be multiple admins, how a first admin is approved, and whether staff-role assignments require an external approval reference. Confirm institution membership/onboarding before implementing tenant-scoped administration. Until those decisions and membership data exist, keep role changes limited to the current trusted bootstrap/admin operations path.

## Acceptance criteria for a future implementation

- A student cannot obtain staff or admin permissions by modifying browser state, signup metadata, API payloads, or email domain.
- An institution admin cannot list or modify users in another institution; cross-institution attempts return `403` or `404` without leaking user details.
- Role/status changes require an explicit reason, are confirmed in the UI, and create an immutable audit record with before/after values.
- The last active admin cannot be accidentally removed or demoted without an approved recovery path.
- Backend tests cover each allowed and denied transition, including self-promotion and cross-institution access.
