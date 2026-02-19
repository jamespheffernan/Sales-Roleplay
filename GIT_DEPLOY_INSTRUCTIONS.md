# Git-Based Deployment to Netlify

## Why Git Deployment?

Netlify CLI doesn't properly detect and bundle Python functions during local `netlify deploy`. Python functions must be deployed via Git push to trigger Netlify's build servers.

## Current Status

✅ Netlify site created: **sales-play.netlify.app**
✅ Environment variables set:
- DATABASE_URL (Supabase Postgres)
- OPENAI_API_KEY

✅ GitHub integration configured
✅ Build settings configured (from netlify.toml)

## Deploy via Git Push

### 1. Commit Your Changes

```bash
cd "/Users/jamesheffernan/Documents/GitHub"
git add "Sales Roleplay/"
git commit -m "feat: add Netlify deployment with Supabase Postgres

- Add database abstraction for SQLite + Postgres
- Configure Netlify Functions with Flask/serverless-wsgi  
- Set up automatic deployment from GitHub
- Load 24 personas into Supabase database"
```

### 2. Push to GitHub

```bash
git push origin main
```

Netlify will automatically:
1. Detect the push via webhook
2. Clone the repository
3. Run the build command from netlify.toml
4. Bundle Python functions with dependencies
5. Deploy to production

### 3. Monitor the Build

Watch the deployment progress:
- **Build logs**: https://app.netlify.com/projects/sales-play/deploys
- **Function logs**: https://app.netlify.com/projects/sales-play/logs/functions

Or from CLI:
```bash
netlify watch
```

### 4. Verify Deployment

Once build completes (~2-3 minutes):
1. Visit: https://sales-play.netlify.app
2. Click "Start Call"
3. Test the chat interface
4. End call and check feedback

## Function Structure

```
netlify/functions/
└── api/
    ├── main.py           # Flask app handler
    └── requirements.txt   # Python dependencies
```

Netlify will:
- Detect `api` folder as a Python function
- Install deps from `requirements.txt`
- Make it available at `/.netlify/functions/api`
- Route all traffic via the redirect in `netlify.toml`

## Troubleshooting

### If build fails:

1. Check build logs in Netlify dashboard
2. Common issues:
   - Missing dependencies in `requirements.txt`
   - Import errors (check sys.path setup)
   - Database connection (verify DATABASE_URL is set)

### If function times out:

- Netlify free tier: 10-second timeout
- Check function logs for errors
- OpenAI API calls may take 5-8 seconds
- App includes fallback responses

### Check function logs:

```bash
netlify logs:function api
```

Or visit: https://app.netlify.com/projects/sales-play/logs/functions

## Current Deployment Status

- ✅ Site created and linked
- ✅ Environment variables configured  
- ✅ GitHub webhook configured
- ✅ Static files deployed
- ⏳ Python function pending Git push

**Next step**: Commit and push to GitHub to trigger full deployment!

## Alternative: Manual Deploy from Netlify Dashboard

If you prefer not to use Git:

1. Go to https://app.netlify.com/projects/sales-play/settings/deploys
2. Scroll to "Build settings"
3. Click "Edit settings"
4. Under "Build command", ensure it shows: `pip install -r requirements.txt`
5. Under "Publish directory", ensure it shows: `static`
6. Click "Trigger deploy" > "Deploy site"

This will clone from your connected GitHub repo and build properly.
