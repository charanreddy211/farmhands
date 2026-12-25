# Farmhands

A cross-platform Expo app for connecting farmers with available labour groups.

## Run

```bash
nvm use 24.21.0
npm install
npm run start
```

Use the project-local Expo CLI through the npm scripts above. Do not run the deprecated global `expo-cli` command; it is not compatible with Node 24.

Both the Expo frontend and NestJS backend require Node.js 24. The frontend uses Expo SDK 51 with React Native 0.74, a stable SDK line compatible with this project. After installing Node, reopen VS Code so its terminal sees the new PATH.

Then press `a` for Android, `i` for iOS, or `w` for web. iOS builds require macOS/Xcode; Android runs through an emulator or Expo Go.

## Backend

The backend is a NestJS API in `backend/` backed by PostgreSQL. Start the database from the workspace root, then start the API:

```bash
docker compose up -d postgres
cd backend
nvm use 24
npm install
npm run start:dev
```

The backend uses `USE_LOCAL_SERVICES` to select its database. It defaults to local PostgreSQL in development and to `DATABASE_URL` in non-local environments; set `USE_LOCAL_SERVICES=false` explicitly on staging and production. The app uses `EXPO_PUBLIC_API_URL` when configured, otherwise it defaults to `http://localhost:3000/api` in development and the Render API in production. For local backend development, PostgreSQL defaults to `127.0.0.1:5432` with database/user/password `farmhands` (override with `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, or `DB_DATABASE`). For staging and production, set `NODE_ENV` and configure `DATABASE_URL` in the backend hosting service (for example, Render's environment settings) with your Neon PostgreSQL connection string. Use Neon’s pooled connection string with SSL enabled. Local disposable services may synchronize; staging and production run reviewed TypeORM migrations on startup and do not synchronize. Keep the connection string private, and rotate its password if it has been shared.

## Quality and scaling checks

Run the same release gates locally that run in GitHub Actions:

```bash
npm run test:ci
cd backend
npm run test:ci
```

### System design roadmap — Step 11: testing and release gates

This topic turns system-design assumptions into repeatable evidence before a release. Farmhands now checks the Expo typecheck, offline recovery, web export, NestJS build, isolated cross-role API flows, operational readiness, and PostgreSQL search plans in CI. The search-plan gate runs both `EXPLAIN` and read-only `EXPLAIN ANALYZE`, so a future query or index change is visible before it becomes a production performance regression. Step 12 is scaling and evolution: use these measured plans and bounded API responses to decide when PostGIS, Redis, a queue worker, caching, or a read model is justified.

The backend API suite creates isolated farmer, labour, tractor-driver, and outsider accounts, exercises the cross-role booking lifecycle, and removes its temporary records. To inspect PostgreSQL plans without changing data, start PostgreSQL and run `npm run benchmark:search`; set `FARMHANDS_EXPLAIN_ANALYZE=true` with production-like staging data when measured execution time is needed. Worker search has a 5,000-candidate safety ceiling and reports `searchTruncated`, so the next scale step can move to PostGIS or a dedicated search read model without silently returning an unbounded response.

Requests are stored in PostgreSQL and loaded from the API when the Home screen opens. For Expo Go on a physical device, set `EXPO_PUBLIC_API_URL` to the computer's LAN address (for example, `http://192.168.1.20:3000/api`); `localhost` refers to the device itself.

Expo push notifications are sent for new work requests, worker acceptances and declines, and booking cancellations. Device tokens are stored in PostgreSQL and the token-table migration runs automatically on production startup. Test on a physical Android or iOS device with a native development/production build. Configure Android FCM v1 and iOS APNs credentials in EAS for the platforms you ship; the backend can use an optional `EXPO_ACCESS_TOKEN` environment variable when Expo push access is enabled for the project. Notification permission must be granted on the device.

Farmer and worker locations are selected by searching Google Places suggestions; selecting a location saves its display name and coordinates. The current-location button also reverse-geocodes GPS coordinates, so the backend key must have the Geocoding API enabled in addition to Places API and Routes API. Worker search, travel-radius filtering, and worker-to-farm request distances use Google Routes driving distances when available, and clearly labelled approximate straight-line distances when Routes is unavailable. Set `GOOGLE_MAPS_API_KEY` only on the backend (locally in the backend environment, and in the backend host's environment settings). Enable Google Maps Platform's Places API, Geocoding API, and Routes API, configure billing, and restrict the key to those APIs and the backend server. Do not put this key in the Expo app; Places, geocoding, and route-matrix requests can incur charges.

The farmer tractor-search screen shows a privacy-preserving schematic map: driver markers are approximate, snapped to a coarse grid, and do not expose drivers' exact GPS coordinates. This view needs no additional map API. For real Google map tiles on web and native apps, separately enable the Maps JavaScript API and Maps SDK for Android/iOS, then configure a client key restricted to the app; do not reuse the backend-only key.

### Farm pin map on web

The web farm editor uses MapLibre GL JS with the free OpenFreeMap Liberty style. It supports panning, zooming, tapping and dragging the field pin. No Google Maps JavaScript key is required. OpenFreeMap provides vector maps, so field boundaries and village labels depend on OpenStreetMap coverage. It does not provide satellite photographs. If the main map cannot load, the editor tries the OpenStreetMap raster map and offers a retry. Both services require internet access.

The web editor defaults to a Satellite / Map switch. The free satellite layer uses [EOxCloudless 2016](https://cloudless.eox.at/documentation/faq), available under CC BY 4.0 with attribution and reasonable traffic. It is approximately 10 m resolution and may be blurry when zoomed into individual fields. Village labels come from OpenFreeMap. Public tile services have no uptime guarantee.

For higher-detail imagery, optionally create an ArcGIS Location Platform API token with basemap access and restrict it to your app origins. Set `EXPO_PUBLIC_ARCGIS_IMAGERY_TOKEN=your_restricted_token` in the root `.env` or web build environment. ArcGIS imagery has its own licensing and usage pricing. Check your account limits before production. Restart Expo with `npx expo start --clear` after changing environment variables. See the [Esri imagery documentation](https://developers.arcgis.com/maplibre-gl-js/maps/raster-tile-basemaps/display-multiple-basemap-layers/).

The native farm editor uses the existing Google native map SDK and offers a satellite toggle. Its native SDK configuration remains necessary. Location search and reverse geocoding still use the backend `GOOGLE_MAPS_API_KEY`.

Tractor drivers can set daily online hours, travel time between jobs, and a repair mode from My schedule. These settings are saved on the profile; search and offer creation honor the online hours and travel buffer, and repair mode hides the driver from farmer search and turns online status off.

Tractor requests are dispatched one driver at a time in nearest-first search order. Each driver gets a limited time; a decline or timeout advances the offer to the next queued driver, and the farmer can cancel the queue while it is open. The driver updates the accepted booking through accepted, on-the-way, arrived, working, and done stages. Exact farm coordinates and the live driver pin are available only to the two parties after acceptance. Cancellation reasons and timestamps are stored; a reliability-score penalty is not calculated by the current backend.

Profile and request photos can be selected from the device and are stored in the private `backend/private-media/` area. New uploads are returned through short-lived HMAC-signed `/api/media/...` URLs and are limited to JPEG, PNG, WebP, or HEIC files up to 5 MB. Set `MEDIA_SIGNING_SECRET` and keep private media on persistent storage; for production, replace the local media adapter with private object storage before using multiple API instances. Legacy files under `backend/uploads/` remain only for migration compatibility.

Uploads also validate the file signature and image dimensions, reject multipart abuse, and are rate-limited separately from normal API traffic. The API returns `X-RateLimit-*` headers and HTTP 429 with `Retry-After` when a client exceeds its configured budget. The current limiter is process-local; production multi-instance deployments should move the counters to Redis or another shared store.

The Find Workers screen loads labour profiles from PostgreSQL through the workers API. Worker profiles are users with the `labour` role; search exposes display name, labour area, skills, daily rate, travel radius, date availability, driving distance, and review aggregates, never phone number or home address. Workers select their work area by searching Places; farmers select a search location or use a saved farm location for driving-distance filtering. Labour request details show worker-to-farm driving distance when both saved locations have coordinates. Labour setup, skills, and date-specific availability are persisted on the user profile. For each available date, workers choose between themselves and the roster members marked ready; accepting a farmer's request uses that saved headcount, capped at the farmer's remaining need. Farmers can rate workers, and workers can rate farmers, once per completed booking after 5 a.m. India time the day after the work ends. In-app feedback reminders appear for both parties until they submit feedback. My workers combines saved profiles with completed/confirmed booking history. Saved search alerts are evaluated against current worker availability in the Alerts screen; per-worker availability notification preferences are persisted, but background push/SMS for saved-search matches is not configured. No sample workers or reviews are inserted.

Implementation progress: **7 of 7 planned screen groups are implemented.** The final group adds role selection and first-run farmer setup (#01–04/#16/#23/#25), persisted English/Telugu preference, farmer and labour profile polish with sign-out confirmation (#27–28), saved worker-search recovery when offline (#37), and persisted labour group rosters (#42). Group size is returned from the worker API, participates in farmer worker selection and request capacity, is counted in bookings, and is used for attendance reviews. Earlier groups cover labour setup/profile/availability (#24/#21/#41/#20); farmer worker search and selection (#05/#33/#07/#08/#06); request creation (#34/#09/#10); labour request inbox and responses (#18/#38/#19/#40); booking lifecycle (#11–14/#30–32/#36/#39); and ratings, saved workers, and alerts (#15/#35/#17/#29). Worker, roster, availability, review, alert, request, booking, and profile data are backend-backed; no sample records were added.

The onboarding, group, language, farmer-review, tractor-schedule, and tractor-offer-lifecycle migrations (`1761331800000`, `1761331900000`, `1761332000000`, `1794421000000`, `1796783000000`, and `1796784000000`) are added but have not been applied to a live PostgreSQL database. English and Telugu language preferences are persisted, but the full interface is not translated yet. Farmer and worker locations are set by searching and selecting a place; location permissions are not required. Offline fallback is limited to previously loaded worker searches with the exact same filters and does not permit creating requests or alerts while offline. Group roster names are user-entered and are not linked to independently verified accounts or invitations.

The first login flow is mobile OTP. Enter any non-empty OTP during development; the phone number is stored as a user in PostgreSQL. OTP validation must be replaced with a real SMS provider before production.

API routes:

- `GET /api/workers?from=YYYY-MM-DD&to=YYYY-MM-DD` (database-backed worker/tractor search; optional latitude/longitude, maxDistanceKm, minRating, skill, query, farmerId, workedWithMe, serviceType, tractorMode, durationHours, and startAt filters; supports bounded `page`/`pageSize` pagination with `hasMore`)
- `POST /api/workers/alerts` (save a farmer's worker search criteria; saved-search alerts are in-app only)
- `GET /api/workers/:farmerId/alerts` (booking/request events, feedback reminders, and saved searches with currently available matches)
- `POST /api/workers/reviews` and `GET /api/workers/reviews/:requestId/:workerId?farmerId=:id` (submit/query one rating per completed booking, including attendance and tags)
- `POST /api/workers/farmer-reviews`, `GET /api/workers/farmer-reviews/booking/:requestId/:workerId?workerId=:id`, and `GET /api/workers/farmer-reviews/:farmerId/summary` (workers rate farmers; public farmer ratings; feedback becomes available at 5 a.m. India time the day after work ends)
- `GET /api/workers/:farmerId/saved?freeToday=true` (saved and previously booked workers, optionally filtered to those free today)
- `PUT /api/workers/:farmerId/saved/:workerId`, `PATCH /api/workers/:farmerId/saved/:workerId/alerts`, and `DELETE /api/workers/:farmerId/saved/:workerId` (save workers, set availability alert preference, and remove saved workers)
- `GET /api/groups/:leaderId` and `PUT /api/groups/:leaderId` (load and persist a labour group name and roster)
- `GET /api/requests?status=open`
- `GET /api/requests/options?farmerId=:id` (work skills, farm crops, and farm locations from PostgreSQL)
- `POST /api/requests` (persists work, crop, farm, schedule, pay, image URL, farmer ID, and selected worker IDs)
- `GET /api/requests/worker/:workerId?bucket=new|accepted|past` (requests assigned to the worker, with farmer identity and request details)
- `POST /api/requests/:requestId/respond` (persist a worker's accept/decline response and decline reason)
- `GET /api/requests/bookings/:userId?role=farmer|labour&bucket=upcoming|pending|past` (participant bookings and incoming worker replies)
- `GET /api/requests/bookings/:requestId/:workerId?userId=:id` (booking details and participant-only contact information)
- `POST /api/requests/bookings/:requestId/:workerId/cancel` (cancel a confirmed booking)
- `POST /api/requests/bookings/:requestId/:workerId/progress` (advance an accepted tractor job through its driver-reported progress stages)
- `POST /api/notifications/:userId/push-token` and `DELETE /api/notifications/:userId/push-token` (register or remove this device's Expo push token)
- `POST /api/requests/:requestId/cancel` and `POST /api/requests/:requestId/repeat` (close an open request or resend an expired/cancelled request)
- `POST /api/requests/image` (upload a request crop photo; JPEG, PNG, WebP, or HEIC, up to 5 MB)
- `POST /api/auth/request-otp`
- `POST /api/auth/verify-otp`
- `GET /api/users/:id`
- `POST /api/users/:id/profile-image` (upload a profile photo; JPEG, PNG, WebP, or HEIC, up to 5 MB)
- `PATCH /api/users/:id` (profile details, onboarding completion, preferred language, roles, labour skills/area/daily rate/travel radius/location coordinates/today and date-specific availability, and agricultural locations; each location may store a Google Maps URL)
- Place search uses the Google Places API and requires a backend `GOOGLE_MAPS_API_KEY`:
- `GET /api/places/autocomplete?input=...`
- `GET /api/places/:placeId`
- `GET /api/places/reverse-geocode?latitude=...&longitude=...` (requires the Google Geocoding API on the backend key)

Worker search and worker-request distances use the Google Routes API route matrix with the same backend key. If a route-matrix request fails, the backend logs the failure and returns a cached-for-five-minutes straight-line estimate, marked as approximate in the API and UI. Distance filters use that estimate until driving distances are available again.

The backend currently uses PostgreSQL through TypeORM. Request recipients have per-worker response state in `request_recipients`; migrations backfill recipients from existing request worker IDs and create booking records, request expiry, cancellation metadata, booking-linked rating fields, saved workers, onboarding fields, labour groups, group booking counts, farmer reviews, and Expo push tokens. Application management, messaging, and background push/SMS delivery for saved-search matches are not implemented. Feedback reminders are in-app only and appear when the app refreshes after their due time. The current development OTP token is not production authentication; worker/farmer endpoints use profile IDs supplied by the app and require proper authorization before deployment.

## Mobile tractor map

The mobile booking view uses Google Maps with tractor and farmland markers and the road route from the backend. The farmer can pan, zoom, or tap Show route to fit both locations.

The displayed driving time is a Google driving estimate, not a tractor-specific ETA; the tractor may take longer. The route and estimate are unavailable when a fresh location or route is unavailable.

Driver location updates use foreground tracking: the driver must keep Farmhands open while travelling. Updates may stop when the app is backgrounded, including when opening external navigation.

Expo Go includes react-native-maps for testing. For a standalone or development build, enable the Maps SDK for each platform, configure app-restricted keys in the build configuration, and rebuild.
In Expo SDK 51 the fields are expo.android.config.googleMaps.apiKey and expo.ios.config.googleMapsApiKey. Restrict Android keys to the package and signing certificate, and iOS keys to the bundle identifier. Do not reuse the backend Routes key.

See https://docs.expo.dev/versions/latest/sdk/map-view/ for platform setup. The backend Routes API remains separately configured and billed.
