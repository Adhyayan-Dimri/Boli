(() => {
  const ACCOUNT_KEY = "boli_account_v1";

  const appLayout = document.getElementById("app-layout");
  const topbar = document.getElementById("topbar");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const sidebarOpenBtn = document.getElementById("sidebar-open-btn");
  const sidebarCloseBtn = document.getElementById("sidebar-close-btn");
  const newChatBtn = document.getElementById("new-chat-btn");
  const mobileNewChatBtn = document.getElementById("mobile-new-chat");
  const sidebarTempBtn = document.getElementById("sidebar-temp-btn");
  const tempChatToggle = document.getElementById("temp-chat-toggle");
  const tempBanner = document.getElementById("temp-banner");

  const historyLoggedIn = document.getElementById("history-logged-in");
  const historyGuest = document.getElementById("history-guest");
  const historyTempNotice = document.getElementById("history-temp-notice");
  const sessionListEl = document.getElementById("session-list");
  const noSessionsHint = document.getElementById("no-sessions-hint");

  const accountLoggedOut = document.getElementById("account-logged-out");
  const accountLoggedIn = document.getElementById("account-logged-in");
  const userInitials = document.getElementById("user-initials");
  const userDisplayName = document.getElementById("user-display-name");
  const openLoginBtn = document.getElementById("open-login-btn");
  const gateSigninBtn = document.getElementById("gate-signin-btn");
  const logoutBtn = document.getElementById("logout-btn");

  const openAtlasBtn = document.getElementById("open-atlas-btn");
  const atlasDialog = document.getElementById("atlas-dialog");
  const closeAtlasBtn = document.getElementById("close-atlas-btn");
  const atlasBentoGrid = document.getElementById("atlas-bento-grid");

  const loginDialog = document.getElementById("login-dialog");
  const closeLoginBtn = document.getElementById("close-login-btn");
  const loginForm = document.getElementById("login-form");
  const loginIdentifier = document.getElementById("login-identifier");
  const loginName = document.getElementById("login-name");
  const loginError = document.getElementById("login-error");
  const loginTempBtn = document.getElementById("login-temp-btn");

  const starterGrid = document.getElementById("starter-grid");
  const heroStage = document.getElementById("hero-stage");
  const chatLog = document.getElementById("chat-log");
  const threadScroll = document.getElementById("thread-scroll");
  const chatForm = document.getElementById("chat-form");
  const messageInput = document.getElementById("message-input");
  const sendBtn = document.getElementById("send-btn");
  const recordBtn = document.getElementById("record-btn");
  const recordLabel = document.getElementById("record-label");
  const audioUpload = document.getElementById("audio-upload");
  const dialectSelect = document.getElementById("dialect-select");
  const voiceReplyToggle = document.getElementById("voice-reply-toggle");
  const voiceReplyLabel = document.getElementById("voice-reply-label");
  const liveStatus = document.getElementById("live-status");
  const themeToggleBtn = document.getElementById("theme-toggle-btn");
  const himalayaSvg = document.querySelector(".himalaya-silhouette");

  let currentAccount = loadAccount();
  let savedSessions = [];
  let activeSessionId = `boli-${crypto.randomUUID().slice(0, 10)}`;
  let currentMessages = [];
  let isTemporary = false;
  let includeAudio = true;
  let isBusy = false;
  let mediaRecorder = null;
  let recordedChunks = [];
  let isRecording = false;
  let recordTimer = null;
  let recordSeconds = 0;

  // --- Account Persistence (only stores signed-in identity; chats stay in SQLite) ---
  function loadAccount() {
    try {
      const raw = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null");
      return raw && raw.account_id ? raw : null;
    } catch {
      return null;
    }
  }

  function saveAccount(acct) {
    try {
      if (acct) {
        localStorage.setItem(ACCOUNT_KEY, JSON.stringify(acct));
      } else {
        localStorage.removeItem(ACCOUNT_KEY);
      }
    } catch {}
  }

  // --- Theme Toggle (Modern Web Guidance 2-state pattern) ---
  function getSystemScheme() {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function applyColorSchemeMeta(value) {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.content = value || "light dark";
  }

  themeToggleBtn.addEventListener("click", () => {
    let stored = null;
    try {
      stored = localStorage.getItem("color-scheme");
    } catch {}
    const currentResolved = stored === "light" || stored === "dark" ? stored : getSystemScheme();
    const target = currentResolved === "dark" ? "light" : "dark";
    const system = getSystemScheme();

    try {
      if (target === system) {
        localStorage.removeItem("color-scheme");
        applyColorSchemeMeta("light dark");
      } else {
        localStorage.setItem("color-scheme", target);
        applyColorSchemeMeta(target);
      }
    } catch {
      applyColorSchemeMeta(target);
    }
  });

  window.addEventListener("storage", (e) => {
    if (e.key === "color-scheme") {
      applyColorSchemeMeta(e.newValue || "light dark");
    }
  });

  // --- Top-Layer Dialog Exit Animation Helper (Modern Web Guidance) ---
  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransition = getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay();
  }

  async function closeDialogSmoothly(dialog) {
    if (!dialog.open) return;
    if (!supportsTopLayerExit()) {
      dialog.setAttribute("data-closing", "");
      const animations = dialog.getAnimations({ subtree: true });
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 400)),
        ]);
      }
      if (!dialog.hasAttribute("data-closing")) return;
      dialog.removeAttribute("data-closing");
    }
    dialog.close();
  }

  function wireDialog(dialog, closeBtn) {
    closeBtn?.addEventListener("click", () => closeDialogSmoothly(dialog));
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      closeDialogSmoothly(dialog);
    });
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", (e) => {
        pressedOutside = isOutside(e);
      });
      dialog.addEventListener("pointerup", (e) => {
        if (pressedOutside && isOutside(e)) closeDialogSmoothly(dialog);
      });
    }
  }

  wireDialog(atlasDialog, closeAtlasBtn);
  wireDialog(loginDialog, closeLoginBtn);

  openAtlasBtn.addEventListener("click", () => {
    if (isMobileViewport()) closeMobileSidebar();
    atlasDialog.showModal();
  });

  function openLoginModal() {
    loginError.hidden = true;
    loginDialog.showModal();
  }

  openLoginBtn.addEventListener("click", openLoginModal);
  gateSigninBtn.addEventListener("click", openLoginModal);
  loginTempBtn.addEventListener("click", async () => {
    await closeDialogSmoothly(loginDialog);
    startFreshChat(true);
  });

  // --- Cursor Spotlight & Smooth Parallax Animations ---
  const prefersFinePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const noReducedMotion = window.matchMedia("(prefers-reduced-motion: no-preference)").matches;

  if (prefersFinePointer && noReducedMotion) {
    let targetX = window.innerWidth * 0.5;
    let targetY = window.innerHeight * 0.35;
    let curX = targetX;
    let curY = targetY;
    let rafPending = false;

    const tickHalo = () => {
      curX += (targetX - curX) * 0.14;
      curY += (targetY - curY) * 0.14;
      document.documentElement.style.setProperty("--cursor-x", `${curX.toFixed(1)}px`);
      document.documentElement.style.setProperty("--cursor-y", `${curY.toFixed(1)}px`);
      if (Math.abs(targetX - curX) > 0.5 || Math.abs(targetY - curY) > 0.5) {
        requestAnimationFrame(tickHalo);
      } else {
        rafPending = false;
      }
    };

    document.addEventListener("pointermove", (e) => {
      targetX = e.clientX;
      targetY = e.clientY;
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(tickHalo);
      }

      const card = e.target.closest(".spotlight-card");
      if (card) {
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - rect.left}px`);
        card.style.setProperty("--my", `${e.clientY - rect.top}px`);
      }
    });
  }

  // Scroll-Driven Topbar Frosted Elevation & Subtle Ridge Parallax
  threadScroll.addEventListener("scroll", () => {
    const y = threadScroll.scrollTop;
    topbar.classList.toggle("scrolled", y > 10);
    if (himalayaSvg && noReducedMotion) {
      const shift = Math.min(28, y * 0.08);
      himalayaSvg.style.transform = `translateY(${shift.toFixed(1)}px)`;
    }
  }, { passive: true });

  // IntersectionObserver Fallback for Scroll Entry Reveals when CSS view() is unsupported
  const supportsViewTimeline = window.CSS?.supports?.("(animation-timeline: view()) and (animation-range: entry)");
  let revealObserver = null;
  if (!supportsViewTimeline && noReducedMotion) {
    revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("reveal-visible");
            entry.target.classList.remove("reveal-pending");
            revealObserver.unobserve(entry.target);
          }
        }
      },
      { root: threadScroll, threshold: 0.08 }
    );
  }

  function observeMessageReveal(el) {
    if (revealObserver) {
      el.classList.add("reveal-pending");
      revealObserver.observe(el);
    }
  }

  // --- Sidebar Drawer ---
  function isMobileViewport() {
    return window.matchMedia("(max-width: 860px)").matches;
  }

  function openMobileSidebar() {
    appLayout.classList.add("sidebar-open");
    sidebarBackdrop.hidden = false;
  }

  function closeMobileSidebar() {
    appLayout.classList.remove("sidebar-open");
    sidebarBackdrop.hidden = true;
  }

  sidebarOpenBtn.addEventListener("click", () => {
    if (isMobileViewport()) openMobileSidebar();
    else appLayout.classList.remove("sidebar-collapsed");
  });

  sidebarCloseBtn.addEventListener("click", () => {
    if (isMobileViewport()) closeMobileSidebar();
    else appLayout.classList.toggle("sidebar-collapsed");
  });

  sidebarBackdrop.addEventListener("click", closeMobileSidebar);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && appLayout.classList.contains("sidebar-open")) {
      closeMobileSidebar();
    }
  });

  // --- Safe Rich Text Renderer (Zero innerHTML injection) ---
  function appendInlineBold(parent, text) {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        const strong = document.createElement("strong");
        strong.textContent = part.slice(2, -2);
        parent.appendChild(strong);
      } else if (part) {
        parent.appendChild(document.createTextNode(part));
      }
    }
  }

  function renderFormattedText(container, text) {
    const lines = String(text || "").split("\n");
    let currentList = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        currentList = null;
        continue;
      }
      if (/^([-*•])\s+/.test(line)) {
        if (!currentList) {
          currentList = document.createElement("ul");
          container.appendChild(currentList);
        }
        const li = document.createElement("li");
        appendInlineBold(li, line.replace(/^([-*•])\s+/, ""));
        currentList.appendChild(li);
      } else {
        currentList = null;
        const p = document.createElement("p");
        appendInlineBold(p, line);
        container.appendChild(p);
      }
    }
  }

  function createAvatarImg() {
    const img = document.createElement("img");
    img.src = "/static/boli-logo.png";
    img.alt = "";
    img.width = 34;
    img.height = 34;
    return img;
  }

  // --- Auth & Session UI Sync ---
  function syncAuthAndHistoryUI() {
    if (isTemporary) {
      historyLoggedIn.hidden = true;
      historyGuest.hidden = true;
      historyTempNotice.hidden = false;
      tempBanner.hidden = false;
    } else if (currentAccount) {
      historyLoggedIn.hidden = false;
      historyGuest.hidden = true;
      historyTempNotice.hidden = true;
      tempBanner.hidden = true;
    } else {
      historyLoggedIn.hidden = true;
      historyGuest.hidden = false;
      historyTempNotice.hidden = true;
      tempBanner.hidden = true;
    }

    if (currentAccount) {
      accountLoggedOut.hidden = true;
      accountLoggedIn.hidden = false;
      const name = currentAccount.display_name || currentAccount.identifier;
      userDisplayName.textContent = name;
      userInitials.textContent = name.slice(0, 2).toUpperCase();
    } else {
      accountLoggedOut.hidden = false;
      accountLoggedIn.hidden = true;
    }

    sidebarTempBtn.setAttribute("aria-pressed", String(isTemporary));
    tempChatToggle.setAttribute("aria-pressed", String(isTemporary));
    renderSessionList();
  }

  function renderSessionList() {
    sessionListEl.textContent = "";
    if (!currentAccount || isTemporary) return;

    noSessionsHint.hidden = savedSessions.length > 0;
    for (const s of savedSessions) {
      const li = document.createElement("li");
      li.className = `session-item${s.session_id === activeSessionId ? " active" : ""}`;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "session-btn";
      btn.textContent = s.title || "New Chat";
      btn.addEventListener("click", () => loadSavedSession(s.session_id));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "session-delete-btn";
      delBtn.setAttribute("aria-label", `Delete chat ${s.title}`);
      delBtn.textContent = "✕";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await deleteSavedSession(s.session_id);
      });

      li.append(btn, delBtn);
      sessionListEl.appendChild(li);
    }
  }

  async function refreshAccountSessions() {
    if (!currentAccount) {
      savedSessions = [];
      syncAuthAndHistoryUI();
      return;
    }
    try {
      const resp = await fetch(`/api/sessions?account_id=${encodeURIComponent(currentAccount.account_id)}`);
      if (!resp.ok) throw new Error();
      const data = await resp.json();
      savedSessions = data.sessions || [];
    } catch {
      savedSessions = [];
    }
    syncAuthAndHistoryUI();
  }

  async function loadSavedSession(sessionId) {
    if (!currentAccount || isTemporary) return;
    try {
      const resp = await fetch(
        `/api/sessions/${encodeURIComponent(sessionId)}/messages?account_id=${encodeURIComponent(currentAccount.account_id)}`
      );
      if (!resp.ok) throw new Error();
      const data = await resp.json();
      activeSessionId = data.session_id;
      currentMessages = data.messages || [];
      renderActiveThread();
      renderSessionList();
      if (isMobileViewport()) closeMobileSidebar();
    } catch {
      setStatus("Could not load that chat.");
    }
  }

  async function deleteSavedSession(sessionId) {
    if (!currentAccount) return;
    await fetch(
      `/api/sessions/${encodeURIComponent(sessionId)}?account_id=${encodeURIComponent(currentAccount.account_id)}`,
      { method: "DELETE" }
    ).catch(() => {});
    savedSessions = savedSessions.filter((s) => s.session_id !== sessionId);
    if (activeSessionId === sessionId) {
      startFreshChat(false);
    } else {
      renderSessionList();
    }
  }

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const identifier = loginIdentifier.value.trim();
    const displayName = loginName.value.trim();
    if (identifier.length < 2) {
      loginError.textContent = "Please enter at least 2 characters.";
      loginError.hidden = false;
      loginIdentifier.focus();
      return;
    }

    try {
      const resp = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, display_name: displayName || null }),
      });
      if (!resp.ok) throw new Error();
      const data = await resp.json();
      currentAccount = {
        account_id: data.account_id,
        identifier: data.identifier,
        display_name: data.display_name,
      };
      saveAccount(currentAccount);
      savedSessions = data.sessions || [];
      isTemporary = false;
      startFreshChat(false);
      await closeDialogSmoothly(loginDialog);
      loginForm.reset();
    } catch {
      loginError.textContent = "Sign in failed. Please try again.";
      loginError.hidden = false;
    }
  });

  logoutBtn.addEventListener("click", () => {
    currentAccount = null;
    saveAccount(null);
    savedSessions = [];
    startFreshChat(false);
  });

  function toggleTemporaryMode() {
    isTemporary = !isTemporary;
    startFreshChat(isTemporary);
  }

  sidebarTempBtn.addEventListener("click", toggleTemporaryMode);
  tempChatToggle.addEventListener("click", toggleTemporaryMode);

  // --- Thread Rendering ---
  function renderUserTurn(msg) {
    const article = document.createElement("article");
    article.className = "turn-user";

    if (msg.isVoice) {
      const tag = document.createElement("span");
      tag.className = "turn-user-tag";
      tag.textContent = "🎙️ Voice message";
      article.appendChild(tag);
    }

    const p = document.createElement("p");
    p.className = "turn-text";
    p.textContent = msg.text;
    article.appendChild(p);
    chatLog.appendChild(article);
    observeMessageReveal(article);
  }

  function renderAssistantTurn(msg, autoplay = false) {
    const article = document.createElement("article");
    article.className = "turn-assistant";

    const avatar = document.createElement("div");
    avatar.className = "assistant-avatar";
    avatar.appendChild(createAvatarImg());

    const body = document.createElement("div");
    body.className = "assistant-body";

    const meta = document.createElement("div");
    meta.className = "assistant-meta";

    const name = document.createElement("span");
    name.className = "assistant-name";
    name.textContent = "BOLI";

    const dialectBadge = document.createElement("span");
    dialectBadge.className = "dialect-badge";
    dialectBadge.textContent = msg.dialectLabel || "हिन्दी";

    meta.append(name, dialectBadge);

    const content = document.createElement("div");
    content.className = "assistant-content";
    renderFormattedText(content, msg.text);

    body.append(meta, content);

    if (msg.audioUrl) {
      const audioCard = document.createElement("div");
      audioCard.className = "audio-card";

      const audio = document.createElement("audio");
      audio.controls = true;
      audio.preload = "auto";
      audio.src = msg.audioUrl;
      audio.setAttribute("aria-label", "BOLI spoken reply");
      audioCard.appendChild(audio);
      body.appendChild(audioCard);

      if (autoplay) audio.play().catch(() => {});
    }

    const actions = document.createElement("div");
    actions.className = "assistant-actions";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "mini-action-btn";
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(msg.text);
        copyBtn.textContent = "Copied ✓";
        setTimeout(() => {
          copyBtn.textContent = "Copy";
        }, 1600);
      } catch {}
    });
    actions.appendChild(copyBtn);

    if (Array.isArray(msg.sources)) {
      for (const src of msg.sources) {
        const chip = document.createElement("span");
        chip.className = "source-chip";
        chip.textContent = `📌 ${src.title}`;
        actions.appendChild(chip);
      }
    }

    body.appendChild(actions);
    article.append(avatar, body);
    chatLog.appendChild(article);
    observeMessageReveal(article);
  }

  function appendThinkingIndicator() {
    const article = document.createElement("article");
    article.className = "turn-assistant";
    article.id = "thinking-indicator";

    const avatar = document.createElement("div");
    avatar.className = "assistant-avatar";
    avatar.appendChild(createAvatarImg());

    const body = document.createElement("div");
    body.className = "assistant-body";

    const meta = document.createElement("div");
    meta.className = "assistant-meta";
    const name = document.createElement("span");
    name.className = "assistant-name";
    name.textContent = "BOLI सोच रही है...";
    meta.appendChild(name);

    const dots = document.createElement("div");
    dots.className = "thinking-dots";
    dots.innerHTML = "<span></span><span></span><span></span>";

    body.append(meta, dots);
    article.append(avatar, body);
    chatLog.appendChild(article);
    scrollToBottom();
  }

  function removeThinkingIndicator() {
    document.getElementById("thinking-indicator")?.remove();
  }

  function scrollToBottom() {
    threadScroll.scrollTop = threadScroll.scrollHeight;
  }

  function renderActiveThread() {
    chatLog.textContent = "";
    if (currentMessages.length === 0) {
      heroStage.hidden = false;
      chatLog.hidden = true;
    } else {
      heroStage.hidden = true;
      chatLog.hidden = false;
      for (const msg of currentMessages) {
        if (msg.role === "user") renderUserTurn(msg);
        else renderAssistantTurn(msg, false);
      }
      scrollToBottom();
    }
  }

  function startFreshChat(tempFlag = isTemporary) {
    isTemporary = tempFlag;
    activeSessionId = `${isTemporary ? "temp" : "boli"}-${crypto.randomUUID().slice(0, 10)}`;
    currentMessages = [];
    syncAuthAndHistoryUI();
    renderActiveThread();
    if (isMobileViewport()) closeMobileSidebar();
    messageInput.focus();
  }

  // --- Composer ---
  function autoResizeInput() {
    messageInput.style.height = "auto";
    messageInput.style.height = `${Math.min(messageInput.scrollHeight, 160)}px`;
    sendBtn.disabled = isBusy || messageInput.value.trim().length === 0;
  }

  function setStatus(text) {
    liveStatus.textContent = text;
  }

  function setBusy(busy) {
    isBusy = busy;
    sendBtn.disabled = busy || messageInput.value.trim().length === 0;
  }

  async function sendTextMessage(rawText) {
    const text = rawText.trim();
    if (!text || isBusy) return;

    const userMsg = { role: "user", text, isVoice: false };
    currentMessages.push(userMsg);

    heroStage.hidden = true;
    chatLog.hidden = false;
    renderUserTurn(userMsg);

    messageInput.value = "";
    autoResizeInput();
    setBusy(true);
    appendThinkingIndicator();

    try {
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          user_id: activeSessionId,
          account_id: !isTemporary && currentAccount ? currentAccount.account_id : null,
          temporary: isTemporary,
          preferred_dialect: dialectSelect.value || null,
          include_audio: includeAudio,
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();

      removeThinkingIndicator();
      const assistantMsg = {
        role: "assistant",
        text: data.reply_text,
        dialectLabel: data.dialect_label || data.detected_dialect,
        audioUrl: data.audio_url,
        sources: data.sources || [],
      };
      currentMessages.push(assistantMsg);
      renderAssistantTurn(assistantMsg, includeAudio);
      scrollToBottom();
      setStatus("");

      if (!isTemporary && currentAccount) {
        refreshAccountSessions();
      }
    } catch {
      removeThinkingIndicator();
      setStatus("Could not reach BOLI right now. Please try again.");
    } finally {
      setBusy(false);
      messageInput.focus();
    }
  }

  async function sendAudioBlob(blob, filename) {
    if (isBusy) return;

    heroStage.hidden = true;
    chatLog.hidden = false;
    setBusy(true);
    setStatus("Listening...");
    appendThinkingIndicator();

    try {
      const formData = new FormData();
      formData.append("audio", blob, filename);
      formData.append("user_id", activeSessionId);
      if (!isTemporary && currentAccount) {
        formData.append("account_id", currentAccount.account_id);
      }
      formData.append("temporary", String(isTemporary));
      if (dialectSelect.value) {
        formData.append("preferred_dialect", dialectSelect.value);
      }
      formData.append("include_audio", String(includeAudio));

      const resp = await fetch("/api/voice", { method: "POST", body: formData });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();

      removeThinkingIndicator();
      const heardText = data.input_text || "[Voice note]";
      const userMsg = { role: "user", text: heardText, isVoice: true };
      const assistantMsg = {
        role: "assistant",
        text: data.reply_text,
        dialectLabel: data.dialect_label || data.detected_dialect,
        audioUrl: data.audio_url,
        sources: data.sources || [],
      };

      currentMessages.push(userMsg, assistantMsg);
      renderUserTurn(userMsg);
      renderAssistantTurn(assistantMsg, includeAudio);
      scrollToBottom();
      setStatus("");

      if (!isTemporary && currentAccount) {
        refreshAccountSessions();
      }
    } catch {
      removeThinkingIndicator();
      setStatus("Could not process audio. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // --- Event Listeners ---
  messageInput.addEventListener("input", autoResizeInput);
  messageInput.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendTextMessage(messageInput.value);
    }
  });

  chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    sendTextMessage(messageInput.value);
  });

  newChatBtn.addEventListener("click", () => startFreshChat(false));
  mobileNewChatBtn.addEventListener("click", () => startFreshChat(false));

  starterGrid.addEventListener("click", (e) => {
    const prompt = e.target.closest(".starter-card")?.getAttribute("data-prompt");
    if (prompt) sendTextMessage(prompt);
  });

  atlasBentoGrid.addEventListener("click", async (e) => {
    const prompt = e.target.closest(".bento-card")?.getAttribute("data-prompt");
    if (prompt) {
      await closeDialogSmoothly(atlasDialog);
      sendTextMessage(prompt);
    }
  });

  voiceReplyToggle.addEventListener("click", () => {
    includeAudio = !includeAudio;
    voiceReplyToggle.setAttribute("aria-pressed", String(includeAudio));
    voiceReplyLabel.textContent = includeAudio ? "Voice" : "Muted";
  });

  dialectSelect.addEventListener("change", () => {
    const label = dialectSelect.options[dialectSelect.selectedIndex]?.textContent || "Auto-Dialect";
    setStatus(`Switched to ${label} — next reply will follow this language.`);
  });

  audioUpload.addEventListener("change", () => {
    const file = audioUpload.files?.[0];
    if (file) {
      sendAudioBlob(file, file.name);
      audioUpload.value = "";
    }
  });

  recordBtn.addEventListener("click", async () => {
    if (!isRecording) {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setStatus("Mic recording is unavailable in this browser; please upload an audio file.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recordedChunks = [];
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.addEventListener("dataavailable", (evt) => {
          if (evt.data.size > 0) recordedChunks.push(evt.data);
        });
        mediaRecorder.addEventListener("stop", () => {
          stream.getTracks().forEach((t) => t.stop());
          clearInterval(recordTimer);
          recordLabel.textContent = "Speak";
          const mime = mediaRecorder.mimeType || "audio/webm";
          const ext = mime.includes("ogg") ? "ogg" : "webm";
          const blob = new Blob(recordedChunks, { type: mime });
          if (blob.size > 0) sendAudioBlob(blob, `recording.${ext}`);
        });
        mediaRecorder.start();
        isRecording = true;
        recordSeconds = 0;
        recordBtn.setAttribute("aria-pressed", "true");
        recordLabel.textContent = "0:00 • Stop";
        recordTimer = setInterval(() => {
          recordSeconds += 1;
          const mins = Math.floor(recordSeconds / 60);
          const secs = String(recordSeconds % 60).padStart(2, "0");
          recordLabel.textContent = `${mins}:${secs} • Stop`;
        }, 1000);
        setStatus("Listening... tap Stop when done.");
      } catch {
        setStatus("Microphone permission denied.");
      }
    } else {
      mediaRecorder?.stop();
      isRecording = false;
      recordBtn.setAttribute("aria-pressed", "false");
    }
  });

  // Initialize
  refreshAccountSessions();
  renderActiveThread();
  autoResizeInput();
})();
