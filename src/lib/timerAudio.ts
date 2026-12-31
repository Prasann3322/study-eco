/**
 * Pure Web Audio API study notification chime synthesizer.
 * Plays 2 short notification rings and stops automatically.
 */
class TimerAlarmService {
  private ctx: AudioContext | null = null;
  private secondRingTimeout: ReturnType<typeof setTimeout> | null = null;
  private autoStopTimeout: ReturnType<typeof setTimeout> | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  /**
   * Call inside a user gesture (like pressing Start) so browsers allow the chime
   * to play later when the countdown reaches zero.
   */
  public unlock(): void {
    try {
      const ctx = this.getContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    } catch {
      // ignore audio unlock errors
    }
  }

  /**
   * Plays a single crisp two-tone notification chime.
   */
  public playChime(): void {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const notes = [
        { freq: 880, delay: 0, duration: 0.45, gain: 0.2 },
        { freq: 1174.66, delay: 0.16, duration: 0.7, gain: 0.22 },
      ];

      for (const note of notes) {
        const start = now + note.delay;

        const osc1 = ctx.createOscillator();
        const g1 = ctx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(note.freq, start);
        g1.gain.setValueAtTime(0.0001, start);
        g1.gain.exponentialRampToValueAtTime(note.gain, start + 0.012);
        g1.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);
        osc1.connect(g1);
        g1.connect(ctx.destination);
        osc1.start(start);
        osc1.stop(start + note.duration + 0.04);

        const osc2 = ctx.createOscillator();
        const g2 = ctx.createGain();
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(note.freq * 2, start);
        g2.gain.setValueAtTime(0.0001, start);
        g2.gain.exponentialRampToValueAtTime(note.gain * 0.22, start + 0.01);
        g2.gain.exponentialRampToValueAtTime(0.0001, start + note.duration * 0.55);
        osc2.connect(g2);
        g2.connect(ctx.destination);
        osc2.start(start);
        osc2.stop(start + note.duration * 0.6);
      }
    } catch (err) {
      console.warn('[TimerAlarm] Unable to play notification chime:', err);
    }
  }

  /**
   * Plays exactly 2 notification chimes and stops automatically.
   */
  public startRing(onAutoStop?: () => void): void {
    this.stopRing();

    // First ring immediately
    this.playChime();

    // Second ring shortly after, then auto-stop
    this.secondRingTimeout = setTimeout(() => {
      this.playChime();
      this.secondRingTimeout = null;
    }, 1050);

    this.autoStopTimeout = setTimeout(() => {
      this.autoStopTimeout = null;
      onAutoStop?.();
    }, 2600);
  }

  public stopRing(): void {
    if (this.secondRingTimeout) {
      clearTimeout(this.secondRingTimeout);
      this.secondRingTimeout = null;
    }
    if (this.autoStopTimeout) {
      clearTimeout(this.autoStopTimeout);
      this.autoStopTimeout = null;
    }
  }
}

export const timerAlarm = new TimerAlarmService();
