import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'

// A press that moves less than this is a click, not a box drag, in px.
const DRAG_THRESHOLD_PX = 4

// The drawn box, in viewport coordinates.
interface Box {
  left: number
  top: number
  width: number
  height: number
}

// Drag a box over table rows to select them. Rows take part by having a data-box-id attribute.
// A plain drag replaces the selection; Ctrl, Cmd or Shift adds to it. Mouse only, so that touch
// dragging still scrolls. Spread `handlers` on the element around the table and draw `box`.
export function useBoxSelect(selected: number[], onSelect: (ids: number[]) => void) {
  const [box, setBox] = useState<Box | null>(null)
  // Removes the window listeners of the drag in progress.
  const stopRef = useRef<(() => void) | null>(null)
  // True just after a drag, to swallow the click the browser sends when the button is released.
  const draggedRef = useRef(false)

  useEffect(() => () => stopRef.current?.(), [])

  function onPointerDown(e: PointerEvent<HTMLElement>) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    if (!(e.target instanceof Element) || !e.target.closest('tr[data-box-id]')) return
    stopRef.current?.()

    const area = e.currentTarget
    const base = e.ctrlKey || e.metaKey || e.shiftKey ? selected : []
    // The start is kept relative to the area, so it stays on its row if the page scrolls.
    const origin = area.getBoundingClientRect()
    const startX = e.clientX - origin.left + area.scrollLeft
    const startY = e.clientY - origin.top + area.scrollTop
    let x = e.clientX
    let y = e.clientY
    let dragging = false

    function update() {
      const rect = area.getBoundingClientRect()
      const fromX = rect.left + startX - area.scrollLeft
      const fromY = rect.top + startY - area.scrollTop
      if (!dragging && Math.hypot(x - fromX, y - fromY) < DRAG_THRESHOLD_PX) return
      dragging = true

      const left = Math.min(fromX, x)
      const right = Math.max(fromX, x)
      const top = Math.min(fromY, y)
      const bottom = Math.max(fromY, y)
      setBox({ left, top, width: right - left, height: bottom - top })

      const hit: number[] = []
      for (const row of area.querySelectorAll<HTMLElement>('tr[data-box-id]')) {
        const r = row.getBoundingClientRect()
        if (r.bottom > top && r.top < bottom && r.right > left && r.left < right) {
          hit.push(Number(row.dataset.boxId))
        }
      }
      onSelect([...new Set([...base, ...hit])])
    }

    function move(ev: globalThis.PointerEvent) {
      // The button was released where no pointerup reached us.
      if (ev.buttons === 0) return stop()
      x = ev.clientX
      y = ev.clientY
      update()
    }

    function stop() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('scroll', update, true)
      stopRef.current = null
      setBox(null)
      if (dragging) {
        draggedRef.current = true
        // The click, if any, is dispatched before this runs.
        setTimeout(() => {
          draggedRef.current = false
        })
      }
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('scroll', update, true)
    stopRef.current = stop
  }

  // Stops the drag from also selecting text.
  function onMouseDown(e: MouseEvent<HTMLElement>) {
    if (e.button === 0 && e.target instanceof Element && e.target.closest('tr[data-box-id]')) {
      e.preventDefault()
    }
  }

  function onClickCapture(e: MouseEvent<HTMLElement>) {
    if (!draggedRef.current) return
    e.preventDefault()
    e.stopPropagation()
  }

  return { box, handlers: { onPointerDown, onMouseDown, onClickCapture } }
}
