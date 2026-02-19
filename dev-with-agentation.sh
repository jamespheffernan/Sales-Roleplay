#!/bin/bash

# Start both Flask and the React dev server for Agentation development

echo "Starting Sales Roleplay with Agentation..."
echo ""

# Check if Flask is running
if ! curl -s http://localhost:5000/api/health > /dev/null 2>&1; then
    echo "⚠️  Flask backend not detected on port 5000"
    echo "   Start it with: python app.py"
    echo ""
fi

# Start Agentation MCP server in background
echo "Starting Agentation MCP server on port 4747..."
npx agentation-mcp server &
AGENTATION_PID=$!

# Give it a moment to start
sleep 2

# Start Vite dev server
echo "Starting Vite dev server on port 5173..."
npm run dev

# Cleanup on exit
trap "kill $AGENTATION_PID 2>/dev/null; exit" INT TERM EXIT
