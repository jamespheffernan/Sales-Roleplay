# Sales Roleplay - Netlify Deployment Guide

## Status

✅ **Code is ready for deployment**
- All tests passing (7/7)
- Database abstraction supports both SQLite (local) and Postgres (production)
- Netlify Functions handler configured
- Dependencies installed

## Prerequisites Setup

### 1. Create Supabase Database

1. Go to [supabase.com](https://supabase.com) and create a free account
2. Create a new project:
   - Choose a project name: "sales-roleplay" (or similar)
   - Generate a secure database password
   - Select a region closest to you
   - Wait for the project to initialize (~2 minutes)

3. Get your database connection string:
   - Go to Project Settings > Database
   - Look for "Connection string" section
   - **Use the "Connection pooling" URL** (port 6543, not 5432)
   - Format: `postgresql://postgres.xxxxx:[YOUR-PASSWORD]@aws-0-us-west-1.pooler.supabase.com:6543/postgres`
   - Copy this URL - you'll need it for Netlify

4. Initialize the database schema:
   ```bash
   cd "Sales Roleplay"
   source .venv/bin/activate
   export DATABASE_URL="your-supabase-connection-string-here"
   python init_db.py
   python load_personas_cli.py --source personas
   ```

### 2. Deploy to Netlify

1. **Login to Netlify CLI**:
   ```bash
   netlify login
   ```
   This will open a browser window to authenticate.

2. **Initialize the site**:
   ```bash
   cd "Sales Roleplay"
   netlify init
   ```
   
   When prompted:
   - Choose: **"Create & configure a new project"**
   - Select your team
   - Enter site name: `sales-roleplay-kitchenlux` (or your preferred name)
   - Build command: leave default (from netlify.toml)
   - Publish directory: leave default (from netlify.toml)

3. **Set environment variables**:
   ```bash
   netlify env:set DATABASE_URL "your-supabase-connection-string"
   netlify env:set OPENAI_API_KEY "your-openai-api-key"
   ```

4. **Deploy to production**:
   ```bash
   netlify deploy --prod
   ```

5. **Test your deployment**:
   - Visit the URL provided by Netlify (e.g., `https://sales-roleplay-kitchenlux.netlify.app`)
   - Click "Start Call" to verify the app works
   - Test the chat interface and feedback generation

## Architecture

### Database
- **Local**: SQLite (`sales_roleplay.db`)
- **Production**: Supabase Postgres (via `DATABASE_URL` env var)
- The app automatically detects which to use based on environment

### Netlify Functions
- Flask app wrapped with `serverless-wsgi`
- All routes served through `/.netlify/functions/app`
- Static files and templates bundled with the function
- Personas loaded from disk on cold start

### File Structure
```
Sales Roleplay/
├── app.py                  # Flask application
├── db.py                   # Database abstraction (SQLite + Postgres)
├── netlify/
│   └── functions/
│       └── app.py          # Netlify serverless handler
├── netlify.toml            # Netlify configuration
├── templates/              # HTML templates
├── static/                 # CSS, JS, assets
├── personas/               # AI persona definitions
└── requirements.txt        # Python dependencies
```

## Troubleshooting

### Database Connection Issues
- Make sure you're using the **connection pooling** URL (port 6543, not 5432)
- Verify the password is correct (no special characters that need escaping)
- Check Supabase project is not paused (free tier pauses after 1 week of inactivity)

### Netlify Build Failures
- Check build logs: `netlify watch`
- Verify all dependencies are in `requirements.txt`
- Ensure Python 3.x is specified (Netlify defaults to Python 3.8+)

### Function Timeout
- Netlify free tier has a 10-second function timeout
- OpenAI API calls may occasionally take longer
- The app includes fallback responses if OpenAI times out

### Personas Not Loading
- Personas are bundled with the function deployment
- They load automatically from the `personas/` directory on first run
- If missing, re-deploy with `netlify deploy --prod`

## Local Development

Test the Netlify environment locally:
```bash
netlify dev
```

This runs the app through Netlify's local development server.

## Next Steps

After deployment:
1. Test all features thoroughly
2. Monitor logs: `netlify logs:function app`
3. Set up custom domain (optional): Netlify dashboard > Domain settings
4. Add authentication if needed (Netlify Identity or custom)

## Cost Estimates

- **Netlify**: Free tier (100GB bandwidth, 125k function invocations/month)
- **Supabase**: Free tier (500MB database, 2GB bandwidth)
- **OpenAI**: Pay-per-use (gpt-4o-mini ~$0.15 per 1M input tokens)

For typical usage (~50 calls/day), expect ~$5-10/month total.
