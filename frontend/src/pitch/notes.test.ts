import { describe, expect, it } from 'vitest'
import { formatRange, formatShift, hzToMidi, midiToHz, midiToNoteName, noteNameToMidi, transposeKeyName } from './notes'

describe('notes', () => {
  it('converts Hz to MIDI', () => {
    expect(hzToMidi(440)).toBeCloseTo(69)
    expect(hzToMidi(261.6256)).toBeCloseTo(60, 3)
    expect(midiToHz(69)).toBeCloseTo(440)
    expect(hzToMidi(midiToHz(45.3))).toBeCloseTo(45.3)
  })
  it('names notes in pt-BR with C4 = Dó4 = 60', () => {
    expect(midiToNoteName(60)).toBe('Dó4')
    expect(midiToNoteName(69)).toBe('Lá4')
    expect(midiToNoteName(45)).toBe('Lá2')
    expect(midiToNoteName(61)).toBe('Dó#4')
    expect(midiToNoteName(59)).toBe('Si3')
    expect(midiToNoteName(59.6)).toBe('Dó4')
    expect(midiToNoteName(12)).toBe('Dó0')
  })
  it('parses note names, with or without accents/case', () => {
    expect(noteNameToMidi('Dó4')).toBe(60)
    expect(noteNameToMidi('do4')).toBe(60)
    expect(noteNameToMidi('Fá#3')).toBe(54)
    expect(noteNameToMidi('fa#3')).toBe(54)
    expect(noteNameToMidi('Lá2')).toBe(45)
    expect(noteNameToMidi('Ré-1')).toBe(2)
  })
  it('round-trips every note in a wide range', () => {
    for (let m = 24; m <= 96; m++) expect(noteNameToMidi(midiToNoteName(m))).toBe(m)
  })
  it('rejects garbage', () => {
    for (const bad of ['', 'xx4', 'Dó', '4', 'Dó4x']) expect(noteNameToMidi(bad)).toBeNull()
  })
  it('formats ranges', () => expect(formatRange(40, 57)).toBe('Mi2 – Lá3'))
  it('transposes key names', () => {
    expect(transposeKeyName('Fá# menor', 2)).toBe('Sol# menor')
    expect(transposeKeyName('Si maior', 1)).toBe('Dó maior')
    expect(transposeKeyName('Dó maior', -1)).toBe('Si maior')
    expect(transposeKeyName('Dó maior', -13)).toBe('Si maior')
    expect(transposeKeyName('desconhecido', 3)).toBe('desconhecido')
  })
  it('formats shifts with a sign', () => {
    expect(formatShift(2)).toBe('+2')
    expect(formatShift(-3)).toBe('-3')
    expect(formatShift(0)).toBe('0')
  })
})
