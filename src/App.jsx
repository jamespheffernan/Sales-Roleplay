import { Agentation } from "agentation";
import { useState, useEffect } from "react";

// Index Page Component
function IndexPage() {
  const [stakeholders, setStakeholders] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/stakeholders")
      .then((res) => res.json())
      .then((data) => {
        setStakeholders(data.categories || []);
        setLoading(false);
      })
      .catch(() => {
        // Fallback to default stakeholders
        setStakeholders(["Investor", "Traveler", "Host/Management Company"]);
        setLoading(false);
      });
  }, []);

  const toggleStakeholder = (stakeholder) => {
    const newSelected = new Set(selected);
    if (newSelected.has(stakeholder)) {
      newSelected.delete(stakeholder);
    } else {
      newSelected.add(stakeholder);
    }
    setSelected(newSelected);
  };

  const selectAll = () => setSelected(new Set(stakeholders));
  const clearAll = () => setSelected(new Set());

  const startCall = () => {
    const categories = Array.from(selected);
    const params = categories.length 
      ? "?" + categories.map((c) => `category=${encodeURIComponent(c)}`).join("&")
      : "";
    window.location.href = `/call${params}`;
  };

  return (
    <div className="app">
      <header className="app-header">
        <h1>KitchenLux Sales Trainer</h1>
        <p>Practice realistic sales calls with AI-driven personas.</p>
      </header>
      <main className="centered">
        <section className="filter-card">
          <h2>Pick a stakeholder type</h2>
          <p className="muted">
            Choose Investor, Traveler, or Host/Management Company. Leave everything unchecked to get a mix.
          </p>
          <div className="option-actions">
            <button className="secondary" type="button" onClick={selectAll}>
              Select All
            </button>
            <button className="ghost" type="button" onClick={clearAll}>
              Clear
            </button>
          </div>
          <div className="option-grid" id="stakeholder-options">
            {loading ? (
              <div className="loading">Loading stakeholder types...</div>
            ) : (
              stakeholders.map((stakeholder) => (
                <label key={stakeholder} className="option-item">
                  <input
                    type="checkbox"
                    checked={selected.has(stakeholder)}
                    onChange={() => toggleStakeholder(stakeholder)}
                  />
                  {stakeholder}
                </label>
              ))
            )}
          </div>
        </section>
        <button className="primary" id="start-call" onClick={startCall}>
          Start New Call
        </button>
        <a className="secondary" href="/history">View Call History</a>
      </main>
    </div>
  );
}

// Call Page Component  
function CallPage() {
  return (
    <div className="app call-layout">
      <aside className="sidebar">
        <div className="persona-info">
          <h2 id="persona-name">Persona</h2>
          <p id="persona-role">Role</p>
          <p id="persona-company">Company</p>
        </div>
        <div className="timer">
          <span>Timer</span>
          <strong id="timer-value">20:00</strong>
        </div>
        <div className="voice-status" id="voice-status">🎤 Idle</div>
        <button className="secondary" id="toggle-voice">Start Voice Input</button>
      </aside>
      <main className="chat-area">
        <div className="chat-header">
          <div className="chat-title">
            <h1>KitchenLux Sales Trainer</h1>
            <span className="llm-badge" id="llm-badge">LLM: initializing</span>
          </div>
          <button className="danger" id="end-call">End Call</button>
        </div>
        <div className="chat-window" id="chat-window"></div>
        <div className="chat-input">
          <textarea
            id="text-input"
            className="chat-input-box"
            placeholder="Type your response... (Shift + Enter for a new line)"
            rows={6}
            style={{ minHeight: "160px" }}
          ></textarea>
          <button className="primary" id="send-message">Send</button>
        </div>
        <div className="suggestion-panel">
          <div className="suggestion-header">
            <span>Need help? Get a suggested reply.</span>
            <button className="secondary" id="suggest-reply">Suggest an Answer</button>
          </div>
          <div className="suggestion-body" id="suggestion-body"></div>
          <div className="suggestion-actions">
            <button className="primary" id="use-suggestion">Use Suggestion</button>
          </div>
        </div>
      </main>
    </div>
  );
}

// History Page Component
function HistoryPage() {
  return (
    <div className="app">
      <header className="app-header">
        <h1>Call History</h1>
        <p>Review your past sales calls.</p>
      </header>
      <main className="centered">
        <div id="history-list" className="history-list">
          <div className="loading">Loading call history...</div>
        </div>
        <a className="secondary" href="/">Back to Home</a>
      </main>
    </div>
  );
}

// Feedback Page Component
function FeedbackPage() {
  return (
    <div className="app">
      <header className="app-header">
        <h1>Call Feedback</h1>
        <p>Review your performance.</p>
      </header>
      <main className="centered">
        <div id="feedback-content" className="feedback-content">
          <div className="loading">Loading feedback...</div>
        </div>
        <a className="secondary" href="/history">Back to History</a>
      </main>
    </div>
  );
}

// Pre-call Page Component
function PreCallPage() {
  return (
    <div className="app">
      <header className="app-header">
        <h1>Pre-Call Briefing</h1>
        <p>Prepare for your sales call.</p>
      </header>
      <main className="centered">
        <div id="briefing-content" className="briefing-content">
          <div className="loading">Loading briefing...</div>
        </div>
        <button className="primary" onClick={() => window.location.href = "/call"}>Start Call</button>
      </main>
    </div>
  );
}

// Router Component
function Router() {
  const path = window.location.pathname;
  
  switch (path) {
    case "/call":
      return <CallPage />;
    case "/history":
      return <HistoryPage />;
    case "/feedback":
      return <FeedbackPage />;
    case "/pre-call":
      return <PreCallPage />;
    case "/":
    default:
      return <IndexPage />;
  }
}

// Main App Component with Agentation
function App() {
  const [sessionId, setSessionId] = useState(null);

  return (
    <>
      <Router />
      {import.meta.env.DEV && (
        <Agentation
          endpoint="http://localhost:4747"
          onSessionCreated={(id) => {
            console.log("Agentation session started:", id);
            setSessionId(id);
          }}
        />
      )}
    </>
  );
}

export default App;
