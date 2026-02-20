const fs = require("fs");
const path = require("path");
const OpenAI = require("openai");

let Pool = null;
try {
  ({ Pool } = require("pg"));
} catch (error) {
  Pool = null;
}

const CONTENT_TYPES = {
  ".css": "text/css",
  ".js": "application/javascript",
  ".html": "text/html",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
};

let PROJECT_ROOT = path.resolve(__dirname, "../..");
let TEMPLATE_DIR = path.join(PROJECT_ROOT, "templates");
let STATIC_DIR = path.join(PROJECT_ROOT, "static");
let PERSONA_DIR = path.join(PROJECT_ROOT, "personas");

if (!fs.existsSync(TEMPLATE_DIR)) {
  PROJECT_ROOT = path.resolve(__dirname, "../../Sales Roleplay");
  TEMPLATE_DIR = path.join(PROJECT_ROOT, "templates");
  STATIC_DIR = path.join(PROJECT_ROOT, "static");
  PERSONA_DIR = path.join(PROJECT_ROOT, "personas");
}

const memoryState = {
  nextCallId: 1,
  calls: new Map(),
  personas: null,
};

const dbState = {
  pool: null,
  ready: null,
};

const pick = (list, fallback = "") => {
  if (!list || !list.length) return fallback;
  return list[Math.floor(Math.random() * list.length)];
};

const parsePersonaMarkdown = (content, filename) => {
  const lines = content.split("\n");
  const nameLine = lines.find((line) => line.startsWith("# "));
  const name = nameLine ? nameLine.replace("# ", "").trim() : filename.replace(".md", "");
  const sections = {};
  let current = null;
  for (const line of lines) {
    if (line.startsWith("## ")) {
      current = line.replace("## ", "").trim().toLowerCase();
      sections[current] = [];
      continue;
    }
    if (!current) continue;
    if (line.trim().startsWith("- ")) {
      sections[current].push(line.replace("- ", "").trim());
    } else if (line.trim()) {
      sections[current].push(line.trim());
    }
  }
  return {
    id: filename.replace(".md", ""),
    name,
    category: (sections["category"] || [])[0] || "Buyer",
    role: (sections["role/title"] || [])[0] || "Decision Maker",
    context: (sections["context"] || []).join(" ").trim(),
    care_about: sections["what they care about"] || [],
    objections: sections["objections/pushback"] || [],
    what_wins: sections["what wins them over"] || [],
    pain_points: sections["pain points"] || [],
  };
};

const loadPersonaFiles = () => {
  const files = fs.readdirSync(PERSONA_DIR).filter((file) => file.endsWith(".md"));
  const personas = files
    .map((file) => parsePersonaMarkdown(fs.readFileSync(path.join(PERSONA_DIR, file), "utf8"), file))
    .filter(Boolean);
  if (personas.length) return personas;
  return [
    {
      id: "default",
      name: "Jordan Blake",
      category: "Buyer",
      role: "Operations Lead",
      context: "Evaluating training solutions for a growing sales team.",
      care_about: ["Time to value", "Easy onboarding"],
      objections: ["Budget timing", "Team adoption"],
      what_wins: ["Clear ROI", "Fast setup"],
      pain_points: ["Low win rates", "Long ramp time"],
    },
  ];
};

const isPlayablePersona = (persona) => {
  const allowed = new Set(["Buyer", "Host", "Guest", "Property Manager", "Operations", "Manager"]);
  if (!persona) return false;
  return allowed.has(persona.category);
};

const getMemoryPersonas = () => {
  if (!memoryState.personas) {
    const all = loadPersonaFiles();
    const filtered = all.filter(isPlayablePersona);
    memoryState.personas = filtered.length ? filtered : all;
  }
  return memoryState.personas;
};

const normalizeDbUrl = (value) => {
  if (!value) return value;
  const trimmed = String(value).trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
};

const getPool = () => {
  if (!Pool) return null;
  const url = normalizeDbUrl(process.env.DATABASE_URL);
  if (!url) return null;
  if (!dbState.pool) {
    dbState.pool = new Pool({
      connectionString: url,
      ssl: { rejectUnauthorized: false },
    });
  }
  return dbState.pool;
};

const ensureDbReady = async () => {
  const pool = getPool();
  if (!pool) return false;
  if (dbState.ready) return dbState.ready;
  dbState.ready = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS personas (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        role TEXT NOT NULL,
        context TEXT,
        care_about JSONB,
        objections JSONB,
        what_wins JSONB,
        pain_points JSONB
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS calls (
        id SERIAL PRIMARY KEY,
        persona_id INTEGER NOT NULL REFERENCES personas(id),
        started_at TIMESTAMPTZ NOT NULL,
        ended_at TIMESTAMPTZ,
        duration_seconds INTEGER,
        interest_score INTEGER,
        budget_flexibility TEXT,
        urgency_level TEXT,
        personality_type TEXT,
        company_context TEXT,
        transcript JSONB,
        ended_by TEXT
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS feedback (
        id SERIAL PRIMARY KEY,
        call_id INTEGER NOT NULL REFERENCES calls(id),
        rapport_score INTEGER,
        discovery_score INTEGER,
        objection_handling_score INTEGER,
        value_proposition_score INTEGER,
        close_score INTEGER,
        strengths JSONB,
        weaknesses JSONB,
        suggestions JSONB,
        key_moments JSONB,
        created_at TIMESTAMPTZ NOT NULL
      );
    `);

    const countResult = await pool.query("SELECT COUNT(*)::int AS count FROM personas");
    if (countResult.rows[0].count === 0) {
      const personas = loadPersonaFiles();
      for (const persona of personas) {
        await pool.query(
          `INSERT INTO personas (name, category, role, context, care_about, objections, what_wins, pain_points)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)` ,
          [
            persona.name,
            persona.category,
            persona.role,
            persona.context,
            JSON.stringify(persona.care_about || []),
            JSON.stringify(persona.objections || []),
            JSON.stringify(persona.what_wins || []),
            JSON.stringify(persona.pain_points || []),
          ]
        );
      }
    }
    return true;
  })();
  return dbState.ready;
};

const safeJson = (value, fallback) => {
  if (!value) return fallback;
  if (Array.isArray(value) || typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch (error) {
    return fallback;
  }
};

const buildFeedbackFallback = () => ({
  scores: {
    rapport: 7,
    discovery: 6,
    objection_handling: 6,
    value_proposition: 7,
    close: 6,
  },
  strengths: ["Clear opening", "Good curiosity"],
  weaknesses: ["Needs tighter next steps", "Could quantify value"],
  key_moments: [
    { time: "05:12", description: "Handled first objection." },
    { time: "14:30", description: "Summarized value prop." },
  ],
});

const parseFeedbackJson = (text) => {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
};

const summarizeMessage = (message) => {
  if (!message) return "this";
  const snippet = message.split(/[.!?]/)[0].trim();
  if (!snippet) return "this";
  return snippet.length > 60 ? `${snippet.slice(0, 57)}...` : snippet;
};

const generateFallbackReply = (persona, message, turnCount = 0) => {
  const openings = [
    "Thanks for sharing that.",
    "Helpful context.",
    "Got it.",
    "Appreciate the detail.",
  ];
  const concerns = persona.objections || [];
  const wins = persona.what_wins || [];
  const care = persona.care_about || [];
  const pain = persona.pain_points || [];
  const topic = summarizeMessage(message);

  const probes = [
    `What matters most about ${topic.toLowerCase()} for your guests?`,
    "What would make this feel like a clear win for you?",
    "Who else on your team would weigh in on this decision?",
    "What would need to be true for you to feel comfortable moving forward?",
  ];

  const followUps = [
    pick(care, "time to value"),
    pick(pain, "slow ramp times"),
  ];

  const concern = pick(concerns);
  const win = pick(wins);

  const parts = [pick(openings)];
  if (turnCount % 2 === 0 && concern) {
    parts.push(`One thing I'm wary of is ${concern.toLowerCase()}.`);
  }
  parts.push(pick(probes));
  if (win) {
    parts.push(`If we could show ${win.toLowerCase()}, would that move this forward?`);
  }
  if (followUps[0]) {
    parts.push(`We're hearing a lot about ${followUps[0].toLowerCase()} right now.`);
  }
  return parts.join(" ").trim();
};

const buildPersonaPrompt = (persona) => {
  const care = (persona.care_about || []).map((item) => `- ${item}`).join("\n");
  const objections = (persona.objections || []).map((item) => `- ${item}`).join("\n");
  const wins = (persona.what_wins || []).map((item) => `- ${item}`).join("\n");
  return `You are roleplaying as ${persona.name}, a ${persona.role}.

CONTEXT:
${persona.context || ""}

WHAT YOU CARE ABOUT:
${care || "- (none provided)"}

YOUR CONCERNS/OBJECTIONS:
${objections || "- (none provided)"}

WHAT WOULD WIN YOU OVER:
${wins || "- (none provided)"}

ROLEPLAY INSTRUCTIONS:
1. Stay in character as ${persona.name}
2. Raise objections naturally based on your concerns
3. Ask questions that someone in your position would ask
4. Be realistic - don't be immediately won over unless they hit your key concerns
5. Vary your responses - don't be repetitive in your objections or questions
6. Aim for helpful, realistic responses (typically 4-8 sentences)
7. Do not coach, advise, or help the salesperson
8. Do not provide sales tips, scripts, or feedback
9. Stay in role and respond only as the prospect
10. Never repeat your last response or questions verbatim
11. Always reference at least one concrete detail from the user's most recent message
12. You are not an investor or evaluator; you are a potential customer for a vacation-rental property. Focus on practical concerns like quality, cleaning, logistics, pricing, and guest experience.

The user (salesperson) is calling you to pitch KitchenLux, a premium cookware rental service for vacation rentals. Respond naturally to their pitch.
`;
};

const VALUE_PROPS = [
  "Premium cookware kits (All-Clad, German knives) that match at-home quality",
  "Flexible tiered bundles (Essentials → Chef's → Artisan)",
  "No upfront capex for hosts; pay per stay or subscription options",
  "Cleaning, sanitation, and replenishment handled with clear SLAs",
  "Guest experience boost that drives reviews and repeat bookings",
];

const buildSuggestionPrompt = (transcriptText) => `You are a sales coach helping a salesperson respond to a prospect on a live call.

KitchenLux value propositions:
${VALUE_PROPS.map((item) => `- ${item}`).join("\n")}

Transcript (most recent messages last):
${transcriptText}

Write a concise, natural response (3-6 sentences) that addresses the prospect's latest concern and advances the conversation.
Do not mention that you are an AI or a coach. Do not include bullet points.
`;

const getOpenAIClient = () => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  return new OpenAI({ apiKey });
};

const generateReply = async (persona, transcript) => {
  const client = getOpenAIClient();
  const lastMessage = transcript[transcript.length - 1]?.content || "";
  const start = Date.now();
  if (!client) {
    console.warn("openai_missing_key");
    return {
      text: generateFallbackReply(persona, lastMessage, transcript.length),
      meta: { provider: "fallback", latency_ms: Date.now() - start, reason: "missing_key" },
    };
  }

  const model = process.env.LLM_MODEL || "gpt-5.2-chat-latest";
  const maxOutputTokens = Number(process.env.LLM_MAX_OUTPUT_TOKENS || 900);
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS || 9000);
  const instructions = buildPersonaPrompt(persona);
  const input = transcript.map((item) => ({
    role: item.role === "assistant" ? "assistant" : "user",
    content: item.content,
  }));

  let lastError = null;
  const withTimeout = (promise, ms) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), ms);
      promise
        .then((result) => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch((error) => {
          clearTimeout(timer);
          reject(error);
        });
    });

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const payload = {
        model,
        instructions,
        input,
        text: { format: { type: "text" } },
        max_output_tokens: maxOutputTokens,
      };
      if (!model.startsWith("gpt-5")) {
        payload.temperature = 0.7;
      } else {
        payload.reasoning = { effort: "medium" };
      }

      const response = await withTimeout(client.responses.create(payload), timeoutMs);
      const text = (response.output_text || "").trim();
      if (text) {
        return {
          text,
          meta: {
            provider: "openai",
            model,
            latency_ms: Date.now() - start,
            attempts: attempt,
          },
        };
      }
      const outputTypes = Array.isArray(response.output)
        ? response.output.map((item) => item.type).join(",")
        : "none";
      console.warn("openai_empty_response", outputTypes);
      lastError = new Error("openai_empty_response");
    } catch (error) {
      lastError = error;
      console.error("openai_error", error);
    }
  }

  const reason =
    lastError && lastError.message === "timeout" ? "timeout" : lastError ? "error" : "empty_response";
  return {
    text: generateFallbackReply(persona, lastMessage, transcript.length),
    meta: { provider: "fallback", model, latency_ms: Date.now() - start, reason },
  };
};

const generateSuggestion = async (transcript) => {
  const client = getOpenAIClient();
  const start = Date.now();
  if (!client) {
    return {
      text: "",
      meta: { provider: "fallback", latency_ms: Date.now() - start, reason: "missing_key" },
    };
  }

  const model = process.env.LLM_MODEL || "gpt-5.2-chat-latest";
  const maxOutputTokens = Number(process.env.LLM_MAX_OUTPUT_TOKENS || 600);
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS || 9000);
  const transcriptText = transcript.map((item) => `${item.role}: ${item.content}`).join("\n");
  const instructions = buildSuggestionPrompt(transcriptText);

  const withTimeout = (promise, ms) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), ms);
      promise
        .then((result) => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch((error) => {
          clearTimeout(timer);
          reject(error);
        });
    });

  try {
    const payload = {
      model,
      instructions,
      input: "Provide the suggested reply only.",
      text: { format: { type: "text" } },
      max_output_tokens: maxOutputTokens,
    };
    if (model.startsWith("gpt-5")) {
      payload.reasoning = { effort: "medium" };
    } else {
      payload.temperature = 0.5;
    }
    const response = await withTimeout(client.responses.create(payload), timeoutMs);
    const text = (response.output_text || "").trim();
    return {
      text,
      meta: { provider: "openai", model, latency_ms: Date.now() - start, attempts: 1 },
    };
  } catch (error) {
    console.error("openai_error", error);
    return {
      text: "",
      meta: {
        provider: "fallback",
        model: process.env.LLM_MODEL || "gpt-5.2-chat-latest",
        latency_ms: Date.now() - start,
        reason: error && error.message === "timeout" ? "timeout" : "error",
      },
    };
  }
};

const generateFeedback = async (transcript, personaName, interestScore = 7) => {
  const client = getOpenAIClient();
  const start = Date.now();
  if (!client) {
    return { feedback: buildFeedbackFallback(), meta: { provider: "fallback", latency_ms: Date.now() - start } };
  }

  const model = process.env.LLM_MODEL || "gpt-5.2-chat-latest";
  const maxOutputTokens = Number(process.env.LLM_MAX_OUTPUT_TOKENS || 700);
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS || 9000);
  const transcriptText = transcript.map((item) => `${item.role}: ${item.content}`).join("\n");
  const instructions = `You are a sales coach analyzing a practice sales call. Review the transcript and provide structured feedback on the salesperson's performance only.

CONTEXT:
- Persona: ${personaName || "Prospect"}
- Interest Level: ${interestScore}/10

TRANSCRIPT (roles: User = salesperson, Assistant = prospect persona):
${transcriptText}

Provide feedback in this exact JSON format:
{
  "scores": {
    "rapport": <1-10>,
    "discovery": <1-10>,
    "objection_handling": <1-10>,
    "value_proposition": <1-10>,
    "close": <1-10>
  },
  "strengths": [
    "Specific positive observation 1",
    "Specific positive observation 2",
    "Specific positive observation 3"
  ],
  "weaknesses": [
    "Specific area for improvement 1",
    "Specific area for improvement 2",
    "Specific area for improvement 3"
  ],
  "key_moments": [
    {"time": "3:45", "description": "Brief description"},
    {"time": "12:20", "description": "Brief description"}
  ]
}
`;

  const withTimeout = (promise, ms) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), ms);
      promise
        .then((result) => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch((error) => {
          clearTimeout(timer);
          reject(error);
        });
    });

  try {
    const payload = {
      model,
      instructions,
      input: "Return JSON only.",
      text: { format: { type: "text" } },
      max_output_tokens: maxOutputTokens,
    };
    if (model.startsWith("gpt-5")) {
      payload.reasoning = { effort: "medium" };
    } else {
      payload.temperature = 0.2;
    }
    const response = await withTimeout(client.responses.create(payload), timeoutMs);
    const text = (response.output_text || "").trim();
    const parsed = parseFeedbackJson(text);
    if (parsed) {
      return { feedback: parsed, meta: { provider: "openai", model, latency_ms: Date.now() - start } };
    }
  } catch (error) {
    console.error("openai_error", error);
  }

  return {
    feedback: buildFeedbackFallback(),
    meta: { provider: "fallback", model, latency_ms: Date.now() - start, reason: "error" },
  };
};

const json = (statusCode, data) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

const serveFile = (filePath) => {
  const ext = path.extname(filePath);
  const contentType = CONTENT_TYPES[ext] || "application/octet-stream";
  const isText = [".js", ".css", ".html", ".json", ".svg"].includes(ext);
  const body = fs.readFileSync(filePath);
  return {
    statusCode: 200,
    headers: { "Content-Type": contentType },
    body: isText ? body.toString("utf8") : body.toString("base64"),
    isBase64Encoded: !isText,
  };
};

const handleMemoryApi = async (pathName, event) => {
  if (pathName === "/api/start-call" && event.httpMethod === "POST") {
    const personas = getMemoryPersonas();
    const persona = pick(personas);
    const callId = memoryState.nextCallId++;
    const startedAt = new Date().toISOString();
    const transcript = [
      {
        role: "assistant",
        content: "Hi, thanks for taking the time today. What would you like to focus on?",
        timestamp: startedAt,
      },
    ];
    const call = {
      id: callId,
      persona_id: persona.id,
      started_at: startedAt,
      ended_at: null,
      duration_seconds: null,
      interest_score: 7,
      budget_flexibility: "medium",
      urgency_level: "medium",
      personality_type: "direct",
      company_context: persona.context || "Company context",
      transcript,
    };
    memoryState.calls.set(callId, { call, persona, feedback: null });
    return json(200, {
      call_id: callId,
      persona: { name: persona.name, role: persona.role },
      pre_call: {
        company_name: pick(["KitchenLux", "Modern Hearth", "Brilliant Spaces"]),
        meeting_context: "Discovery call about sales enablement.",
        company_context: persona.context || "Company context",
      },
      transcript,
      started_at: startedAt,
    });
  }

  if (pathName === "/api/send-message" && event.httpMethod === "POST") {
    const payload = JSON.parse(event.body || "{}");
    const callId = Number(payload.call_id);
    const message = (payload.message || "").trim();
    const entry = memoryState.calls.get(callId);
    if (!entry) return json(404, { error: "Call not found" });
    if (!message) return json(400, { error: "Message is required" });
    const timestamp = new Date().toISOString();
    entry.call.transcript.push({ role: "user", content: message, timestamp });
    const result = await generateReply(entry.persona, entry.call.transcript);
    entry.call.transcript.push({ role: "assistant", content: result.text, timestamp: new Date().toISOString() });
    return json(200, {
      reply: result.text,
      transcript_count: entry.call.transcript.length,
      meta: result.meta,
    });
  }

  if (pathName === "/api/suggest-answer" && event.httpMethod === "POST") {
    const payload = JSON.parse(event.body || "{}");
    const callId = Number(payload.call_id);
    const entry = memoryState.calls.get(callId);
    if (!entry) return json(404, { error: "Call not found" });
    const result = await generateSuggestion(entry.call.transcript.slice(-12));
    return json(200, { suggestion: result.text, meta: result.meta });
  }

  if (pathName === "/api/end-call" && event.httpMethod === "POST") {
    const payload = JSON.parse(event.body || "{}");
    const callId = Number(payload.call_id);
    const entry = memoryState.calls.get(callId);
    if (!entry) return json(404, { error: "Call not found" });
    const endedAt = new Date().toISOString();
    entry.call.ended_at = endedAt;
    entry.call.duration_seconds = Math.max(60, Math.floor((Date.now() - Date.parse(entry.call.started_at)) / 1000));
    const result = await generateFeedback(entry.call.transcript, entry.persona.name, entry.call.interest_score);
    entry.feedback = result.feedback;
    return json(200, {
      call_id: callId,
      ended_at: endedAt,
      duration_seconds: entry.call.duration_seconds,
      feedback: entry.feedback,
      meta: result.meta,
    });
  }

  if (pathName === "/api/calls" && event.httpMethod === "GET") {
    const calls = Array.from(memoryState.calls.values()).map(({ call, persona }) => ({
      id: call.id,
      persona_name: persona.name,
      persona_role: persona.role,
      company_context: call.company_context,
      started_at: call.started_at,
      ended_at: call.ended_at,
    }));
    return json(200, { calls });
  }

  if (pathName.startsWith("/api/call/") && event.httpMethod === "GET") {
    const callId = Number(pathName.split("/").pop());
    const entry = memoryState.calls.get(callId);
    if (!entry) return json(404, { error: "Call not found" });
    return json(200, {
      call: entry.call,
      persona: { name: entry.persona.name, role: entry.persona.role },
      transcript: entry.call.transcript,
      feedback: entry.feedback,
    });
  }

  return json(404, { error: "Not found" });
};

const handleDbApi = async (pathName, event) => {
  await ensureDbReady();
  const pool = getPool();
  if (!pool) return handleMemoryApi(pathName, event);

  if (pathName === "/api/start-call" && event.httpMethod === "POST") {
    const allowedCategories = ["Buyer", "Host", "Guest", "Property Manager", "Operations", "Manager"];
    let personaRow = (
      await pool.query("SELECT * FROM personas WHERE category = ANY($1) ORDER BY random() LIMIT 1", [
        allowedCategories,
      ])
    ).rows[0];
    if (!personaRow) {
      personaRow = (await pool.query("SELECT * FROM personas ORDER BY random() LIMIT 1")).rows[0];
    }
    const startedAt = new Date().toISOString();
    const transcript = [
      {
        role: "assistant",
        content: "Hi, thanks for taking the time today. What would you like to focus on?",
        timestamp: startedAt,
      },
    ];
    const companyName = pick(["KitchenLux", "Modern Hearth", "Brilliant Spaces"]);
    const insert = await pool.query(
      `INSERT INTO calls
        (persona_id, started_at, interest_score, budget_flexibility, urgency_level, personality_type, company_context, transcript)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        personaRow.id,
        startedAt,
        7,
        "medium",
        "medium",
        "direct",
        personaRow.context || "Company context",
        JSON.stringify(transcript),
      ]
    );
    const callId = insert.rows[0].id;
    return json(200, {
      call_id: callId,
      persona: { name: personaRow.name, role: personaRow.role },
      pre_call: {
        company_name: companyName,
        meeting_context: "Discovery call about sales enablement.",
        company_context: personaRow.context || "Company context",
      },
      transcript,
      started_at: startedAt,
    });
  }

  if (pathName === "/api/send-message" && event.httpMethod === "POST") {
    const payload = JSON.parse(event.body || "{}");
    const callId = Number(payload.call_id);
    const message = (payload.message || "").trim();
    if (!message) return json(400, { error: "Message is required" });

    const callResult = await pool.query(
      `SELECT calls.*, personas.name, personas.role, personas.objections, personas.what_wins, personas.care_about, personas.pain_points
       FROM calls
       JOIN personas ON personas.id = calls.persona_id
       WHERE calls.id = $1`,
      [callId]
    );
    if (!callResult.rows.length) return json(404, { error: "Call not found" });

    const row = callResult.rows[0];
    const transcript = safeJson(row.transcript, []);
    const timestamp = new Date().toISOString();
    transcript.push({ role: "user", content: message, timestamp });

    const persona = {
      name: row.name,
      role: row.role,
      objections: safeJson(row.objections, []),
      what_wins: safeJson(row.what_wins, []),
      care_about: safeJson(row.care_about, []),
      pain_points: safeJson(row.pain_points, []),
    };

    const result = await generateReply(persona, transcript);
    transcript.push({ role: "assistant", content: result.text, timestamp: new Date().toISOString() });

    await pool.query("UPDATE calls SET transcript = $1 WHERE id = $2", [JSON.stringify(transcript), callId]);
    return json(200, { reply: result.text, transcript_count: transcript.length, meta: result.meta });
  }

  if (pathName === "/api/suggest-answer" && event.httpMethod === "POST") {
    const payload = JSON.parse(event.body || "{}");
    const callId = Number(payload.call_id);
    const callResult = await pool.query("SELECT transcript FROM calls WHERE id = $1", [callId]);
    if (!callResult.rows.length) return json(404, { error: "Call not found" });
    const transcript = safeJson(callResult.rows[0].transcript, []);
    const result = await generateSuggestion(transcript.slice(-12));
    return json(200, { suggestion: result.text, meta: result.meta });
  }

  if (pathName === "/api/end-call" && event.httpMethod === "POST") {
    const payload = JSON.parse(event.body || "{}");
    const callId = Number(payload.call_id);
    const endedBy = payload.ended_by || "user";

    const callResult = await pool.query(
      `SELECT calls.*, personas.name, personas.role
       FROM calls
       JOIN personas ON personas.id = calls.persona_id
       WHERE calls.id = $1`,
      [callId]
    );
    if (!callResult.rows.length) return json(404, { error: "Call not found" });

    const call = callResult.rows[0];
    const endedAt = new Date().toISOString();
    const durationSeconds = Math.max(60, Math.floor((Date.now() - Date.parse(call.started_at)) / 1000));
    await pool.query(
      "UPDATE calls SET ended_at = $1, duration_seconds = $2, ended_by = $3 WHERE id = $4",
      [endedAt, durationSeconds, endedBy, callId]
    );

    const result = await generateFeedback(transcript, call.name, call.interest_score || 7);
    const feedback = result.feedback;
    await pool.query(
      `INSERT INTO feedback
        (call_id, rapport_score, discovery_score, objection_handling_score, value_proposition_score, close_score,
         strengths, weaknesses, suggestions, key_moments, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        callId,
        feedback.scores.rapport,
        feedback.scores.discovery,
        feedback.scores.objection_handling,
        feedback.scores.value_proposition,
        feedback.scores.close,
        JSON.stringify(feedback.strengths),
        JSON.stringify(feedback.weaknesses),
        JSON.stringify([]),
        JSON.stringify(feedback.key_moments),
        endedAt,
      ]
    );

    return json(200, {
      call_id: callId,
      ended_at: endedAt,
      duration_seconds: durationSeconds,
      feedback,
      meta: result.meta,
    });
  }

  if (pathName === "/api/calls" && event.httpMethod === "GET") {
    const result = await pool.query(
      `SELECT calls.id, calls.started_at, calls.ended_at, calls.company_context,
              personas.name AS persona_name, personas.role AS persona_role
       FROM calls
       JOIN personas ON personas.id = calls.persona_id
       ORDER BY calls.started_at DESC`
    );
    return json(200, { calls: result.rows });
  }

  if (pathName.startsWith("/api/call/") && event.httpMethod === "GET") {
    const callId = Number(pathName.split("/").pop());
    const callResult = await pool.query(
      `SELECT calls.*, personas.name, personas.role
       FROM calls
       JOIN personas ON personas.id = calls.persona_id
       WHERE calls.id = $1`,
      [callId]
    );
    if (!callResult.rows.length) return json(404, { error: "Call not found" });

    const call = callResult.rows[0];
    const feedbackResult = await pool.query("SELECT * FROM feedback WHERE call_id = $1 ORDER BY created_at DESC LIMIT 1", [callId]);
    const feedbackRow = feedbackResult.rows[0];

    const feedback = feedbackRow
      ? {
          scores: {
            rapport: feedbackRow.rapport_score,
            discovery: feedbackRow.discovery_score,
            objection_handling: feedbackRow.objection_handling_score,
            value_proposition: feedbackRow.value_proposition_score,
            close: feedbackRow.close_score,
          },
          strengths: safeJson(feedbackRow.strengths, []),
          weaknesses: safeJson(feedbackRow.weaknesses, []),
          key_moments: safeJson(feedbackRow.key_moments, []),
        }
      : null;

    return json(200, {
      call: {
        id: call.id,
        started_at: call.started_at,
        ended_at: call.ended_at,
        duration_seconds: call.duration_seconds,
        company_context: call.company_context,
      },
      persona: { name: call.name, role: call.role },
      transcript: safeJson(call.transcript, []),
      feedback,
    });
  }

  return json(404, { error: "Not found" });
};

exports.handler = async (event) => {
  const rawPath = event.path || "/";
  const pathName = rawPath.replace(/^\/\.netlify\/functions\/api/, "") || "/";

  if (pathName.startsWith("/static/")) {
    const filePath = path.join(STATIC_DIR, pathName.replace("/static/", ""));
    if (!fs.existsSync(filePath)) {
      return { statusCode: 404, body: "Not found" };
    }
    return serveFile(filePath);
  }

  if (pathName.startsWith("/api/")) {
    try {
      return await handleDbApi(pathName, event);
    } catch (error) {
      console.error("api_error", error);
      return await handleMemoryApi(pathName, event);
    }
  }

  const routeMap = {
    "/": "index.html",
    "/pre-call": "pre_call.html",
    "/call": "call.html",
    "/feedback": "feedback.html",
    "/history": "history.html",
  };

  const template = routeMap[pathName];
  if (template) {
    const filePath = path.join(TEMPLATE_DIR, template);
    if (fs.existsSync(filePath)) {
      return serveFile(filePath);
    }
  }

  return { statusCode: 404, body: "Not found" };
};
