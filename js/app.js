// 马原研习社 · Main Application Controller
(function () {
  const DATA = window.MARXISM_DATA;
  const Store = window.MarxismStore;
  const FX = window.MarxismFX;

  if (!DATA || !Store) {
    console.error('Missing MARXISM_DATA or MarxismStore');
    return;
  }

  // Build quick lookup maps
  const Q_MAP = new Map(DATA.questions.map((q) => [q.id, q]));
  const CH_MAP = new Map(DATA.chapters.map((c) => [c.id, c]));
  const ASSIGN_MAP = new Map(DATA.assignments.map((a) => [a.id, a]));

  // Runtime UI state (ephemeral)
  const ui = {
    mode: 'dashboard', // 'dashboard' | 'practice' | 'recite' | 'exam' | 'blitz' | 'cheatsheet'
    scopeType: 'all',  // 'all' | 'chapter' | 'assignment' | 'smart'
    scopeId: 'all',    // 'all' | 'ch0'..'ch4' | '01'..'18' | 'single'|'multi'|'mistakes'|'wrong'|'bookmarks'|'repeats'|'notes'
    typeFilter: 'all', // 'all' | 'single' | 'multi' | 'unanswered'
    searchQuery: '',
    isShuffled: false,
    shuffledIds: null, // array of qids when shuffled
    currentIndex: 0,
    pendingMulti: new Set(), // selected ORIGINAL keys before submit in practice
    optionOrderCache: new Map(), // qid -> array of original option keys in display order
    reciteRevealed: false,
    noteEditorOpen: false,
    openChapters: new Set(['ch1', 'ch2', 'ch3', 'ch4']),

    // Mock Exam runtime
    exam: null, // { title, questions, pointsEach, userAnswers: Map<qid, Set>, currentIdx, totalSec, remainSec, elapsedSec, timerId, submitted, reviewFilter, selectedCh }
    examChapterSelect: 'ch1',

    // Blitz runtime
    blitz: null, // { kind: 'survival'|'sprint', scope: 'all'|'single', queue, idx, hearts, score, combo, maxCombo, correct, total, remainSec, timerId, pendingMulti, feedback, wrongList, finished }
    blitzScope: 'all',

    // Cheatsheet runtime
    cheatTab: 'cards', // 'cards' | 'flashcards'
    cheatChapter: 'all',
    flashDeck: [],
    flashIdx: 0,
    flashFlipped: false,
  };

  // DOM helpers
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function shuffleArray(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    const sa = [...a].sort();
    const sb = [...b].sort();
    return sa.every((v, i) => v === sb[i]);
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  // Toast Notification
  function showToast(msg) {
    const container = $('#toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 2200);
  }

  // Confirm Dialog
  let confirmCallback = null;
  function openConfirm(title, desc, onOk, okLabel = '确定', danger = true) {
    $('#confirm-title').textContent = title;
    $('#confirm-desc').textContent = desc;
    const okBtn = $('#confirm-ok');
    okBtn.textContent = okLabel;
    okBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
    confirmCallback = onOk;
    $('#confirm-modal').classList.remove('hidden');
  }
  function closeConfirm() {
    $('#confirm-modal').classList.add('hidden');
    confirmCallback = null;
  }

  // =========================================================================
  // Theme, Font & Sound Application
  // =========================================================================
  function applyPreferences() {
    const s = Store.state.settings;
    document.documentElement.setAttribute('data-theme', s.theme || 'light');
    document.documentElement.setAttribute('data-font', s.fontSize || 'md');
    FX.Sound.enabled = !!s.soundEnabled;

    const iconMap = { light: '☀️', sepia: '📜', dark: '🌙' };
    const titleMap = {
      light: '当前：雅致亮色（点击切换至护眼暖纸）',
      sepia: '当前：护眼暖纸（点击切换至暗夜星墨）',
      dark: '当前：暗夜星墨（点击切换至雅致亮色）',
    };
    const themeBtn = $('#btn-theme-cycle');
    if (themeBtn) {
      $('#theme-icon').textContent = iconMap[s.theme] || '☀️';
      themeBtn.title = titleMap[s.theme] || '';
    }
    const onSvg = $('#icon-sound-on');
    const offSvg = $('#icon-sound-off');
    if (onSvg && offSvg) {
      onSvg.classList.toggle('hidden', !s.soundEnabled);
      offSvg.classList.toggle('hidden', !!s.soundEnabled);
    }
  }

  // =========================================================================
  // Analytics & Filtering Logic
  // =========================================================================
  function getOverallStats() {
    const answers = Store.state.answers;
    let done = 0;
    let correct = 0;
    let singleDone = 0, singleCorrect = 0;
    let multiDone = 0, multiCorrect = 0;
    let mastered = 0;

    for (const q of DATA.questions) {
      const rec = answers[q.id];
      if (rec) {
        done++;
        if (rec.correct) correct++;
        if (rec.streak >= 2 || (rec.correct && rec.wrongCount === 0)) mastered++;
        if (q.type === 'single') {
          singleDone++;
          if (rec.correct) singleCorrect++;
        } else {
          multiDone++;
          if (rec.correct) multiCorrect++;
        }
      }
    }
    const acc = done ? Math.round((correct / done) * 100) : 0;
    return {
      total: DATA.questions.length,
      done,
      correct,
      acc,
      mastered,
      wrongBookCount: Object.keys(Store.state.wrongBook).length,
      bookmarkCount: Object.keys(Store.state.bookmarks).length,
      noteCount: Object.keys(Store.state.notes).length,
      singleDone,
      singleAcc: singleDone ? Math.round((singleCorrect / singleDone) * 100) : 0,
      multiDone,
      multiAcc: multiDone ? Math.round((multiCorrect / multiDone) * 100) : 0,
    };
  }

  function getChapterStats(chId) {
    const qs = DATA.questions.filter((q) => q.chapterId === chId);
    let done = 0, correct = 0;
    for (const q of qs) {
      const r = Store.state.answers[q.id];
      if (r) {
        done++;
        if (r.correct) correct++;
      }
    }
    return {
      total: qs.length,
      done,
      correct,
      pct: qs.length ? Math.round((done / qs.length) * 100) : 0,
      acc: done ? Math.round((correct / done) * 100) : 0,
    };
  }

  function getAssignmentStats(aid) {
    const qs = DATA.questions.filter((q) => q.assignmentId === aid);
    let done = 0, correct = 0;
    for (const q of qs) {
      const r = Store.state.answers[q.id];
      if (r) {
        done++;
        if (r.correct) correct++;
      }
    }
    return { total: qs.length, done, correct };
  }

  function getScopeLabel() {
    if (ui.scopeType === 'chapter') {
      const ch = CH_MAP.get(ui.scopeId);
      return ch ? ch.title : '章节题库';
    }
    if (ui.scopeType === 'assignment') {
      const a = ASSIGN_MAP.get(ui.scopeId);
      return a ? `作业 ${a.id} · ${a.title}` : '作业题库';
    }
    if (ui.scopeType === 'smart') {
      const map = {
        all: '全部题库（18份作业）',
        single: '全部单项选择题',
        multi: '全部多项选择题',
        mistakes: '原平台18道易错订正专题',
        wrong: '我的错题本',
        bookmarks: '星标收藏夹',
        repeats: '高频重现题（跨作业重复考点）',
        notes: '带个人笔记的题目',
      };
      return map[ui.scopeId] || '全部题库';
    }
    return '全部题库（18份作业）';
  }

  function getBaseScopeQuestions() {
    let list = DATA.questions;
    if (ui.scopeType === 'chapter') {
      list = list.filter((q) => q.chapterId === ui.scopeId);
    } else if (ui.scopeType === 'assignment') {
      list = list.filter((q) => q.assignmentId === ui.scopeId);
    } else if (ui.scopeType === 'smart') {
      if (ui.scopeId === 'single') list = list.filter((q) => q.type === 'single');
      else if (ui.scopeId === 'multi') list = list.filter((q) => q.type === 'multi');
      else if (ui.scopeId === 'mistakes') list = list.filter((q) => q.isOriginalMistake);
      else if (ui.scopeId === 'wrong') list = list.filter((q) => !!Store.state.wrongBook[q.id]);
      else if (ui.scopeId === 'bookmarks') list = list.filter((q) => !!Store.state.bookmarks[q.id]);
      else if (ui.scopeId === 'repeats') list = list.filter((q) => q.repeatCount > 1 && !q.isDuplicate);
      else if (ui.scopeId === 'notes') list = list.filter((q) => !!Store.state.notes[q.id]);
    }
    // Dedup filter (except when browsing a specific single assignment or explicit repeats)
    if (Store.state.settings.dedupEnabled && ui.scopeType !== 'assignment' && ui.scopeId !== 'repeats') {
      list = list.filter((q) => !q.isDuplicate);
    }
    return list;
  }

  function getActiveQuestionList() {
    let list = getBaseScopeQuestions();

    if (ui.typeFilter === 'single') {
      list = list.filter((q) => q.type === 'single');
    } else if (ui.typeFilter === 'multi') {
      list = list.filter((q) => q.type === 'multi');
    } else if (ui.typeFilter === 'unanswered') {
      list = list.filter((q) => !Store.state.answers[q.id]);
    }

    if (ui.searchQuery.trim()) {
      const kw = ui.searchQuery.trim().toLowerCase();
      list = list.filter((q) => {
        if (q.id.toLowerCase().includes(kw) || String(q.idx) === kw) return true;
        if (q.stem.toLowerCase().includes(kw)) return true;
        if (q.explanation.toLowerCase().includes(kw)) return true;
        return Object.values(q.options).some((v) => v.toLowerCase().includes(kw));
      });
    }

    if (ui.isShuffled && ui.shuffledIds) {
      const allowed = new Set(list.map((q) => q.id));
      const ordered = [];
      for (const id of ui.shuffledIds) {
        if (allowed.has(id)) ordered.push(Q_MAP.get(id));
      }
      // append any new ids not in cache
      const inOrdered = new Set(ordered.map((q) => q.id));
      for (const q of list) {
        if (!inOrdered.has(q.id)) ordered.push(q);
      }
      return ordered;
    }

    return list;
  }

  function getOptionOrderFor(q) {
    const origKeys = Object.keys(q.options);
    if (!Store.state.settings.shuffleOptions) return origKeys;
    if (!ui.optionOrderCache.has(q.id)) {
      ui.optionOrderCache.set(q.id, shuffleArray(origKeys));
    }
    return ui.optionOrderCache.get(q.id);
  }

  // =========================================================================
  // Navigation & Scope Control
  // =========================================================================
  function setMode(mode) {
    ui.mode = mode;
    $$('.mode-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    $$('.view').forEach((v) => v.classList.remove('active'));
    const viewMap = {
      dashboard: '#view-dashboard',
      practice: '#view-study',
      recite: '#view-study',
      exam: '#view-exam',
      blitz: '#view-blitz',
      cheatsheet: '#view-cheatsheet',
    };
    const target = $(viewMap[mode] || '#view-dashboard');
    if (target) target.classList.add('active');

    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openScope(scopeType, scopeId, { shuffle = false, mode = null, jumpToQid = null } = {}) {
    ui.scopeType = scopeType;
    ui.scopeId = scopeId;
    ui.typeFilter = 'all';
    ui.pendingMulti.clear();
    ui.reciteRevealed = false;
    ui.noteEditorOpen = false;

    if (shuffle) {
      const base = getBaseScopeQuestions();
      ui.isShuffled = true;
      ui.shuffledIds = shuffleArray(base.map((q) => q.id));
      ui.currentIndex = 0;
    } else {
      ui.isShuffled = false;
      ui.shuffledIds = null;
      ui.currentIndex = 0;
    }

    if (jumpToQid) {
      const list = getActiveQuestionList();
      const idx = list.findIndex((q) => q.id === jumpToQid);
      if (idx >= 0) ui.currentIndex = idx;
    }

    closeSidebarDrawer();
    const targetMode = mode || (ui.mode === 'recite' ? 'recite' : 'practice');
    setMode(targetMode);

    if (shuffle) {
      const cnt = getActiveQuestionList().length;
      showToast(`🔀 已打乱顺序，共 ${cnt} 题，开始刷题！`);
    }
  }

  function toggleShuffleCurrent() {
    const list = getActiveQuestionList();
    if (!list.length) return;
    ui.isShuffled = true;
    ui.shuffledIds = shuffleArray(list.map((q) => q.id));
    ui.currentIndex = 0;
    ui.pendingMulti.clear();
    ui.reciteRevealed = false;
    ui.noteEditorOpen = false;
    if (ui.mode !== 'practice' && ui.mode !== 'recite') {
      setMode('practice');
    } else {
      renderAll();
    }
    showToast(`🔀 已重新打乱当前 ${list.length} 题顺序`);
  }

  function openSidebarDrawer() {
    $('#sidebar').classList.add('open');
    $('#sidebar-backdrop').classList.add('open');
  }
  function closeSidebarDrawer() {
    $('#sidebar').classList.remove('open');
    $('#sidebar-backdrop').classList.remove('open');
  }

  // =========================================================================
  // Render Topbar Metrics & Sidebar
  // =========================================================================
  function renderHeaderMetrics() {
    const st = getOverallStats();
    $('#hm-done').textContent = st.done;
    $('#hm-acc').textContent = `${st.acc}%`;
    $('#hm-today').textContent = Store.getTodayCount();
    const pct = Math.round((st.done / st.total) * 100);
    $('#top-progress-fill').style.width = `${pct}%`;
  }

  function renderSidebar() {
    const st = getOverallStats();
    const repeatUniqueCount = DATA.questions.filter((q) => q.repeatCount > 1 && !q.isDuplicate).length;

    // 1. Smart collections
    const smartItems = [
      { id: 'all', label: '全部题库', cnt: Store.state.settings.dedupEnabled ? DATA.meta.uniqueTotal : DATA.meta.total, cls: '' },
      { id: 'mistakes', label: '原18道易错', cnt: DATA.meta.originalMistakeCount, cls: 'violet' },
      { id: 'single', label: '单项选择题', cnt: DATA.meta.single, cls: '' },
      { id: 'multi', label: '多项选择题', cnt: DATA.meta.multi, cls: '' },
      { id: 'wrong', label: '我的错题本', cnt: st.wrongBookCount, cls: 'danger' },
      { id: 'bookmarks', label: '星标收藏夹', cnt: st.bookmarkCount, cls: 'warn' },
      { id: 'repeats', label: '高频重现题', cnt: repeatUniqueCount, cls: '' },
      { id: 'notes', label: '我的笔记', cnt: st.noteCount, cls: '' },
    ];

    $('#smart-collections').innerHTML = smartItems
      .map((it) => {
        const isActive =
          (ui.scopeType === 'all' && it.id === 'all') ||
          (ui.scopeType === 'smart' && ui.scopeId === it.id);
        return `
          <button class="smart-pill ${it.cls} ${isActive ? 'active' : ''}" data-smart="${it.id}">
            <span>${it.label}</span>
            <span class="pill-cnt">${it.cnt}</span>
          </button>`;
      })
      .join('');

    // 2. Chapter & Assignment Accordion Tree
    $('#chapter-tree').innerHTML = DATA.chapters
      .map((ch) => {
        const cs = getChapterStats(ch.id);
        const isOpen = ui.openChapters.has(ch.id);
        const isChActive = ui.scopeType === 'chapter' && ui.scopeId === ch.id;
        const assigns = ch.assignments.map((aid) => ASSIGN_MAP.get(aid));

        return `
          <div class="ch-group ${isOpen ? 'open' : ''} ${isChActive ? 'active-scope' : ''}" data-ch="${ch.id}">
            <div class="ch-row">
              <button class="ch-expand-btn" data-toggle-ch="${ch.id}" title="展开/收起作业小节" aria-label="展开小节">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
              </button>
              <button class="ch-main-btn" data-open-ch="${ch.id}">
                <div class="ch-name-row">
                  <span class="ch-name">${escHtml(ch.shortTitle)}</span>
                  <span class="ch-meta-num">${cs.done}/${cs.total}</span>
                </div>
                <div class="ch-mini-bar">
                  <span style="width:${cs.pct}%;background:${ch.color}"></span>
                </div>
              </button>
            </div>
            <div class="ch-children">
              ${assigns
                .map((a) => {
                  const as = getAssignmentStats(a.id);
                  const isAct = ui.scopeType === 'assignment' && ui.scopeId === a.id;
                  return `
                    <button class="assign-btn ${isAct ? 'active' : ''}" data-open-assign="${a.id}">
                      <span class="assign-label">
                        <span class="assign-code">${a.id}</span>
                        <span>${escHtml(a.title)}</span>
                      </span>
                      <span class="assign-stat">${as.done}/${as.total}</span>
                    </button>`;
                })
                .join('')}
            </div>
          </div>`;
      })
      .join('');

    // 3. Answer Sheet for active list
    const list = getActiveQuestionList();
    if (ui.currentIndex >= list.length) ui.currentIndex = Math.max(0, list.length - 1);
    const doneInList = list.filter((q) => !!Store.state.answers[q.id]).length;
    $('#sheet-count').textContent = `${doneInList}/${list.length}`;
    const shufBtn = $('#btn-shuffle-current');
    if (shufBtn) {
      shufBtn.classList.toggle('active', ui.isShuffled);
      shufBtn.textContent = ui.isShuffled ? '🔀 已乱序·重排' : '🔀 乱序';
    }

    const grid = $('#sheet-grid');
    if (!list.length) {
      grid.innerHTML = `<div style="grid-column:1/-1;font-size:.76rem;color:var(--text-muted);text-align:center;padding:12px 0;">当前筛选下暂无题目</div>`;
    } else {
      grid.innerHTML = list
        .map((q, idx) => {
          const rec = Store.state.answers[q.id];
          const starred = !!Store.state.bookmarks[q.id];
          const cls = [
            'sheet-cell',
            rec ? (rec.correct ? 'correct' : 'wrong') : '',
            (ui.mode === 'practice' || ui.mode === 'recite') && idx === ui.currentIndex ? 'current' : '',
            starred ? 'starred' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return `<button class="${cls}" data-jump-idx="${idx}" title="${escHtml(q.assignmentTitle)} 第${q.num}题">${idx + 1}</button>`;
        })
        .join('');
    }
  }

  // =========================================================================
  // VIEW 1: Learning Dashboard (学习总览与章节大厅)
  // =========================================================================
  function buildRadarSvg(chapterStatsList) {
    const cx = 120, cy = 115, rMax = 76;
    const n = chapterStatsList.length; // 5
    const angles = chapterStatsList.map((_, i) => -Math.PI / 2 + (i * 2 * Math.PI) / n);

    const ringPolys = [0.25, 0.5, 0.75, 1.0].map((ratio) => {
      const pts = angles
        .map((a) => `${(cx + Math.cos(a) * rMax * ratio).toFixed(1)},${(cy + Math.sin(a) * rMax * ratio).toFixed(1)}`)
        .join(' ');
      return `<polygon points="${pts}" fill="none" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="${ratio === 1 ? 'none' : '3 3'}"/>`;
    });

    const axes = angles.map((a) => {
      const x = cx + Math.cos(a) * rMax;
      const y = cy + Math.sin(a) * rMax;
      return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--border-subtle)" stroke-width="1"/>`;
    });

    // Plot mastery score = blend of completion & accuracy (or pure pct if low)
    const dataPts = chapterStatsList.map((item, i) => {
      const val = Math.max(0.08, item.score / 100);
      const a = angles[i];
      return {
        x: cx + Math.cos(a) * rMax * val,
        y: cy + Math.sin(a) * rMax * val,
        labelX: cx + Math.cos(a) * (rMax + 22),
        labelY: cy + Math.sin(a) * (rMax + 18),
        label: item.label,
        score: item.score,
      };
    });

    const polyPoints = dataPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const dots = dataPts
      .map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="var(--brand)" stroke="var(--bg-surface)" stroke-width="1.8"/>`)
      .join('');
    const labels = dataPts
      .map(
        (p) =>
          `<text x="${p.labelX.toFixed(1)}" y="${p.labelY.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" fill="var(--text-secondary)" font-size="10.5" font-weight="600">${escHtml(p.label)} ${p.score}%</text>`
      )
      .join('');

    return `
      <svg viewBox="0 0 240 230" class="radar-svg" aria-label="五章掌握度雷达图">
        ${ringPolys.join('')}
        ${axes.join('')}
        <polygon points="${polyPoints}" fill="var(--brand-soft)" stroke="var(--brand)" stroke-width="2.2" stroke-linejoin="round"/>
        ${dots}
        ${labels}
      </svg>`;
  }

  function renderDashboard() {
    const st = getOverallStats();
    const todayCnt = Store.getTodayCount();
    const goal = Store.state.settings.dailyGoal || 30;
    const goalPct = Math.min(100, Math.round((todayCnt / goal) * 100));
    const dashArray = 2 * Math.PI * 35;
    const dashOffset = dashArray * (1 - goalPct / 100);
    const streakDays = Store.getStudyStreakDays();

    const chRadarData = DATA.chapters.map((ch) => {
      const cs = getChapterStats(ch.id);
      const mastery = cs.done === 0 ? 0 : Math.round(cs.pct * 0.55 + cs.acc * 0.45);
      return { id: ch.id, label: ch.code, score: mastery, cs, ch };
    });

    // Find weakest chapter (lowest accuracy among attempted, or lowest completion)
    const attemptedChs = chRadarData.filter((d) => d.cs.done > 0);
    const weakest = attemptedChs.length
      ? attemptedChs.sort((a, b) => a.cs.acc - b.cs.acc)[0]
      : chRadarData[1]; // default recommend Chapter 1

    const hasLast = Store.state.answers && Object.keys(Store.state.answers).length > 0;

    $('#view-dashboard').innerHTML = `
      <!-- Hero Banner -->
      <div class="hero-banner">
        <div class="hero-grid">
          <div>
            <div class="hero-kicker">
              <span>📚 2026.9 课程全量汇编</span>
              <span>·</span>
              <span>单选 252 + 多选 239 = 491 题</span>
            </div>
            <h1 class="hero-title">《马克思主义基本原理》<br/>全章通关与乱序冲刺平台</h1>
            <p class="hero-desc">完整收录 18 份作业题库与原平台 18 道错题订正，逐题配备考点精析、按章专项训练、全库打乱顺序刷题、模拟考场与极速连击挑战。</p>
            <div class="hero-actions">
              <button class="hero-btn-main" id="dash-btn-resume">
                ${hasLast ? '▶ 继续刷题' : '▶ 顺序开刷'}
              </button>
              <button class="hero-btn-alt" id="dash-btn-shuffle-all">
                🔀 全库491题乱序
              </button>
              <button class="hero-btn-alt" id="dash-btn-exam">
                ⏱ 模拟考场
              </button>
              <button class="hero-btn-alt" id="dash-btn-blitz">
                ⚡ 极速闯关
              </button>
            </div>
          </div>

          <div class="hero-stats-box">
            <div class="goal-ring-wrap" title="今日刷题目标进度">
              <svg width="84" height="84" viewBox="0 0 84 84">
                <circle cx="42" cy="42" r="35" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="7"/>
                <circle cx="42" cy="42" r="35" fill="none" stroke="#FBBF24" stroke-width="7" stroke-linecap="round"
                  stroke-dasharray="${dashArray.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}"/>
              </svg>
              <div class="goal-ring-center">
                <strong>${todayCnt}</strong>
                <small>/ ${goal} 今日</small>
              </div>
            </div>
            <div class="hero-mini-metrics">
              <div class="hmm-item">
                <span>全库进度</span>
                <strong>${st.done} / ${st.total}</strong>
              </div>
              <div class="hmm-item">
                <span>总正确率</span>
                <strong>${st.acc}%</strong>
              </div>
              <div class="hmm-item">
                <span>连续学习</span>
                <strong>${streakDays} 天</strong>
              </div>
              <div class="hmm-item">
                <span>待斩错题</span>
                <strong>${st.wrongBookCount} 题</strong>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Section: Chapter Cards -->
      <div class="section-head">
        <h2>📖 按章节精准出题</h2>
        <p>支持刷整章、点击下方小节标签精准刷单次作业，或一键打乱本章题序</p>
      </div>
      <div class="chapter-cards-grid">
        ${DATA.chapters
          .map((ch) => {
            const cs = getChapterStats(ch.id);
            const assigns = ch.assignments.map((aid) => ASSIGN_MAP.get(aid));
            return `
              <article class="chapter-card" style="--ch-color:${ch.color}">
                <div class="cc-top">
                  <div>
                    <span class="cc-tag">${escHtml(ch.code)} · ${assigns.length}份作业</span>
                    <h3 class="cc-title">${escHtml(ch.title.replace(/^[^·]+·\s*/, ''))}</h3>
                  </div>
                  <span class="cc-pct">${cs.pct}%</span>
                </div>
                <p class="cc-desc">${escHtml(ch.desc)}</p>
                <div class="cc-bar-track"><div class="cc-bar-fill" style="width:${cs.pct}%"></div></div>
                <div class="cc-meta">
                  <span>已刷 ${cs.done}/${cs.total} · 单${ch.single}/多${ch.multi}</span>
                  <span>正确率 ${cs.done ? cs.acc + '%' : '--'}</span>
                </div>
                <div class="cc-assign-pills">
                  ${assigns
                    .map((a) => {
                      const trimmed = a.title.replace(/^第[一二三四]章\s*/, '');
                      const shortName = /^\d+$/.test(trimmed) ? a.title : trimmed;
                      return `<button class="cc-assign-pill" data-dash-assign="${a.id}" title="共${a.total}题 · 原成绩${a.platformScore}">${a.id} ${escHtml(shortName)}</button>`;
                    })
                    .join('')}
                </div>
                <div class="cc-actions">
                  <button class="btn btn-primary" data-dash-ch="${ch.id}">按章刷题</button>
                  <button class="btn btn-secondary" data-dash-ch-shuf="${ch.id}">🔀 本章乱序</button>
                </div>
              </article>`;
          })
          .join('')}
      </div>

      <!-- Section: Analytics Radar & Diagnostic Cards -->
      <div class="section-head">
        <h2>🧭 学情诊断与专项突破</h2>
        <p>实时追踪各章掌握度、单选/多选正确率及原平台易错陷阱</p>
      </div>
      <div class="analytics-grid">
        <div class="panel-card">
          <h3>五大章节掌握度雷达</h3>
          <p class="panel-sub">综合各章刷题完成率与答题正确率动态绘制</p>
          <div class="radar-wrap">
            ${buildRadarSvg(chRadarData)}
            <div style="flex:1;min-width:170px;display:flex;flex-direction:column;gap:10px;">
              <div class="cb-row">
                <div class="cb-row-top"><span>单项选择题 (${st.singleDone}/252)</span><strong>${st.singleAcc}%</strong></div>
                <div class="cc-bar-track"><div class="cc-bar-fill" style="width:${st.singleAcc}%;background:var(--accent)"></div></div>
              </div>
              <div class="cb-row">
                <div class="cb-row-top"><span>多项选择题 (${st.multiDone}/239)</span><strong>${st.multiAcc}%</strong></div>
                <div class="cc-bar-track"><div class="cc-bar-fill" style="width:${st.multiAcc}%;background:var(--violet)"></div></div>
              </div>
              <div class="cb-row">
                <div class="cb-row-top"><span>闯关最佳纪录</span><strong>连击 ${Store.state.blitzBest.survivalBestCombo} · 最高 ${Store.state.blitzBest.survivalBestScore}分</strong></div>
              </div>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <h3>智能复习推荐</h3>
          <p class="panel-sub">直击高频易错点与薄弱章节，考前提分最快路径</p>
          <div class="diag-list">
            <div class="diag-item">
              <div class="diag-item-left">
                <div class="diag-icon" style="background:var(--violet-soft);color:var(--violet)">📌</div>
                <div>
                  <strong>原平台 18 道作答错题订正专场</strong>
                  <small>直接源自文档附录 A，附原误选项对比提示</small>
                </div>
              </div>
              <button class="btn btn-sm btn-secondary" data-dash-smart="mistakes">去攻克</button>
            </div>

            <div class="diag-item">
              <div class="diag-item-left">
                <div class="diag-icon" style="background:var(--err-soft);color:var(--err)">🎯</div>
                <div>
                  <strong>${attemptedChs.length ? `薄弱章节：${escHtml(weakest.ch.shortTitle)}` : '重点推荐：第一章 唯物论与辩证法'}</strong>
                  <small>${attemptedChs.length ? `当前正确率 ${weakest.cs.acc}%，建议乱序复盘` : '题量最大（156题），涵盖核心哲学原理'}</small>
                </div>
              </div>
              <button class="btn btn-sm btn-primary" data-dash-ch-shuf="${weakest.ch.id}">去突破</button>
            </div>

            <div class="diag-item">
              <div class="diag-item-left">
                <div class="diag-icon" style="background:var(--warn-soft);color:var(--warn)">🔁</div>
                <div>
                  <strong>高频重现必考题（跨作业重复出现）</strong>
                  <small>老师在不同作业与综合题中反复强调的核心考点</small>
                </div>
              </div>
              <button class="btn btn-sm btn-secondary" data-dash-smart="repeats">去速刷</button>
            </div>

            <div class="diag-item">
              <div class="diag-item-left">
                <div class="diag-icon" style="background:var(--ok-soft);color:var(--ok)">🃏</div>
                <div>
                  <strong>考前速记锦囊 & 3D 翻翻记忆卡</strong>
                  <small>36组核心口诀、易混对照与剩余价值率公式</small>
                </div>
              </div>
              <button class="btn btn-sm btn-secondary" id="dash-btn-cheat">去速记</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // VIEW 2: Study View (Practice & Recite)
  // =========================================================================
  function renderStudyView() {
    const list = getActiveQuestionList();
    const isRecite = ui.mode === 'recite';
    const settings = Store.state.settings;

    if (ui.currentIndex >= list.length) ui.currentIndex = Math.max(0, list.length - 1);
    const q = list[ui.currentIndex];

    if (q) {
      Store.setLastSession(ui.scopeType, ui.scopeId, q.id);
    }

    const toolbarHtml = `
      <div class="study-toolbar">
        <div class="scope-breadcrumb">
          <span class="scope-title">${escHtml(getScopeLabel())}</span>
          <span class="scope-pill">${list.length ? `${ui.currentIndex + 1} / ${list.length}` : '0 题'}</span>
          ${ui.isShuffled ? '<span class="scope-pill shuffled">🔀 乱序进行中</span>' : ''}
          ${settings.shuffleOptions ? '<span class="scope-pill shuffled">🎲 选项已打乱</span>' : ''}
          ${settings.dedupEnabled ? '<span class="scope-pill">✨ 智能去重</span>' : ''}
        </div>
        <div class="filter-pills">
          <button class="filter-pill ${ui.typeFilter === 'all' ? 'active' : ''}" data-tfilter="all">全部</button>
          <button class="filter-pill ${ui.typeFilter === 'single' ? 'active' : ''}" data-tfilter="single">仅单选</button>
          <button class="filter-pill ${ui.typeFilter === 'multi' ? 'active' : ''}" data-tfilter="multi">仅多选</button>
          <button class="filter-pill ${ui.typeFilter === 'unanswered' ? 'active' : ''}" data-tfilter="unanswered">仅未做</button>
          <button class="filter-pill ${settings.shuffleOptions ? 'active' : ''}" id="btn-toggle-opt-shuffle" title="打乱每题的 A/B/C/D 选项位置，防死记字母">🎲 选项乱序</button>
          <button class="filter-pill" id="btn-toolbar-shuffle" title="打乱当前题目顺序">🔀 打乱题序</button>
          ${
            isRecite
              ? `<button class="filter-pill ${settings.reciteMaskMode ? 'active' : ''}" id="btn-toggle-recite-mask" title="先遮盖答案，自己想完再揭晓">🙈 遮盖自测</button>`
              : ''
          }
        </div>
      </div>
    `;

    if (!q) {
      $('#view-study').innerHTML = `
        ${toolbarHtml}
        <div class="empty-state">
          <div class="empty-emoji">${ui.scopeId === 'wrong' ? '🎉' : '📭'}</div>
          <h3>${ui.scopeId === 'wrong' ? '太棒了！错题本已全部清空' : '当前筛选条件下暂无题目'}</h3>
          <p>${ui.scopeId === 'wrong' ? '所有错题都已攻克，去试试全库乱序冲刺或模拟考场吧！' : '你可以切换筛选条件（如“全部”），或清空搜索关键词。'}</p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            <button class="btn btn-primary" id="btn-empty-reset-filter">恢复显示全部题库</button>
            <button class="btn btn-secondary" id="btn-empty-shuffle-all">🔀 全库491题乱序刷</button>
          </div>
        </div>
      `;
      return;
    }

    const ansRec = Store.state.answers[q.id];
    const isStarred = !!Store.state.bookmarks[q.id];
    const inWrongBook = !!Store.state.wrongBook[q.id];
    const savedNote = Store.state.notes[q.id] || '';
    const isGradedPractice = !isRecite && !!ansRec;
    const showReciteSolution = isRecite && (!settings.reciteMaskMode || ui.reciteRevealed);

    const optKeys = getOptionOrderFor(q);
    const displayLabels = ['A', 'B', 'C', 'D', 'E'];

    // Map original answer letters to display letters if shuffled
    const displayAnswerLetters = q.answer
      .map((origK) => {
        const idx = optKeys.indexOf(origK);
        return idx >= 0 ? displayLabels[idx] : origK;
      })
      .sort();

    const optionsHtml = optKeys
      .map((origKey, i) => {
        const dispKey = displayLabels[i];
        const isCorrectOpt = q.answer.includes(origKey);
        let cls = 'option-btn';
        let statusHtml = '';
        let disabled = false;

        if (isRecite) {
          disabled = true;
          if (showReciteSolution && isCorrectOpt) {
            cls += ' correct';
            statusHtml = `<span class="opt-status">✓ 正确答案</span>`;
          }
        } else if (isGradedPractice) {
          disabled = true;
          const userPicked = ansRec.selected.includes(origKey);
          if (isCorrectOpt && userPicked) {
            cls += ' correct';
            statusHtml = `<span class="opt-status">✓ 选对</span>`;
          } else if (isCorrectOpt && !userPicked) {
            cls += q.type === 'multi' ? ' missed' : ' correct';
            statusHtml = `<span class="opt-status">${q.type === 'multi' ? '✓ 漏选' : '✓ 正确答案'}</span>`;
          } else if (!isCorrectOpt && userPicked) {
            cls += ' wrong';
            statusHtml = `<span class="opt-status">✕ 错选</span>`;
          }
        } else {
          if (ui.pendingMulti.has(origKey)) {
            cls += ' selected';
          }
        }

        return `
          <button class="${cls}" data-opt-orig="${origKey}" ${disabled ? 'disabled' : ''}>
            <span class="opt-key">${dispKey}</span>
            <span class="opt-text">${escHtml(q.options[origKey])}</span>
            ${statusHtml}
          </button>`;
      })
      .join('');

    // Multi-choice confirm button (in practice when not yet graded)
    const multiSubmitHtml =
      !isRecite && !isGradedPractice && q.type === 'multi'
        ? `
          <div class="multi-submit-bar">
            <span class="multi-hint">多选题：可点击或按 <kbd class="kbd">A</kbd>–<kbd class="kbd">${displayLabels[optKeys.length - 1]}</kbd> 勾选多个选项（已选 ${ui.pendingMulti.size} 项）</span>
            <button class="btn btn-primary" id="btn-submit-multi" ${ui.pendingMulti.size === 0 ? 'disabled' : ''}>
              确认提交 <kbd class="kbd" style="background:rgba(255,255,255,0.2);color:#fff;border-color:transparent;box-shadow:none;">Enter</kbd>
            </button>
          </div>`
        : '';

    // Recite veil bar when mask mode is on & not yet revealed
    const reciteMaskHtml =
      isRecite && settings.reciteMaskMode && !ui.reciteRevealed
        ? `
          <div class="recite-mask-bar">
            <span style="font-size:0.86rem;color:var(--text-secondary);">🙈 答案已遮盖，先在脑海中回想一下再揭晓</span>
            <button class="btn btn-primary btn-sm" id="btn-reveal-recite">显示答案与解析 (Space)</button>
          </div>`
        : '';

    // Feedback / Explanation box
    let feedbackHtml = '';
    if (isGradedPractice || showReciteSolution) {
      const boxCls = isRecite ? 'recite' : ansRec.correct ? 'ok' : 'err';
      const verdictText = isRecite
        ? '📖 背题精析'
        : ansRec.correct
        ? `✓ 回答正确${ansRec.streak >= 2 ? ` · 已连续答对 ${ansRec.streak} 次` : ''}`
        : '✕ 回答有误（已自动收入我的错题本）';

      const ansLabelText = settings.shuffleOptions
        ? `当前选项：${displayAnswerLetters.join('、')}（原卷：${q.answer.join('、')}）`
        : `正确答案：${q.answer.join('、')}`;

      feedbackHtml = `
        <div class="feedback-box ${boxCls}">
          <div class="fb-head">
            <div class="fb-verdict">${verdictText}</div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="fb-answer-pill">${ansLabelText}</span>
              ${
                inWrongBook && !isRecite
                  ? `<button class="chip-btn" id="btn-remove-wrong" title="已掌握，手动移出错题本">移出错题本</button>`
                  : ''
              }
            </div>
          </div>
          <p class="fb-exp"><strong>【考点精析】</strong>${escHtml(q.explanation)}</p>
          ${
            q.isOriginalMistake
              ? `<div class="fb-orig-mistake">📌 <strong>原平台错题订正提示（附录 A）：</strong>原作业记录曾误选 <b>${q.originalChoice.join('')}</b>，官方标准答案为 <b>${q.answer.join('')}</b>，请重点防踩坑！</div>`
              : ''
          }
        </div>`;
    }

    // Personal Note Area
    let noteHtml = '';
    if (ui.noteEditorOpen) {
      noteHtml = `
        <div class="note-box">
          <div class="note-editor">
            <textarea id="note-textarea" placeholder="写下你的记忆口诀、易混辨析或老师划的重点...">${escHtml(savedNote)}</textarea>
            <div style="display:flex;justify-content:flex-end;gap:8px;">
              <button class="btn btn-sm btn-ghost" id="btn-note-cancel">取消</button>
              <button class="btn btn-sm btn-primary" id="btn-note-save">保存笔记</button>
            </div>
          </div>
        </div>`;
    } else if (savedNote) {
      noteHtml = `
        <div class="note-box">
          <div class="note-saved-preview">
            <div><strong>📝 我的速记笔记：</strong>${escHtml(savedNote)}</div>
            <button class="chip-btn" id="btn-note-edit">编辑</button>
          </div>
        </div>`;
    }

    const ch = CH_MAP.get(q.chapterId);
    const prevDisabled = ui.currentIndex <= 0 ? 'disabled' : '';
    const nextDisabled = ui.currentIndex >= list.length - 1 ? 'disabled' : '';

    $('#view-study').innerHTML = `
      ${toolbarHtml}
      <article class="q-card">
        <div class="q-card-head">
          <div class="q-badges">
            <span class="q-type-badge ${q.type}">${q.type === 'single' ? '单选题' : '多选题'}</span>
            <span class="q-index-text">第 ${ui.currentIndex + 1} 题 / 共 ${list.length} 题</span>
            ${q.isOriginalMistake ? '<span class="q-tag mistake">原作业易错</span>' : ''}
            ${q.repeatCount > 1 ? `<span class="q-tag repeat" title="同样出现在作业 ${q.alsoIn.join('、')}">高频重现 ×${q.repeatCount}</span>` : ''}
            ${ansRec && ansRec.streak >= 2 ? '<span class="q-tag mastered">✓ 已巩固</span>' : ''}
          </div>
          <div class="q-head-actions">
            ${
              isGradedPractice
                ? `<button class="action-pill" id="btn-redo-one" title="清除本题作答，重新练习">↺ 重做</button>`
                : ''
            }
            <button class="action-pill" id="btn-toggle-note" title="为本题添加个人记忆笔记">📝 ${savedNote ? '笔记' : '记笔记'}</button>
            <button class="action-pill ${isStarred ? 'starred' : ''}" id="btn-toggle-star" title="收藏/取消收藏 (快捷键 S)">
              ${isStarred ? '★ 已收藏' : '☆ 收藏'}
            </button>
          </div>
        </div>

        <h2 class="q-stem">${escHtml(q.stem)}</h2>
        <div class="q-source-caption">
          <span>归属：${escHtml(ch ? ch.code : '')} · 作业 ${q.assignmentId}《${escHtml(q.assignmentTitle)}》第 ${q.num} 题</span>
          <span>·</span>
          <span>全库编号 #${q.idx}</span>
        </div>

        <div class="options-list" id="study-options">
          ${optionsHtml}
        </div>

        ${multiSubmitHtml}
        ${reciteMaskHtml}
        ${feedbackHtml}
        ${noteHtml}
      </article>

      <div class="study-nav-bar">
        <button class="btn btn-secondary" id="btn-prev-q" ${prevDisabled}>← 上一题</button>
        <div class="shortcut-bar">
          ${
            isRecite
              ? `<span><kbd class="kbd">←</kbd>/<kbd class="kbd">→</kbd> 切题</span><span><kbd class="kbd">Space</kbd> 揭晓答案</span><span><kbd class="kbd">S</kbd> 收藏</span>`
              : `<span><kbd class="kbd">A</kbd>–<kbd class="kbd">${displayLabels[optKeys.length - 1]}</kbd> 选项</span>${
                  q.type === 'multi' ? '<span><kbd class="kbd">Enter</kbd> 提交/下一题</span>' : '<span><kbd class="kbd">Enter</kbd> 下一题</span>'
                }<span><kbd class="kbd">←</kbd>/<kbd class="kbd">→</kbd> 切题</span><span><kbd class="kbd">S</kbd> 收藏</span>`
          }
        </div>
        <button class="btn btn-primary" id="btn-next-q" ${nextDisabled}>下一题 →</button>
      </div>
    `;
  }

  function handlePracticeOptionSelect(origKey) {
    const list = getActiveQuestionList();
    const q = list[ui.currentIndex];
    if (!q || ui.mode !== 'practice') return;
    if (Store.state.answers[q.id]) return;

    if (q.type === 'single') {
      gradePracticeQuestion(q, [origKey]);
    } else {
      FX.Sound.click();
      if (ui.pendingMulti.has(origKey)) {
        ui.pendingMulti.delete(origKey);
      } else {
        ui.pendingMulti.add(origKey);
      }
      renderStudyView();
    }
  }

  function submitPracticeMulti() {
    const list = getActiveQuestionList();
    const q = list[ui.currentIndex];
    if (!q || ui.mode !== 'practice' || q.type !== 'multi') return;
    if (Store.state.answers[q.id]) return;
    if (ui.pendingMulti.size === 0) {
      showToast('请至少选择一个选项再提交');
      return;
    }
    const chosen = Array.from(ui.pendingMulti);
    ui.pendingMulti.clear();
    gradePracticeQuestion(q, chosen);
  }

  function gradePracticeQuestion(q, chosenLetters) {
    const isCorrect = arraysEqual(chosenLetters, q.answer);
    const { graduated } = Store.recordAnswer(q.id, chosenLetters, isCorrect);

    if (isCorrect) {
      FX.Sound.correct();
      if (graduated) {
        showToast('🎉 本题连续答对 2 次，已自动移出错题本！');
        FX.launchConfetti(38);
      }
    } else {
      FX.Sound.wrong();
    }

    renderHeaderMetrics();
    renderSidebar();
    renderStudyView();

    if (isCorrect && Store.state.settings.autoNextOnCorrect) {
      const list = getActiveQuestionList();
      if (ui.currentIndex < list.length - 1) {
        setTimeout(() => {
          if (ui.mode === 'practice') {
            goStudyQuestion(ui.currentIndex + 1);
          }
        }, 650);
      }
    }
  }

  function goStudyQuestion(newIdx) {
    const list = getActiveQuestionList();
    if (newIdx < 0 || newIdx >= list.length) return;
    ui.currentIndex = newIdx;
    ui.pendingMulti.clear();
    ui.reciteRevealed = false;
    ui.noteEditorOpen = false;
    renderSidebar();
    renderStudyView();
  }

  // =========================================================================
  // VIEW 3: Mock Exam Center (模拟考场)
  // =========================================================================
  function stopExamTimer() {
    if (ui.exam && ui.exam.timerId) {
      clearInterval(ui.exam.timerId);
      ui.exam.timerId = null;
    }
  }

  function startMockExam(preset) {
    stopExamTimer();
    let pool = Store.state.settings.dedupEnabled
      ? DATA.questions.filter((q) => !q.isDuplicate)
      : [...DATA.questions];

    let title = '';
    let selectedQs = [];
    let pointsMap = new Map();
    let durationMin = 60;

    if (preset === 'standard') {
      title = '标准期末全真模拟（单选40×1分 + 多选30×2分）';
      const singles = shuffleArray(pool.filter((q) => q.type === 'single')).slice(0, 40);
      const multis = shuffleArray(pool.filter((q) => q.type === 'multi')).slice(0, 30);
      selectedQs = [...singles, ...multis];
      singles.forEach((q) => pointsMap.set(q.id, 1));
      multis.forEach((q) => pointsMap.set(q.id, 2));
      durationMin = 60;
    } else if (preset === 'quick') {
      title = '高效小测卷（单选15 + 多选10，每题4分）';
      const singles = shuffleArray(pool.filter((q) => q.type === 'single')).slice(0, 15);
      const multis = shuffleArray(pool.filter((q) => q.type === 'multi')).slice(0, 10);
      selectedQs = [...singles, ...multis];
      selectedQs.forEach((q) => pointsMap.set(q.id, 4));
      durationMin = 20;
    } else if (preset === 'chapter') {
      const ch = CH_MAP.get(ui.examChapterSelect) || DATA.chapters[1];
      title = `${ch.code}专项摸底考（${ch.shortTitle}）`;
      const chPool = shuffleArray(pool.filter((q) => q.chapterId === ch.id));
      const count = Math.min(20, chPool.length);
      selectedQs = chPool.slice(0, count).sort((a, b) => (a.type === b.type ? 0 : a.type === 'single' ? -1 : 1));
      const each = Number((100 / count).toFixed(2));
      selectedQs.forEach((q) => pointsMap.set(q.id, each));
      durationMin = 20;
    } else if (preset === 'wrong') {
      const wrongSet = new Set([
        ...Object.keys(Store.state.wrongBook),
        ...DATA.questions.filter((q) => q.isOriginalMistake).map((q) => q.id),
      ]);
      const wPool = shuffleArray(Array.from(wrongSet).map((id) => Q_MAP.get(id)).filter(Boolean));
      const count = Math.min(25, wPool.length);
      if (count === 0) {
        showToast('暂无错题可组卷');
        return;
      }
      title = `错题与原18易错复仇考（共 ${count} 题）`;
      selectedQs = wPool.slice(0, count);
      const each = Number((100 / count).toFixed(2));
      selectedQs.forEach((q) => pointsMap.set(q.id, each));
      durationMin = Math.max(15, Math.ceil(count * 0.8));
    }

    const totalSec = durationMin * 60;
    ui.exam = {
      title,
      preset,
      questions: selectedQs,
      pointsMap,
      userAnswers: new Map(),
      currentIdx: 0,
      totalSec,
      remainSec: totalSec,
      elapsedSec: 0,
      timerId: null,
      submitted: false,
      reviewFilter: 'all', // 'all' | 'wrong'
      result: null,
    };

    ui.exam.timerId = setInterval(() => {
      if (!ui.exam || ui.exam.submitted) return;
      ui.exam.remainSec--;
      ui.exam.elapsedSec++;
      const timerEl = $('#exam-timer-display');
      if (timerEl) {
        timerEl.textContent = formatTime(ui.exam.remainSec);
        timerEl.classList.toggle('urgent', ui.exam.remainSec <= 180);
      }
      if (ui.exam.remainSec <= 0) {
        submitMockExam(true);
      }
    }, 1000);

    renderExamView();
  }

  function submitMockExam(autoDueToTime = false) {
    if (!ui.exam || ui.exam.submitted) return;
    stopExamTimer();
    ui.exam.submitted = true;

    let rawScore = 0;
    let totalMax = 0;
    let correctCnt = 0;
    const chStat = {};
    DATA.chapters.forEach((c) => {
      chStat[c.id] = { code: c.code, color: c.color, total: 0, correct: 0 };
    });

    for (const q of ui.exam.questions) {
      const pts = ui.exam.pointsMap.get(q.id) || 1;
      totalMax += pts;
      const picked = Array.from(ui.exam.userAnswers.get(q.id) || []);
      const ok = picked.length > 0 && arraysEqual(picked, q.answer);
      chStat[q.chapterId].total++;
      if (ok) {
        correctCnt++;
        rawScore += pts;
        chStat[q.chapterId].correct++;
      } else if (picked.length > 0) {
        // Record actually answered wrong questions into personal wrongBook (don't flood with skipped items)
        Store.state.wrongBook[q.id] = true;
      }
    }
    Store.save();

    const finalScore = Math.min(100, Math.round((rawScore / totalMax) * 1000) / 10);
    const breakdown = Object.values(chStat).filter((x) => x.total > 0);
    ui.exam.result = {
      score: finalScore,
      correct: correctCnt,
      total: ui.exam.questions.length,
      elapsedSec: ui.exam.elapsedSec,
      breakdown,
    };

    Store.addExamRecord({
      date: new Date().toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
      title: ui.exam.title,
      score: finalScore,
      correct: correctCnt,
      total: ui.exam.questions.length,
      elapsedSec: ui.exam.elapsedSec,
    });

    if (finalScore >= 85) {
      FX.Sound.combo();
      FX.launchConfetti(85);
    } else if (finalScore >= 60) {
      FX.Sound.correct();
    } else {
      FX.Sound.wrong();
    }

    showToast(autoDueToTime ? '⏰ 考试时间到，已自动交卷！' : `✅ 交卷成功！得分 ${finalScore} 分`);
    renderHeaderMetrics();
    renderSidebar();
    renderExamView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderExamView() {
    const container = $('#view-exam');

    // Landing (No active exam)
    if (!ui.exam) {
      const history = Store.state.examHistory;
      container.innerHTML = `
        <div class="section-head" style="margin-top:0;">
          <h2>⏱ 全真模拟考场</h2>
          <p>仿高校期末机考规则：限时作答、交卷统一判分，自动生成章节诊断报告并将错题收入错题本</p>
        </div>

        <div class="exam-presets-grid">
          <button class="preset-card" data-start-exam="standard">
            <span class="preset-icon">🏆</span>
            <h4>标准期末全真卷</h4>
            <p>随机抽选单选 40 题（每题1分）+ 多选 30 题（每题2分），完全贴合马原期末机考题量与分值。</p>
            <div class="preset-meta">70题 · 满分100分 · 60分钟</div>
          </button>

          <button class="preset-card" data-start-exam="quick">
            <span class="preset-icon">⚡</span>
            <h4>20分钟高效小测</h4>
            <p>碎片时间快速检验：单选 15 题 + 多选 10 题，覆盖全五章核心高频考点。</p>
            <div class="preset-meta">25题 · 满分100分 · 20分钟</div>
          </button>

          <div class="preset-card" style="cursor:default;">
            <span class="preset-icon">📖</span>
            <h4>单章摸底考</h4>
            <p>指定单一章节随机抽选 20 题测试掌握程度，检验学完即考效果。</p>
            <select id="exam-ch-select" style="margin:4px 0;padding:6px 9px;border-radius:8px;border:1px solid var(--border-strong);background:var(--bg-surface-2);font-size:0.8rem;">
              ${DATA.chapters
                .map(
                  (c) =>
                    `<option value="${c.id}" ${c.id === ui.examChapterSelect ? 'selected' : ''}>${escHtml(c.shortTitle)} (${c.total}题)</option>`
                )
                .join('')}
            </select>
            <button class="btn btn-primary btn-sm" data-start-exam="chapter" style="margin-top:4px;">开始本章摸底</button>
          </div>

          <button class="preset-card" data-start-exam="wrong">
            <span class="preset-icon">🔥</span>
            <h4>错题与易错复仇考</h4>
            <p>专从你的「我的错题本」与「原平台 18 道错题」中组卷重测，彻底消灭历史失分点。</p>
            <div class="preset-meta">至多25题 · 满分100分 · 错题清零</div>
          </button>
        </div>

        <div class="panel-card">
          <h3>最近模拟考成绩单</h3>
          <p class="panel-sub">保留最近 20 次模拟测试记录，见证复习提分曲线</p>
          ${
            history.length === 0
              ? `<div style="text-align:center;padding:24px 0;color:var(--text-muted);font-size:0.85rem;">还没有模拟考记录，选择上方任意一张试卷开启首场模考吧！</div>`
              : `<div class="diag-list">
                  ${history
                    .map(
                      (h) => `
                    <div class="diag-item">
                      <div class="diag-item-left">
                        <div class="diag-icon" style="background:${h.score >= 60 ? 'var(--ok-soft)' : 'var(--err-soft)'};color:${h.score >= 60 ? 'var(--ok)' : 'var(--err)'};font-family:var(--font-mono);font-size:0.85rem;font-weight:700;">${h.score}</div>
                        <div>
                          <strong>${escHtml(h.title)}</strong>
                          <small>${escHtml(h.date)} · 答对 ${h.correct}/${h.total} 题 · 用时 ${formatTime(h.elapsedSec)}</small>
                        </div>
                      </div>
                      <span class="q-tag ${h.score >= 85 ? 'mastered' : h.score >= 60 ? 'repeat' : 'mistake'}">${h.score >= 90 ? '优秀' : h.score >= 80 ? '良好' : h.score >= 60 ? '合格' : '需加强'}</span>
                    </div>`
                    )
                    .join('')}
                </div>`
          }
        </div>
      `;
      return;
    }

    // Submitted Report + Inline Review
    if (ui.exam.submitted) {
      const r = ui.exam.result;
      const grade = r.score >= 90 ? '优秀' : r.score >= 80 ? '良好' : r.score >= 60 ? '合格' : '未及格';
      const pass = r.score >= 60;
      const reviewList = ui.exam.questions
        .map((q, idx) => {
          const picked = Array.from(ui.exam.userAnswers.get(q.id) || []).sort();
          const ok = picked.length > 0 && arraysEqual(picked, q.answer);
          return { q, idx, picked, ok };
        })
        .filter((item) => (ui.exam.reviewFilter === 'wrong' ? !item.ok : true));

      container.innerHTML = `
        <div class="report-card">
          <div class="report-top">
            <div>
              <div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:4px;">${escHtml(ui.exam.title)}</div>
              <div class="report-score-big ${pass ? 'pass' : ''}">
                <strong>${r.score}</strong>
                <span style="font-size:1rem;color:var(--text-muted);">/ 100 分</span>
              </div>
              <div style="font-size:0.84rem;color:var(--text-secondary);margin-top:6px;">
                答对 <b>${r.correct}</b> / ${r.total} 题 · 正确率 <b>${Math.round((r.correct / r.total) * 100)}%</b> · 实际用时 <b>${formatTime(r.elapsedSec)}</b>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
              <span class="report-grade-stamp" style="color:${pass ? 'var(--ok)' : 'var(--err)'}">${grade}</span>
              <button class="btn btn-primary" data-start-exam="${ui.exam.preset}">🔄 再抽一卷</button>
              <button class="btn btn-secondary" id="btn-exit-exam">返回考场大厅</button>
            </div>
          </div>

          <div class="ch-breakdown-bars">
            ${r.breakdown
              .map((b) => {
                const p = Math.round((b.correct / b.total) * 100);
                return `
                  <div class="cb-row">
                    <div class="cb-row-top"><span>${escHtml(b.code)} (${b.correct}/${b.total})</span><strong>${p}%</strong></div>
                    <div class="cc-bar-track"><div class="cc-bar-fill" style="width:${p}%;background:${b.color}"></div></div>
                  </div>`;
              })
              .join('')}
          </div>
        </div>

        <div class="study-toolbar">
          <div class="scope-breadcrumb">
            <span class="scope-title">试卷逐题复盘</span>
            <span class="scope-pill">错题已自动加入「我的错题本」</span>
          </div>
          <div class="filter-pills">
            <button class="filter-pill ${ui.exam.reviewFilter === 'all' ? 'active' : ''}" data-exam-rfilter="all">全部 (${r.total})</button>
            <button class="filter-pill ${ui.exam.reviewFilter === 'wrong' ? 'active' : ''}" data-exam-rfilter="wrong">只看错题 (${r.total - r.correct})</button>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:14px;">
          ${
            reviewList.length === 0
              ? `<div class="empty-state"><div class="empty-emoji">🏆</div><h3>全卷零失误，满分通关！</h3></div>`
              : reviewList
                  .map(({ q, idx, picked, ok }) => {
                    const pts = ui.exam.pointsMap.get(q.id);
                    return `
                      <div class="q-card" style="padding:20px 22px;">
                        <div class="q-card-head" style="padding-bottom:12px;margin-bottom:14px;">
                          <div class="q-badges">
                            <span class="q-type-badge ${q.type}">${q.type === 'single' ? '单选' : '多选'}</span>
                            <span class="q-index-text">第 ${idx + 1} 题 · ${pts}分</span>
                            <span class="q-tag ${ok ? 'mastered' : 'mistake'}">${ok ? '✓ 正确' : picked.length ? `✕ 误选 ${picked.join('')}` : '✕ 未作答'}</span>
                          </div>
                          <span class="fb-answer-pill">标准答案：${q.answer.join('、')}</span>
                        </div>
                        <div class="q-stem" style="font-size:1rem;margin-bottom:12px;">${escHtml(q.stem)}</div>
                        <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px;">
                          ${Object.entries(q.options)
                            .map(([k, v]) => {
                              const isAns = q.answer.includes(k);
                              const isPick = picked.includes(k);
                              const bg = isAns
                                ? 'var(--ok-soft)'
                                : isPick
                                ? 'var(--err-soft)'
                                : 'transparent';
                              const color = isAns ? 'var(--ok)' : isPick ? 'var(--err)' : 'var(--text-secondary)';
                              return `<div style="padding:6px 10px;border-radius:8px;background:${bg};color:${color};font-size:0.86rem;"><b>${k}.</b> ${escHtml(v)}</div>`;
                            })
                            .join('')}
                        </div>
                        <p class="fb-exp" style="font-size:0.84rem;background:var(--bg-surface-2);padding:10px 12px;border-radius:9px;"><strong>【考点精析】</strong>${escHtml(q.explanation)}</p>
                      </div>`;
                  })
                  .join('')
          }
        </div>
      `;
      return;
    }

    // Active In-Progress Exam
    const ex = ui.exam;
    const q = ex.questions[ex.currentIdx];
    const pts = ex.pointsMap.get(q.id);
    const chosenSet = ex.userAnswers.get(q.id) || new Set();
    const answeredCount = Array.from(ex.userAnswers.values()).filter((s) => s.size > 0).length;

    container.innerHTML = `
      <div class="exam-banner">
        <div>
          <div style="font-weight:700;font-size:1rem;">${escHtml(ex.title)}</div>
          <div style="font-size:0.8rem;opacity:0.82;margin-top:2px;">已答 ${answeredCount} / ${ex.questions.length} 题 · 本题分值 ${pts} 分</div>
        </div>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div class="exam-timer ${ex.remainSec <= 180 ? 'urgent' : ''}" id="exam-timer-display">${formatTime(ex.remainSec)}</div>
          <button class="btn btn-ok" id="btn-submit-exam">立即交卷</button>
          <button class="btn btn-ghost" id="btn-abort-exam" style="color:#E2E8F0;border-color:rgba(255,255,255,0.25);">退出</button>
        </div>
      </div>

      <div class="exam-sheet-strip">
        <div style="display:flex;justify-content:space-between;font-size:0.78rem;color:var(--text-muted);">
          <span>模拟考答题卡（点击题号跳转）</span>
          <span>${ex.currentIdx + 1} / ${ex.questions.length}</span>
        </div>
        <div class="exam-sheet-dots">
          ${ex.questions
            .map((item, i) => {
              const ansd = (ex.userAnswers.get(item.id) || new Set()).size > 0;
              return `<button class="exam-dot ${ansd ? 'answered' : ''} ${i === ex.currentIdx ? 'current' : ''}" data-exam-jump="${i}">${i + 1}</button>`;
            })
            .join('')}
        </div>
      </div>

      <article class="q-card">
        <div class="q-card-head">
          <div class="q-badges">
            <span class="q-type-badge ${q.type}">${q.type === 'single' ? '单选题' : '多选题'}</span>
            <span class="q-index-text">第 ${ex.currentIdx + 1} 题 / 共 ${ex.questions.length} 题</span>
          </div>
          <span class="scope-pill">分值：${pts} 分</span>
        </div>

        <h2 class="q-stem">${escHtml(q.stem)}</h2>

        <div class="options-list">
          ${Object.entries(q.options)
            .map(
              ([k, v]) => `
            <button class="option-btn ${chosenSet.has(k) ? 'selected' : ''}" data-exam-opt="${k}">
              <span class="opt-key">${k}</span>
              <span class="opt-text">${escHtml(v)}</span>
            </button>`
            )
            .join('')}
        </div>
      </article>

      <div class="study-nav-bar">
        <button class="btn btn-secondary" id="btn-exam-prev" ${ex.currentIdx <= 0 ? 'disabled' : ''}>← 上一题</button>
        <span class="shortcut-bar">${q.type === 'single' ? '选择后自动跳转下一题 · 交卷后统一公布答案' : '多选题可勾选多项后点击下一题'}</span>
        ${
          ex.currentIdx < ex.questions.length - 1
            ? `<button class="btn btn-primary" id="btn-exam-next">下一题 →</button>`
            : `<button class="btn btn-ok" id="btn-submit-exam-bottom">完成并交卷 ✓</button>`
        }
      </div>
    `;
  }

  // =========================================================================
  // VIEW 4: Blitz Challenge (极速连击闯关)
  // =========================================================================
  function stopBlitzTimer() {
    if (ui.blitz && ui.blitz.timerId) {
      clearInterval(ui.blitz.timerId);
      ui.blitz.timerId = null;
    }
  }

  function startBlitz(kind) {
    stopBlitzTimer();
    let pool = DATA.questions.filter((q) => !q.isDuplicate);
    if (ui.blitzScope === 'single') {
      pool = pool.filter((q) => q.type === 'single');
    } else if (ui.blitzScope.startsWith('ch')) {
      pool = pool.filter((q) => q.chapterId === ui.blitzScope);
    }

    ui.blitz = {
      kind,
      queue: shuffleArray(pool),
      idx: 0,
      hearts: 3,
      score: 0,
      combo: 0,
      maxCombo: 0,
      correct: 0,
      total: 0,
      remainSec: 180,
      timerId: null,
      pendingMulti: new Set(),
      feedback: null, // { ok, q, chosen }
      wrongList: [],
      finished: false,
    };

    if (kind === 'sprint') {
      ui.blitz.timerId = setInterval(() => {
        if (!ui.blitz || ui.blitz.finished) return;
        ui.blitz.remainSec--;
        const el = $('#blitz-timer');
        if (el) el.textContent = formatTime(ui.blitz.remainSec);
        if (ui.blitz.remainSec <= 0) {
          finishBlitz();
        }
      }, 1000);
    }

    renderBlitzView();
  }

  function finishBlitz() {
    if (!ui.blitz || ui.blitz.finished) return;
    stopBlitzTimer();
    ui.blitz.finished = true;
    if (ui.blitz.kind === 'survival') {
      Store.updateBlitzBest('survival', ui.blitz.score, ui.blitz.maxCombo);
    } else {
      Store.updateBlitzBest('sprint', ui.blitz.correct, ui.blitz.maxCombo);
    }
    if (ui.blitz.maxCombo >= 5 || ui.blitz.correct >= 10) {
      FX.Sound.combo();
      FX.launchConfetti(75);
    }
    renderBlitzView();
  }

  function gradeBlitzAnswer(chosen) {
    const b = ui.blitz;
    if (!b || b.finished || b.feedback) return;
    const q = b.queue[b.idx];
    const ok = arraysEqual(chosen, q.answer);
    b.total++;
    Store.recordAnswer(q.id, chosen, ok);
    renderHeaderMetrics();

    if (ok) {
      b.correct++;
      b.combo++;
      if (b.combo > b.maxCombo) b.maxCombo = b.combo;
      const mult = Math.min(5, 1 + Math.floor(b.combo / 3));
      b.score += 10 * mult;
      // Persist personal best immediately so switching tabs never loses records
      if (b.kind === 'survival') {
        Store.updateBlitzBest('survival', b.score, b.maxCombo);
      } else {
        Store.updateBlitzBest('sprint', b.correct, b.maxCombo);
      }
      if (b.combo > 0 && b.combo % 5 === 0) {
        FX.Sound.combo();
        FX.launchConfetti(32);
        showToast(`🔥 ${b.combo} 连击！倍率 ×${mult}`);
      } else {
        FX.Sound.correct();
      }
      b.feedback = { ok: true, q, chosen };
      renderBlitzView();
      setTimeout(() => {
        if (!ui.blitz || ui.blitz.finished) return;
        advanceBlitzQuestion();
      }, 550);
    } else {
      FX.Sound.wrong();
      b.combo = 0;
      b.wrongList.push({ q, chosen });
      if (b.kind === 'survival') b.hearts--;
      b.feedback = { ok: false, q, chosen };
      renderBlitzView();
      if (b.kind === 'survival' && b.hearts <= 0) {
        setTimeout(() => finishBlitz(), 1200);
      }
    }
  }

  function advanceBlitzQuestion() {
    const b = ui.blitz;
    if (!b || b.finished) return;
    b.feedback = null;
    b.pendingMulti.clear();
    b.idx++;
    if (b.idx >= b.queue.length) {
      b.queue = shuffleArray(b.queue);
      b.idx = 0;
    }
    renderBlitzView();
  }

  function renderBlitzView() {
    const container = $('#view-blitz');
    if (!ui.blitz) {
      const best = Store.state.blitzBest;
      container.innerHTML = `
        <div class="section-head" style="margin-top:0;">
          <h2>⚡ 极速连击闯关</h2>
          <p>用游戏化节奏治好刷题犯困！连击越高倍率越高，错题仍会自动同步至错题本</p>
        </div>

        <div class="panel-card" style="margin-bottom:16px;">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
            <div>
              <strong style="font-size:0.9rem;">选择出题范围</strong>
              <div style="font-size:0.78rem;color:var(--text-muted);">推荐选「全部去重题库」或「仅单选题（极速手感）」</div>
            </div>
            <div class="filter-pills">
              <button class="filter-pill ${ui.blitzScope === 'all' ? 'active' : ''}" data-blitz-scope="all">全部题库</button>
              <button class="filter-pill ${ui.blitzScope === 'single' ? 'active' : ''}" data-blitz-scope="single">仅单选·极速</button>
              ${DATA.chapters
                .map(
                  (c) =>
                    `<button class="filter-pill ${ui.blitzScope === c.id ? 'active' : ''}" data-blitz-scope="${c.id}">${escHtml(c.code)}</button>`
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="exam-presets-grid" style="grid-template-columns:repeat(auto-fill,minmax(320px,1fr));">
          <button class="preset-card" data-start-blitz="survival">
            <span class="preset-icon">❤️‍🔥</span>
            <h4>无尽连击生存赛</h4>
            <p>初始 3 颗红心，每连续答对 3 题积分倍率升级（最高 ×5），答错扣 1 颗心并即时展示解析，挑战你的理论极限！</p>
            <div class="preset-meta">个人最高：${best.survivalBestScore} 分 · 最高连击 ${best.survivalBestCombo}</div>
          </button>

          <button class="preset-card" data-start-blitz="sprint">
            <span class="preset-icon">⏱</span>
            <h4>3 分钟极速抢答</h4>
            <p>180 秒倒计时内尽可能多地正确答题，不限生命值，专治考前做题慢、犹豫不决。</p>
            <div class="preset-meta">个人最高：3 分钟答对 ${best.sprintBestCount} 题</div>
          </button>
        </div>
      `;
      return;
    }

    const b = ui.blitz;
    if (b.finished) {
      const rank =
        b.maxCombo >= 20 || b.correct >= 30
          ? '👑 马原满级学者'
          : b.maxCombo >= 10 || b.correct >= 18
          ? '🏆 唯物史观宗师'
          : b.maxCombo >= 5 || b.correct >= 8
          ? '🌟 辩证法达人'
          : '🌱 理论探索新星';

      container.innerHTML = `
        <div class="report-card" style="text-align:center;">
          <div style="font-size:2.4rem;margin-bottom:6px;">${rank.split(' ')[0]}</div>
          <h2 style="font-family:var(--font-serif);margin:0 0 6px;">${rank}</h2>
          <p style="color:var(--text-secondary);font-size:0.9rem;margin:0 0 20px;">
            ${b.kind === 'survival' ? `本次积分 <b>${b.score}</b> 分 · 最高连击 <b>${b.maxCombo}</b>` : `3 分钟内答对 <b>${b.correct}</b> / ${b.total} 题 · 最高连击 <b>${b.maxCombo}</b>`}
          </p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            <button class="btn btn-primary" data-start-blitz="${b.kind}">🔥 再来一局</button>
            <button class="btn btn-secondary" id="btn-blitz-exit">返回闯关大厅</button>
          </div>
        </div>
        ${
          b.wrongList.length
            ? `<div class="section-head"><h2>本次失误速复盘 (${b.wrongList.length})</h2><p>均已自动收入我的错题本</p></div>
               <div style="display:flex;flex-direction:column;gap:12px;">
                 ${b.wrongList
                   .map(
                     ({ q, chosen }) => `
                   <div class="q-card" style="padding:16px 20px;">
                     <div style="font-weight:600;margin-bottom:6px;">${escHtml(q.stem)}</div>
                     <div style="font-size:0.82rem;color:var(--err);margin-bottom:6px;">误选：${chosen.join('、')} · 正确答案：<b style="color:var(--ok)">${q.answer.join('、')}</b></div>
                     <p class="fb-exp" style="font-size:0.84rem;"><strong>【考点精析】</strong>${escHtml(q.explanation)}</p>
                   </div>`
                   )
                   .join('')}
               </div>`
            : ''
        }
      `;
      return;
    }

    const q = b.queue[b.idx];
    const heartsStr = '❤️'.repeat(Math.max(0, b.hearts)) + '🖤'.repeat(Math.max(0, 3 - b.hearts));
    const mult = Math.min(5, 1 + Math.floor(b.combo / 3));

    container.innerHTML = `
      <div class="blitz-hud">
        <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
          ${
            b.kind === 'survival'
              ? `<span class="blitz-hearts" title="剩余生命">${heartsStr}</span>`
              : `<span class="exam-timer" id="blitz-timer">${formatTime(b.remainSec)}</span>`
          }
          <span class="blitz-combo-badge">🔥 连击 ${b.combo} (×${mult})</span>
        </div>
        <div style="display:flex;align-items:center;gap:14px;">
          <div style="text-align:right;">
            <div style="font-size:0.72rem;opacity:0.8;">${b.kind === 'survival' ? '当前得分' : '已答对'}</div>
            <div class="blitz-score-val">${b.kind === 'survival' ? b.score : b.correct}</div>
          </div>
          <button class="btn btn-sm btn-ghost" id="btn-blitz-stop" style="color:#FFF7ED;border-color:rgba(255,255,255,0.28);">结束</button>
        </div>
      </div>

      <article class="q-card">
        <div class="q-card-head">
          <div class="q-badges">
            <span class="q-type-badge ${q.type}">${q.type === 'single' ? '单选题' : '多选题'}</span>
            <span class="q-index-text">第 ${b.total + (b.feedback ? 0 : 1)} 关</span>
          </div>
          <span class="scope-pill">${escHtml(CH_MAP.get(q.chapterId)?.code || '')}</span>
        </div>
        <h2 class="q-stem">${escHtml(q.stem)}</h2>
        <div class="options-list">
          ${Object.entries(q.options)
            .map(([k, v]) => {
              let cls = 'option-btn';
              if (b.feedback) {
                if (q.answer.includes(k)) cls += ' correct';
                else if (b.feedback.chosen.includes(k)) cls += ' wrong';
              } else if (b.pendingMulti.has(k)) {
                cls += ' selected';
              }
              return `
                <button class="${cls}" data-blitz-opt="${k}" ${b.feedback ? 'disabled' : ''}>
                  <span class="opt-key">${k}</span>
                  <span class="opt-text">${escHtml(v)}</span>
                </button>`;
            })
            .join('')}
        </div>

        ${
          !b.feedback && q.type === 'multi'
            ? `<div class="multi-submit-bar">
                 <span class="multi-hint">多选题：选好后立即提交</span>
                 <button class="btn btn-primary" id="btn-blitz-submit-multi" ${b.pendingMulti.size === 0 ? 'disabled' : ''}>确认提交</button>
               </div>`
            : ''
        }

        ${
          b.feedback && !b.feedback.ok
            ? `<div class="feedback-box err">
                 <div class="fb-head">
                   <div class="fb-verdict">✕ 答错了！正确答案：${q.answer.join('、')}</div>
                   ${b.kind === 'sprint' || b.hearts > 0 ? `<button class="btn btn-sm btn-primary" id="btn-blitz-next">继续下一关 →</button>` : ''}
                 </div>
                 <p class="fb-exp"><strong>【考点精析】</strong>${escHtml(q.explanation)}</p>
               </div>`
            : ''
        }
      </article>
    `;
  }

  // =========================================================================
  // VIEW 5: Cheatsheet & 3D Flashcards (考前速记锦囊)
  // =========================================================================
  function ensureFlashDeck() {
    if (ui.flashDeck.length) return;
    const flat = [];
    for (const block of DATA.cheatsheet) {
      const ch = CH_MAP.get(block.ch);
      for (const it of block.items) {
        flat.push({
          ch: block.ch,
          chLabel: ch ? ch.code : '',
          groupTitle: block.title,
          front: it.k,
          back: it.v,
        });
      }
    }
    ui.flashDeck = flat;
  }

  function renderCheatsheetView() {
    ensureFlashDeck();
    const container = $('#view-cheatsheet');
    const filteredBlocks =
      ui.cheatChapter === 'all'
        ? DATA.cheatsheet
        : DATA.cheatsheet.filter((b) => b.ch === ui.cheatChapter);

    const headerHtml = `
      <div class="section-head" style="margin-top:0;">
        <h2>📚 考前速记锦囊 · 36组高频核心考点</h2>
        <p>浓缩《马原》全五章易混概念、哲理口诀与政治经济学公式</p>
      </div>

      <div class="study-toolbar">
        <div class="seg-group">
          <button class="seg-btn ${ui.cheatTab === 'cards' ? 'active' : ''}" data-cheat-tab="cards">📋 速览对照表</button>
          <button class="seg-btn ${ui.cheatTab === 'flashcards' ? 'active' : ''}" data-cheat-tab="flashcards">🃏 3D 翻翻记忆卡 (${ui.flashDeck.length})</button>
        </div>
        ${
          ui.cheatTab === 'cards'
            ? `<div class="filter-pills">
                 <button class="filter-pill ${ui.cheatChapter === 'all' ? 'active' : ''}" data-cheat-ch="all">全部章节</button>
                 ${DATA.chapters
                   .map(
                     (c) =>
                       `<button class="filter-pill ${ui.cheatChapter === c.id ? 'active' : ''}" data-cheat-ch="${c.id}">${escHtml(c.code)}</button>`
                   )
                   .join('')}
               </div>`
            : `<div class="filter-pills">
                 <button class="filter-pill" id="btn-flash-shuffle">🔀 打乱卡片顺序</button>
               </div>`
        }
      </div>
    `;

    if (ui.cheatTab === 'cards') {
      container.innerHTML = `
        ${headerHtml}
        <div class="cheat-grid">
          ${filteredBlocks
            .map((b) => {
              const ch = CH_MAP.get(b.ch);
              return `
                <article class="cheat-card">
                  <div class="cheat-card-head">
                    <div>
                      <span class="cc-tag" style="color:${ch?.color || 'var(--brand)'}">${escHtml(ch?.code || '')} · ${escHtml(b.tag)}</span>
                      <h3>${escHtml(b.title)}</h3>
                    </div>
                    <button class="btn btn-sm btn-secondary" data-dash-ch="${b.ch}">刷本章题 →</button>
                  </div>
                  <dl class="cheat-rows" style="margin:0;">
                    ${b.items
                      .map(
                        (it) => `
                      <div class="cheat-row" style="border-left-color:${ch?.color || 'var(--brand)'}">
                        <dt>${escHtml(it.k)}</dt>
                        <dd>${escHtml(it.v)}</dd>
                      </div>`
                      )
                      .join('')}
                  </dl>
                </article>`;
            })
            .join('')}
        </div>
      `;
    } else {
      const card = ui.flashDeck[ui.flashIdx];
      container.innerHTML = `
        ${headerHtml}
        <div class="flashcard-stage">
          <div style="text-align:center;font-family:var(--font-mono);font-size:0.82rem;color:var(--text-muted);margin-bottom:10px;">
            卡片 ${ui.flashIdx + 1} / ${ui.flashDeck.length} · ${escHtml(card.groupTitle)}
          </div>
          <div class="flashcard-3d ${ui.flashFlipped ? 'flipped' : ''}" id="flashcard-box" role="button" tabindex="0">
            <div class="flashcard-face flashcard-front">
              <span class="fc-kicker">${escHtml(card.chLabel)} · 核心考点</span>
              <h3 class="fc-front-title">${escHtml(card.front)}</h3>
              <span class="fc-tap-hint">点击卡片或按 Space 翻面查看答案</span>
            </div>
            <div class="flashcard-face flashcard-back">
              <span class="fc-kicker">考点精要</span>
              <p class="fc-back-text">${escHtml(card.back)}</p>
              <span class="fc-tap-hint">再次点击翻回正面</span>
            </div>
          </div>
          <div class="study-nav-bar" style="margin-top:20px;">
            <button class="btn btn-secondary" id="btn-flash-prev" ${ui.flashIdx <= 0 ? 'disabled' : ''}>← 上一张</button>
            <button class="btn btn-ghost" id="btn-flash-flip">↻ 翻面 (Space)</button>
            <button class="btn btn-primary" id="btn-flash-next" ${ui.flashIdx >= ui.flashDeck.length - 1 ? 'disabled' : ''}>下一张 →</button>
          </div>
        </div>
      `;
    }
  }

  // =========================================================================
  // Spotlight Global Search (Ctrl+K) & Settings Modal
  // =========================================================================
  function openSearchModal() {
    $('#search-modal').classList.remove('hidden');
    const inp = $('#spotlight-input');
    inp.value = '';
    renderSpotlightResults('');
    setTimeout(() => inp.focus(), 40);
  }
  function closeSearchModal() {
    $('#search-modal').classList.add('hidden');
  }

  function highlightMatch(text, kw) {
    const safe = escHtml(text);
    if (!kw) return safe;
    const escapedKw = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return safe.replace(new RegExp(escapedKw, 'gi'), (m) => `<mark>${m}</mark>`);
  }

  function renderSpotlightResults(rawKw) {
    const kw = rawKw.trim();
    const box = $('#spotlight-results');
    if (!kw) {
      box.innerHTML = `
        <div style="padding:20px 14px;color:var(--text-muted);font-size:0.84rem;">
          试试搜索高频考点：
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;">
            ${['剩余价值', '扬弃', '唯物史观', '巧妇', '实践', '上层建筑', '真理', '不变资本', '经济危机']
              .map((w) => `<button class="chip-btn" data-quick-kw="${w}">${w}</button>`)
              .join('')}
          </div>
        </div>`;
      return;
    }
    const lower = kw.toLowerCase();
    const hits = DATA.questions
      .filter((q) => {
        if (q.stem.toLowerCase().includes(lower)) return true;
        if (q.explanation.toLowerCase().includes(lower)) return true;
        return Object.values(q.options).some((v) => v.toLowerCase().includes(lower));
      })
      .slice(0, 35);

    if (!hits.length) {
      box.innerHTML = `<div style="padding:26px;text-align:center;color:var(--text-muted);font-size:0.85rem;">未找到包含「${escHtml(kw)}」的题目</div>`;
      return;
    }
    box.innerHTML = hits
      .map(
        (q) => `
      <button class="search-hit" data-spot-qid="${q.id}">
        <div class="search-hit-meta">
          <span class="q-type-badge ${q.type}" style="padding:1px 7px;font-size:0.68rem;">${q.type === 'single' ? '单选' : '多选'}</span>
          <span>作业 ${q.assignmentId}《${escHtml(q.assignmentTitle)}》第 ${q.num} 题</span>
          <span>· 答案：${q.answer.join('')}</span>
        </div>
        <div class="search-hit-stem">${highlightMatch(q.stem, kw)}</div>
      </button>`
      )
      .join('');
  }

  function openSettingsModal() {
    const s = Store.state.settings;
    $('#settings-body').innerHTML = `
      <div class="setting-row">
        <div><strong>外观主题</strong><small>支持亮色、护眼暖纸与暗夜三种阅读环境</small></div>
        <div class="seg-group">
          <button class="seg-btn ${s.theme === 'light' ? 'active' : ''}" data-set-theme="light">亮色</button>
          <button class="seg-btn ${s.theme === 'sepia' ? 'active' : ''}" data-set-theme="sepia">暖纸</button>
          <button class="seg-btn ${s.theme === 'dark' ? 'active' : ''}" data-set-theme="dark">暗夜</button>
        </div>
      </div>

      <div class="setting-row">
        <div><strong>题干字号</strong><small>长时间刷题可根据屏幕调节舒适字号</small></div>
        <div class="seg-group">
          <button class="seg-btn ${s.fontSize === 'sm' ? 'active' : ''}" data-set-font="sm">小</button>
          <button class="seg-btn ${s.fontSize === 'md' ? 'active' : ''}" data-set-font="md">标准</button>
          <button class="seg-btn ${s.fontSize === 'lg' ? 'active' : ''}" data-set-font="lg">大</button>
        </div>
      </div>

      <div class="setting-row">
        <div><strong>每日刷题目标</strong><small>显示在学习总览的今日进度环中</small></div>
        <div class="seg-group">
          ${[20, 30, 50, 80]
            .map((g) => `<button class="seg-btn ${s.dailyGoal === g ? 'active' : ''}" data-set-goal="${g}">${g}题</button>`)
            .join('')}
        </div>
      </div>

      <div class="setting-row">
        <div><strong>选项顺序打乱（防背字母）</strong><small>随机重排每题 A/B/C/D 位置，真正检验概念理解</small></div>
        <label class="switch"><input type="checkbox" data-set-bool="shuffleOptions" ${s.shuffleOptions ? 'checked' : ''}><span class="slider"></span></label>
      </div>

      <div class="setting-row">
        <div><strong>智能去重模式（476 题）</strong><small>在全库/章节刷题时隐藏跨作业完全重复的 15 道题</small></div>
        <label class="switch"><input type="checkbox" data-set-bool="dedupEnabled" ${s.dedupEnabled ? 'checked' : ''}><span class="slider"></span></label>
      </div>

      <div class="setting-row">
        <div><strong>答对自动跳转下一题</strong><small>刷题模式下回答正确 0.65 秒后自动翻至下一题</small></div>
        <label class="switch"><input type="checkbox" data-set-bool="autoNextOnCorrect" ${s.autoNextOnCorrect ? 'checked' : ''}><span class="slider"></span></label>
      </div>

      <div class="setting-row">
        <div><strong>错题本自动斩杀（连对2次移出）</strong><small>在错题本中连续答对 2 次后自动毕业移出</small></div>
        <label class="switch"><input type="checkbox" data-set-bool="autoGraduateWrong" ${s.autoGraduateWrong ? 'checked' : ''}><span class="slider"></span></label>
      </div>

      <div class="setting-row">
        <div><strong>答题微交互音效</strong><small>清脆提示音与连击音效（纯本地合成，无外链）</small></div>
        <label class="switch"><input type="checkbox" data-set-bool="soundEnabled" ${s.soundEnabled ? 'checked' : ''}><span class="slider"></span></label>
      </div>

      <div style="border-top:1px solid var(--border-subtle);padding-top:14px;display:flex;flex-direction:column;gap:10px;">
        <div style="font-size:0.8rem;font-weight:600;color:var(--text-muted);">数据备份与重置（支持跨设备迁移）</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button class="btn btn-sm btn-secondary" id="btn-export-json">⬇ 导出学习进度 (JSON)</button>
          <button class="btn btn-sm btn-secondary" id="btn-import-json">⬆ 导入进度备份</button>
          <input type="file" id="import-file-input" accept=".json,application/json" class="hidden" />
          <button class="btn btn-sm btn-ghost" id="btn-reset-scope" style="color:var(--warn);">重置当前范围作答</button>
          <button class="btn btn-sm btn-danger" id="btn-reset-all">清空全部记录</button>
        </div>
      </div>
    `;
    $('#settings-modal').classList.remove('hidden');
  }
  function closeSettingsModal() {
    $('#settings-modal').classList.add('hidden');
  }

  // =========================================================================
  // Master Render Dispatch
  // =========================================================================
  function renderAll() {
    applyPreferences();
    renderHeaderMetrics();
    renderSidebar();
    if (ui.mode === 'dashboard') renderDashboard();
    else if (ui.mode === 'practice' || ui.mode === 'recite') renderStudyView();
    else if (ui.mode === 'exam') renderExamView();
    else if (ui.mode === 'blitz') renderBlitzView();
    else if (ui.mode === 'cheatsheet') renderCheatsheetView();
  }

  // =========================================================================
  // Global Event Delegation & Keyboard Shortcuts
  // =========================================================================
  function bindEvents() {
    // Topbar brand home
    $('#brand-home').addEventListener('click', () => setMode('dashboard'));

    // Topbar mode tabs
    $('#mode-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.mode-tab');
      if (!btn) return;
      const targetMode = btn.dataset.mode;
      if (targetMode === 'practice' || targetMode === 'recite') {
        ui.pendingMulti.clear();
        ui.reciteRevealed = false;
      }
      setMode(targetMode);
    });

    // Sidebar mobile drawer
    $('#btn-toggle-sidebar').addEventListener('click', openSidebarDrawer);
    $('#btn-close-sidebar').addEventListener('click', closeSidebarDrawer);
    $('#sidebar-backdrop').addEventListener('click', closeSidebarDrawer);

    // Topbar utilities
    $('#btn-global-search').addEventListener('click', openSearchModal);
    $('#btn-sound-toggle').addEventListener('click', () => {
      const next = !Store.state.settings.soundEnabled;
      Store.updateSetting('soundEnabled', next);
      applyPreferences();
      showToast(next ? '🔊 已开启答题音效' : '🔇 已静音');
    });
    $('#btn-theme-cycle').addEventListener('click', () => {
      const order = ['light', 'sepia', 'dark'];
      const cur = Store.state.settings.theme || 'light';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      Store.updateSetting('theme', next);
      applyPreferences();
      const names = { light: '雅致亮色', sepia: '护眼暖纸', dark: '暗夜星墨' };
      showToast(`已切换至「${names[next]}」主题`);
    });
    $('#btn-settings').addEventListener('click', openSettingsModal);
    $('#btn-close-settings').addEventListener('click', closeSettingsModal);
    $('#btn-quick-reset').addEventListener('click', openSettingsModal);

    // Sidebar shuffle ALL 491 CTA
    $('#btn-sidebar-shuffle-all').addEventListener('click', () => {
      openScope('all', 'all', { shuffle: true, mode: 'practice' });
    });

    // Sidebar shuffle current
    $('#btn-shuffle-current').addEventListener('click', toggleShuffleCurrent);

    // Sidebar search
    const sbSearch = $('#sidebar-search');
    const sbClear = $('#sidebar-search-clear');
    sbSearch.addEventListener('input', () => {
      ui.searchQuery = sbSearch.value;
      sbClear.classList.toggle('hidden', !ui.searchQuery);
      ui.currentIndex = 0;
      renderSidebar();
      if (ui.mode === 'practice' || ui.mode === 'recite') renderStudyView();
    });
    sbClear.addEventListener('click', () => {
      sbSearch.value = '';
      ui.searchQuery = '';
      sbClear.classList.add('hidden');
      renderSidebar();
      if (ui.mode === 'practice' || ui.mode === 'recite') renderStudyView();
    });

    // Sidebar clicks (smart collections, chapters, assignments, sheet cells)
    $('#sidebar').addEventListener('click', (e) => {
      const smartBtn = e.target.closest('[data-smart]');
      if (smartBtn) {
        const sid = smartBtn.dataset.smart;
        openScope(sid === 'all' ? 'all' : 'smart', sid);
        return;
      }
      const toggleCh = e.target.closest('[data-toggle-ch]');
      if (toggleCh) {
        const cid = toggleCh.dataset.toggleCh;
        if (ui.openChapters.has(cid)) ui.openChapters.delete(cid);
        else ui.openChapters.add(cid);
        renderSidebar();
        return;
      }
      const openCh = e.target.closest('[data-open-ch]');
      if (openCh) {
        const cid = openCh.dataset.openCh;
        ui.openChapters.add(cid);
        openScope('chapter', cid);
        return;
      }
      const openAssign = e.target.closest('[data-open-assign]');
      if (openAssign) {
        openScope('assignment', openAssign.dataset.openAssign);
        return;
      }
      const cell = e.target.closest('[data-jump-idx]');
      if (cell) {
        const idx = Number(cell.dataset.jumpIdx);
        closeSidebarDrawer();
        if (ui.mode !== 'practice' && ui.mode !== 'recite') {
          ui.currentIndex = idx;
          setMode('practice');
        } else {
          goStudyQuestion(idx);
        }
      }
    });

    // Workspace delegated clicks
    $('#workspace').addEventListener('click', (e) => {
      const t = e.target;

      // Dashboard triggers
      if (t.closest('#dash-btn-resume')) {
        const last = Store.state.lastSession;
        openScope(last.scopeType || 'all', last.scopeId || 'all', { mode: 'practice', jumpToQid: last.qid });
        return;
      }
      if (t.closest('#dash-btn-shuffle-all') || t.closest('#btn-empty-shuffle-all')) {
        openScope('all', 'all', { shuffle: true, mode: 'practice' });
        return;
      }
      if (t.closest('#dash-btn-exam')) { setMode('exam'); return; }
      if (t.closest('#dash-btn-blitz')) { setMode('blitz'); return; }
      if (t.closest('#dash-btn-cheat')) { setMode('cheatsheet'); return; }

      const dashCh = t.closest('[data-dash-ch]');
      if (dashCh) { openScope('chapter', dashCh.dataset.dashCh, { mode: 'practice' }); return; }

      const dashChShuf = t.closest('[data-dash-ch-shuf]');
      if (dashChShuf) { openScope('chapter', dashChShuf.dataset.dashChShuf, { shuffle: true, mode: 'practice' }); return; }

      const dashAssign = t.closest('[data-dash-assign]');
      if (dashAssign) { openScope('assignment', dashAssign.dataset.dashAssign, { mode: 'practice' }); return; }

      const dashSmart = t.closest('[data-dash-smart]');
      if (dashSmart) { openScope('smart', dashSmart.dataset.dashSmart, { mode: 'practice' }); return; }

      // Study toolbar filters
      const tf = t.closest('[data-tfilter]');
      if (tf) {
        ui.typeFilter = tf.dataset.tfilter;
        ui.currentIndex = 0;
        ui.pendingMulti.clear();
        renderSidebar();
        renderStudyView();
        return;
      }
      if (t.closest('#btn-toggle-opt-shuffle')) {
        const next = !Store.state.settings.shuffleOptions;
        Store.updateSetting('shuffleOptions', next);
        ui.optionOrderCache.clear();
        renderStudyView();
        showToast(next ? '🎲 已开启选项乱序（防背字母位置）' : '已恢复原始选项顺序');
        return;
      }
      if (t.closest('#btn-toolbar-shuffle')) { toggleShuffleCurrent(); return; }
      if (t.closest('#btn-toggle-recite-mask')) {
        const next = !Store.state.settings.reciteMaskMode;
        Store.updateSetting('reciteMaskMode', next);
        ui.reciteRevealed = false;
        renderStudyView();
        return;
      }
      if (t.closest('#btn-reveal-recite')) {
        ui.reciteRevealed = true;
        renderStudyView();
        return;
      }
      if (t.closest('#btn-empty-reset-filter')) {
        ui.searchQuery = '';
        $('#sidebar-search').value = '';
        $('#sidebar-search-clear').classList.add('hidden');
        openScope('all', 'all', { mode: 'practice' });
        return;
      }

      // Study Question Interactions
      const optBtn = t.closest('[data-opt-orig]');
      if (optBtn && !optBtn.disabled) {
        handlePracticeOptionSelect(optBtn.dataset.optOrig);
        return;
      }
      if (t.closest('#btn-submit-multi')) { submitPracticeMulti(); return; }
      if (t.closest('#btn-prev-q')) { goStudyQuestion(ui.currentIndex - 1); return; }
      if (t.closest('#btn-next-q')) { goStudyQuestion(ui.currentIndex + 1); return; }
      if (t.closest('#btn-toggle-star')) {
        const q = getActiveQuestionList()[ui.currentIndex];
        if (!q) return;
        const added = Store.toggleBookmark(q.id);
        showToast(added ? '★ 已加入星标收藏夹' : '已取消星标收藏');
        renderSidebar();
        renderStudyView();
        return;
      }
      if (t.closest('#btn-redo-one')) {
        const q = getActiveQuestionList()[ui.currentIndex];
        if (!q) return;
        Store.clearSingleAnswer(q.id);
        ui.pendingMulti.clear();
        renderHeaderMetrics();
        renderSidebar();
        renderStudyView();
        showToast('已重置本题，可重新作答');
        return;
      }
      if (t.closest('#btn-remove-wrong')) {
        const q = getActiveQuestionList()[ui.currentIndex];
        if (!q) return;
        Store.removeFromWrongBook(q.id);
        showToast('已移出我的错题本');
        renderSidebar();
        renderStudyView();
        return;
      }
      if (t.closest('#btn-toggle-note') || t.closest('#btn-note-edit')) {
        ui.noteEditorOpen = !ui.noteEditorOpen;
        renderStudyView();
        if (ui.noteEditorOpen) setTimeout(() => $('#note-textarea')?.focus(), 30);
        return;
      }
      if (t.closest('#btn-note-cancel')) {
        ui.noteEditorOpen = false;
        renderStudyView();
        return;
      }
      if (t.closest('#btn-note-save')) {
        const q = getActiveQuestionList()[ui.currentIndex];
        if (!q) return;
        const val = $('#note-textarea')?.value || '';
        Store.setNote(q.id, val);
        ui.noteEditorOpen = false;
        renderSidebar();
        renderStudyView();
        showToast(val.trim() ? '📝 笔记已保存' : '已清空本题笔记');
        return;
      }

      // Exam Interactions
      const startExamBtn = t.closest('[data-start-exam]');
      if (startExamBtn) {
        startMockExam(startExamBtn.dataset.startExam);
        return;
      }
      const examOpt = t.closest('[data-exam-opt]');
      if (examOpt && ui.exam && !ui.exam.submitted) {
        const q = ui.exam.questions[ui.exam.currentIdx];
        const k = examOpt.dataset.examOpt;
        let set = ui.exam.userAnswers.get(q.id);
        if (!set) { set = new Set(); ui.exam.userAnswers.set(q.id, set); }
        FX.Sound.click();
        if (q.type === 'single') {
          set.clear();
          set.add(k);
          renderExamView();
          if (ui.exam.currentIdx < ui.exam.questions.length - 1) {
            setTimeout(() => {
              if (ui.exam && !ui.exam.submitted && ui.exam.currentIdx < ui.exam.questions.length - 1) {
                ui.exam.currentIdx++;
                renderExamView();
              }
            }, 220);
          }
        } else {
          if (set.has(k)) set.delete(k);
          else set.add(k);
          renderExamView();
        }
        return;
      }
      const examJump = t.closest('[data-exam-jump]');
      if (examJump && ui.exam) {
        ui.exam.currentIdx = Number(examJump.dataset.examJump);
        renderExamView();
        return;
      }
      if (t.closest('#btn-exam-prev') && ui.exam && ui.exam.currentIdx > 0) {
        ui.exam.currentIdx--;
        renderExamView();
        return;
      }
      if (t.closest('#btn-exam-next') && ui.exam && ui.exam.currentIdx < ui.exam.questions.length - 1) {
        ui.exam.currentIdx++;
        renderExamView();
        return;
      }
      if (t.closest('#btn-submit-exam') || t.closest('#btn-submit-exam-bottom')) {
        const answered = Array.from(ui.exam.userAnswers.values()).filter((s) => s.size > 0).length;
        const total = ui.exam.questions.length;
        openConfirm(
          '确认立即交卷？',
          `当前已作答 ${answered} / ${total} 题${answered < total ? `，还有 ${total - answered} 题未答` : ''}。交卷后将立即评分并公布解析。`,
          () => submitMockExam(false),
          '确认交卷',
          false
        );
        return;
      }
      if (t.closest('#btn-abort-exam')) {
        openConfirm('退出当前模拟考？', '当前作答进度将不会保存，确定退出吗？', () => {
          stopExamTimer();
          ui.exam = null;
          renderExamView();
        });
        return;
      }
      if (t.closest('#btn-exit-exam')) {
        stopExamTimer();
        ui.exam = null;
        renderExamView();
        return;
      }
      const examRf = t.closest('[data-exam-rfilter]');
      if (examRf && ui.exam) {
        ui.exam.reviewFilter = examRf.dataset.examRfilter;
        renderExamView();
        return;
      }

      // Blitz Interactions
      const blitzScopeBtn = t.closest('[data-blitz-scope]');
      if (blitzScopeBtn) {
        ui.blitzScope = blitzScopeBtn.dataset.blitzScope;
        renderBlitzView();
        return;
      }
      const startBlitzBtn = t.closest('[data-start-blitz]');
      if (startBlitzBtn) {
        startBlitz(startBlitzBtn.dataset.startBlitz);
        return;
      }
      const blitzOpt = t.closest('[data-blitz-opt]');
      if (blitzOpt && ui.blitz && !ui.blitz.finished && !ui.blitz.feedback) {
        const q = ui.blitz.queue[ui.blitz.idx];
        const k = blitzOpt.dataset.blitzOpt;
        if (q.type === 'single') {
          gradeBlitzAnswer([k]);
        } else {
          FX.Sound.click();
          if (ui.blitz.pendingMulti.has(k)) ui.blitz.pendingMulti.delete(k);
          else ui.blitz.pendingMulti.add(k);
          renderBlitzView();
        }
        return;
      }
      if (t.closest('#btn-blitz-submit-multi') && ui.blitz) {
        if (ui.blitz.pendingMulti.size > 0) {
          gradeBlitzAnswer(Array.from(ui.blitz.pendingMulti));
        }
        return;
      }
      if (t.closest('#btn-blitz-next')) { advanceBlitzQuestion(); return; }
      if (t.closest('#btn-blitz-stop')) { finishBlitz(); return; }
      if (t.closest('#btn-blitz-exit')) {
        stopBlitzTimer();
        ui.blitz = null;
        renderBlitzView();
        return;
      }

      // Cheatsheet & Flashcards Interactions
      const cheatTab = t.closest('[data-cheat-tab]');
      if (cheatTab) {
        ui.cheatTab = cheatTab.dataset.cheatTab;
        renderCheatsheetView();
        return;
      }
      const cheatCh = t.closest('[data-cheat-ch]');
      if (cheatCh) {
        ui.cheatChapter = cheatCh.dataset.cheatCh;
        renderCheatsheetView();
        return;
      }
      if (t.closest('#flashcard-box') || t.closest('#btn-flash-flip')) {
        ui.flashFlipped = !ui.flashFlipped;
        FX.Sound.click();
        renderCheatsheetView();
        return;
      }
      if (t.closest('#btn-flash-prev') && ui.flashIdx > 0) {
        ui.flashIdx--;
        ui.flashFlipped = false;
        renderCheatsheetView();
        return;
      }
      if (t.closest('#btn-flash-next') && ui.flashIdx < ui.flashDeck.length - 1) {
        ui.flashIdx++;
        ui.flashFlipped = false;
        renderCheatsheetView();
        return;
      }
      if (t.closest('#btn-flash-shuffle')) {
        ensureFlashDeck();
        ui.flashDeck = shuffleArray(ui.flashDeck);
        ui.flashIdx = 0;
        ui.flashFlipped = false;
        renderCheatsheetView();
        showToast('🔀 已打乱全部 36 张速记卡片');
        return;
      }
    });

    // Exam chapter dropdown change
    $('#workspace').addEventListener('change', (e) => {
      if (e.target.id === 'exam-ch-select') {
        ui.examChapterSelect = e.target.value;
      }
    });

    // Spotlight Search Modal events
    $('#search-modal').addEventListener('click', (e) => {
      if (e.target === $('#search-modal')) { closeSearchModal(); return; }
      const qkw = e.target.closest('[data-quick-kw]');
      if (qkw) {
        const inp = $('#spotlight-input');
        inp.value = qkw.dataset.quickKw;
        renderSpotlightResults(inp.value);
        inp.focus();
        return;
      }
      const hit = e.target.closest('[data-spot-qid]');
      if (hit) {
        const qid = hit.dataset.spotQid;
        closeSearchModal();
        ui.searchQuery = '';
        $('#sidebar-search').value = '';
        $('#sidebar-search-clear').classList.add('hidden');
        openScope('all', 'all', { mode: ui.mode === 'recite' ? 'recite' : 'practice', jumpToQid: qid });
      }
    });
    $('#spotlight-input').addEventListener('input', (e) => {
      renderSpotlightResults(e.target.value);
    });

    // Settings Modal events
    $('#settings-modal').addEventListener('click', (e) => {
      if (e.target === $('#settings-modal')) { closeSettingsModal(); return; }
      const th = e.target.closest('[data-set-theme]');
      if (th) {
        Store.updateSetting('theme', th.dataset.setTheme);
        applyPreferences();
        openSettingsModal();
        return;
      }
      const fn = e.target.closest('[data-set-font]');
      if (fn) {
        Store.updateSetting('fontSize', fn.dataset.setFont);
        applyPreferences();
        openSettingsModal();
        return;
      }
      const gl = e.target.closest('[data-set-goal]');
      if (gl) {
        Store.updateSetting('dailyGoal', Number(gl.dataset.setGoal));
        openSettingsModal();
        if (ui.mode === 'dashboard') renderDashboard();
        return;
      }
      if (e.target.closest('#btn-export-json')) {
        const blob = new Blob([Store.exportJSON()], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `marxism-quiz-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('⬇ 已导出学习进度 JSON 备份');
        return;
      }
      if (e.target.closest('#btn-import-json')) {
        $('#import-file-input')?.click();
        return;
      }
      if (e.target.closest('#btn-reset-scope')) {
        const list = getActiveQuestionList();
        openConfirm(
          '重置当前范围作答记录？',
          `将清除「${getScopeLabel()}」下 ${list.length} 题的答题状态（保留收藏与笔记），方便重新二刷。`,
          () => {
            Store.resetScopeAnswers(list.map((q) => q.id));
            closeSettingsModal();
            renderAll();
            showToast('已重置当前范围作答记录');
          }
        );
        return;
      }
      if (e.target.closest('#btn-reset-all')) {
        openConfirm(
          '清空全部刷题记录？',
          '确定要清空所有已答记录、错题本、星标收藏、个人笔记与模考历史吗？此操作不可撤销。',
          () => {
            Store.resetAll();
            closeSettingsModal();
            renderAll();
            showToast('已清空全部学习记录');
          }
        );
      }
    });

    $('#settings-modal').addEventListener('change', (e) => {
      if (e.target.dataset.setBool) {
        const key = e.target.dataset.setBool;
        Store.updateSetting(key, e.target.checked);
        if (key === 'shuffleOptions') ui.optionOrderCache.clear();
        applyPreferences();
        renderAll();
      } else if (e.target.id === 'import-file-input') {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            Store.importJSON(String(reader.result));
            closeSettingsModal();
            renderAll();
            showToast('✅ 学习进度备份已成功恢复！');
          } catch (err) {
            showToast('❌ 导入失败：' + err.message);
          }
        };
        reader.readAsText(file, 'utf-8');
      }
    });

    // Confirm Modal events
    $('#confirm-cancel').addEventListener('click', closeConfirm);
    $('#confirm-modal').addEventListener('click', (e) => {
      if (e.target === $('#confirm-modal')) closeConfirm();
    });
    $('#confirm-ok').addEventListener('click', () => {
      const fn = confirmCallback;
      closeConfirm();
      if (fn) fn();
    });

    // Global Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      // Ctrl/Cmd + K opens global search
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if ($('#search-modal').classList.contains('hidden')) openSearchModal();
        else closeSearchModal();
        return;
      }

      if (e.key === 'Escape') {
        closeSearchModal();
        closeSettingsModal();
        closeConfirm();
        closeSidebarDrawer();
        return;
      }

      if (inInput) return;
      if (!$('#search-modal').classList.contains('hidden') || !$('#settings-modal').classList.contains('hidden') || !$('#confirm-modal').classList.contains('hidden')) {
        return;
      }

      // Cheatsheet Flashcard keys
      if (ui.mode === 'cheatsheet' && ui.cheatTab === 'flashcards') {
        if (e.code === 'Space') {
          e.preventDefault();
          ui.flashFlipped = !ui.flashFlipped;
          renderCheatsheetView();
        } else if (e.key === 'ArrowLeft' && ui.flashIdx > 0) {
          ui.flashIdx--;
          ui.flashFlipped = false;
          renderCheatsheetView();
        } else if (e.key === 'ArrowRight' && ui.flashIdx < ui.flashDeck.length - 1) {
          ui.flashIdx++;
          ui.flashFlipped = false;
          renderCheatsheetView();
        }
        return;
      }

      // Practice / Recite keys
      if (ui.mode === 'practice' || ui.mode === 'recite') {
        const list = getActiveQuestionList();
        const q = list[ui.currentIndex];
        if (!q) return;

        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          goStudyQuestion(ui.currentIndex - 1);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          goStudyQuestion(ui.currentIndex + 1);
          return;
        }
        if (e.key.toLowerCase() === 's') {
          e.preventDefault();
          const added = Store.toggleBookmark(q.id);
          showToast(added ? '★ 已加入星标收藏夹' : '已取消星标收藏');
          renderSidebar();
          renderStudyView();
          return;
        }
        if (ui.mode === 'recite' && e.code === 'Space' && Store.state.settings.reciteMaskMode) {
          e.preventDefault();
          ui.reciteRevealed = !ui.reciteRevealed;
          renderStudyView();
          return;
        }
        if (ui.mode === 'practice') {
          const keyMap = { a: 0, b: 1, c: 2, d: 3, e: 4, '1': 0, '2': 1, '3': 2, '4': 3, '5': 4 };
          const lower = e.key.toLowerCase();
          if (lower in keyMap && !Store.state.answers[q.id]) {
            const optKeys = getOptionOrderFor(q);
            const idx = keyMap[lower];
            if (idx < optKeys.length) {
              e.preventDefault();
              handlePracticeOptionSelect(optKeys[idx]);
            }
            return;
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            if (!Store.state.answers[q.id] && q.type === 'multi') {
              submitPracticeMulti();
            } else if (Store.state.answers[q.id] && ui.currentIndex < list.length - 1) {
              goStudyQuestion(ui.currentIndex + 1);
            }
          }
        }
      }
    });
  }

  // Boot
  bindEvents();
  renderAll();
})();
