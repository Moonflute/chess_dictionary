import { useEffect, useState } from 'react'

const scope = new URL(import.meta.env.BASE_URL, location.origin).href
const script = scope + 'sw.js'
const supported = import.meta.env.PROD && 'serviceWorker' in navigator
const controlled = () => navigator.serviceWorker?.controller?.scriptURL === script

export function usePwa() {
  const [installed, setInstalled] = useState(() =>
    window.matchMedia('(display-mode: standalone)').matches || !!navigator.standalone)
  const [offer, setOffer] = useState(null)
  const [status, setStatus] = useState(() => !supported ? 'unavailable' : controlled() ? 'ready' : 'saving')

  useEffect(() => {
    if (!supported) return
    const events = new AbortController()
    const { signal } = events
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault()
      setOffer(event)
    }, { signal })
    window.addEventListener('appinstalled', () => {
      setOffer(null)
      setInstalled(true)
    }, { signal })

    navigator.serviceWorker.register(script, { scope, updateViaCache: 'none' }).then(reg => {
      if (signal.aborted) return
      function watch() {
        const worker = reg.installing
        function sync() {
          if (reg.waiting && reg.active) setStatus('update')
          else if (reg.active?.state === 'activated') setStatus('ready')
          else if (worker?.state === 'redundant') setStatus('failed')
        }
        worker?.addEventListener('statechange', sync, { signal })
        sync()
      }
      reg.addEventListener('updatefound', watch, { signal })
      watch()
      // Registration can resolve after the initial worker has already begun activating.
      navigator.serviceWorker.ready.then(active => {
        if (!signal.aborted && active.scope === scope && !active.waiting) setStatus('ready')
      })
    }).catch(() => {
      if (!signal.aborted && !controlled()) setStatus('failed')
    })
    return () => events.abort()
  }, [])

  async function install() {
    setOffer(null)
    try {
      await offer.prompt()
      const choice = await offer.userChoice
      if (choice.outcome === 'accepted') setInstalled(true)
    } catch {
      // A dismissed or expired prompt leaves the browser menu instructions available.
    }
  }

  return { installed, install: !installed && offer ? install : null, status }
}
