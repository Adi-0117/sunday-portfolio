"use client";

import { useEffect, useRef, useState } from "react";

function makeAmbience(ctx: AudioContext) {
  const buffer = ctx.createBuffer(2, ctx.sampleRate * 12, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const samples = buffer.getChannelData(ch);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.frequency.value = 310;
  const volume = ctx.createGain();
  volume.gain.value = 0;
  noise.connect(filter).connect(volume).connect(ctx.destination);
  noise.start();
  volume.gain.linearRampToValueAtTime(0.11, ctx.currentTime + 1.5);
}

export function RoomSound() {
  const audio = useRef<AudioContext | null>(null);
  const [on, setOn] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const sync = () => {
      const ctx = audio.current;
      if (ctx) void (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => setFailed(true));
    };
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      void audio.current?.close();
      audio.current = null;
    };
  }, []);
  async function toggle() {
    if (audio.current) {
      void audio.current.close();
      audio.current = null;
      setOn(false);
      return;
    }
    try {
      const ctx = new AudioContext();
      audio.current = ctx;
      makeAmbience(ctx);
      await ctx.resume();
      if (audio.current === ctx) setOn(true);
    } catch {
      void audio.current?.close();
      audio.current = null;
      setFailed(true);
    }
  }
  return <button type="button" className="hotel-viewtoggle" onClick={toggle} disabled={failed}
    aria-label="Room sound" aria-pressed={on}>
    {failed ? "Sound unavailable" : on ? "Sound on" : "Sound off"}
  </button>;
}
