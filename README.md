# PulseDesk

[Open the live dashboard](https://pulsedesk-appointment-queue.vercel.app)

Sign in with the same staff account on a phone, tablet or computer to see and manage one appointment queue. Register a patient, call a number and mark the visit complete. Both the dashboard and the waiting-room display play a two-note chime for calls and recalls.

This project is a demonstration. Use fictional patients only. A shared staff account does not provide individual access controls or an audit trail for clinical use.

## Run locally

Use Node.js 22 or later and npm. From the project directory, run

```sh
npm ci
npm start
```

Open the [doctor dashboard](http://127.0.0.1:3000/) and use the username and randomly generated password printed in the terminal. These local credentials change on restart unless you set `PULSE_AUTH`. Your local queue stays in the data directory. The hosted queue is separate. Keep the local server on its default loopback address and use the HTTPS dashboard for multiple devices. Stop the local server with Ctrl+C.

Select **Waiting room** for a read-only display. Anyone with the complete display link can see the active name and ticket, upcoming numbers and most recently completed ticket. Share it only with authorized displays. The link keeps working after staff sign out.

## Try a visit

1. Sound starts on. On a phone, tap **Test sound** once after opening each screen. Turn up media volume and keep that tab in the foreground with the phone unlocked. Tap **Sound on** to mute that tab. These are in-page chimes, so a background or locked phone may miss calls.
2. On the dashboard, select **Register patient**. Try `Ana Rao` and `+1 202 555 0103`. Enter a name up to 80 characters and a mobile number with 7–15 digits.
3. Register a second patient. Select **Call next** for the earliest waiting number or **Call** on a specific row. The display shows the current name and number. It lists up to four upcoming numbers without names.
4. Select **Call again** to repeat the chime. Refreshing restores the active visit silently and resets the sound preference to on.
5. Select **Complete**. The display clears the name and shows the latest completed number. Calling another person during a visit asks for confirmation before completing the current visit.
6. Use search, the status filters and the **…** menu to find a visit, edit details, return a patient to waiting or remove a record. Complete or return an active call before removing it.

## Download appointments

The dashboard saves each change automatically. Click **Download JSON** beside **Register patient** to save a copy named `appointments.json`. This exports all appointments in your current queue, including completed visits, regardless of the search or status filter. Removed records are excluded. The button becomes available after the first registration.

Each entry contains the displayed appointment number, name, mobile number, status and UTC timestamps for registration, calling and completion. Missing timestamps are `null`. The file contains contact details. Keep it private and out of version control. The waiting-room display has no download control.

## Hosting on Vercel

The hosted version requires a private Vercel Blob store and a staff account. For a **new installation**, run `npm ci` and generate fresh credentials in a private terminal.

```sh
node --input-type=module -e "
import { makeAccount } from './auth.js'
import { randomBytes } from 'node:crypto'
const password = randomBytes(16).toString('base64url')
console.log('Username', 'clinic', 'Password', password)
console.log(JSON.stringify(makeAccount('clinic', password)))
"
```

1. Save the username and password in a password manager. Set the JSON line as the sensitive environment variable `PULSE_AUTH`. Keep the configuration private and out of Git. It holds a salted scrypt verifier and a secret for signing sessions and deriving the storage path. Preserve that secret on redeploys. Replacing it starts a different queue and changes the display link.
2. Connect a private Blob store so the project has `BLOB_READ_WRITE_TOKEN`. Deploy the project root with the included `vercel.json`. The build copies the frontend to `dist/` and installs the hosted transport.
3. Use the same HTTPS URL and staff credentials on every device. Sign-in lasts 12 hours. If the earlier hosted version stored appointments for this browser, select **Import appointments** on that original browser and confirm. The import skips removed and previously imported records, returns active calls to waiting and assigns new numbers if needed. Generate a new **Waiting room** link for displays.

The hosted client uses JSON POST requests to `/api/session` and `/api/queue`. Staff requests require a signed, HttpOnly session cookie. A display key grants read-only access to the reduced display. Visible screens refresh about every 2.5 seconds. Writes use conditional updates to detect competing edits. Each hosted queue supports 500 registrations, including reserved numbers from removed records.

## Screenshots

### Staff sign-in

![Staff sign-in form](screenshots/login.png)

### Registration and doctor dashboard

![Doctor dashboard showing one active visit, five waiting and two completed](screenshots/doctor.png)

### Waiting-room display

![Waiting room serving A003 with four upcoming appointment numbers](screenshots/display.png)

## Architecture

- **server.js** uses Node's HTTP server for the two pages, a fixed list of static files and the JSON API. It upgrades WebSocket connections on `/live/desk` and `/live/display`. Each connection starts with the latest snapshot. The server broadcasts again after each successful change.
- **queue.js** validates input and uses one KeshavSoft store bound to `appointments`. It serializes the status check, write, read and broadcast. Each registration gets a UUID plus the library's sequential token and timestamp. The browser renders token 1 as A001. Two registrations in the same millisecond still have separate IDs.
- **public/** contains plain HTML, CSS and JavaScript. The desk sends HTTP mutations, and both pages render WebSocket snapshots. The display receives only the current name, number, status and call ID, upcoming numbers and latest completed number and status. A new call ID triggers a chime when the browser allows audio and the display is unmuted. Each display reconnects automatically. A refresh or unrelated registration does not replay the current call.
- **data/appointments.json** is created on the first registration and reloaded at startup. Removing a record replaces it with its ID, token number and a deletion flag. This erases patient details and prevents number reuse. Numbers continue across restarts. The data file is ignored by Git. Use one Node process per file. This small-file store rewrites the array on changes and has no cross-process locking.

### Local HTTP API

Sign in first with a POST to `/api/session` containing `action` set to `login`, `username` and `password`. Include the resulting cookie when calling the API. Send request bodies as JSON with the `Content-Type` header set to `application/json`.

| Method and path | Purpose |
| --- | --- |
| GET /api/appointments | Fetch all current staff records. |
| POST /api/appointments | Register with `name` and `mobile`. Returns the created record with HTTP 201. |
| PATCH /api/appointments/:id | Edit both contact fields or send `status` as Waiting, Called or Completed. |
| DELETE /api/appointments/:id | Remove a waiting or completed record. |
| GET /api/display | Inspect the reduced waiting-room snapshot. |

For a recall or handoff, the desk sends the current appointment's ID as `previousId` with the Called request. A stale request gets HTTP 409. On a handoff, one `updateMany` operation completes the prior visit and marks the selected visit Called.

## Libraries and references

| Source | How PulseDesk uses it |
| --- | --- |
| [KeshavSoft json-file-operations-store](https://github.com/keshavsoft/json-file-operations-store) · npm 3.0.0 | Configures the JSON data directory and exposes readAll, appendWithTSToken, updateById, updateMany and replaceById. |
| [KeshavSoft read](https://github.com/keshavsoft/json-file-operations-read), [create](https://github.com/keshavsoft/json-file-operations-create), [update](https://github.com/keshavsoft/json-file-operations-update), [delete](https://github.com/keshavsoft/json-file-operations-delete) | The store installs these modules transitively. The first three perform the file operations above. Physical deletion is unused so issued numbers stay reserved. |
| [KeshavSoft ws-primitive-bindings](https://github.com/keshavsoft/ws-primitive-bindings/blob/1fde741aa49a66f0380f89b2930132b013048e3b/docs/dist/v1/min.js) · v1.0.0 | The browser bundle is included locally in public/vendor/ws-bindings.js. Its bindWs function routes state messages and disconnects to the handlers in transport.js. |
| [KeshavSoft json-file-crud](https://github.com/keshavsoft/json-file-crud) | Reference for configuring a reusable store and binding a named resource. |
| [@vercel/blob](https://vercel.com/docs/vercel-blob) · npm 3.0.0 | Reads and conditionally updates private JSON files when a Vercel store is connected. |
| [ws](https://github.com/websockets/ws) · npm 8.23.4 | Provides the Node WebSocket server, HTTP upgrade handling, ping and pong. The KeshavSoft bindings handle browser events. |
| [DM Sans](https://github.com/googlefonts/dm-fonts) | Locally served variable font from Fontsource. The SIL Open Font License is included in public/vendor. |

## Tests and troubleshooting

Run `npm test` to start isolated HTTP servers and WebSocket clients against temporary directories. The tests cover separate staff sessions, display permissions, previous queue imports, parallel registrations, restart recovery, invalid input, editing, removal, two displays, repeated calls, stale actions and the single-active-visit rule. They do not touch your queue.

- If port 3000 is in use, set the `PORT` environment variable before starting. Use the same port on both screens. The optional `DATA_DIR` variable selects a different writable folder. The default `HOST` is 127.0.0.1.
- If a screen says **Reconnecting**, verify that the server is running and any reverse proxy forwards WebSocket upgrades. Check the browser Network panel for a 101 response on the live connection.
- If the queue loads but there is no audio, tap **Test sound** in the current tab and check your device’s media volume and audio output. Browsers may require a fresh tap after reopening a page. Refreshing the page does not replay a call.
- If startup reports a JSON error, stop the server, back up the file and restore a valid JSON array before restarting.
