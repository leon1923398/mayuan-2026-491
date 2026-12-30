// LocalStorage persistence & study analytics store
(function (global) {
  const STORAGE_KEY = 'marxism_quiz_studio_v1';

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function defaultState() {
    return {
      // qid -> { selected: ['A'], correct: bool, attempts: n, wrongCount: n, streak: n, lastAt: ts }
      answers: {},
      // qid -> true (active wrong book; can auto-graduate after 2 consecutive corrects if enabled)
      wrongBook: {},
      // qid -> true
      bookmarks: {},
      // qid -> string (personal mnemonic / note)
      notes: {},
      // 'YYYY-MM-DD' -> count of answered questions
      dailyLog: {},
      // Mock exam history: [{ date, title, score, correct, total, elapsedSec, chapterBreakdown }]
      examHistory: [],
      // Blitz high scores: { survivalBestCombo, survivalBestScore, sprintBestCount }
      blitzBest: {
        survivalBestCombo: 0,
        survivalBestScore: 0,
        sprintBestCount: 0,
      },
      // Last resumed position
      lastSession: {
        scopeType: 'all', // 'all' | 'chapter' | 'assignment' | 'smart'
        scopeId: 'all',
        qid: '01-01',
      },
      settings: {
        theme: 'light',          // 'light' | 'sepia' | 'dark'
        fontSize: 'md',          // 'sm' | 'md' | 'lg'
        soundEnabled: true,
        autoNextOnCorrect: false,
        shuffleOptions: false,
        dedupEnabled: false,
        autoGraduateWrong: true, // remove from wrongBook after 2 consecutive correct answers
        dailyGoal: 30,
        reciteMaskMode: false,   // cover answer in recite mode until revealed
      },
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      return {
        ...base,
        ...parsed,
        blitzBest: { ...base.blitzBest, ...(parsed.blitzBest || {}) },
        lastSession: { ...base.lastSession, ...(parsed.lastSession || {}) },
        settings: { ...base.settings, ...(parsed.settings || {}) },
      };
    } catch (e) {
      console.warn('Failed to parse saved state, resetting:', e);
      return defaultState();
    }
  }

  const Store = {
    state: load(),

    save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (e) {
        console.warn('Failed to save state:', e);
      }
    },

    recordAnswer(qid, selectedLetters, isCorrect) {
      const prev = this.state.answers[qid] || {
        selected: [],
        correct: false,
        attempts: 0,
        wrongCount: 0,
        streak: 0,
        lastAt: 0,
      };
      const nextStreak = isCorrect ? prev.streak + 1 : 0;
      this.state.answers[qid] = {
        selected: [...selectedLetters].sort(),
        correct: isCorrect,
        attempts: prev.attempts + 1,
        wrongCount: prev.wrongCount + (isCorrect ? 0 : 1),
        streak: nextStreak,
        lastAt: Date.now(),
      };

      let graduated = false;
      if (!isCorrect) {
        this.state.wrongBook[qid] = true;
      } else if (this.state.wrongBook[qid]) {
        if (this.state.settings.autoGraduateWrong && nextStreak >= 2) {
          delete this.state.wrongBook[qid];
          graduated = true;
        }
      }

      const tk = todayKey();
      this.state.dailyLog[tk] = (this.state.dailyLog[tk] || 0) + 1;
      this.save();
      return { graduated, streak: nextStreak };
    },

    clearSingleAnswer(qid) {
      if (this.state.answers[qid]) {
        delete this.state.answers[qid];
        this.save();
      }
    },

    toggleBookmark(qid) {
      if (this.state.bookmarks[qid]) {
        delete this.state.bookmarks[qid];
        this.save();
        return false;
      } else {
        this.state.bookmarks[qid] = true;
        this.save();
        return true;
      }
    },

    removeFromWrongBook(qid) {
      if (this.state.wrongBook[qid]) {
        delete this.state.wrongBook[qid];
        this.save();
        return true;
      }
      return false;
    },

    setNote(qid, text) {
      const clean = (text || '').trim();
      if (!clean) {
        delete this.state.notes[qid];
      } else {
        this.state.notes[qid] = clean;
      }
      this.save();
    },

    addExamRecord(record) {
      this.state.examHistory.unshift(record);
      if (this.state.examHistory.length > 20) {
        this.state.examHistory.length = 20;
      }
      this.save();
    },

    updateBlitzBest(type, value, extraCombo) {
      if (type === 'survival') {
        if (value > this.state.blitzBest.survivalBestScore) {
          this.state.blitzBest.survivalBestScore = value;
        }
        if (extraCombo > this.state.blitzBest.survivalBestCombo) {
          this.state.blitzBest.survivalBestCombo = extraCombo;
        }
      } else if (type === 'sprint') {
        if (value > this.state.blitzBest.sprintBestCount) {
          this.state.blitzBest.sprintBestCount = value;
        }
      }
      this.save();
    },

    updateSetting(key, value) {
      this.state.settings[key] = value;
      this.save();
    },

    setLastSession(scopeType, scopeId, qid) {
      this.state.lastSession = { scopeType, scopeId, qid };
      this.save();
    },

    getTodayCount() {
      return this.state.dailyLog[todayKey()] || 0;
    },

    getStudyStreakDays() {
      const log = this.state.dailyLog;
      let days = 0;
      const d = new Date();
      for (let i = 0; i < 365; i++) {
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if ((log[k] || 0) > 0) {
          days++;
        } else if (i > 0) {
          break;
        }
        d.setDate(d.getDate() - 1);
      }
      return days;
    },

    resetScopeAnswers(qids) {
      for (const id of qids) {
        delete this.state.answers[id];
      }
      this.save();
    },

    resetAll() {
      const keepSettings = { ...this.state.settings };
      this.state = defaultState();
      this.state.settings = keepSettings;
      this.save();
    },

    exportJSON() {
      return JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          app: 'marxism-quiz-studio',
          version: 1,
          data: this.state,
        },
        null,
        2
      );
    },

    importJSON(rawStr) {
      const obj = JSON.parse(rawStr);
      const payload = obj && obj.data ? obj.data : obj;
      if (!payload || typeof payload !== 'object' || !payload.answers) {
        throw new Error('无效的备份文件格式');
      }
      const base = defaultState();
      this.state = {
        ...base,
        ...payload,
        blitzBest: { ...base.blitzBest, ...(payload.blitzBest || {}) },
        lastSession: { ...base.lastSession, ...(payload.lastSession || {}) },
        settings: { ...base.settings, ...(payload.settings || {}) },
      };
      this.save();
    },
  };

  global.MarxismStore = Store;
})(window);
