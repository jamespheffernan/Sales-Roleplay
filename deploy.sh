#!/bin/bash
set -e

echo "🚀 Sales Roleplay - Netlify Deployment Script"
echo "=============================================="
echo ""

# Check if Netlify CLI is installed
if ! command -v netlify &> /dev/null; then
    echo "❌ Netlify CLI not found. Installing..."
    npm install -g netlify-cli
fi

# Check if logged in
echo "📝 Checking Netlify authentication..."
netlify status || {
    echo "🔐 Please log in to Netlify..."
    netlify login
}

# Check if site is linked
if [ ! -f ".netlify/state.json" ]; then
    echo ""
    echo "🆕 Setting up new Netlify site..."
    echo "   You'll be prompted to:"
    echo "   1. Choose 'Create & configure a new project'"
    echo "   2. Select your team"
    echo "   3. Enter a site name (e.g., sales-roleplay-kitchenlux)"
    echo ""
    netlify init
fi

# Set environment variables
echo ""
echo "🔧 Setting environment variables..."
echo ""
echo "Please enter your Supabase DATABASE_URL:"
read -r DATABASE_URL

if [ -n "$DATABASE_URL" ]; then
    netlify env:set DATABASE_URL "$DATABASE_URL"
    echo "✅ DATABASE_URL set"
else
    echo "⚠️  No DATABASE_URL provided - app will fail in production"
fi

echo ""
echo "Please enter your OPENAI_API_KEY (or press Enter to skip):"
read -r OPENAI_API_KEY

if [ -n "$OPENAI_API_KEY" ]; then
    netlify env:set OPENAI_API_KEY "$OPENAI_API_KEY"
    echo "✅ OPENAI_API_KEY set"
else
    echo "⚠️  No OPENAI_API_KEY provided - app will use fallback responses"
fi

# Deploy
echo ""
echo "🚢 Deploying to Netlify..."
netlify deploy --prod

echo ""
echo "✅ Deployment complete!"
echo ""
echo "🌐 Your app should now be live at the URL shown above."
echo ""
echo "Next steps:"
echo "1. Test the deployment by visiting the URL"
echo "2. Try starting a call to verify database connectivity"
echo "3. Check logs if anything fails: netlify logs:function app"
echo ""
