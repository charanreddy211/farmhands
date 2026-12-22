# Farmhands implementation checklist

This checklist tracks the cross-role product, UX, validation, and visual work. A checked item means it is implemented in the current branch and has passed the TypeScript checks; it does not replace device tap-through testing.

## Foundation

- [x] Shared theme tokens in `theme.ts`
- [x] Shared buttons, fields, cards, dialogs, notices, empty states, and icon buttons in `components/ui.tsx`
- [x] Branded confirmation modal instead of native JavaScript alerts
- [x] Offline/auth request timeout and retry copy
- [ ] Migrate every screen-specific style to theme tokens
- [ ] Standardise pressed, disabled, loading, and accessibility feedback on every interactive control

## Farmer

- [x] Worker search with date, farm, distance, skill, rating, and availability filters
- [x] Worker request form and review step
- [x] Booking list, cancellation, chat, rating, saved workers, updates, and profile routes
- [x] Tractor search radius and approximate nearby-provider map
- [x] Show approximate available labour groups on the pre-search/results map
- [x] Open a saved worker profile directly from Saved workers
- [x] Add a direct re-request/hire action from Saved workers
- [x] Make “Workers hired” a unique-worker metric instead of booking people count
- [x] Finalise expired “Today” filter behaviour after the same-day cutoff

## Labour

- [x] Worker profile, skills, rates, travel radius, availability calendar, requests, bookings, groups, reviews, support, and settings routes
- [x] Convert profile save validation to field-local errors
- [x] Show a visible warning when saved group data cannot be loaded
- [ ] Add complete accept/decline/cancel/rate/chat flow testing on device

## Tractor driver

- [x] Tractor profile, online status, schedule, radius, attachments, requests, booking progress, and live-location routes
- [x] Driver licence and ID-proof steps removed from the tractor profile flow
- [x] Convert tractor profile validation and job-flow errors to field-local errors
- [ ] Complete native Android map/live-location testing

## Notifications and support

- [x] Expo push token registration and booking/request notification routing
- [x] In-app updates screen and unread count
- [x] Local notification preference controls and phone-settings fallback
- [x] Add server-side delivery for saved-worker and saved-search availability alerts with de-duplication
- [x] Add an in-app support ticket/history flow
- [x] Add a clear support fallback when no mail app is installed

## Language and content

- [ ] Add Telugu translations for all user-facing strings
- [ ] Replace remaining long mobile headings and duplicated instructional text
- [ ] Standardise empty, error, confirmation, and success copy across all roles

## Verification

- [x] Frontend TypeScript check
- [x] Backend TypeScript check
- [x] `git diff --check`
- [x] CI release gates run API regression, readiness, and PostgreSQL search plans
- [x] CI runs read-only `EXPLAIN` and `EXPLAIN ANALYZE` search checks
- [ ] Farmer accept flow
- [ ] Farmer decline flow
- [ ] Farmer cancellation and retry flow
- [ ] Labour availability and calendar flow
- [ ] Labour group flow
- [ ] Tractor accept/decline/progress flow
- [ ] Ratings and review persistence for both sides
- [ ] Offline/server-down flow on login and every network action
- [ ] Android back button and browser back navigation
- [ ] Small-screen visual pass at 320–393 px
