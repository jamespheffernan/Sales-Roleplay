const page = document.body.dataset.page;

const api = {
  startCall: (categories = []) =>
    fetch("/api/start-call", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categories }),
    }).then((res) => res.json()),
  sendMessage: (callId, message) =>
    fetch("/api/send-message", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ call_id: callId, message }),
    }).then((res) => res.json()),
  endCall: (callId, endedBy = "user") =>
    fetch("/api/end-call", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ call_id: callId, ended_by: endedBy }),
    }).then((res) => res.json()),
  callDetail: (callId) => fetch(`/api/call/${callId}`).then((res) => res.json()),
  callHistory: (search) => {
    const query = search ? `?search=${encodeURIComponent(search)}` : "";
    return fetch(`/api/calls${query}`).then((res) => res.json());
  },
  personaCategories: () => fetch("/api/persona-categories").then((res) => res.json()),
};

const storage = {
  set: (key, value) => sessionStorage.setItem(key, JSON.stringify(value)),
  get: (key) => {
    const value = sessionStorage.getItem(key);
    return value ? JSON.parse(value) : null;
  },
};

if (page === "index") {
  const optionsContainer = document.getElementById("stakeholder-options");
  const selectAllBtn = document.getElementById("select-all-stakeholders");
  const clearBtn = document.getElementById("clear-stakeholders");
  const defaultGroups = ["Investor", "Traveler", "Host/Management Company"];

  const getSelectedCategories = () => {
    if (!optionsContainer) return [];
    return Array.from(optionsContainer.querySelectorAll("input[type='checkbox']:checked")).map(
      (input) => input.value
    );
  };

  const renderOptions = (categories) => {
    if (!optionsContainer) return;
    if (!categories.length) {
      optionsContainer.innerHTML = "<p class='muted'>No stakeholder types found.</p>";
      return;
    }
    optionsContainer.innerHTML = categories
      .map(
        (category) => `
        <label class="option-item">
          <input type="checkbox" value="${category}" />
          <span>${category}</span>
        </label>
      `
      )
      .join("");
  };

  api
    .personaCategories()
    .then((data) => renderOptions((data.categories || []).length ? data.categories : defaultGroups))
    .catch(() => {
      renderOptions(defaultGroups);
    });

  if (selectAllBtn) {
    selectAllBtn.addEventListener("click", () => {
      if (!optionsContainer) return;
      optionsContainer
        .querySelectorAll("input[type='checkbox']")
        .forEach((input) => (input.checked = true));
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      if (!optionsContainer) return;
      optionsContainer
        .querySelectorAll("input[type='checkbox']")
        .forEach((input) => (input.checked = false));
    });
  }

  document.getElementById("start-call").addEventListener("click", async () => {
    const selected = getSelectedCategories();
    storage.set("selectedCategories", selected);
    const data = await api.startCall(selected);
    storage.set("currentCall", data);
    window.location.href = `/pre-call?call_id=${data.call_id}`;
  });
}

if (page === "pre-call") {
  const current = storage.get("currentCall");
  const selectedCategories = storage.get("selectedCategories") || [];
  const container = document.getElementById("pre-call-content");
  if (current) {
    const focusLabel = selectedCategories.length ? selectedCategories.join(", ") : "Mixed";
    container.innerHTML = `
      <h2>${current.pre_call.company_name}</h2>
      <p><strong>${current.persona.name}</strong> — ${current.persona.role}</p>
      <p>${current.pre_call.meeting_context}</p>
      <p class="muted">Stakeholder focus: ${focusLabel}</p>
      <p class="muted">${current.pre_call.company_context}</p>
    `;
  }
  document.getElementById("begin-call").addEventListener("click", () => {
    if (current) {
      window.location.href = `/call?call_id=${current.call_id}`;
    }
  });
}

if (page === "call") {
  const url = new URL(window.location.href);
  const callId = url.searchParams.get("call_id");
  const chatWindow = document.getElementById("chat-window");
  const timerValue = document.getElementById("timer-value");
  const voiceStatus = document.getElementById("voice-status");
  const toggleVoice = document.getElementById("toggle-voice");
  const llmBadge = document.getElementById("llm-badge");
  const sendButton = document.getElementById("send-message");
  const input = document.getElementById("text-input");
  const suggestButton = document.getElementById("suggest-reply");
  const suggestionBody = document.getElementById("suggestion-body");
  const useSuggestion = document.getElementById("use-suggestion");

  let recognition;
  let listening = false;
  let timerInterval;

  const autoResizeInput = () => {
    if (!input) return;
    input.style.height = "auto";
    const computed = window.getComputedStyle(input);
    const minHeight = parseInt(computed.minHeight, 10);
    const maxHeight = parseInt(computed.maxHeight, 10);
    const nextHeight = input.scrollHeight;
    const safeMin = Number.isFinite(minHeight) ? minHeight : 0;
    if (Number.isFinite(maxHeight)) {
      const bounded = Math.max(safeMin, Math.min(nextHeight, maxHeight));
      input.style.height = `${bounded}px`;
      input.style.overflowY = nextHeight > maxHeight ? "auto" : "hidden";
    } else {
      input.style.height = `${Math.max(safeMin, nextHeight)}px`;
    }
  };

  const renderMessage = (message) => {
    const node = document.createElement("div");
    node.className = `message ${message.role}`;
    node.textContent = message.content;
    chatWindow.appendChild(node);
    chatWindow.scrollTop = chatWindow.scrollHeight;
  };

  const updateTimer = (startTime) => {
    const total = 20 * 60 * 1000;
    const startedAt = new Date(startTime).getTime();
    timerInterval = setInterval(async () => {
      const now = Date.now();
      const remaining = Math.max(0, total - (now - startedAt));
      const minutes = String(Math.floor(remaining / 60000)).padStart(2, "0");
      const seconds = String(Math.floor((remaining % 60000) / 1000)).padStart(2, "0");
      timerValue.textContent = `${minutes}:${seconds}`;
      if (remaining <= 0) {
        clearInterval(timerInterval);
        const result = await api.endCall(callId, "timer");
        storage.set("latestFeedback", result);
        window.location.href = `/feedback?call_id=${callId}`;
      }
    }, 1000);
  };

  const setupVoice = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toggleVoice.disabled = true;
      toggleVoice.textContent = "Voice Unsupported";
      return;
    }
    recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      let transcript = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        transcript += event.results[i][0].transcript;
      }
      input.value = transcript;
      autoResizeInput();
    };

    recognition.onstart = () => {
      listening = true;
      voiceStatus.textContent = "🎤 Listening...";
      toggleVoice.textContent = "Stop Voice Input";
    };

    recognition.onend = () => {
      listening = false;
      voiceStatus.textContent = "🎤 Idle";
      toggleVoice.textContent = "Start Voice Input";
    };
  };

  const sendMessage = async () => {
    const message = input.value.trim();
    if (!message) return;
    renderMessage({ role: "user", content: message });
    input.value = "";
    autoResizeInput();
    if (llmBadge) {
      llmBadge.textContent = "LLM: thinking...";
    }
    const startedAt = Date.now();
    const response = await api.sendMessage(callId, message);
    renderMessage({ role: "assistant", content: response.reply });
    if (llmBadge) {
      const meta = response.meta || {};
      const latency = meta.latency_ms ?? Date.now() - startedAt;
      if (meta.provider === "fallback") {
        const reason = meta.reason ? ` (${meta.reason})` : "";
        llmBadge.textContent = `LLM: fallback${reason} · ${latency}ms`;
      } else {
        const model = meta.model || "unknown";
        llmBadge.textContent = `LLM: ${model} · ${latency}ms`;
      }
    }
  };

  const suggestReply = async () => {
    if (suggestionBody) {
      suggestionBody.textContent = "Generating suggestion...";
    }
    const startedAt = Date.now();
    const response = await fetch("/api/suggest-answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ call_id: callId }),
    }).then((res) => res.json());
    if (suggestionBody) {
      suggestionBody.textContent = response.suggestion || "No suggestion available.";
    }
    if (llmBadge) {
      const meta = response.meta || {};
      const latency = meta.latency_ms ?? Date.now() - startedAt;
      if (meta.provider === "fallback") {
        const reason = meta.reason ? ` (${meta.reason})` : "";
        llmBadge.textContent = `LLM: fallback${reason} · ${latency}ms`;
      } else {
        const model = meta.model || "unknown";
        llmBadge.textContent = `LLM: ${model} · ${latency}ms`;
      }
    }
  };

  toggleVoice.addEventListener("click", () => {
    if (!recognition) return;
    if (listening) {
      recognition.stop();
    } else {
      recognition.start();
    }
  });

  sendButton.addEventListener("click", sendMessage);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendMessage();
    }
  });
  input.addEventListener("input", autoResizeInput);
  autoResizeInput();
  if (suggestButton) {
    suggestButton.addEventListener("click", suggestReply);
  }
  if (useSuggestion) {
    useSuggestion.addEventListener("click", () => {
      if (!suggestionBody) return;
      const text = suggestionBody.textContent.trim();
      if (text && text !== "Generating suggestion...") {
        input.value = text;
        input.focus();
        autoResizeInput();
      }
    });
  }

  document.getElementById("end-call").addEventListener("click", async () => {
    const confirmed = window.confirm("End call early?");
    if (!confirmed) return;
    clearInterval(timerInterval);
    const result = await api.endCall(callId, "user");
    storage.set("latestFeedback", result);
    window.location.href = `/feedback?call_id=${callId}`;
  });

  (async () => {
    const data = await api.callDetail(callId);
    document.getElementById("persona-name").textContent = data.persona.name;
    document.getElementById("persona-role").textContent = data.persona.role;
    document.getElementById("persona-company").textContent = data.call.company_context || "Company context";
    chatWindow.innerHTML = "";
    data.transcript.forEach(renderMessage);
    updateTimer(data.call.started_at);
    setupVoice();
  })();
}

if (page === "feedback") {
  const url = new URL(window.location.href);
  const callId = url.searchParams.get("call_id");
  const container = document.getElementById("feedback-content");

  const renderScoreRow = (label, value) => `
    <div class="score-row">
      <span>${label}</span>
      <div class="score-bar"><span style="width:${value * 10}%"></span></div>
      <strong>${value}/10</strong>
    </div>
  `;

  (async () => {
    const data = await api.callDetail(callId);
    const feedback = data.feedback;
    if (!feedback) {
      container.innerHTML = "<p>No feedback found for this call.</p>";
      return;
    }
    container.innerHTML = `
      <h2>${data.persona.name} (${data.persona.role})</h2>
      <p>Duration: ${Math.floor((data.call.duration_seconds || 0) / 60)}:${String((data.call.duration_seconds || 0) % 60).padStart(2, "0")}</p>
      <div class="scores">
        ${renderScoreRow("Rapport Building", feedback.scores.rapport)}
        ${renderScoreRow("Discovery & Needs Analysis", feedback.scores.discovery)}
        ${renderScoreRow("Objection Handling", feedback.scores.objection_handling)}
        ${renderScoreRow("Value Proposition", feedback.scores.value_proposition)}
        ${renderScoreRow("Close", feedback.scores.close)}
      </div>
      <h3>Strengths</h3>
      <ul>${feedback.strengths.map((item) => `<li>${item}</li>`).join("")}</ul>
      <h3>Areas for Improvement</h3>
      <ul>${feedback.weaknesses.map((item) => `<li>${item}</li>`).join("")}</ul>
      <h3>Key Moments</h3>
      <ul>${feedback.key_moments.map((item) => `<li>${item.time} - ${item.description}</li>`).join("")}</ul>
    `;
  })();
}

if (page === "history") {
  const list = document.getElementById("history-list");
  const searchInput = document.getElementById("history-search");
  const searchBtn = document.getElementById("history-search-btn");

  const render = async (search) => {
    const data = await api.callHistory(search);
    if (!data.calls.length) {
      list.innerHTML = "<p>No calls yet.</p>";
      return;
    }
    list.innerHTML = `
      <div class="list">
        ${data.calls
          .map(
            (call) => `
          <div class="list-item">
            <strong>${call.persona_name || "Persona"}</strong> — ${call.persona_role || ""}
            <p>${call.company_context || ""}</p>
            <p>Started: ${new Date(call.started_at).toLocaleString()}</p>
            <a class="secondary" href="/feedback?call_id=${call.id}">View Details</a>
          </div>
        `
          )
          .join("")}
      </div>
    `;
  };

  searchBtn.addEventListener("click", () => render(searchInput.value.trim()));
  render();
}
