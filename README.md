# Bengaluru — The Living Atlas

A small full-stack community heritage atlas built with a modular browser frontend, a Node.js HTTP server, and Node's built-in SQLite database.

## Live site

Open the hosted atlas at [bengaluru-living-atlas.vercel.app](https://bengaluru-living-atlas.vercel.app/). The curator review page is at [bengaluru-living-atlas.vercel.app/curator.html](https://bengaluru-living-atlas.vercel.app/curator.html).

## Run locally

1. Install Node.js 24 or later if it is not already installed.
2. Open a terminal in this folder.
3. Set a private curator key and start the server:

   ```powershell
   $env:ATLAS_ADMIN_KEY = "choose-a-private-key"
   node .\server.mjs
   ```

4. Open `http://127.0.0.1:4173` in a browser.
5. Open `http://127.0.0.1:4173/curator.html` to review contribution suggestions using the same curator key.

No package installation is required. The first server start creates `data/heritage.sqlite` and loads the Bengaluru entries from `stories.json`.

## Backend routes

- `GET /api/stories` returns the atlas entries and approved community stories. Optional query parameters: `q`, `category`, and `area`.
- `GET /api/archive` returns only published community stories with their date, neighbourhood, contributor credit, source note, and permission-backed status.
- `POST /api/contributions` validates and stores a community suggestion in the SQLite review queue.
- `GET /api/contributions` returns the private review queue when the `X-Atlas-Admin-Key` header matches `ATLAS_ADMIN_KEY`.
- `PATCH /api/contributions/:id` marks a suggestion reviewed or returns it to pending, using the same curator key.
- `POST /api/contributions/:id/publish` adds Bengaluru map coordinates and publishes a permitted suggestion to the atlas.
- `DELETE /api/contributions/:id` permanently removes a suggestion, using the same curator key.
- `GET /api/health` reports whether the local service is running.

The server listens on `127.0.0.1` by default. The map and photo services need internet access. Community suggestions now require a neighbourhood and a date or approximate period. A curator must enter coordinates within Bengaluru to publish one. The community archive starts empty until real, permission-cleared stories are submitted and approved.

## Deploy online with Render

This project includes a `Dockerfile` for Render. Render's local filesystem is temporary unless you attach a persistent disk, so the contribution database must live on that disk.

1. Create a GitHub repository and upload the contents of this project folder (`outputs`). Do not commit the `data/` folder or a `.env` file.
2. In Render, choose **New → Web Service**, connect that GitHub repository, and select **Docker** as the runtime. If the repository contains this project in a subfolder, set the Dockerfile path to that folder's `Dockerfile`.
3. Set the service name and region. Add environment variables `HOST=0.0.0.0`, `DATA_DIR=/var/data`, and `TRUST_PROXY=1` so submission limits use the visitor IP forwarded by Render. Render supplies `PORT` automatically; the Docker image defaults to port `10000`.
4. In the service's **Disks** settings, attach a disk mounted at `/var/data`. Persistent disks are available on paid web services; Render lists SSD storage at $0.25 per GB per month. The service compute may also have a charge. Check the current plan price before creating the service.
5. Add `ATLAS_ADMIN_KEY` as a long, private secret in Render's environment settings. Do not put it in GitHub. Use this key at `/curator.html` to access the review queue.
6. Deploy. Once it is live, open the Render URL and confirm `/api/health` reports `ok`.

Every service restart keeps its SQLite database under `/var/data`. Keep the disk attached when redeploying. The app currently uses a shared curator key, so only give it to the teammate responsible for reviewing community submissions.

## Share on your Wi-Fi network

To let phones and laptops on the same private Wi-Fi open the atlas:

1. Stop the server with **Ctrl+C** in its terminal.
2. Start it again with a network interface and curator key:

   ```powershell
   $env:HOST = "0.0.0.0"
   $env:PORT = "4173"
   $env:ATLAS_ADMIN_KEY = "choose-a-private-key"
   node .\server.mjs
   ```

3. In a second PowerShell window, run `ipconfig`. Find the **IPv4 Address** under the Wi-Fi adapter, for example `192.168.1.24`.
4. On another device connected to the same Wi-Fi, open `http://192.168.1.24:4173`, replacing the example address with your computer's IPv4 address.

If Windows Firewall asks, allow Node.js on **Private networks**. Keep the server terminal open and do not share the curator key. This setup works on the same Wi-Fi network; sharing over the public internet requires a hosted server and database.
