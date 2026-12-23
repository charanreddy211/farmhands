# Farmhands mobile E2E flows

These flows are intended for a development APK or a connected Android/iOS device. They use the stable `testID` hooks in the app for controls that have duplicate visible labels.

## Prerequisites

1. Build/install the development APK with `com.farmhands.app`.
2. Point the app at the test API and use test accounts that are already onboarded.
3. Seed one farmer and one farm-worker account. Set `WORKER_ID` to the worker UUID and `WORKER_NAME` to the displayed worker name.
4. Create a pending request before running the worker-accept or worker-decline flow, or run the farmer flow first and then run the worker flow.
5. Run with the development OTP accepted by the app:

```powershell
maestro test -e FARMER_PHONE=9999999999 -e WORKER_PHONE=9888888888 -e TRACTOR_PHONE=9777777777 -e TEST_OTP=123456 -e WORKER_ID=<worker-uuid> -e WORKER_NAME="Test Worker" maestro/farmer-labour-request.yaml
```

Maestro/device execution is intentionally separate from the local API scripts. The local scripts prove the server/database contract; these flows prove the native screen wiring and mobile state transitions.

## Flow coverage

| Flow | Covers |
| --- | --- |
| `farmer-labour-request.yaml` | Farmer sign-in, worker search, date/radius filters, worker selection, request form, review, send, success state |
| `worker-accept-request.yaml` | Worker sign-in, Requests tab, accept confirmation, accepted booking state |
| `worker-decline-request.yaml` | Worker sign-in, Requests tab, decline reason, decline confirmation, declined state |
| `tractor-online.yaml` | Tractor-driver sign-in, online toggle, request tab entry, booking acceptance |

The flows use prepared accounts because onboarding and place autocomplete depend on the environment and are better covered by the API fixture scripts plus a separate first-install smoke test.
