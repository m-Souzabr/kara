import { describe, expect, it } from 'vitest'
import { dropPlayer, songsToPlay, togglePick } from './plan'

const items = ['a', 'b', 'c'].map((id) => ({ song: { id } }))

describe('jam plan', () => {
  it('plays only songs somebody picked, in playlist order', () => {
    expect(songsToPlay(items, { c: ['x'], a: ['y', 'x'], b: [] }).map((i) => i.song.id)).toEqual(['a', 'c'])
    expect(songsToPlay(items, {})).toEqual([])
  })

  it('toggles and drops players', () => {
    let picks = togglePick({}, 'a', 'x')
    picks = togglePick(picks, 'a', 'y')
    expect(picks).toEqual({ a: ['x', 'y'] })
    expect(togglePick(picks, 'a', 'x')).toEqual({ a: ['y'] })
    expect(dropPlayer(picks, 'x')).toEqual({ a: ['y'] })
  })
})
