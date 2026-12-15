let ctx: AudioContext | null = null
let master: GainNode | null = null
let wet: GainNode | null = null
let noiseBuf: AudioBuffer | null = null
let muted = false

export function setMuted(value: boolean): void {
  muted = value
  if (master && ctx)
    master.gain.setTargetAtTime(value ? 0 : 0.9, ctx.currentTime, 0.02)
}

export function isMuted(): boolean {
  return muted
}

export function unlockAudio(): void {
  if (!ctx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext})
        .webkitAudioContext
    if (!Ctor) return
    ctx = new Ctor()
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -16
    comp.ratio.value = 5
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 0.9
    master.connect(comp)
    comp.connect(ctx.destination)
    // Cheap room: two feedback delays.
    wet = ctx.createGain()
    wet.gain.value = 0.22
    for (const time of [0.083, 0.131]) {
      const d = ctx.createDelay(0.5)
      d.delayTime.value = time
      const fb = ctx.createGain()
      fb.gain.value = 0.38
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 2600
      wet.connect(d)
      d.connect(lp)
      lp.connect(fb)
      fb.connect(d)
      lp.connect(master)
    }
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = noiseBuf.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  if (ctx.state === 'suspended') void ctx.resume()
}

type ToneOpts = {
  type?: OscillatorType
  gain?: number
  at?: number
  to?: number
  attack?: number
  reverb?: boolean
}

function tone(freq: number, dur: number, o: ToneOpts = {}): void {
  if (muted || !ctx || !master) return
  const t = ctx.currentTime + (o.at ?? 0)
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = o.type ?? 'sine'
  osc.frequency.setValueAtTime(freq, t)
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur)
  const peak = o.gain ?? 0.08
  const atk = o.attack ?? 0.004
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(peak, t + atk)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(g)
  g.connect(master)
  if (o.reverb !== false && wet) g.connect(wet)
  osc.start(t)
  osc.stop(t + dur + 0.05)
}

function noise(
  dur: number,
  o: {
    at?: number
    gain?: number
    from?: number
    to?: number
    q?: number
    type?: BiquadFilterType
  },
): void {
  if (muted || !ctx || !master || !noiseBuf) return
  const t = ctx.currentTime + (o.at ?? 0)
  const src = ctx.createBufferSource()
  src.buffer = noiseBuf
  const f = ctx.createBiquadFilter()
  f.type = o.type ?? 'bandpass'
  f.Q.value = o.q ?? 4
  f.frequency.setValueAtTime(o.from ?? 800, t)
  f.frequency.exponentialRampToValueAtTime(o.to ?? 800, t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(o.gain ?? 0.1, t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(f)
  f.connect(g)
  g.connect(master)
  if (wet) g.connect(wet)
  src.start(t)
  src.stop(t + dur + 0.05)
}

// Peggle-style rising scale: every contact in a shot climbs one note.
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33, 36]
function scaleFreq(step: number, base = 392): number {
  const i = Math.min(SCALE.length - 1, Math.max(0, step))
  return base * 2 ** (SCALE[i]! / 12)
}

export const sfx = {
  ui: () => tone(660, 0.06, {type: 'triangle', gain: 0.05, reverb: false}),
  place: () => {
    tone(330, 0.05, {type: 'triangle', gain: 0.05})
    noise(0.04, {gain: 0.03, from: 3000, to: 2000})
  },
  launch: () => {
    tone(90, 0.22, {type: 'sine', gain: 0.22, to: 45})
    noise(0.28, {gain: 0.08, from: 400, to: 3500, q: 1.5})
  },
  hit: (combo: number) => {
    tone(scaleFreq(combo), 0.22, {type: 'triangle', gain: 0.09})
    tone(scaleFreq(combo) * 2, 0.08, {type: 'sine', gain: 0.03})
  },
  bumper: (combo: number) => {
    tone(scaleFreq(combo, 330), 0.35, {type: 'sine', gain: 0.12})
    tone(scaleFreq(combo, 330) * 1.5, 0.25, {type: 'triangle', gain: 0.05})
    tone(120, 0.08, {type: 'square', gain: 0.04, reverb: false})
  },
  rail: () => {
    tone(110, 0.07, {type: 'sine', gain: 0.07, to: 70, reverb: false})
    noise(0.03, {gain: 0.025, from: 900, to: 600})
  },
  pop: (combo: number) => {
    tone(scaleFreq(combo, 523), 0.18, {
      type: 'square',
      gain: 0.05,
      to: scaleFreq(combo, 523) * 1.6,
    })
    tone(180, 0.12, {type: 'sine', gain: 0.1, to: 380})
  },
  portal: () => {
    noise(0.4, {gain: 0.12, from: 300, to: 5000, q: 6})
    tone(220, 0.4, {type: 'sine', gain: 0.07, to: 1320})
  },
  boost: () => {
    tone(180, 0.25, {type: 'sawtooth', gain: 0.05, to: 900})
    noise(0.2, {gain: 0.05, from: 1200, to: 6000, q: 2})
  },
  gem: (i: number) => {
    const f = 1568 * 2 ** ((i * 4) / 12)
    tone(f, 0.5, {type: 'sine', gain: 0.07})
    tone(f * 1.5, 0.4, {type: 'sine', gain: 0.04, at: 0.05})
    noise(0.12, {gain: 0.05, from: 8000, to: 6000, q: 1})
  },
  heartbeat: () => {
    tone(60, 0.18, {type: 'sine', gain: 0.25, to: 40, reverb: false})
    tone(55, 0.18, {type: 'sine', gain: 0.18, to: 38, at: 0.2, reverb: false})
  },
  near: () => {
    tone(523, 0.16, {type: 'triangle', gain: 0.06})
    tone(392, 0.28, {type: 'triangle', gain: 0.05, at: 0.12})
  },
  miss: () => {
    tone(196, 0.25, {type: 'sine', gain: 0.06, to: 130})
  },
  pocket: () => {
    tone(70, 0.6, {type: 'sine', gain: 0.3, to: 35, reverb: false})
    noise(0.5, {gain: 0.12, from: 6000, to: 200, q: 0.8, type: 'lowpass'})
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5]
    notes.forEach(
      (f, i) =>
        void tone(f, 0.6, {type: 'triangle', gain: 0.07, at: 0.08 + i * 0.07}),
    )
  },
  fanfare: () => {
    const seq: [number, number][] = [
      [523.25, 0],
      [659.25, 0.12],
      [783.99, 0.24],
      [1046.5, 0.36],
      [987.77, 0.6],
      [1046.5, 0.72],
    ]
    for (const [f, at] of seq) {
      tone(f, 0.45, {type: 'square', gain: 0.025, at})
      tone(f / 2, 0.45, {type: 'triangle', gain: 0.05, at})
    }
  },
  star: (i: number) => {
    const f = [880, 1108.7, 1318.5][i] ?? 1318.5
    tone(f, 0.5, {type: 'triangle', gain: 0.09})
    tone(f * 2, 0.3, {type: 'sine', gain: 0.04, at: 0.03})
    noise(0.15, {gain: 0.04, from: 9000, to: 5000, q: 1})
  },
  tick: () => tone(1800, 0.03, {type: 'square', gain: 0.012, reverb: false}),
  unlock: () => {
    ;[784, 988, 1175, 1568].forEach(
      (f, i) => void tone(f, 0.4, {type: 'sine', gain: 0.07, at: i * 0.09}),
    )
  },
  whoosh: () => noise(0.35, {gain: 0.06, from: 600, to: 2400, q: 1.2}),
}

// ---------- lounge loop: brushed hats, soft kick, walking bass, Rhodes-ish chords ----------
const CHORDS: number[][] = [
  [50, 53, 57, 60], // Dm7
  [43, 47, 50, 53], // G7
  [48, 52, 55, 59], // Cmaj7
  [45, 49, 52, 55], // A7
]
const WALK: number[][] = [
  [38, 41, 45, 44],
  [43, 41, 40, 38],
  [36, 40, 43, 44],
  [45, 43, 41, 40],
]
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12)
let musicTimer: number | undefined
let nextBeat = 0
let beat = 0
let musicGain: GainNode | null = null

function musicTone(
  freq: number,
  at: number,
  dur: number,
  type: OscillatorType,
  gain: number,
): void {
  if (!ctx || !musicGain) return
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, at)
  g.gain.setValueAtTime(0.0001, at)
  g.gain.linearRampToValueAtTime(gain, at + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  osc.connect(g)
  g.connect(musicGain)
  osc.start(at)
  osc.stop(at + dur + 0.05)
}

function musicNoise(at: number, dur: number, gain: number, freq: number): void {
  if (!ctx || !musicGain || !noiseBuf) return
  const src = ctx.createBufferSource()
  src.buffer = noiseBuf
  const f = ctx.createBiquadFilter()
  f.type = 'highpass'
  f.frequency.value = freq
  const g = ctx.createGain()
  g.gain.setValueAtTime(gain, at)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  src.connect(f)
  f.connect(g)
  g.connect(musicGain)
  src.start(at, Math.random() * 0.5)
  src.stop(at + dur + 0.02)
}

export function startMusic(): void {
  if (!ctx || !master || musicTimer !== undefined) return
  musicGain = ctx.createGain()
  musicGain.gain.value = 0.55
  musicGain.connect(master)
  if (wet) musicGain.connect(wet)
  nextBeat = ctx.currentTime + 0.1
  const spb = 60 / 92
  musicTimer = window.setInterval(() => {
    if (!ctx) return
    while (nextBeat < ctx.currentTime + 0.25) {
      const bar = Math.floor(beat / 4) % 4
      const b = beat % 4
      const t = nextBeat
      if (!muted) {
        musicTone(midi(WALK[bar]![b]!), t, spb * 0.9, 'triangle', 0.05)
        if (b === 0 || b === 2) musicTone(55, t, 0.18, 'sine', 0.06)
        musicNoise(t, 0.05, 0.018, 7000)
        musicNoise(t + spb * 0.66, 0.04, 0.012, 7000)
        if (b === 0 || (b === 2 && bar % 2 === 1)) {
          const at = t + (b === 2 ? spb * 0.66 : 0)
          for (const n of CHORDS[bar]!)
            musicTone(midi(n + 12), at, spb * 1.6, 'sine', 0.012)
        }
      }
      nextBeat += spb
      beat++
    }
  }, 90)
}
