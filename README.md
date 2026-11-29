# VendorReady
## Run locally
`npm install` → `cp .env.example .env` (set MONGODB_URI, JWT_SECRET, ZIINA_API_KEY, keep ZIINA_MODE=test) → `npm start` → http://localhost:3000
## Deploy (Render, Docker)
1. Create a free MongoDB Atlas cluster and copy its connection string.
2. Push this folder to GitHub, then in Render choose New > Blueprint (it reads `render.yaml`). The 5 GB disk keeps uploaded documents.
3. Set MONGODB_URI, ZIINA_API_KEY, APP_URL (your https URL), SMTP_* values. Test a payment with ZIINA_MODE=test.
4. For real money, change ZIINA_MODE to `live` and redeploy. The server refuses live mode unless APP_URL is https.
Any Docker host works the same way (Railway, Fly.io, a VPS): mount a volume at /app/uploads and expose /health.
