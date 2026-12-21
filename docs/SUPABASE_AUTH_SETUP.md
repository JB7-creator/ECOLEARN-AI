# Supabase Auth Setup for EcoLearn AI

The frontend now sends email sign-up and resend-confirmation links to the current app origin. For those links to work, configure that origin in the Supabase project as well.

## Project checklist

1. In **Authentication → URL Configuration**, set **Site URL** to the deployed frontend origin. Add the exact local development origin(s) and production origin under **Redirect URLs**. Do not rely on an unapproved redirect; Supabase falls back to the configured Site URL when a requested redirect is not allowed.
2. In **Authentication → Providers → Email**, make sure email/password sign-up is enabled and choose the intended email-confirmation policy.
3. If the confirmation email template has been customized, verify it preserves Supabase's confirmation URL and honors the requested redirect. A template hard-coded to an old site URL can override the app's redirect behavior.
4. Configure a verified sender and SMTP delivery suitable for the intended audience. A frontend cannot fix missing or undelivered email caused by provider, sender, rate-limit, or deliverability settings.
5. After changing settings, create a test account with a non-`.ac.ke` address, confirm receipt, click the link, and verify that it returns to the expected EcoLearn origin and signs in. Check Supabase Auth logs and email delivery logs if any step fails.

## App behavior

- Signup and resend-confirmation requests set `emailRedirectTo` to `window.location.origin`.
- Email addresses are trimmed and lowercased by the frontend. The application code does not require an `.ac.ke` domain; configure email policies in Supabase to match the product's intended audience.
- With confirmation enabled, Supabase may return a user without a session until the email is confirmed. The app displays a confirmation message and offers a resend action.
- New accounts receive the requested non-privileged workspace role from signup metadata when valid, otherwise the backend-assigned `student` default. Email confirmation does not assign or elevate roles, and `admin` can never be self-selected.
