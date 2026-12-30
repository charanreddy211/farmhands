# Spray operator API

All routes require the existing bearer session. Assign the `sprayer` role through
`PATCH /users/:id` alongside any existing roles. Save home latitude and longitude
before making the operator available.

| Route | Result |
| --- | --- |
| `GET /spray/operator-profile` | Operator or null for an unconfigured sprayer |
| `PUT /spray/operator-profile` | Updated operator |
| `GET /spray/operator-home` | `{ profile, bookings }` for the signed-in sprayer |
| `GET /spray/operators` | `{ operators }` |
| `GET /spray/operators/:id` | Operator |
| `GET /spray/operators/:id/slots?date=YYYY-MM-DD` | `{ slots }` |
| `POST /spray/bookings` | Pending request with a temporary slot hold |
| `GET /spray/bookings` | `{ bookings }` for the signed-in farmer |
| `POST /spray/bookings/:id/cancel` | Cancelled booking, for either participant before the start |
| `POST /spray/bookings/:id/respond` | Updated booking, for the requested operator only |

Profile input contains `serviceRadiusKm`, `ratePerAcre`, `equipment` and
`available`. The account's saved home location supplies the operator's area and
coordinates. The legacy `area` input is accepted but ignored. Operator responses also contain `id`, `name`, `rating` and
`reviewCount`. Spray reviews are not yet supported, so rating is null and the
count is zero. Discovery accepts optional `latitude` and `longitude` together,
`radiusKm` and `date`. Coordinates filter by the operator's service radius;
the optional radius further limits the search. A date requires at least one
available slot.

Slots run hourly from 06:00 to 18:00 India time. Each slot has an ISO `id`,
`startAt`, `endAt` and `available`. Use the returned ID as `slotId` in the
booking body alongside `operatorId`, `areaAcres`,
`location: { address, latitude, longitude }`, `crop` and optional `notes`.
Send an `Idempotency-Key` header. Reusing the key with the same payload replays
the booking; a different payload or an occupied slot returns HTTP 409.

The operator responds with `{ "status": "accepted" }` or
`{ "status": "declined" }`. Acceptance changes the booking to `confirmed`.
Pending holds expire after 15 minutes or at the slot start, whichever comes
first. A decline, cancellation or expiry releases the hold. Repeating the same
decision returns the current booking. Conflicting or late decisions return 409.

Responses include `id`, `operatorId`, `farmerId`,
`farmerName`, `startAt`, `endAt`, `areaAcres`, `location`, `crop`, `notes`,
`ratePerAcre`, `expiresAt`, `respondedAt` and `status`. Status is one of
`pending`, `confirmed`, `declined`, `expired` or `cancelled`. Notifications
are written to the existing outbox in the same transaction as each transition.
The recurring expiry job also releases abandoned holds. Availability checks
ignore expired holds immediately, even before the job runs.
