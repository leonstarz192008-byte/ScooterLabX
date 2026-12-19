# SCOOTERLAB X — Firestore Security Specification

## Scope & Master Source of Truth
- **Database purpose**: Global unique user counter shared across Web, PWA, and Android APK installs. No login wall is forced on players.
- **Master source of truth**: `/stats/global` paired atomically with write-once sentinel docs at `/devices/{deviceId}`.
- **No PII**: Neither collection stores emails, names, phone numbers, IPs, or auth credentials. `deviceId` is a random client-generated UUID (`^[a-zA-Z0-9_-]{8,64}$`).

## Data Invariants
1. **Default deny**: All unmatched paths are denied read and write (`match /{document=**}`).
2. **Singleton counter**: Only `/stats/global` may be read (`get`), created, or updated; `list` and `delete` are forbidden.
3. **Exact +1 monotonic increment**: Creating `/stats/global` must start at `totalUsers == 1`. Updating `/stats/global` must increment `totalUsers` by exact `+1`, stay within `[1, 100000000]`, and only touch `['totalUsers', 'lastDeviceId', 'updatedAt']`.
4. **Two-way atomic sync (`existsAfter`/`getAfter`)**: Every create/update of `/stats/global` requires a brand-new `/devices/{lastDeviceId}` created in the exact same transaction/batch. Every `/devices/{deviceId}` create requires `/stats/global` to match `lastDeviceId == deviceId` and advance by exact `+1`.
5. **Write-once device sentinels**: `/devices/{deviceId}` cannot be read (`get` or `list`), updated, or deleted by any client.
6. **Strict schema & temporal integrity**: No shadow fields (`hasAll` + `hasOnly`), regex & size bounds on all IDs/strings, and server timestamps strictly equal to `request.time`.

## The "Dirty Dozen" Adversarial Payloads
1. **Jump counter by +100**: `UPDATE /stats/global { totalUsers: existing + 100, lastDeviceId: 'new-dev-1234', updatedAt: serverTimestamp() }` -> `PERMISSION_DENIED`.
2. **Decrement counter**: `UPDATE /stats/global { totalUsers: existing - 1, lastDeviceId: 'new-dev-1234', updatedAt: serverTimestamp() }` -> `PERMISSION_DENIED`.
3. **Increment without atomic device sentinel**: `UPDATE /stats/global { totalUsers: existing + 1, lastDeviceId: 'uncreated-1234', updatedAt: serverTimestamp() }` -> `PERMISSION_DENIED`.
4. **Replay already-used deviceId**: Re-running batch with existing `devices/device-11111111` -> `PERMISSION_DENIED`.
5. **Shadow / ghost field on stats**: `UPDATE /stats/global { totalUsers: existing + 1, lastDeviceId: 'new-dev-1234', updatedAt: serverTimestamp(), admin: true }` -> `PERMISSION_DENIED`.
6. **Spoofed client timestamp on stats**: `UPDATE /stats/global { totalUsers: existing + 1, lastDeviceId: 'new-dev-1234', updatedAt: '2020-01-01T00:00:00Z' }` -> `PERMISSION_DENIED`.
7. **List / scrape devices**: `LIST /devices` -> `PERMISSION_DENIED`.
8. **Read individual device doc**: `GET /devices/device-11111111` -> `PERMISSION_DENIED`.
9. **Delete global counter**: `DELETE /stats/global` -> `PERMISSION_DENIED`.
10. **Create stats doc at arbitrary ID**: `CREATE /stats/fake { totalUsers: 1, lastDeviceId: 'new-dev-1234', updatedAt: serverTimestamp() }` -> `PERMISSION_DENIED`.
11. **Value poisoning on `lastDeviceId`**: `UPDATE /stats/global { totalUsers: existing + 1, lastDeviceId: 'a'.repeat(1500), updatedAt: serverTimestamp() }` -> `PERMISSION_DENIED`.
12. **Overwrite device doc / shadow field**: `UPDATE /devices/device-11111111 { id: 'device-11111111', createdAt: serverTimestamp(), extra: true }` -> `PERMISSION_DENIED`.

## Trade-off Note (No Auth Required)
Because SCOOTERLAB X counts anonymous web/PWA/APK visitors without requiring login, rules intentionally permit unauthenticated clients to perform one atomic `(device create + stats +1)` transaction. A determined attacker scripting unlimited fresh random UUIDs could still inflate the count without App Check or server-side authentication.
