# RupayAid Environment Variables

## Frontend (`frontend/.env.local`)

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_API_URL` | Yes | Backend API base URL including `/api/v1` |
| `NEXT_PUBLIC_APP_URL` | No | Public URL of the web app |
| `NEXT_PUBLIC_SENTRY_DSN` | No | Sentry client DSN |

## Backend (`backend/.env.local`)

| Variable | Required | Description |
|----------|----------|-------------|
| `PORT` | Yes | API port |
| `NODE_ENV` | Yes | `development` / `production` |
| `CORS_ORIGIN` | Yes | Allowed CORS origin |
| `DATABASE_URL` | Yes | PostgreSQL connection string (Neon) |
| `JWT_SECRET` | Yes | JWT signing secret |
| `JWT_EXPIRES_IN` | No | Access token expiry |
| `ADMIN_JWT_EXPIRES_IN` | No | Admin portal session length (e.g. `12h`). Admins have no refresh token, so without it they are signed out when `JWT_EXPIRES_IN` (15m) passes. |
| `REFRESH_TOKEN_SECRET` | Yes | Refresh token secret |
| `KYC_ENCRYPTION_KEY` | Yes | At least 32 random characters. Encrypts PAN, Aadhaar, bank account numbers and push tokens. Back it up and never change it: stored numbers cannot be read without it |
| `FIREBASE_SERVICE_ACCOUNT` | For push | Firebase service account JSON, as is or base64. Push is off when unset |
| `DIGIMILES_USERNAME` | Production | Digimiles SMS username (mock SMS if unset) |
| `DIGIMILES_PASSWORD` | Production | Digimiles SMS password |
| `DIGIMILES_BASE_URL` | No | Digimiles send URL |
| `DIGIMILES_SENDER_ID` | Production | 6-letter DLT header |
| `DIGIMILES_ENTITY_ID` | Production | 19-digit DLT Principal Entity ID |
| `REDIS_URL` | Recommended | Redis connection string. Without it, rate limits are counted per server instance |
| `TRUST_PROXY_HOPS` | No | Number of proxies in front of the API used to resolve the client IP (default `1`, correct for Render) |
| `ENABLE_SWAGGER` | No | Set `true` to serve `/api/docs` in production (always on in development) |
| `R2_ACCOUNT_ID` | Yes | Cloudflare R2 account ID |
| `R2_ACCESS_KEY_ID` | Yes | R2 access key |
| `R2_SECRET_ACCESS_KEY` | Yes | R2 secret key |
| `R2_BUCKET_NAME` | Yes | R2 bucket for documents |
| `SENTRY_DSN` | No | Sentry server DSN |

## Mobile push (`mobile`)

Put `google-services.json` from the Firebase console in `mobile/` (gitignored), or set `GOOGLE_SERVICES_JSON` as a file variable on EAS Build. Push needs a new development or release build; Expo Go cannot receive it.
