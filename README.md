# PulseDesk

[Open the live dashboard](https://pulsedesk-appointment-queue.vercel.app)

PulseDesk runs a single appointment queue. Staff register a patient, call a number and mark the visit complete. Waiting-room screens receive live updates and can play a two-note chime. The app starts with an empty queue.

## Run locally

Use Node.js 22 or later and npm. From the project directory, run

```sh
npm ci
npm start
```

Open the [doctor dashboard](http://127.0.0.1:3000/) and select **Waiting room** to open the [display](http://127.0.0.1:3000/display) in another tab. Use additional tabs for more screens. No build step, database or external API key is needed. Stop the server with Ctrl+C.

The local server is for demonstration only. Use fictional patients only. The staff interface has no login, anyone who can reach the server can access its staff API, and data is stored in plain text. Keep the default loopback binding for local use.

## Try a visit

1. Sound starts on for every waiting-room display. If the browser asks for interaction, tap the screen once or press a key to allow audio. Use **Sound on** to mute just that display.
2. On the dashboard, select **Register patient**. Try `Ana Rao` and `+1 202 555 0103`. Enter a name up to 80 characters and a mobile number with 7–15 digits.
3. Register a second patient. Select **Call next** for the earliest waiting number or **Call** on a specific row. The display shows the current name and number. It lists up to four upcoming numbers without names.
4. Select **Call again** to repeat the chime. Refreshing restores the active visit silently and resets the sound preference to on.
5. Select **Complete**. The display clears the name and shows the latest completed number. Calling another person during a visit asks for confirmation before completing the current visit.
6. Use search, the status filters and the **…** menu to find a visit, edit details, return a patient to waiting or remove a record. Complete or return an active call before removing it.

## Download appointments

The dashboard saves each change automatically. Click **Download JSON** beside **Register patient** to save a copy named `appointments.json`. This exports all appointments in your current queue, including completed visits, regardless of the search or status filter. Removed records are excluded. The button becomes available after the first registration.

Each entry contains the displayed appointment number, name, mobile number, status and UTC timestamps for registration, calling and completion. Missing timestamps are `null`. The file contains contact details. Keep it private and out of version control. The waiting-room display has no download control.

## Hosting on Vercel

Deploy the project root using the included `vercel.json`. The build copies the frontend into `dist/` and swaps in the hosted transport. The local server and its WebSocket implementation are unchanged. Use fictional details in both modes.

- **Browser demo** is the default on Vercel. Open the dashboard and click **Waiting room** in the same browser profile. A Node function processes each change using KeshavSoft in an isolated temporary directory. The browser persists the JSON and broadcasts updates across tabs. Clearing site data or switching origins or browsers gives you a different queue. The demo sends the queue to the function for processing.
- **Private storage** is optional. Connect a private Vercel Blob store to the project with the standard `BLOB_READ_WRITE_TOKEN` environment variable, then redeploy. Each staff browser has an independent random key. Open **Waiting room** and share its full URL only with authorized displays. The display key grants read access to the reduced queue. Remote displays refresh every three seconds while visible. Server writes check the previous ETag to avoid overwriting simultaneous edits. This mode starts a new queue. Browser demo records are not migrated.
- **Limits** include 500 registrations per hosted queue. The demo has no user accounts or clinical security controls. Do not use it for medical records.

The hosted API accepts JSON POST requests at `/api/queue` with an `X-Queue-Key` header. It uses the same queue logic as the local HTTP API below. The tests exercise both browser-backed storage and a simulated private store.

## Screenshots

Both screenshots use fictional data.

### Registration and doctor dashboard

![Doctor dashboard showing one active visit, five waiting and two completed](screenshots/doctor.png)

### Waiting-room display

![Waiting room serving A003 with four upcoming appointment numbers](screenshots/display.png)

## Architecture

- **server.js** uses Node's HTTP server for the two pages, a fixed list of static files and the JSON API. It upgrades WebSocket connections on `/live/desk` and `/live/display`. Each connection starts with the latest snapshot. The server broadcasts again after each successful change.
- **queue.js** validates input and uses one KeshavSoft store bound to `appointments`. It serializes the status check, write, read and broadcast. Each registration gets a UUID plus the library's sequential token and timestamp. The browser renders token 1 as A001. Two registrations in the same millisecond still have separate IDs.
- **public/** contains plain HTML, CSS and JavaScript. The desk sends HTTP mutations, and both pages render WebSocket snapshots. The display receives only the current name, number, status and call ID, upcoming numbers and latest completed number and status. A new call ID triggers a chime when the browser allows audio and the display is unmuted. Each display reconnects automatically. A refresh or unrelated registration does not replay the current call.
- **data/appointments.json** is created on the first registration and reloaded at startup. Removing a record replaces it with its ID, token number and a deletion flag. This erases patient details and prevents number reuse. Numbers continue across restarts. The data file is ignored by Git. Use one Node process per file. This small-file store rewrites the array on changes and has no cross-process locking.

### HTTP API

Send request bodies as JSON with the `Content-Type` header set to `application/json`.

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

Run `npm test` to start isolated HTTP servers and WebSocket clients against temporary directories. The tests cover parallel registrations, restart recovery, invalid input, editing, removal, two displays, repeated calls, stale actions and the single-active-visit rule. They do not touch your queue.

- If port 3000 is in use, set the `PORT` environment variable before starting. Use the same port on both screens. The optional `DATA_DIR` variable selects a different writable folder. The default `HOST` is 127.0.0.1.
- If a screen says **Reconnecting**, verify that the server is running and any reverse proxy forwards WebSocket upgrades. Check the browser Network panel for a 101 response on the live connection.
- If the queue loads but there is no audio, tap the display background once, check that the control reads **Sound on**, and check the tab and device volume. Missed chimes are not replayed.
- If startup reports a JSON error, stop the server, back up the file and restore a valid JSON array before restarting.
