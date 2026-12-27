import { useEffect } from 'react'

export interface ToastMessage {
  ok: boolean
  text: string
}

interface ToastProps {
  message: ToastMessage | null
  onDismiss: () => void
}

// Time before a toast hides itself; errors stay longer so they can be read.
const SUCCESS_MS = 4_000
const ERROR_MS = 8_000

// An alert that slides in from the top of the screen, hides itself after a while, and hides at
// once when clicked. A new message (a new object) restarts the timer.
export default function Toast({ message, onDismiss }: ToastProps) {
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(onDismiss, message.ok ? SUCCESS_MS : ERROR_MS)
    return () => clearTimeout(timer)
  }, [message, onDismiss])

  if (!message) return null
  return (
    <div className="toast-host">
      <button
        type="button"
        className={`toast ${message.ok ? 'toast-ok' : 'toast-error'}`}
        role={message.ok ? 'status' : 'alert'}
        title="Click to dismiss"
        onClick={onDismiss}
      >
        {message.text}
      </button>
    </div>
  )
}
