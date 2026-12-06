import { useEffect, useState } from 'react'
import { engine } from '@/audio/engine'

/** Playback position (seconds), refreshed every animation frame while `active`. */
export function usePosition(active: boolean): number {
  const [pos, setPos] = useState(0)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      setPos((prev) => {
        const next = engine.heardPosition()
        return Math.abs(next - prev) >= 0.03 ? next : prev
      })
      raf = requestAnimationFrame(tick)
    }
    if (active) raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [active])
  return pos
}

export interface ShortcutHandlers {
  onSpace?: () => void
  onEnter?: () => void
  onLeft?: () => void
  onRight?: () => void
  onFullscreen?: () => void
}

const TEXT_TARGETS = new Set(['TEXTAREA', 'SELECT'])
const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button'])

function isTextEntry(el: HTMLElement | null): boolean {
  if (!el) return false
  if (el.tagName === 'INPUT') return !NON_TEXT_INPUTS.has((el as HTMLInputElement).type)
  return TEXT_TARGETS.has(el.tagName) || el.isContentEditable
}

function isRangeInput(el: HTMLElement | null): boolean {
  return !!el && el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'range'
}

/**
 * Global shortcuts (plan 8.5). Ignored while typing. Space is handled in the
 * capture phase on both keydown and keyup so a focused button is not "clicked".
 */
export function useShortcuts(handlers: ShortcutHandlers) {
  useEffect(() => {
    const ignore = (e: KeyboardEvent) => {
      return isTextEntry(e.target as HTMLElement | null)
    }
    const down = (e: KeyboardEvent) => {
      if (ignore(e) || e.metaKey || e.ctrlKey || e.altKey) return
      const run = (fn?: () => void) => {
        if (!fn) return false
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) fn()
        return true
      }
      // A focused slider keeps its own arrow-key behaviour; Space/F still work.
      const onSlider = isRangeInput(e.target as HTMLElement | null)
      if (e.code === 'Space') run(handlers.onSpace)
      else if (e.key === 'Enter') run(handlers.onEnter)
      else if (e.key === 'ArrowLeft' && !onSlider) run(handlers.onLeft)
      else if (e.key === 'ArrowRight' && !onSlider) run(handlers.onRight)
      else if (e.key.toLowerCase() === 'f') run(handlers.onFullscreen)
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !ignore(e) && handlers.onSpace) e.preventDefault()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
    }
  }, [handlers])
}

export function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
}

/** True while the browser is in fullscreen. */
export function useFullscreen(): boolean {
  const [full, setFull] = useState(!!document.fullscreenElement)
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  return full
}
