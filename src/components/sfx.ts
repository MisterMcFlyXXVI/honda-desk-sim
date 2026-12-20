import { useEffect, useState } from 'react';

export type SoundKind = 'chime' | 'buzz' | 'tick' | 'cash' | 'stampGood' | 'stampBad';

const MUTE_KEY = 'honda-desk-sim.muted.v1';
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function tone(c: AudioContext, freq: number, start: number, dur: number, type: OscillatorType, vol: number, endFreq?: number): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  const t0 = c.currentTime + start;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** Lightweight synthesized Web Audio effects; never throws if audio is blocked. */
export function playSound(kind: SoundKind, muted: boolean): void {
  if (muted) return;
  const c = audio();
  if (!c) return;
  try {
    switch (kind) {
      case 'chime':
        tone(c, 880, 0, 0.11, 'sine', 0.09);
        tone(c, 1318.5, 0.09, 0.16, 'sine', 0.08);
        break;
      case 'buzz':
        tone(c, 150, 0, 0.16, 'sawtooth', 0.07, 110);
        tone(c, 120, 0.17, 0.14, 'sawtooth', 0.06, 95);
        break;
      case 'tick':
        tone(c, 740, 0, 0.045, 'square', 0.035);
        break;
      case 'cash':
        tone(c, 1200, 0, 0.07, 'triangle', 0.08);
        tone(c, 1600, 0.07, 0.09, 'triangle', 0.08);
        tone(c, 2100, 0.15, 0.18, 'sine', 0.07);
        break;
      case 'stampGood':
        tone(c, 110, 0, 0.11, 'sine', 0.16, 55);
        tone(c, 880, 0.1, 0.1, 'sine', 0.08);
        tone(c, 1318.5, 0.19, 0.15, 'sine', 0.07);
        break;
      case 'stampBad':
        tone(c, 100, 0, 0.12, 'sine', 0.16, 50);
        tone(c, 150, 0.1, 0.16, 'sawtooth', 0.07, 110);
        break;
    }
  } catch {
    /* audio unavailable: stay silent */
  }
}

/** Mute flag persisted in localStorage; defaults to sound on. */
export function useMuted(): [boolean, (next: boolean) => void] {
  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      /* storage blocked */
    }
  }, [muted]);
  return [muted, setMuted];
}
