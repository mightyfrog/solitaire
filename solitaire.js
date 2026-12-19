/* Classic Klondike Solitaire Game Engine & UI Controller */
(function () {
  'use strict';

  const Art = window.SolitaireCardArt;
  const STORAGE_KEY = 'solitaire_options_v1';
  const SESSION_KEY = 'solitaire_session_v1';
  const STATS_KEY = 'solitaire_stats_v1';

  /* ==================== Options & State ==================== */
  const defaultOptions = {
    drawMode: 3,            // 1 (Draw one) | 3 (Draw three)
    scoringMode: 'standard',// 'standard' | 'vegas' | 'none'
    timedGame: true,
    showStatusBar: true,
    outlineDragging: false,
    keepScore: false,       // Only active in Vegas scoring
    saveGameOnExit: true,   // Persist mid-game board state across window close
    showWinRate: true,      // Display win rate statistics
    cardBackId: 'dolphin'   // Default Twin Medallion Dolphin card back
  };

  let options = loadOptions();
  let stats = loadStats();

  let state = {
    stock: [],
    waste: [],
    wasteVisibleCount: 0,
    foundations: [[], [], [], []],
    tableau: [[], [], [], [], [], [], []],
    score: 0,
    vegasCumulativeScore: 0,
    recycleCount: 0,
    elapsedSeconds: 0,
    timerStarted: false,
    timerPaused: false,
    hasMoved: false,
    outcome: null,          // null (in progress) | 'won' | 'lost'
    preLossStreak: 0,
    deadlockDrawsRequired: null,
    deadlockDrawsDone: 0,
    won: false,
    undoStack: []
  };

  let timerIntervalId = null;
  let activeMenuId = null;
  let dragSession = null;
  let cascadeAnim = null;
  let selectedDeckPreviewId = options.cardBackId;

  /* ==================== DOM References ==================== */
  const tableArea = document.getElementById('table-area');
  const stockEl = document.getElementById('stock-pile');
  const wasteEl = document.getElementById('waste-pile');
  const foundationEls = [0, 1, 2, 3].map((i) => document.getElementById(`foundation-${i}`));
  const tableauEls = [0, 1, 2, 3, 4, 5, 6].map((i) => document.getElementById(`tableau-${i}`));
  const dragLayer = document.getElementById('drag-layer');
  const outlineBox = document.getElementById('outline-drag-box');
  const victoryCanvas = document.getElementById('victory-canvas');

  const statusBar = document.getElementById('status-bar');
  const statusMessageEl = document.getElementById('status-message');
  const statusWinRateEl = document.getElementById('status-winrate');
  const menuWinRateEl = document.getElementById('menu-winrate');
  const statusScoreEl = document.getElementById('status-score');
  const statusTimeEl = document.getElementById('status-time');

  const menuUndoBtn = document.getElementById('menu-undo-btn');
  const menuTriggers = Array.from(document.querySelectorAll('.menu-trigger'));

  const optionsDialog = document.getElementById('options-dialog');
  const optionsForm = document.getElementById('options-form');
  const optKeepScoreInput = document.getElementById('opt-keep-score');
  const optKeepScoreLabel = document.getElementById('opt-keep-score-label');
  const optResetStatsBtn = document.getElementById('opt-reset-stats');

  const deckDialog = document.getElementById('deck-dialog');
  const deckGrid = document.getElementById('deck-grid');

  const helpDialog = document.getElementById('help-dialog');
  const aboutDialog = document.getElementById('about-dialog');
  const aboutIconEl = document.getElementById('about-icon');

  const winDialog = document.getElementById('win-dialog');
  const winSummaryEl = document.getElementById('win-summary');

  const deadlockDialog = document.getElementById('deadlock-dialog');
  const deadlockSummaryEl = document.getElementById('deadlock-summary');
  const deadlockUndoBtn = document.getElementById('deadlock-undo-btn');

  /* ==================== Persistence ==================== */
  function decodeBase64Json(b64) {
    if (typeof b64 !== 'string' || b64.length === 0) return null;
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const json = new TextDecoder('utf-8').decode(bytes);
    return JSON.parse(json);
  }

  function normalizeOptions(parsed) {
    if (!parsed || typeof parsed !== 'object') return { ...defaultOptions };
    const scoringMode = ['standard', 'vegas', 'none'].includes(parsed.scoringMode)
      ? parsed.scoringMode
      : 'standard';
    return {
      drawMode: Number(parsed.drawMode) === 1 ? 1 : 3,
      scoringMode,
      timedGame: typeof parsed.timedGame === 'boolean' ? parsed.timedGame : true,
      showStatusBar: typeof parsed.showStatusBar === 'boolean' ? parsed.showStatusBar : true,
      outlineDragging: Boolean(parsed.outlineDragging),
      keepScore: scoringMode === 'vegas' && Boolean(parsed.keepScore),
      saveGameOnExit: typeof parsed.saveGameOnExit === 'boolean' ? parsed.saveGameOnExit : true,
      showWinRate: typeof parsed.showWinRate === 'boolean' ? parsed.showWinRate : true,
      cardBackId: Art.CARD_BACKS.some((b) => b.id === parsed.cardBackId) ? parsed.cardBackId : 'dolphin'
    };
  }

  function loadNativeInjectedOptions() {
    try {
      const decoded = decodeBase64Json(window.__solitaireSavedSettingsBase64);
      if (decoded) return normalizeOptions(decoded);
      if (window.__solitaireSavedSettings && typeof window.__solitaireSavedSettings === 'object') {
        return normalizeOptions(window.__solitaireSavedSettings);
      }
    } catch {
      // Ignore malformed injected settings and fall back to localStorage
    }
    return null;
  }

  function loadOptions() {
    const nativeOpts = loadNativeInjectedOptions();
    if (nativeOpts) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nativeOpts));
      } catch {
        // Ignore storage failures
      }
      return nativeOpts;
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...defaultOptions };
      return normalizeOptions(JSON.parse(raw));
    } catch {
      return { ...defaultOptions };
    }
  }

  function saveOptions() {
    const payload = normalizeOptions(options);
    options = payload;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage failures in restricted contexts
    }
    postWebViewMessage({ type: 'saveOptions', options: payload });
  }

  function postWebViewMessage(msgObj) {
    try {
      if (window.chrome && window.chrome.webview) {
        window.chrome.webview.postMessage(JSON.stringify(msgObj));
      }
    } catch {
      // Ignore bridge failures outside WebView2
    }
  }

  /* ==================== Win Rate & Streak Statistics Persistence ==================== */
  function normalizeStats(parsed) {
    if (!parsed || typeof parsed !== 'object') {
      return { gamesPlayed: 0, gamesWon: 0, currentStreak: 0, bestStreak: 0 };
    }
    const gamesPlayed = Math.max(0, Math.floor(Number(parsed.gamesPlayed) || 0));
    const gamesWon = Math.min(gamesPlayed, Math.max(0, Math.floor(Number(parsed.gamesWon) || 0)));
    const currentStreak = Math.min(gamesWon, Math.max(0, Math.floor(Number(parsed.currentStreak) || 0)));
    const bestStreak = Math.min(gamesWon, Math.max(currentStreak, Math.floor(Number(parsed.bestStreak) || 0)));
    return { gamesPlayed, gamesWon, currentStreak, bestStreak };
  }

  function loadStats() {
    try {
      const decoded = decodeBase64Json(window.__solitaireSavedStatsBase64);
      if (decoded) {
        const normalized = normalizeStats(decoded);
        try {
          localStorage.setItem(STATS_KEY, JSON.stringify(normalized));
        } catch {
          // Ignore storage failures
        }
        return normalized;
      }
    } catch {
      // Fallback to localStorage
    }

    try {
      const raw = localStorage.getItem(STATS_KEY);
      if (!raw) return { gamesPlayed: 0, gamesWon: 0, currentStreak: 0, bestStreak: 0 };
      return normalizeStats(JSON.parse(raw));
    } catch {
      return { gamesPlayed: 0, gamesWon: 0, currentStreak: 0, bestStreak: 0 };
    }
  }

  function saveStats() {
    const payload = normalizeStats(stats);
    stats = payload;
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage failures
    }
    postWebViewMessage({ type: 'saveStats', stats: payload });
  }

  function notifyNativeGameProgress() {
    const inProgress = Boolean(state.hasMoved && state.outcome === null && !state.won);
    postWebViewMessage({
      type: 'gameProgress',
      inProgress,
      saveGameOnExit: Boolean(options.saveGameOnExit)
    });
  }

  function resetStats() {
    stats = { gamesPlayed: 0, gamesWon: 0, currentStreak: 0, bestStreak: 0 };
    state.outcome = null;
    state.preLossStreak = 0;
    saveStats();
    notifyNativeGameProgress();
    updateStatusBar();
  }

  function recordWin() {
    if (state.outcome === 'won') return;
    if (state.outcome === 'lost') {
      // Already counted in gamesPlayed when deadlocked; restore streak before incrementing
      stats.gamesWon += 1;
      stats.currentStreak = state.preLossStreak + 1;
    } else {
      stats.gamesPlayed += 1;
      stats.gamesWon += 1;
      stats.currentStreak += 1;
    }
    if (stats.currentStreak > stats.bestStreak) {
      stats.bestStreak = stats.currentStreak;
    }
    state.outcome = 'won';
    state.preLossStreak = 0;
    saveStats();
    notifyNativeGameProgress();
    updateStatusBar();
  }

  function recordAbandonedLossIfNeeded() {
    if (!state.hasMoved || state.outcome !== null || state.won) return;
    state.outcome = 'lost';
    state.preLossStreak = stats.currentStreak;
    stats.gamesPlayed += 1;
    stats.currentStreak = 0;
    saveStats();
    notifyNativeGameProgress();
    updateStatusBar();
  }

  function showDeadlockDialog() {
    if (!deadlockDialog || document.querySelector('dialog[open]')) return;
    const lines = ['<strong>No more valid moves are available.</strong>'];
    if (options.scoringMode !== 'none') {
      lines.push(formatScore());
    }
    if (options.timedGame) {
      lines.push(`Time: ${state.elapsedSeconds} seconds`);
    }
    if (options.showWinRate) {
      lines.push(formatWinRateOnly());
      lines.push(formatStreakOnly());
    }
    deadlockSummaryEl.innerHTML = lines.join('<br>');
    deadlockUndoBtn.hidden = state.undoStack.length === 0;
    openModal(deadlockDialog);
  }

  function recordDeadlockLoss() {
    if (state.outcome !== null) return;
    state.outcome = 'lost';
    state.preLossStreak = stats.currentStreak;
    stats.gamesPlayed += 1;
    stats.currentStreak = 0;
    saveStats();
    notifyNativeGameProgress();
    statusMessageEl.textContent = 'No more moves.';
    updateStatusBar();
    showDeadlockDialog();
  }

  function revertDeadlockLossIfNeeded() {
    if (state.outcome === 'lost') {
      state.outcome = null;
      stats.gamesPlayed = Math.max(stats.gamesWon, stats.gamesPlayed - 1);
      stats.currentStreak = Math.min(stats.gamesWon, Math.max(0, state.preLossStreak));
      state.preLossStreak = 0;
      saveStats();
      notifyNativeGameProgress();
      if (statusMessageEl.textContent === 'No more moves.') {
        statusMessageEl.textContent = '';
      }
      updateStatusBar();
    }
  }

  function formatWinRateOnly() {
    const pct = stats.gamesPlayed > 0
      ? ((stats.gamesWon / stats.gamesPlayed) * 100).toFixed(1)
      : '0.0';
    return `Win rate: ${pct}% (${stats.gamesWon}/${stats.gamesPlayed})`;
  }

  function formatStreakOnly() {
    return `Streak: ${stats.currentStreak} (Best: ${stats.bestStreak})`;
  }

  function formatWinRate() {
    return `${formatWinRateOnly()} | ${formatStreakOnly()}`;
  }

  /* ==================== Mid-Game Session Persistence ==================== */
  function isValidCardObj(c) {
    return c && typeof c === 'object'
      && Art.SUITS.includes(c.suit)
      && Art.RANKS.includes(c.rank)
      && typeof c.faceUp === 'boolean';
  }

  function validateSession(s) {
    if (!s || typeof s !== 'object' || s.won) return false;
    if (s.drawMode !== options.drawMode || s.scoringMode !== options.scoringMode || Boolean(s.timedGame) !== options.timedGame) {
      return false;
    }
    if (!Array.isArray(s.stock) || !Array.isArray(s.waste) || !Array.isArray(s.foundations) || !Array.isArray(s.tableau)) {
      return false;
    }
    if (s.foundations.length !== 4 || s.tableau.length !== 7) return false;

    const seenIds = new Set();
    const checkPile = (pile) => {
      if (!Array.isArray(pile)) return false;
      for (const c of pile) {
        if (!isValidCardObj(c)) return false;
        const id = `${c.suit}_${c.rank}`;
        if (seenIds.has(id)) return false;
        seenIds.add(id);
      }
      return true;
    };

    if (!checkPile(s.stock) || !checkPile(s.waste)) return false;
    for (const f of s.foundations) if (!checkPile(f)) return false;
    for (const t of s.tableau) if (!checkPile(t)) return false;
    return seenIds.size === 52;
  }

  function serializeSession() {
    return JSON.stringify({
      version: 1,
      drawMode: options.drawMode,
      scoringMode: options.scoringMode,
      timedGame: options.timedGame,
      stock: state.stock,
      waste: state.waste,
      wasteVisibleCount: state.wasteVisibleCount,
      foundations: state.foundations,
      tableau: state.tableau,
      score: state.score,
      vegasCumulativeScore: state.vegasCumulativeScore,
      recycleCount: state.recycleCount,
      elapsedSeconds: state.elapsedSeconds,
      timerStarted: state.timerStarted,
      hasMoved: state.hasMoved,
      outcome: state.outcome,
      preLossStreak: state.preLossStreak,
      deadlockDrawsRequired: state.deadlockDrawsRequired,
      deadlockDrawsDone: state.deadlockDrawsDone,
      won: state.won,
      undoStack: state.undoStack.slice(-50)
    });
  }

  function saveSessionIfEnabled() {
    if (!options.saveGameOnExit || state.won) {
      clearSavedSession();
      return;
    }
    const json = serializeSession();
    try {
      localStorage.setItem(SESSION_KEY, json);
    } catch {
      // Ignore storage failures
    }
    postWebViewMessage({ type: 'saveSession', sessionJson: json });
  }

  function clearSavedSession() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage failures
    }
    postWebViewMessage({ type: 'saveSession', sessionJson: '' });
  }

  function loadRawSession() {
    try {
      const decoded = decodeBase64Json(window.__solitaireSavedSessionBase64);
      if (decoded) return decoded;
    } catch {
      // Fall back to localStorage
    }
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function tryRestoreSavedSession() {
    if (!options.saveGameOnExit) return false;
    const saved = loadRawSession();
    if (!validateSession(saved)) return false;

    state.stock = cloneCards(saved.stock);
    state.waste = cloneCards(saved.waste);
    state.wasteVisibleCount = Math.max(0, Math.min(3, Number(saved.wasteVisibleCount) || 0));
    state.foundations = saved.foundations.map(cloneCards);
    state.tableau = saved.tableau.map(cloneCards);
    state.score = Number(saved.score) || 0;
    state.vegasCumulativeScore = Number(saved.vegasCumulativeScore) || 0;
    state.recycleCount = Math.max(0, Number(saved.recycleCount) || 0);
    state.elapsedSeconds = Math.max(0, Math.floor(Number(saved.elapsedSeconds) || 0));
    state.timerStarted = Boolean(saved.timerStarted);
    state.timerPaused = false;
    state.hasMoved = Boolean(saved.hasMoved || saved.timerStarted);
    state.outcome = saved.outcome === 'lost' ? 'lost' : null;
    state.preLossStreak = Math.max(0, Math.floor(Number(saved.preLossStreak) || 0));
    state.deadlockDrawsRequired = typeof saved.deadlockDrawsRequired === 'number' ? saved.deadlockDrawsRequired : null;
    state.deadlockDrawsDone = Math.max(0, Number(saved.deadlockDrawsDone) || 0);
    state.won = false;
    state.undoStack = Array.isArray(saved.undoStack) ? saved.undoStack.slice(-50) : [];

    statusMessageEl.textContent = state.outcome === 'lost' ? 'No more moves.' : '';
    updateUndoButton();
    notifyNativeGameProgress();
    renderAll();
    return true;
  }

  /* ==================== Card & Deck Helpers ==================== */
  function isRed(suit) {
    return suit === 'hearts' || suit === 'diamonds';
  }

  function createShuffledDeck() {
    const deck = [];
    for (const suit of Art.SUITS) {
      for (const rank of Art.RANKS) {
        deck.push({ id: `${suit}_${rank}`, suit, rank, faceUp: false });
      }
    }
    // Fisher-Yates shuffle
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  function cloneCards(arr) {
    return arr.map((c) => ({ ...c }));
  }

  function snapshotState() {
    return {
      stock: cloneCards(state.stock),
      waste: cloneCards(state.waste),
      wasteVisibleCount: state.wasteVisibleCount,
      foundations: state.foundations.map(cloneCards),
      tableau: state.tableau.map(cloneCards),
      score: state.score,
      recycleCount: state.recycleCount,
      deadlockDrawsRequired: state.deadlockDrawsRequired,
      deadlockDrawsDone: state.deadlockDrawsDone
    };
  }

  function pushUndo() {
    state.undoStack.push(snapshotState());
    if (state.undoStack.length > 200) {
      state.undoStack.shift();
    }
    updateUndoButton();
  }

  function performUndo() {
    if (state.undoStack.length === 0 || state.won) return;
    revertDeadlockLossIfNeeded();
    const prev = state.undoStack.pop();
    state.stock = prev.stock;
    state.waste = prev.waste;
    state.wasteVisibleCount = prev.wasteVisibleCount;
    state.foundations = prev.foundations;
    state.tableau = prev.tableau;
    state.score = prev.score;
    state.recycleCount = prev.recycleCount;
    state.deadlockDrawsRequired = typeof prev.deadlockDrawsRequired === 'number' ? prev.deadlockDrawsRequired : null;
    state.deadlockDrawsDone = Math.max(0, Number(prev.deadlockDrawsDone) || 0);
    updateUndoButton();
    renderAll();
    saveSessionIfEnabled();
  }

  function updateUndoButton() {
    menuUndoBtn.disabled = state.undoStack.length === 0 || state.won;
  }

  /* ==================== Scoring & Timer ==================== */
  function startTimerIfNeeded() {
    if (!state.won) {
      if (!state.hasMoved) {
        state.hasMoved = true;
        notifyNativeGameProgress();
      }
      if (!state.timerStarted) {
        state.timerStarted = true;
      }
    }
  }

  function addScore(delta) {
    if (options.scoringMode === 'standard') {
      state.score = Math.max(0, state.score + delta);
    } else if (options.scoringMode === 'vegas') {
      state.score += delta;
    }
  }

  function formatScore() {
    if (options.scoringMode === 'vegas') {
      if (state.score < 0) {
        return `Score: -$${Math.abs(state.score)}`;
      }
      return `Score: $${state.score}`;
    }
    return `Score: ${state.score}`;
  }

  function updateStatusBar() {
    statusBar.hidden = !options.showStatusBar;
    const winRateText = formatWinRate();

    if (options.showWinRate && options.showStatusBar) {
      statusWinRateEl.hidden = false;
      statusWinRateEl.textContent = winRateText;
      menuWinRateEl.hidden = true;
    } else if (options.showWinRate && !options.showStatusBar) {
      statusWinRateEl.hidden = true;
      menuWinRateEl.hidden = false;
      menuWinRateEl.textContent = winRateText;
    } else {
      statusWinRateEl.hidden = true;
      menuWinRateEl.hidden = true;
    }

    if (options.scoringMode === 'none') {
      statusScoreEl.hidden = true;
    } else {
      statusScoreEl.hidden = false;
      statusScoreEl.textContent = formatScore();
    }

    if (options.timedGame) {
      statusTimeEl.hidden = false;
      statusTimeEl.textContent = `Time: ${state.elapsedSeconds}`;
    } else {
      statusTimeEl.hidden = true;
    }
  }

  function startTicker() {
    if (timerIntervalId !== null) clearInterval(timerIntervalId);
    timerIntervalId = setInterval(() => {
      if (!state.timerStarted || state.timerPaused || state.won) return;
      state.elapsedSeconds += 1;
      // Classic Standard Timed penalty: -2 points every 10 seconds
      if (options.scoringMode === 'standard' && options.timedGame && state.elapsedSeconds % 10 === 0) {
        addScore(-2);
      }
      if (options.saveGameOnExit && state.elapsedSeconds % 5 === 0) {
        saveSessionIfEnabled();
      }
      updateStatusBar();
    }, 1000);
  }

  function pauseTimer() {
    state.timerPaused = true;
  }

  function resumeTimer() {
    const anyDialogOpen = document.querySelector('dialog[open]') !== null;
    if (!anyDialogOpen && !state.won) {
      state.timerPaused = false;
    }
  }

  /* ==================== New Deal ==================== */
  function dealNewGame(resetVegasCumulative = false, countPreviousAsAbandoned = false) {
    if (countPreviousAsAbandoned) {
      recordAbandonedLossIfNeeded();
    }
    stopVictoryCascade();
    closeAllMenus();

    const deck = createShuffledDeck();
    const tableau = [[], [], [], [], [], [], []];

    let idx = 0;
    for (let col = 0; col < 7; col++) {
      for (let row = 0; row <= col; row++) {
        const card = deck[idx++];
        card.faceUp = (row === col);
        tableau[col].push(card);
      }
    }

    const stock = deck.slice(idx).map((c) => ({ ...c, faceUp: false }));

    let initialScore = 0;
    if (options.scoringMode === 'vegas') {
      if (options.keepScore && !resetVegasCumulative) {
        state.vegasCumulativeScore = state.score;
        initialScore = state.vegasCumulativeScore - 52;
      } else {
        state.vegasCumulativeScore = 0;
        initialScore = -52;
      }
    } else {
      state.vegasCumulativeScore = 0;
      initialScore = 0;
    }

    state.stock = stock;
    state.waste = [];
    state.wasteVisibleCount = 0;
    state.foundations = [[], [], [], []];
    state.tableau = tableau;
    state.score = initialScore;
    state.recycleCount = 0;
    state.elapsedSeconds = 0;
    state.timerStarted = false;
    state.timerPaused = false;
    state.hasMoved = false;
    state.outcome = null;
    state.preLossStreak = 0;
    state.deadlockDrawsRequired = null;
    state.deadlockDrawsDone = 0;
    state.won = false;
    state.undoStack = [];

    statusMessageEl.textContent = '';
    updateUndoButton();
    notifyNativeGameProgress();
    renderAll();
    saveSessionIfEnabled();
  }

  /* ==================== Klondike Rules ==================== */
  function canRecycleStock() {
    if (state.waste.length === 0) return false;
    if (options.scoringMode === 'vegas') {
      // Vegas Draw One: 1 pass total (0 recycles); Vegas Draw Three: 3 passes total (2 recycles)
      return options.drawMode === 3 ? state.recycleCount < 2 : false;
    }
    return true;
  }

  function canMoveToFoundation(card, foundationIdx) {
    const pile = state.foundations[foundationIdx];
    if (pile.length === 0) {
      return card.rank === 1;
    }
    const top = pile[pile.length - 1];
    return top.suit === card.suit && card.rank === top.rank + 1;
  }

  function findValidFoundation(card) {
    for (let i = 0; i < 4; i++) {
      if (canMoveToFoundation(card, i)) return i;
    }
    return -1;
  }

  function canMoveToTableau(leadCard, tableauIdx) {
    const pile = state.tableau[tableauIdx];
    if (pile.length === 0) {
      return leadCard.rank === 13; // Only King on empty column
    }
    const top = pile[pile.length - 1];
    if (!top.faceUp) return false;
    return isRed(leadCard.suit) !== isRed(top.suit) && leadCard.rank === top.rank - 1;
  }

  function handleStockClick(e) {
    if (state.won) return;
    closeAllMenus();

    if (state.stock.length > 0) {
      startTimerIfNeeded();
      pushUndo();

      // Classic Solitaire shortcut: Ctrl+Alt+Shift draws 1 card in Draw Three mode
      const secretSingleDraw = options.drawMode === 3 && e && e.ctrlKey && e.altKey && e.shiftKey;
      const count = secretSingleDraw ? 1 : Math.min(options.drawMode, state.stock.length);

      for (let i = 0; i < count; i++) {
        const card = state.stock.pop();
        card.faceUp = true;
        state.waste.push(card);
      }
      state.wasteVisibleCount = count;
      if (state.deadlockDrawsRequired !== null) {
        state.deadlockDrawsDone += 1;
      }
      renderAll();
      checkDeadlock();
      saveSessionIfEnabled();
    } else if (state.waste.length > 0 && canRecycleStock()) {
      startTimerIfNeeded();
      pushUndo();

      state.stock = state.waste.reverse().map((c) => ({ ...c, faceUp: false }));
      state.waste = [];
      state.wasteVisibleCount = 0;
      state.recycleCount += 1;

      // Classic Standard recycle penalties
      if (options.scoringMode === 'standard') {
        if (options.drawMode === 1 && state.recycleCount >= 1) {
          addScore(-100);
        } else if (options.drawMode === 3 && state.recycleCount >= 3) {
          addScore(-20);
        }
      }
      renderAll();
      checkDeadlock();
      saveSessionIfEnabled();
    }
  }

  function flipTableauTop(colIdx) {
    if (state.won) return;
    const col = state.tableau[colIdx];
    if (col.length === 0) return;
    const top = col[col.length - 1];
    if (top.faceUp) return;

    startTimerIfNeeded();
    pushUndo();
    top.faceUp = true;
    if (options.scoringMode === 'standard') {
      addScore(5);
    }
    renderAll();
    checkDeadlock();
    saveSessionIfEnabled();
  }

  function executeMove(source, target) {
    // source: { type: 'waste' | 'foundation' | 'tableau', index, cardIndex }
    // target: { type: 'foundation' | 'tableau', index }
    let movingCards = [];
    if (source.type === 'waste') {
      movingCards = [state.waste[state.waste.length - 1]];
    } else if (source.type === 'foundation') {
      movingCards = [state.foundations[source.index][state.foundations[source.index].length - 1]];
    } else if (source.type === 'tableau') {
      movingCards = state.tableau[source.index].slice(source.cardIndex);
    }

    if (movingCards.length === 0) return false;

    // Validate legality
    if (target.type === 'foundation') {
      if (movingCards.length !== 1) return false;
      if (source.type === 'foundation' && source.index === target.index) return false;
      if (!canMoveToFoundation(movingCards[0], target.index)) return false;
    } else if (target.type === 'tableau') {
      if (source.type === 'tableau' && source.index === target.index) return false;
      if (!canMoveToTableau(movingCards[0], target.index)) return false;
    } else {
      return false;
    }

    startTimerIfNeeded();
    pushUndo();

    // Remove from source
    if (source.type === 'waste') {
      state.waste.pop();
      if (state.waste.length === 0) {
        state.wasteVisibleCount = 0;
      } else {
        state.wasteVisibleCount = Math.max(1, state.wasteVisibleCount - 1);
      }
    } else if (source.type === 'foundation') {
      state.foundations[source.index].pop();
    } else if (source.type === 'tableau') {
      state.tableau[source.index].splice(source.cardIndex);
    }

    // Add to target
    if (target.type === 'foundation') {
      state.foundations[target.index].push(movingCards[0]);
    } else if (target.type === 'tableau') {
      state.tableau[target.index].push(...movingCards);
    }

    // Apply Standard / Vegas Scoring
    if (source.type === 'waste' && target.type === 'tableau') {
      if (options.scoringMode === 'standard') addScore(5);
    } else if ((source.type === 'waste' || source.type === 'tableau') && target.type === 'foundation') {
      if (options.scoringMode === 'standard') addScore(10);
      else if (options.scoringMode === 'vegas') addScore(5);
    } else if (source.type === 'foundation' && target.type === 'tableau') {
      if (options.scoringMode === 'standard') addScore(-15);
      else if (options.scoringMode === 'vegas') addScore(-5);
    }

    renderAll();
    checkVictory();
    if (!state.won) {
      checkDeadlock();
      saveSessionIfEnabled();
    }
    return true;
  }

  /* ==================== Deadlock (No More Moves) Detection ==================== */
  function collectReachableStockWasteCards() {
    // Returns all cards that can be exposed on top of Waste via Stock clicks/recycles
    const reachable = [];
    const seenIds = new Set();
    const pushUnique = (card) => {
      if (card && !seenIds.has(card.id)) {
        seenIds.add(card.id);
        reachable.push(card);
      }
    };

    if (state.waste.length > 0) {
      pushUnique(state.waste[state.waste.length - 1]);
    }
    let vStock = state.stock.slice();
    let vWaste = state.waste.slice();
    let vRecycles = state.recycleCount;

    for (let step = 0; step < 120; step++) {
      if (vStock.length > 0) {
        const count = Math.min(options.drawMode, vStock.length);
        for (let i = 0; i < count; i++) {
          vWaste.push(vStock.pop());
        }
        pushUnique(vWaste[vWaste.length - 1]);
      } else if (vWaste.length > 0) {
        const allowRecycle = options.scoringMode === 'vegas'
          ? (options.drawMode === 3 ? vRecycles < 2 : false)
          : (vRecycles - state.recycleCount < 1);
        if (!allowRecycle) break;
        vStock = vWaste.slice().reverse();
        vWaste = [];
        vRecycles += 1;
      } else {
        break;
      }
    }
    return reachable;
  }

  function isDeadlocked() {
    if (state.won) return false;

    const canDropOnFoundation = (card, fnds) => {
      for (let f = 0; f < 4; f++) {
        const pile = fnds[f];
        if (pile.length === 0) {
          if (card.rank === 1) return f;
        } else {
          const top = pile[pile.length - 1];
          if (top.suit === card.suit && card.rank === top.rank + 1) return f;
        }
      }
      return -1;
    };

    const canDropOnTableau = (leadCard, pile) => {
      if (pile.length === 0) return leadCard.rank === 13;
      const top = pile[pile.length - 1];
      if (!top.faceUp) return false;
      return isRed(leadCard.suit) !== isRed(top.suit) && leadCard.rank === top.rank - 1;
    };

    const reachableStockWaste = collectReachableStockWasteCards();

    // Fast path 1: Any exposed face-down tableau card can be flipped
    for (let col = 0; col < 7; col++) {
      const pile = state.tableau[col];
      if (pile.length > 0 && !pile[pile.length - 1].faceUp) {
        return false;
      }
    }

    // Fast path 2: Any top tableau card can move directly to a Foundation
    for (let col = 0; col < 7; col++) {
      const pile = state.tableau[col];
      if (pile.length > 0 && canDropOnFoundation(pile[pile.length - 1], state.foundations) !== -1) {
        return false;
      }
    }

    // Fast path 3: Any reachable Waste/Stock card can move to a Foundation or Tableau
    for (const card of reachableStockWaste) {
      if (canDropOnFoundation(card, state.foundations) !== -1) return false;
      for (let col = 0; col < 7; col++) {
        if (canDropOnTableau(card, state.tableau[col])) return false;
      }
    }

    // Bounded BFS across ALL legal Tableau<->Tableau, Foundation->Tableau, and Tableau->Foundation chains.
    // Guarantees zero false positives for multi-step stack splits and foundation pullbacks!
    const startTotalFoundations = state.foundations.reduce((sum, f) => sum + f.length, 0);

    const hashBoard = (fnds, tabs) => {
      const fKey = fnds
        .map((f) => (f.length ? `${f[f.length - 1].suit[0]}${f.length}` : '_'))
        .sort()
        .join(',');
      // Sort tableau columns so column-permutation loops (e.g., sliding King between empty columns) deduplicate cleanly
      const tKey = tabs
        .map((col) => col.map((c) => `${c.faceUp ? '+' : '-'}${c.id}`).join('.'))
        .sort()
        .join('|');
      return `${fKey}#${tKey}`;
    };

    const cloneBoard = (fnds, tabs) => ({
      foundations: fnds.map((f) => f.slice()),
      tableau: tabs.map((t) => t.slice())
    });

    const MAX_STATES = 300;
    const startNode = cloneBoard(state.foundations, state.tableau);
    const visited = new Set([hashBoard(startNode.foundations, startNode.tableau)]);
    const queue = [startNode];
    let qHead = 0;

    while (qHead < queue.length) {
      const cur = queue[qHead++];
      const { foundations: fnds, tableau: tabs } = cur;

      // Check whether this reachable board unlocked genuine progress
      if (qHead > 1) {
        const curTotalFnds = fnds.reduce((sum, f) => sum + f.length, 0);
        if (curTotalFnds > startTotalFoundations) {
          return false;
        }
        // Exposed a face-down tableau card
        for (let col = 0; col < 7; col++) {
          const pile = tabs[col];
          if (pile.length > 0 && !pile[pile.length - 1].faceUp) {
            return false;
          }
        }
        // Unlocked a playable Stock/Waste card
        for (const card of reachableStockWaste) {
          if (canDropOnFoundation(card, fnds) !== -1) return false;
          for (let col = 0; col < 7; col++) {
            if (canDropOnTableau(card, tabs[col])) return false;
          }
        }
      }

      const enqueueIfNew = (nextFnds, nextTabs) => {
        const key = hashBoard(nextFnds, nextTabs);
        if (visited.has(key)) return false;
        visited.add(key);
        if (visited.size > MAX_STATES) {
          // Search space still rich -> conservatively assume NOT deadlocked
          return true;
        }
        queue.push({ foundations: nextFnds, tableau: nextTabs });
        return false;
      };

      // Transition 1: Tableau top -> Foundation
      for (let col = 0; col < 7; col++) {
        const pile = tabs[col];
        if (pile.length === 0 || !pile[pile.length - 1].faceUp) continue;
        const fIdx = canDropOnFoundation(pile[pile.length - 1], fnds);
        if (fIdx === -1) continue;
        const next = cloneBoard(fnds, tabs);
        next.foundations[fIdx].push(next.tableau[col].pop());
        if (enqueueIfNew(next.foundations, next.tableau)) return false;
      }

      // Transition 2: Tableau face-up stack or sub-stack -> Tableau
      for (let src = 0; src < 7; src++) {
        const pile = tabs[src];
        if (pile.length === 0) continue;
        const firstFaceUp = pile.findIndex((c) => c.faceUp);
        if (firstFaceUp === -1) continue;

        for (let idx = firstFaceUp; idx < pile.length; idx++) {
          const lead = pile[idx];
          let triedEmptyDst = false;
          for (let dst = 0; dst < 7; dst++) {
            if (dst === src) continue;
            if (tabs[dst].length === 0) {
              // Moving a King already at index 0 to another empty column is an identical permutation
              if (idx === 0 || triedEmptyDst) continue;
              triedEmptyDst = true;
            }
            if (!canDropOnTableau(lead, tabs[dst])) continue;
            const next = cloneBoard(fnds, tabs);
            const moved = next.tableau[src].splice(idx);
            next.tableau[dst].push(...moved);
            if (enqueueIfNew(next.foundations, next.tableau)) return false;
          }
        }
      }

      // Transition 3: Foundation top -> Tableau (full pullback support!)
      for (let f = 0; f < 4; f++) {
        const fPile = fnds[f];
        if (fPile.length === 0) continue;
        const fTop = fPile[fPile.length - 1];
        let triedEmptyDst = false;
        for (let dst = 0; dst < 7; dst++) {
          if (tabs[dst].length === 0) {
            if (triedEmptyDst) continue;
            triedEmptyDst = true;
          }
          if (!canDropOnTableau(fTop, tabs[dst])) continue;
          const next = cloneBoard(fnds, tabs);
          next.tableau[dst].push(next.foundations[f].pop());
          if (enqueueIfNew(next.foundations, next.tableau)) return false;
        }
      }
    }

    // Entire reachable state graph exhausted with zero progress possible -> true deadlock
    return true;
  }

  function checkDeadlock() {
    if (state.won) return;
    if (isDeadlocked()) {
      // Wait until the player has cycled through the remaining stock deck at least one full pass
      // and reached the end of the stock (stock.length === 0) before announcing deadlock.
      if (state.deadlockDrawsRequired === null) {
        const totalDeck = state.stock.length + state.waste.length;
        state.deadlockDrawsRequired = totalDeck > 0 ? Math.ceil(totalDeck / options.drawMode) : 0;
        state.deadlockDrawsDone = 0;
      }

      const stockFinished = state.stock.length === 0;
      const cannotRecycle = !canRecycleStock();
      const completedFullPass = state.deadlockDrawsDone >= state.deadlockDrawsRequired;

      if (stockFinished && (cannotRecycle || completedFullPass)) {
        recordDeadlockLoss();
      }
    } else {
      state.deadlockDrawsRequired = null;
      state.deadlockDrawsDone = 0;
      if (state.outcome === 'lost') {
        revertDeadlockLossIfNeeded();
      }
    }
  }

  function tryAutoMoveToFoundation(source) {
    if (state.won) return false;
    let card = null;
    if (source.type === 'waste' && state.waste.length > 0) {
      card = state.waste[state.waste.length - 1];
    } else if (source.type === 'tableau') {
      const col = state.tableau[source.index];
      if (col.length > 0 && source.cardIndex === col.length - 1 && col[col.length - 1].faceUp) {
        card = col[col.length - 1];
      }
    }
    if (!card) return false;
    const fIdx = findValidFoundation(card);
    if (fIdx === -1) return false;
    return executeMove(source, { type: 'foundation', index: fIdx });
  }

  /* Classic Right-Click: sweep eligible top cards to foundations */
  function sweepEligibleToFoundations() {
    if (state.won) return;
    let movedAny = false;
    let movedInPass = true;

    while (movedInPass && !state.won) {
      movedInPass = false;
      // Check waste top
      if (state.waste.length > 0) {
        const wCard = state.waste[state.waste.length - 1];
        const fIdx = findValidFoundation(wCard);
        if (fIdx !== -1) {
          executeMove({ type: 'waste', index: 0, cardIndex: state.waste.length - 1 }, { type: 'foundation', index: fIdx });
          movedAny = true;
          movedInPass = true;
          continue;
        }
      }
      // Check tableau tops
      for (let col = 0; col < 7; col++) {
        const pile = state.tableau[col];
        if (pile.length === 0) continue;
        const top = pile[pile.length - 1];
        if (!top.faceUp) continue;
        const fIdx = findValidFoundation(top);
        if (fIdx !== -1) {
          executeMove({ type: 'tableau', index: col, cardIndex: pile.length - 1 }, { type: 'foundation', index: fIdx });
          movedAny = true;
          movedInPass = true;
          break;
        }
      }
    }
    return movedAny;
  }

  /* ==================== Rendering ==================== */
  function getCssPx(varName, fallback) {
    const val = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(varName));
    return Number.isFinite(val) ? val : fallback;
  }

  function createCardImg(card, backId) {
    const img = document.createElement('img');
    img.className = 'card';
    img.draggable = false;
    if (card.faceUp) {
      img.src = Art.renderCardFace(card.suit, card.rank).dataUrl;
      img.alt = `${Art.RANK_LABELS[card.rank]} of ${card.suit}`;
    } else {
      img.src = Art.renderCardBack(backId).dataUrl;
      img.alt = 'Face-down card';
    }
    img.dataset.cardId = card.id;
    return img;
  }

  function renderStock() {
    stockEl.innerHTML = '';
    if (state.stock.length === 0) {
      const marker = document.createElement('img');
      const canRecycle = canRecycleStock();
      marker.className = canRecycle ? 'stock-marker' : 'stock-marker exhausted';
      marker.src = Art.renderStockMarker(canRecycle ? 'recycle' : 'exhausted').dataUrl;
      marker.alt = canRecycle ? 'Recycle waste pile' : 'No more passes';
      marker.draggable = false;
      marker.addEventListener('click', handleStockClick);
      stockEl.appendChild(marker);
      return;
    }

    // Classic deck thickness layers (0, 1, or 2 offset card backs underneath)
    const backUrl = Art.renderCardBack(options.cardBackId).dataUrl;
    const layers = state.stock.length > 16 ? 3 : (state.stock.length > 6 ? 2 : 1);
    for (let i = 0; i < layers; i++) {
      const img = document.createElement('img');
      img.src = backUrl;
      img.draggable = false;
      const offset = i * 2;
      if (i < layers - 1) {
        img.className = 'stock-depth-layer';
        img.alt = '';
      } else {
        img.className = 'card playable';
        img.alt = `Stock pile (${state.stock.length} cards remaining)`;
        img.addEventListener('click', handleStockClick);
      }
      img.style.left = `${offset}px`;
      img.style.top = `${offset}px`;
      stockEl.appendChild(img);
    }
  }

  function renderWaste() {
    wasteEl.innerHTML = '';
    if (state.waste.length === 0) return;

    const fanStep = getCssPx('--waste-fan-step', 15);
    const visibleCount = options.drawMode === 3
      ? Math.min(state.wasteVisibleCount || 1, state.waste.length, 3)
      : 1;
    const startIdx = state.waste.length - visibleCount;

    // Render the card directly underneath flush at (0, 0) (matching original Solitaire):
    // hidden cleanly behind the top fan at rest, and revealed smoothly as soon as the top card is lifted.
    if (startIdx > 0) {
      const underCard = state.waste[startIdx - 1];
      const underImg = createCardImg(underCard, options.cardBackId);
      underImg.style.left = '0px';
      underImg.style.top = '0px';
      underImg.style.zIndex = '1';
      underImg.style.pointerEvents = 'none';
      wasteEl.appendChild(underImg);
    }

    for (let i = startIdx; i < state.waste.length; i++) {
      const card = state.waste[i];
      const img = createCardImg(card, options.cardBackId);
      const fanPos = i - startIdx;
      img.style.left = `${fanPos * fanStep}px`;
      img.style.top = '0px';
      img.style.zIndex = String(2 + fanPos);

      const isTop = i === state.waste.length - 1;
      if (isTop) {
        img.classList.add('playable');
        attachPlayableHandlers(img, { type: 'waste', index: 0, cardIndex: i });
      }
      wasteEl.appendChild(img);
    }
  }

  function renderFoundations() {
    for (let f = 0; f < 4; f++) {
      const el = foundationEls[f];
      el.innerHTML = '';
      const pile = state.foundations[f];
      if (pile.length === 0) continue;

      // Show top 2 cards for slight depth when dragging top card off
      const start = Math.max(0, pile.length - 2);
      for (let i = start; i < pile.length; i++) {
        const card = pile[i];
        const img = createCardImg(card, options.cardBackId);
        img.style.left = '0px';
        img.style.top = '0px';
        img.style.zIndex = String(i + 1);
        if (i === pile.length - 1) {
          img.classList.add('playable');
          attachPlayableHandlers(img, { type: 'foundation', index: f, cardIndex: i });
        }
        el.appendChild(img);
      }
    }
  }

  function renderTableau() {
    const faceDownStep = getCssPx('--face-down-step', 4);
    const faceUpStep = getCssPx('--face-up-step', 15);
    const cardH = getCssPx('--card-h', 96);

    for (let col = 0; col < 7; col++) {
      const el = tableauEls[col];
      el.innerHTML = '';
      const pile = state.tableau[col];

      // Smoothly compress face-up step only when a very tall column would otherwise overflow
      const faceDownCount = pile.filter((c) => !c.faceUp).length;
      const faceUpCount = pile.length - faceDownCount;
      let effectiveFaceUpStep = faceUpStep;
      if (faceUpCount > 1) {
        const availableH = tableArea.clientHeight - (cardH + getCssPx('--row-gap', 10) + getCssPx('--board-pad-top', 7) + 10);
        const maxFaceUpSpan = availableH - cardH - faceDownCount * faceDownStep;
        if (maxFaceUpSpan > 0 && (faceUpCount - 1) * faceUpStep > maxFaceUpSpan) {
          effectiveFaceUpStep = Math.max(12, Math.floor(maxFaceUpSpan / (faceUpCount - 1)));
        }
      }

      let y = 0;
      for (let i = 0; i < pile.length; i++) {
        const card = pile[i];
        const img = createCardImg(card, options.cardBackId);
        img.style.left = '0px';
        img.style.top = `${y}px`;
        img.style.zIndex = String(i + 1);

        const isTop = i === pile.length - 1;
        if (!card.faceUp && isTop) {
          img.classList.add('flippable');
          img.addEventListener('click', (e) => {
            e.stopPropagation();
            closeAllMenus();
            flipTableauTop(col);
          });
        } else if (card.faceUp) {
          img.classList.add('playable');
          attachPlayableHandlers(img, { type: 'tableau', index: col, cardIndex: i });
        }

        el.appendChild(img);
        if (i < pile.length - 1) {
          y += card.faceUp ? effectiveFaceUpStep : faceDownStep;
        }
      }

      el.style.height = `${Math.max(cardH, y + cardH)}px`;
    }
  }

  function renderAll() {
    renderStock();
    renderWaste();
    renderFoundations();
    renderTableau();
    updateStatusBar();
    updateUndoButton();
  }

  /* ==================== Pointer Dragging (Normal & Classic Outline Dragging) ==================== */
  function attachPlayableHandlers(img, source) {
    img.addEventListener('pointerdown', (e) => {
      if (state.won) return;

      // Right-click peek for partially covered tableau card
      if (e.button === 2) {
        if (source.type === 'tableau') {
          const col = state.tableau[source.index];
          if (source.cardIndex < col.length - 1) {
            e.stopPropagation();
            img.classList.add('peek-front');
            const releasePeek = () => {
              img.classList.remove('peek-front');
              window.removeEventListener('pointerup', releasePeek);
              window.removeEventListener('pointercancel', releasePeek);
            };
            window.addEventListener('pointerup', releasePeek);
            window.addEventListener('pointercancel', releasePeek);
          }
        }
        return;
      }

      if (e.button !== 0) return;
      closeAllMenus();

      const rect = img.getBoundingClientRect();
      let sourceEls = [img];
      if (source.type === 'tableau') {
        const colEl = tableauEls[source.index];
        const allImgs = Array.from(colEl.querySelectorAll('.card'));
        sourceEls = allImgs.slice(source.cardIndex);
      }

      const lastRect = sourceEls[sourceEls.length - 1].getBoundingClientRect();
      const stackWidth = rect.width;
      const stackHeight = lastRect.bottom - rect.top;

      dragSession = {
        pointerId: e.pointerId,
        source,
        sourceEls,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        stackWidth,
        stackHeight,
        cardWidth: rect.width,
        cardHeight: rect.height,
        active: false,
        ghostStackEl: null,
        baseTop: rect.top
      };

      img.setPointerCapture(e.pointerId);
    });

    img.addEventListener('pointermove', (e) => {
      if (!dragSession || dragSession.pointerId !== e.pointerId) return;

      const dx = e.clientX - dragSession.startX;
      const dy = e.clientY - dragSession.startY;
      if (!dragSession.active) {
        if (Math.hypot(dx, dy) < 4) return;
        beginDragVisuals(dragSession);
      }

      const left = e.clientX - dragSession.offsetX;
      const top = e.clientY - dragSession.offsetY;
      updateDragVisuals(dragSession, left, top);
    });

    const finishPointer = (e, cancelled) => {
      if (!dragSession || dragSession.pointerId !== e.pointerId) return;
      const session = dragSession;
      dragSession = null;

      try {
        img.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture already released
      }

      if (!session.active) return;

      const dropLeft = e.clientX - session.offsetX;
      const dropTop = e.clientY - session.offsetY;
      cleanupDragVisuals(session);

      if (!cancelled) {
        const target = findBestDropTarget(session, dropLeft, dropTop);
        if (target) {
          executeMove(session.source, target);
        }
      }
    };

    img.addEventListener('pointerup', (e) => finishPointer(e, false));
    img.addEventListener('pointercancel', (e) => finishPointer(e, true));

    // Double-click to send top playable card directly to Foundation
    img.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (source.type === 'waste' || source.type === 'tableau') {
        tryAutoMoveToFoundation(source);
      }
    });
  }

  function beginDragVisuals(session) {
    session.active = true;

    if (options.outlineDragging) {
      // Classic Outline Dragging: leave cards in place, show XOR dashed outline
      outlineBox.style.width = `${session.stackWidth}px`;
      outlineBox.style.height = `${session.stackHeight}px`;
      outlineBox.hidden = false;
    } else {
      const stack = document.createElement('div');
      stack.className = 'drag-stack';
      stack.style.width = `${session.stackWidth}px`;
      stack.style.height = `${session.stackHeight}px`;

      for (let i = 0; i < session.sourceEls.length; i++) {
        const el = session.sourceEls[i];
        const elRect = el.getBoundingClientRect();
        const clone = el.cloneNode(true);
        clone.style.left = '0px';
        clone.style.top = `${elRect.top - session.baseTop}px`;
        clone.style.zIndex = String(i + 1);
        stack.appendChild(clone);
        el.classList.add('dragging-source-hidden');
      }

      dragLayer.appendChild(stack);
      session.ghostStackEl = stack;
    }
  }

  function updateDragVisuals(session, left, top) {
    if (options.outlineDragging) {
      outlineBox.style.left = `${Math.round(left)}px`;
      outlineBox.style.top = `${Math.round(top)}px`;
    } else if (session.ghostStackEl) {
      session.ghostStackEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
    }
  }

  function cleanupDragVisuals(session) {
    outlineBox.hidden = true;
    if (session.ghostStackEl) {
      session.ghostStackEl.remove();
    }
    for (const el of session.sourceEls) {
      el.classList.remove('dragging-source-hidden');
    }
  }

  function rectOverlapArea(a, b) {
    const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return x * y;
  }

  function findBestDropTarget(session, left, top) {
    const leadBox = {
      left,
      top,
      right: left + session.cardWidth,
      bottom: top + session.cardHeight
    };

    let leadCard = null;
    let count = 1;
    if (session.source.type === 'waste') {
      leadCard = state.waste[state.waste.length - 1];
    } else if (session.source.type === 'foundation') {
      leadCard = state.foundations[session.source.index][state.foundations[session.source.index].length - 1];
    } else if (session.source.type === 'tableau') {
      const col = state.tableau[session.source.index];
      leadCard = col[session.source.cardIndex];
      count = col.length - session.source.cardIndex;
    }
    if (!leadCard) return null;

    let bestTarget = null;
    let bestArea = 0;

    // Check Foundations (only for single cards)
    if (count === 1) {
      for (let f = 0; f < 4; f++) {
        if (session.source.type === 'foundation' && session.source.index === f) continue;
        if (!canMoveToFoundation(leadCard, f)) continue;
        const rect = foundationEls[f].getBoundingClientRect();
        const area = rectOverlapArea(leadBox, rect);
        if (area > bestArea) {
          bestArea = area;
          bestTarget = { type: 'foundation', index: f };
        }
      }
    }

    // Check Tableau columns
    for (let c = 0; c < 7; c++) {
      if (session.source.type === 'tableau' && session.source.index === c) continue;
      if (!canMoveToTableau(leadCard, c)) continue;

      const colEl = tableauEls[c];
      const cardsInCol = colEl.querySelectorAll('.card');
      const targetRect = cardsInCol.length > 0
        ? cardsInCol[cardsInCol.length - 1].getBoundingClientRect()
        : colEl.getBoundingClientRect();

      const area = rectOverlapArea(leadBox, targetRect);
      if (area > bestArea) {
        bestArea = area;
        bestTarget = { type: 'tableau', index: c };
      }
    }

    return bestTarget;
  }

  /* ==================== Victory & Classic Bouncing Card Cascade ==================== */
  function checkVictory() {
    if (state.won) return;
    const total = state.foundations.reduce((sum, f) => sum + f.length, 0);
    if (total < 52) return;

    state.won = true;
    state.timerPaused = true;
    recordWin();
    clearSavedSession();
    updateUndoButton();

    let timeBonus = 0;
    if (options.scoringMode === 'standard' && options.timedGame) {
      // Classic Solitaire time bonus formula
      timeBonus = state.elapsedSeconds >= 30 ? Math.floor(700000 / state.elapsedSeconds) : 0;
      addScore(timeBonus);
    }
    updateStatusBar();
    startVictoryCascade(timeBonus);
  }

  function startVictoryCascade(timeBonus) {
    const areaRect = tableArea.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    victoryCanvas.width = Math.max(1, Math.floor(areaRect.width * dpr));
    victoryCanvas.height = Math.max(1, Math.floor(areaRect.height * dpr));
    victoryCanvas.hidden = false;

    const ctx = victoryCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, areaRect.width, areaRect.height);

    const sampleRect = foundationEls[0].getBoundingClientRect();
    const cardW = sampleRect.width > 0 ? sampleRect.width : getCssPx('--card-w', 71);
    const cardH = sampleRect.height > 0 ? sampleRect.height : getCssPx('--card-h', 96);

    // Build queue of 52 cards (K down to A across the 4 foundation piles)
    const queue = [];
    for (let rankIdx = 12; rankIdx >= 0; rankIdx--) {
      for (let f = 3; f >= 0; f--) {
        const card = state.foundations[f][rankIdx];
        if (!card) continue;
        const fRect = foundationEls[f].getBoundingClientRect();
        queue.push({
          card,
          x: fRect.left - areaRect.left,
          y: fRect.top - areaRect.top
        });
      }
    }

    let current = null;
    const gravity = 0.55;
    const bounce = -0.82;

    function spawnNext() {
      if (queue.length === 0) {
        current = null;
        return;
      }
      const next = queue.shift();
      let vx = (Math.random() < 0.5 ? -1 : 1) * (2.5 + Math.random() * 5.2);
      if (Math.abs(vx) < 2) vx = -3.2;
      current = {
        img: Art.renderCardFace(next.card.suit, next.card.rank).canvas,
        x: next.x,
        y: next.y,
        vx,
        vy: -(1.5 + Math.random() * 5.5)
      };
    }

    spawnNext();

    const stopAndPrompt = () => {
      stopVictoryCascade();
      showWinDialog(timeBonus);
    };

    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        stopAndPrompt();
      }
    };

    victoryCanvas.addEventListener('pointerdown', stopAndPrompt, { once: true });
    window.addEventListener('keydown', onKey, { once: true });

    function step() {
      if (!cascadeAnim) return;

      if (!current) {
        stopAndPrompt();
        return;
      }

      // Draw current card without clearing canvas -> classic cascading trails!
      if (current.img && current.img.complete !== false) {
        ctx.drawImage(current.img, current.x, current.y, cardW, cardH);
      }

      current.x += current.vx;
      current.vy += gravity;
      current.y += current.vy;

      if (current.y + cardH >= areaRect.height) {
        current.y = areaRect.height - cardH;
        current.vy *= bounce;
        if (Math.abs(current.vy) < 1.5) {
          current.vy = -4.5;
        }
      }

      if (current.x + cardW < -10 || current.x > areaRect.width + 10) {
        spawnNext();
      }

      cascadeAnim.rafId = requestAnimationFrame(step);
    }

    cascadeAnim = {
      rafId: requestAnimationFrame(step),
      cleanup: () => {
        victoryCanvas.removeEventListener('pointerdown', stopAndPrompt);
        window.removeEventListener('keydown', onKey);
      }
    };
  }

  function stopVictoryCascade() {
    if (cascadeAnim) {
      cancelAnimationFrame(cascadeAnim.rafId);
      cascadeAnim.cleanup();
      cascadeAnim = null;
    }
    victoryCanvas.hidden = true;
  }

  function showWinDialog(timeBonus) {
    const lines = ['<strong>Congratulations! You won!</strong>'];
    if (options.scoringMode === 'standard') {
      if (options.timedGame) {
        lines.push(`Bonus points: ${timeBonus}`);
      }
      lines.push(`Final score: ${state.score}`);
    } else if (options.scoringMode === 'vegas') {
      lines.push(`Final score: ${state.score < 0 ? '-$' + Math.abs(state.score) : '$' + state.score}`);
    }
    if (options.timedGame) {
      lines.push(`Time: ${state.elapsedSeconds} seconds`);
    }
    if (options.showWinRate) {
      lines.push(formatWinRateOnly());
      lines.push(formatStreakOnly());
    }
    winSummaryEl.innerHTML = lines.join('<br>');
    openModal(winDialog);
  }

  /* ==================== Menus ==================== */
  function openMenu(menuId) {
    closeAllMenus();
    const dropdown = document.getElementById(menuId);
    const trigger = document.querySelector(`[aria-controls="${menuId}"]`);
    if (!dropdown || !trigger) return;
    dropdown.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    activeMenuId = menuId;
  }

  function closeAllMenus() {
    for (const trigger of menuTriggers) {
      const id = trigger.getAttribute('aria-controls');
      const dropdown = document.getElementById(id);
      if (dropdown) dropdown.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
    }
    activeMenuId = null;
  }

  for (const trigger of menuTriggers) {
    const menuId = trigger.getAttribute('aria-controls');
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (activeMenuId === menuId) closeAllMenus();
      else openMenu(menuId);
    });
    // Authentic Windows menu bar hover-switch when a menu is already open
    trigger.addEventListener('mouseenter', () => {
      if (activeMenuId && activeMenuId !== menuId) {
        openMenu(menuId);
      }
    });
  }

  document.addEventListener('click', (e) => {
    if (activeMenuId && !e.target.closest('.menu-bar')) {
      closeAllMenus();
    }
  });

  document.querySelectorAll('.menu-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      closeAllMenus();
      handleMenuAction(action);
    });
  });

  function handleMenuAction(action) {
    switch (action) {
      case 'deal':
        dealNewGame(false, true);
        break;
      case 'undo':
        performUndo();
        break;
      case 'deck':
        openDeckDialog();
        break;
      case 'options':
        openOptionsDialog();
        break;
      case 'exit':
        saveOptions();
        if (options.saveGameOnExit) {
          saveSessionIfEnabled();
        } else {
          recordAbandonedLossIfNeeded();
          clearSavedSession();
        }
        if (window.chrome && window.chrome.webview) {
          postWebViewMessage({ type: 'exit' });
        } else {
          window.close();
          statusMessageEl.textContent = 'Close the window to exit Solitaire, or press F2 to deal a new game.';
        }
        break;
      case 'help':
        openModal(helpDialog);
        break;
      case 'about':
        aboutIconEl.innerHTML = `<img src="${Art.renderCardBack(options.cardBackId).dataUrl}" alt="">`;
        openModal(aboutDialog);
        break;
      default:
        break;
    }
  }

  /* ==================== Native Modal Dialogs ==================== */
  function openModal(dialog) {
    pauseTimer();
    dialog.showModal();
  }

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dlg = document.getElementById(btn.dataset.closeDialog);
      if (dlg && dlg.open) dlg.close('cancel');
    });
  });

  /* Options Dialog */
  function syncKeepScoreEnabled() {
    const selectedScoring = optionsForm.elements.scoringMode.value;
    const isVegas = selectedScoring === 'vegas';
    optKeepScoreInput.disabled = !isVegas;
    optKeepScoreLabel.classList.toggle('disabled', !isVegas);
    if (!isVegas) {
      optKeepScoreInput.checked = false;
    }
  }

  optionsForm.querySelectorAll('input[name="scoringMode"]').forEach((radio) => {
    radio.addEventListener('change', syncKeepScoreEnabled);
  });

  if (optResetStatsBtn) {
    optResetStatsBtn.addEventListener('click', () => {
      resetStats();
    });
  }

  function openOptionsDialog() {
    optionsForm.elements.drawMode.value = String(options.drawMode);
    optionsForm.elements.scoringMode.value = options.scoringMode;
    optionsForm.elements.timedGame.checked = options.timedGame;
    optionsForm.elements.showStatusBar.checked = options.showStatusBar;
    optionsForm.elements.outlineDragging.checked = options.outlineDragging;
    optionsForm.elements.keepScore.checked = options.scoringMode === 'vegas' && options.keepScore;
    optionsForm.elements.saveGameOnExit.checked = options.saveGameOnExit;
    optionsForm.elements.showWinRate.checked = options.showWinRate;
    syncKeepScoreEnabled();
    openModal(optionsDialog);
  }

  optionsDialog.addEventListener('close', () => {
    const result = optionsDialog.returnValue;
    optionsDialog.returnValue = '';

    if (result === 'ok') {
      const newDrawMode = Number(optionsForm.elements.drawMode.value) === 1 ? 1 : 3;
      const newScoringMode = optionsForm.elements.scoringMode.value;
      const newTimedGame = optionsForm.elements.timedGame.checked;
      const newShowStatusBar = optionsForm.elements.showStatusBar.checked;
      const newOutlineDragging = optionsForm.elements.outlineDragging.checked;
      const newKeepScore = newScoringMode === 'vegas' && optionsForm.elements.keepScore.checked;
      const newSaveGameOnExit = optionsForm.elements.saveGameOnExit.checked;
      const newShowWinRate = optionsForm.elements.showWinRate.checked;

      const needsRedeal =
        newDrawMode !== options.drawMode ||
        newScoringMode !== options.scoringMode ||
        newTimedGame !== options.timedGame;

      const resetCumulative = newScoringMode !== 'vegas' || !newKeepScore;

      options.drawMode = newDrawMode;
      options.scoringMode = newScoringMode;
      options.timedGame = newTimedGame;
      options.showStatusBar = newShowStatusBar;
      options.outlineDragging = newOutlineDragging;
      options.keepScore = newKeepScore;
      options.saveGameOnExit = newSaveGameOnExit;
      options.showWinRate = newShowWinRate;
      saveOptions();

      if (needsRedeal) {
        dealNewGame(resetCumulative, true);
      } else {
        if (options.saveGameOnExit) {
          saveSessionIfEnabled();
        } else {
          clearSavedSession();
        }
        notifyNativeGameProgress();
        updateStatusBar();
      }
    }

    resumeTimer();
  });

  /* Deck Selection Dialog */
  function buildDeckGrid() {
    deckGrid.innerHTML = '';
    for (const back of Art.CARD_BACKS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'deck-choice';
      btn.role = 'radio';
      btn.dataset.backId = back.id;
      btn.setAttribute('aria-checked', String(back.id === selectedDeckPreviewId));

      const img = document.createElement('img');
      img.src = Art.renderCardBack(back.id).dataUrl;
      img.alt = back.name;

      const label = document.createElement('span');
      label.className = 'deck-choice-name';
      label.textContent = back.name;

      btn.appendChild(img);
      btn.appendChild(label);

      btn.addEventListener('click', () => {
        selectedDeckPreviewId = back.id;
        updateDeckSelectionUI();
      });

      btn.addEventListener('dblclick', () => {
        selectedDeckPreviewId = back.id;
        deckDialog.close('ok');
      });

      deckGrid.appendChild(btn);
    }
  }

  function updateDeckSelectionUI() {
    deckGrid.querySelectorAll('.deck-choice').forEach((btn) => {
      btn.setAttribute('aria-checked', String(btn.dataset.backId === selectedDeckPreviewId));
    });
  }

  function openDeckDialog() {
    selectedDeckPreviewId = options.cardBackId;
    if (deckGrid.children.length === 0) {
      buildDeckGrid();
    } else {
      updateDeckSelectionUI();
    }
    openModal(deckDialog);
  }

  deckDialog.addEventListener('close', () => {
    const result = deckDialog.returnValue;
    deckDialog.returnValue = '';
    if (result === 'ok') {
      options.cardBackId = selectedDeckPreviewId;
      saveOptions();
      renderAll();
    }
    resumeTimer();
  });

  helpDialog.addEventListener('close', () => {
    helpDialog.returnValue = '';
    resumeTimer();
  });

  aboutDialog.addEventListener('close', () => {
    aboutDialog.returnValue = '';
    resumeTimer();
  });

  winDialog.addEventListener('close', () => {
    const result = winDialog.returnValue;
    winDialog.returnValue = '';
    if (result === 'yes') {
      dealNewGame(false);
    }
    resumeTimer();
  });

  deadlockDialog.addEventListener('close', () => {
    const result = deadlockDialog.returnValue;
    deadlockDialog.returnValue = '';
    if (result === 'deal') {
      dealNewGame(false);
    } else if (result === 'undo') {
      performUndo();
    }
    resumeTimer();
  });

  /* ==================== Right-Click & Keyboard Shortcuts ==================== */
  tableArea.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (state.won) return;
    closeAllMenus();
    // If user right-clicked empty felt or a top playable card, sweep eligible cards to foundations
    const cardEl = e.target.closest('.card');
    if (!cardEl || !cardEl.classList.contains('peek-front')) {
      sweepEligibleToFoundations();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;

    if (e.key === 'Escape' && activeMenuId) {
      e.preventDefault();
      closeAllMenus();
      return;
    }

    if (e.key === 'F2') {
      e.preventDefault();
      dealNewGame(false, true);
    } else if (e.key === 'F1') {
      e.preventDefault();
      openModal(helpDialog);
    } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      performUndo();
    }
  });

  window.addEventListener('resize', () => {
    renderAll();
  });

  window.addEventListener('pagehide', () => {
    saveOptions();
    if (options.saveGameOnExit) {
      saveSessionIfEnabled();
    } else {
      recordAbandonedLossIfNeeded();
      clearSavedSession();
    }
  });

  /* ==================== Expose minimal test/inspection API ==================== */
  window.__solitaireApp = {
    getState: () => state,
    getOptions: () => ({ ...options }),
    getStats: () => ({ ...stats }),
    isDeadlocked,
    checkDeadlock,
    handleStockClick,
    dealNewGame,
    triggerWinForTest: () => {
      // Moves all 52 cards ordered into foundations for testing victory cascade
      state.stock = [];
      state.waste = [];
      state.wasteVisibleCount = 0;
      state.tableau = [[], [], [], [], [], [], []];
      state.foundations = Art.SUITS.map((suit) =>
        Art.RANKS.map((rank) => ({ id: `${suit}_${rank}`, suit, rank, faceUp: true }))
      );
      if (state.elapsedSeconds < 35) state.elapsedSeconds = 40;
      renderAll();
      checkVictory();
    }
  };

  /* ==================== Boot ==================== */
  startTicker();
  if (!tryRestoreSavedSession()) {
    dealNewGame(true);
  }
  requestAnimationFrame(() => {
    postWebViewMessage({ type: 'ready' });
  });
})();
