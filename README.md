# RESTAMP

RESTAMP is a modern, high-performance real estate & property discovery mobile application built with React Native and Expo (SDK 57).

## Features
- **Property Discovery**: Search, filter, and discover residential & commercial properties, plots, and villas.
- **Chennai Localities**: Explore top high-demand localities with market demand trends and price insights.
- **Verified Listings**: Curated verified properties with direct agent / owner contacts.
- **Shortlist & Saved**: Heart and save favorite properties for quick access.
- **Enquiries & Support**: Connect with property consultants and track site visit requests.
- **Owner & Seller Hub**: Post properties for sale or rent with zero brokerage options.

## Getting Started
```bash
npm install
npx expo start
```

## Backend Connectivity & API URL Architecture
All RESTAMP backend requests (auth, listings, owner uploads, payments, Reva AI chat/voice, dealer APIs, and health checks) use the single canonical configuration in `src/config/api.js`, which reads **`EXPO_PUBLIC_API_BASE_URL`** from `.env` / `.env.local` (re-exported via `src/shared/api/client.js`).

| Environment | `.env` / `.env.local` `EXPO_PUBLIC_API_BASE_URL` | Notes |
|---|---|---|
| **Local Development** (Web / Emulator / Simulator / Physical Device) | `http://127.0.0.1:8000` or `http://192.168.1.10:8020` | Trailing slashes stripped automatically; physical phones on Wi-Fi should use your computer's LAN IP. |
| **Production / Release Builds** (`__DEV__ === false`) | `https://api.restamp.in` | Enforces `https://` and rejects `localhost` / loopback / private LAN URLs. |

### Changing Backend Environment (Restart / Rebuild Required)
`EXPO_PUBLIC_*` variables are inlined into the JavaScript bundle by Expo/Metro at build time:
- **Expo Go / Dev Server:** Edit `.env` or `.env.local`, then restart Metro clearing cache: `npx expo start -c`
- **Web Export:** Re-run `npx expo export -p web`
- **Android / iOS Development or Production Builds:** Rebuild via `npx expo run:android` / `npx expo run:ios` or `eas build`.

### Running Locally Together
1. **Start the backend** (from `../Restamp-backend`):
   ```bash
   .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
   ```
2. **Start the frontend** (from `Restamp-latest`):
   ```bash
   cp .env.example .env.local   # set EXPO_PUBLIC_API_BASE_URL in .env.local (gitignored)
   npx expo start -c
   ```
