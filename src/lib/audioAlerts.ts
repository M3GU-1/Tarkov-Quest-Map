export type AlertSoundKind =
  | "match_found"
  | "raid_deployed"
  | "run_through_safe"
  | "flea_sold"
  | "btr_delivery"
  | "timer_done";

interface ToneStep {
  freq: number;
  startSec: number;
  durationSec: number;
  gain?: number;
  type?: OscillatorType;
}

const SOUND_PATTERNS: Record<AlertSoundKind, ToneStep[]> = {
  match_found: [
    { freq: 523.25, startSec: 0, durationSec: 0.14, gain: 0.9, type: "triangle" },
    { freq: 659.25, startSec: 0.13, durationSec: 0.22, gain: 1.0, type: "triangle" },
  ],
  raid_deployed: [
    { freq: 440, startSec: 0, durationSec: 0.11, gain: 0.85, type: "triangle" },
    { freq: 587.33, startSec: 0.11, durationSec: 0.11, gain: 0.9, type: "triangle" },
    { freq: 880, startSec: 0.22, durationSec: 0.26, gain: 1.0, type: "triangle" },
  ],
  run_through_safe: [
    { freq: 587.33, startSec: 0, durationSec: 0.12, gain: 0.75, type: "sine" },
    { freq: 880, startSec: 0.14, durationSec: 0.22, gain: 0.85, type: "sine" },
  ],
  flea_sold: [
    { freq: 783.99, startSec: 0, durationSec: 0.08, gain: 0.65, type: "sine" },
    { freq: 1046.5, startSec: 0.08, durationSec: 0.18, gain: 0.75, type: "sine" },
  ],
  btr_delivery: [
    { freq: 392.0, startSec: 0, durationSec: 0.14, gain: 0.8, type: "triangle" },
    { freq: 493.88, startSec: 0.13, durationSec: 0.14, gain: 0.8, type: "triangle" },
    { freq: 587.33, startSec: 0.26, durationSec: 0.22, gain: 0.85, type: "triangle" },
  ],
  timer_done: [
    { freq: 659.25, startSec: 0, durationSec: 0.12, gain: 0.8, type: "sine" },
    { freq: 783.99, startSec: 0.14, durationSec: 0.12, gain: 0.8, type: "sine" },
    { freq: 1046.5, startSec: 0.28, durationSec: 0.28, gain: 0.9, type: "sine" },
  ],
};

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function playAlertSound(kind: AlertSoundKind, volumePercent = 70): void {
  const clamped = Math.max(0, Math.min(100, volumePercent));
  if (clamped <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  const masterGainValue = (clamped / 100) * 0.18;
  const now = ctx.currentTime + 0.01;
  const steps = SOUND_PATTERNS[kind];

  try {
    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.type ?? "sine";
      osc.frequency.setValueAtTime(step.freq, now + step.startSec);

      const peak = masterGainValue * (step.gain ?? 1);
      gain.gain.setValueAtTime(0.0001, now + step.startSec);
      gain.gain.linearRampToValueAtTime(peak, now + step.startSec + 0.015);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + step.startSec + Math.max(0.04, step.durationSec),
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + step.startSec);
      osc.stop(now + step.startSec + step.durationSec + 0.03);
    }
  } catch {
    // Safely ignore Web Audio restrictions
  }
}
