# KitchenLux Sales Roleplay Training App

Web app for practicing KitchenLux sales calls with AI-powered personas. Includes a pre-call brief, 20-minute timer, chat interface with voice input, and feedback scoring.

## Quick Start (Local Development)

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Set `OPENAI_API_KEY` in `.env` to enable live LLM responses (optional).

```bash
python init_db.py
python load_personas_cli.py --source personas
python app.py
```

Open `http://localhost:5000`.

## Netlify Deployment

This app is configured for deployment to Netlify Functions with Supabase Postgres.

### Prerequisites

1. **Supabase Database**
   - Create a new project at [supabase.com](https://supabase.com)
   - Go to Project Settings > Database > Connection string
   - Copy the connection string (postgresql://...)
   - Make sure to use the "Connection pooling" URL with port 6543 for serverless environments

2. **Netlify CLI**
   ```bash
   npm install -g netlify-cli
   netlify login
   ```

### Deploy Steps

1. **Initialize Netlify site**
   ```bash
   cd "Sales Roleplay"
   netlify init
   ```
   - Choose "Create & configure a new site"
   - Select your team
   - Choose a site name

2. **Configure environment variables**
   ```bash
   netlify env:set DATABASE_URL "postgresql://user:password@host:6543/postgres"
   netlify env:set OPENAI_API_KEY "your-api-key"
   ```

3. **Initialize the database**
   ```bash
   # Set DATABASE_URL in your local shell temporarily
   export DATABASE_URL="your-supabase-connection-string"
   python init_db.py
   python load_personas_cli.py --source personas
   ```

4. **Deploy to Netlify**
   ```bash
   netlify deploy --prod
   ```

### Netlify Configuration

The app is configured via `netlify.toml`:
- Flask app wrapped with `serverless-wsgi` for Netlify Functions
- All routes redirect through `/.netlify/functions/app`
- Static files and templates included in function bundle
- Personas loaded from disk on cold start

### Database Support

The app supports both SQLite (local) and Postgres (production):
- **Local**: Uses `DB_PATH` (defaults to `sales_roleplay.db`)
- **Production**: Uses `DATABASE_URL` environment variable
- Database type is auto-detected from the URL scheme

## Notes

- If no API key is provided, the app uses a fallback response generator.
- Personas load automatically on first run from the `personas/` folder.
- Call history and feedback are stored persistently in the configured database.
