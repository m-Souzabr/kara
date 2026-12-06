import { describe, expect, it } from 'vitest'
import type { TakeDetail } from '@/api/coach'
import { fitRange, foldedCents, highestReached, nextLevel, planDrill, scoreRep, suggest, type Reading } from './drills'

/** Readings every 25 ms from `start`, following `pitch(t)` (null = silent). */
function sing(seconds: number, pitch: (t: number) => number | null, start = 0.3, level = 0.3): Reading[] {
  const out: Reading[] = []
  for (let t = 0; t < seconds; t += 0.025) {
    const m = t < start ? null : pitch(t - start)
    out.push({ t, midi: m, level: m === null ? 0.005 : level })
  }
  return out
}

describe('helpers', () => {
  it('folds octaves and fits the range', () => {
    expect(foldedCents(48, 60)).toBeCloseTo(0)
    expect(foldedCents(60.5, 60)).toBeCloseTo(50)
    expect(fitRange(76, 48, 67)).toBe(64)
    expect(fitRange(40, 48, 67)).toBe(52)
  })
})

describe('planDrill', () => {
  it('notes last three times longer so the singer can find them', () => {
    const atk = planDrill('attack', 1, { low: 48, high: 67, targets: [60] })
    expect(atk.reps[0].listen[0].d).toBeCloseTo(2.4)
    expect(atk.reps[0].sing[0].d).toBeCloseTo(2.4)
    expect(atk.reps[0].duration).toBeGreaterThan(2.4)
    expect(planDrill('breath', 1, { low: 48, high: 67 }).seconds).toBe(10)
  })
  it('long notes get longer with the level and stay in range', () => {
    const l1 = planDrill('long_note', 1, { low: 48, high: 67, targets: [80] })
    const l5 = planDrill('long_note', 5, { low: 48, high: 67, targets: [60] })
    expect(l1.reps[0].sing[0].d).toBe(9) // 3 s x NOTE_TIME_SCALE
    expect(l5.reps[0].sing[0].d).toBe(24)
    expect(l1.reps[0].sing[0].midi).toBe(68 - 12) // 80 moved down an octave
    expect(l5.pass).toBeGreaterThan(l1.pass)
  })
  it('warm-up scales fit inside the range', () => {
    const d = planDrill('warmup', 1, { low: 48, high: 67 })
    expect(d.reps.length).toBeGreaterThan(2)
    for (const r of d.reps) for (const n of r.sing) expect(n.midi).toBeLessThanOrEqual(67)
  })
  it('ear training waits longer at higher levels', () => {
    expect(planDrill('ear', 5, { low: 48, high: 67 }).reps[0].gap).toBeGreaterThan(planDrill('ear', 1, { low: 48, high: 67 }).reps[0].gap)
  })
})

describe('scoreRep', () => {
  const long = planDrill('long_note', 1, { low: 48, high: 67, targets: [60] })
  it('a steady note in tune scores high, a sagging one reports the drift', () => {
    const len = long.reps[0].duration
    const good = scoreRep(long, long.reps[0], sing(len, () => 60.05))
    expect(good.score).toBeGreaterThanOrEqual(95)
    const sag = scoreRep(long, long.reps[0], sing(len, (t) => 60 - Math.max(0, t - 4.5) * 0.2))
    expect(sag.drift!).toBeLessThan(-50)
    expect(sag.score).toBeLessThan(good.score)
  })
  it('an octave lower is fine; silence is zero', () => {
    expect(scoreRep(long, long.reps[0], sing(long.reps[0].duration, () => 48)).score).toBeGreaterThanOrEqual(95)
    expect(scoreRep(long, long.reps[0], sing(long.reps[0].duration, () => null)).score).toBe(0)
  })
  it('attack: a scoop costs points and is measured', () => {
    const atk = planDrill('attack', 1, { low: 48, high: 67, targets: [62] })
    const direct = scoreRep(atk, atk.reps[0], sing(1.6, () => 62))
    const scoop = scoreRep(atk, atk.reps[0], sing(1.6, (t) => (t < 0.15 ? 61 : 62)))
    expect(direct.score).toBeGreaterThanOrEqual(95)
    expect(scoop.attack!).toBeLessThan(-60)
    expect(scoop.score).toBeLessThan(direct.score - 20)
  })
  it('interval: the second note off by 60 cents lowers the score', () => {
    const iv = planDrill('interval', 1, { low: 48, high: 67, pairs: [[60, 64]] })
    const rep = iv.reps[0]
    const split = rep.sing[1].t
    const right = scoreRep(iv, rep, sing(rep.duration, (t) => (t < split ? 60 : 64)))
    const flat = scoreRep(iv, rep, sing(rep.duration, (t) => (t < split ? 60 : 63.4)))
    expect(right.score).toBeGreaterThanOrEqual(90)
    expect(flat.score).toBeLessThan(80)
  })
  it('breath: longest continuous sound against the target', () => {
    const br = planDrill('breath', 1, { low: 48, high: 67 })
    const readings: Reading[] = []
    for (let t = 0; t < 14; t += 0.05) readings.push({ t, midi: null, level: t > 1 && t < 9 ? 0.2 : 0.01 })
    const r = scoreRep(br, br.reps[0], readings)
    expect(r.seconds).toBeCloseTo(8, 0)
    expect(r.score).toBe(80)
  })
})

describe('nextLevel', () => {
  const run = (level: number, passed: boolean) => ({ kind: 'attack', level, passed, created_at: '' })
  it('two passes up, two misses down', () => {
    expect(nextLevel([], 'attack')).toBe(1)
    expect(nextLevel([run(2, true), run(2, true)], 'attack')).toBe(3)
    expect(nextLevel([run(2, true), run(2, false)], 'attack')).toBe(2)
    expect(nextLevel([run(3, false), run(3, false)], 'attack')).toBe(2)
    expect(nextLevel([run(5, true), run(5, true)], 'attack')).toBe(5)
  })
})

describe('suggest', () => {
  const note = (t: number, midi: number, extra: object = {}) => ({ t, d: 0.8, midi, voiced: 1, score: 0.8, phrase: 0, cents: -40, flags: [], ...extra })
  const take = (problems: object[], notes: object[], octave = 0) =>
    ({ metrics: { problems, octave }, notes } as unknown as TakeDetail)
  it('turns problems into exercises with the song notes, in the singer octave', () => {
    const s = suggest(take(
      [{ kind: 'scoop', points: 5, notes: 2, phrases: [0], at: 1 }, { kind: 'late', points: 3, notes: 2, phrases: [0, 1], at: 2 }],
      [note(1, 64, { flags: ['scoop'] }), note(2, 67, { flags: ['scoop'] }), note(3, 60)],
      -1,
    ))
    expect(s[0]).toMatchObject({ kind: 'attack', problem: 'scoop', targets: [52, 55] })
    expect(s[1]).toMatchObject({ kind: 'practice', mode: 'fade', phrases: [0, 1] })
  })
  it('pitch problems give interval pairs from the missed jumps', () => {
    const s = suggest(take([{ kind: 'flat', points: 9, notes: 3, phrases: [0], at: 1, cents: -40 }], [note(1, 60), note(2, 64, { cents: -70 }), note(3, 67)]))
    expect(s.map((x) => x.kind)).toEqual(['interval', 'ear', 'practice'])
    expect(s[0].pairs![0]).toEqual([60, 64])
  })
})

describe('phase 4 drills', () => {
  it('passaggio: following the siren scores high, a flat line does not', () => {
    const d = planDrill('passaggio', 1, { low: 48, high: 67, zone: [60, 64] })
    const rep = d.reps[0]
    const [up, down] = rep.sing
    const follow = (s: number) => {
      const tt = s - 0.1 // 100 ms reaction
      const tone = [up, down].find((n) => tt >= n.t && tt < n.t + n.d)
      return tone ? tone.midi + (tone.to! - tone.midi) * ((tt - tone.t) / tone.d) : null
    }
    const readings: Reading[] = []
    for (let t = 0; t < rep.duration; t += 0.025) readings.push({ t, midi: follow(t), level: 0.3 })
    expect(scoreRep(d, rep, readings).score).toBeGreaterThanOrEqual(85)
    const flat = readings.map((r) => ({ ...r, midi: r.midi === null ? null : up.midi }))
    expect(scoreRep(d, rep, flat).score).toBeLessThan(50)
  })
  it('range: never more than 3 semitones above the range; reports the top note held', () => {
    const d = planDrill('range', 5, { low: 48, high: 67 })
    expect(Math.max(...d.reps.map((r) => r.sing[0].midi))).toBeLessThanOrEqual(70)
    const held = scoreRep(d, d.reps[1], sing(2.8, () => d.reps[1].sing[0].midi))
    const cracked = scoreRep(d, d.reps[2], sing(2.8, () => d.reps[2].sing[0].midi - 0.8))
    expect(highestReached([held, cracked])).toBe(d.reps[1].sing[0].midi)
  })
  it('vibrato: measures rate and depth of an imitation', () => {
    const d = planDrill('vibrato', 1, { low: 48, high: 67, targets: [60] })
    const rep = d.reps[0]
    const good = scoreRep(d, rep, sing(4, (t) => 60 + 0.6 * Math.sin(2 * Math.PI * 4.5 * t)))
    expect(good.rate!).toBeGreaterThan(3.8)
    expect(good.rate!).toBeLessThan(5.2)
    expect(good.depth!).toBeGreaterThan(40)
    expect(good.depth!).toBeLessThan(80)
    const straight = scoreRep(d, rep, sing(4, () => 60))
    expect(good.score).toBeGreaterThan(straight.score + 20)
  })
})
