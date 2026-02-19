# Agentation Setup for Sales Roleplay

## Overview
Agentation is a design annotation tool that allows you to annotate UI elements and send feedback to AI agents via MCP.

## Architecture

This project uses a **hybrid approach**:
- **Flask Backend**: Handles API routes, database, and LLM interactions
- **React Frontend**: Wraps the existing Jinja2 templates as React components
- **Agentation**: Integrated as a React component for design annotations

## File Structure

```
Sales Roleplay/
├── src/
│   ├── main.jsx          # React entry point
│   └── App.jsx           # Main app with all page components
├── index.html            # Vite entry HTML
├── vite.config.js        # Vite configuration with Flask proxy
├── package.json          # Updated with React + Agentation deps
└── .claude-mcp.json      # MCP server config for Claude Code
```

## Installation

```bash
# Install dependencies (already done)
npm install

# Install agentation
npm install agentation -D
```

## Development Workflow

### 1. Start the Flask backend
```bash
cd "/Users/jamesheffernan/Documents/GitHub/Sales Roleplay"
python app.py
# Or with flask
flask run --port=5000
```

### 2. Start the Agentation MCP server
```bash
npm run agentation
# Or directly:
npx agentation-mcp server
```

### 3. Start the React dev server
```bash
npm run dev
```

This will start Vite on port 5173, proxying API calls to Flask on port 5000.

## Usage

1. Open http://localhost:5173 in your browser
2. The Agentation toolbar will appear in the corner (dev mode only)
3. Click elements to annotate them
4. Annotations sync to the MCP server on port 4747
5. Claude Code can read annotations via the MCP tools:
   - `agentation_get_all_pending`
   - `agentation_list_sessions`
   - `agentation_resolve`

## MCP Configuration

For Claude Code, add to your settings:

```json
{
  "mcpServers": {
    "agentation": {
      "command": "npx",
      "args": ["agentation-mcp", "server"],
      "env": {
        "PORT": "4747"
      }
    }
  }
}
```

Or use the skill (if available):
```
npx skills add benjitaylor/agentation
```

Then in Claude Code:
```
/agentation
```

## Pages

All original Flask templates have been converted to React components:

- `/` - Index (stakeholder selection)
- `/call` - Active sales call
- `/history` - Call history
- `/feedback` - Call feedback
- `/pre-call` - Pre-call briefing

## Notes

- Agentation only loads in development mode (`import.meta.env.DEV`)
- The original Flask templates are still available at `/templates/`
- The original static JS/CSS are still served from `/static/`
- API calls are proxied to Flask backend
