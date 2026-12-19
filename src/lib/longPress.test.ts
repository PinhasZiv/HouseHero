import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLongPress, LONG_PRESS_MS } from './longPress'

describe('createLongPress', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('fires after the hold and swallows the click that follows it, once', () => {
    const onLong = vi.fn()
    const press = createLongPress(onLong)
    press.start()
    vi.advanceTimersByTime(LONG_PRESS_MS)
    expect(onLong).toHaveBeenCalledTimes(1)
    expect(press.consumeFired()).toBe(true)
    expect(press.consumeFired()).toBe(false)
  })

  it('does not fire when released early, so a tap stays a tap', () => {
    const onLong = vi.fn()
    const press = createLongPress(onLong)
    press.start()
    vi.advanceTimersByTime(LONG_PRESS_MS - 1)
    press.cancel()
    vi.advanceTimersByTime(LONG_PRESS_MS)
    expect(onLong).not.toHaveBeenCalled()
    expect(press.consumeFired()).toBe(false)
  })

  it('restarts the hold when pressed again', () => {
    const onLong = vi.fn()
    const press = createLongPress(onLong)
    press.start()
    vi.advanceTimersByTime(LONG_PRESS_MS / 2)
    press.start()
    vi.advanceTimersByTime(LONG_PRESS_MS / 2)
    expect(onLong).not.toHaveBeenCalled()
    vi.advanceTimersByTime(LONG_PRESS_MS / 2)
    expect(onLong).toHaveBeenCalledTimes(1)
  })

  it('forgets an old long press when a new press starts', () => {
    const press = createLongPress(() => {})
    press.start()
    vi.advanceTimersByTime(LONG_PRESS_MS)
    press.start()
    press.cancel()
    expect(press.consumeFired()).toBe(false)
  })
})
