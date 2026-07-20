# CWD OS v1.0

A deployable engineering operations platform for CWD Engineering Ltd. This release consolidates the earlier pilots into a PostgreSQL-backed web application and adds the platform features needed for controlled production trials.

## Delivered in this package

- Shared PostgreSQL data model for projects, RAMS, permits, NCR/CAPA, production, purchasing, documents and finance records
- Multi-tenant company, membership and branding foundation
- Secure signed sessions, password hashing, lockout, rate limiting and role checks
- Customer and supplier organisation membership foundation
- Executive dashboard and project operational gates
- Configurable workflow rules and execution history
- Integration connection register for Microsoft 365, Xero, Sage, Power BI, SharePoint, OneDrive and Teams
- API key and webhook data model
- Grounded operational Copilot endpoint (deterministic, no external AI dependency)
- Progressive Web App manifest, installable shell and offline static cache
- Mobile change queue and conflict-decision endpoint
- Controlled documents, uploads, notifications and immutable audit log
- Nginx HTTPS reverse proxy, Docker Compose, health checks and persistent volumes
- Repeatable SQL migrations, CWD seed data, backup command and CI tests

## Run with Docker

```bash
cp .env.example .env
# Replace all example secrets and passwords.
export POSTGRES_PASSWORD='use-a-long-random-password'
docker compose up -d --build
docker compose exec app npm run db:migrate
docker compose exec app npm run db:seed
```

For local development, set `COOKIE_SECURE=false`. Open the configured application URL and sign in with the administrator values from `.env`.

## Run tests

```bash
npm install
npm test
```

## Main v1 endpoints

- `GET /api/platform/summary`
- `POST /api/copilot/ask`
- `GET/POST /api/workflows`
- `POST /api/workflows/execute`
- `GET /api/integrations`
- `POST /api/integrations/:provider/connect`
- `POST /api/mobile/sync`

The existing project, records, document, audit, dashboard and authentication endpoints remain available.

## Deployment status

This is a genuine runnable source package and production-oriented foundation, but it is not already hosted and has not undergone independent penetration testing, load testing, UK GDPR/DPIA approval, accounting accreditation or disaster-recovery acceptance. OAuth handshakes with Microsoft/Xero/Sage, transactional email, malware scanning and a managed S3-compatible document store require real provider credentials and infrastructure before they can be activated.

Before live operational use, complete HTTPS and secret configuration, change the initial password, configure off-site encrypted backups, test restoration, implement MFA/SSO, perform user-acceptance testing and arrange an independent security review.
