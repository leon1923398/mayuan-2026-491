// Lightweight Web Audio API sound effects + Canvas Confetti
(function (global) {
  let audioCtx = null;

  function getCtx() {
    if (!audioCtx) {
      const AC = global.AudioContext || global.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = 'sine', gainVal = 0.08, delay = 0) {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  const Sound = {
    enabled: true,
    correct() {
      if (!this.enabled) return;
      playTone(587.33, 0.14, 'triangle', 0.08, 0);     // D5
      playTone(880.0, 0.22, 'triangle', 0.075, 0.07);  // A5
    },
    wrong() {
      if (!this.enabled) return;
      playTone(233.08, 0.16, 'sine', 0.09, 0);         // Bb3
      playTone(196.0, 0.24, 'sine', 0.08, 0.09);       // G3
    },
    combo() {
      if (!this.enabled) return;
      playTone(523.25, 0.12, 'triangle', 0.08, 0);     // C5
      playTone(659.25, 0.12, 'triangle', 0.08, 0.07);  // E5
      playTone(783.99, 0.14, 'triangle', 0.08, 0.14);  // G5
      playTone(1046.5, 0.28, 'triangle', 0.08, 0.21);  // C6
    },
    click() {
      if (!this.enabled) return;
      playTone(440, 0.05, 'sine', 0.03, 0);
    },
  };

  // Lightweight festive confetti burst
  let confettiAnim = null;
  function launchConfetti(count = 68) {
    const canvas = document.getElementById('confetti-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = global.innerWidth;
    canvas.height = global.innerHeight;
    const colors = ['#B8332A', '#2563EB', '#0F8A65', '#D97706', '#7C3AED', '#F59E0B'];
    const particles = Array.from({ length: count }, () => ({
      x: canvas.width * (0.25 + Math.random() * 0.5),
      y: canvas.height * 0.28 + (Math.random() - 0.5) * 60,
      vx: (Math.random() - 0.5) * 14,
      vy: -6 - Math.random() * 9,
      size: 5 + Math.random() * 6,
      rot: Math.random() * 360,
      vrot: (Math.random() - 0.5) * 14,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1,
      shape: Math.random() > 0.4 ? 'rect' : 'circle',
    }));

    if (confettiAnim) cancelAnimationFrame(confettiAnim);
    let frame = 0;
    function tick() {
      frame++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.34;
        p.vx *= 0.985;
        p.rot += p.vrot;
        if (frame > 55) p.alpha -= 0.025;
        if (p.alpha > 0 && p.y < canvas.height + 30) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate((p.rot * Math.PI) / 180);
          ctx.fillStyle = p.color;
          if (p.shape === 'rect') {
            ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
          } else {
            ctx.beginPath();
            ctx.arc(0, 0, p.size / 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }
      if (alive && frame < 140) {
        confettiAnim = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        confettiAnim = null;
      }
    }
    tick();
  }

  global.MarxismFX = { Sound, launchConfetti };
})(window);
