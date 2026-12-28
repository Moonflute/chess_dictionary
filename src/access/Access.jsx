import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowRight, LockKeyhole, LogOut, Upload } from 'lucide-react'
import { authorize, prepareLogin } from '../reader/drive.js'
import { usePwa } from '../usePwa.js'
import './access.css'

const App = lazy(() => import('../App'))
const logoutKey = 'chess-dictionary:logout'

function GoogleIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285f4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z" />
    <path fill="#34a853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.23 1.06-3.72 1.06a6.61 6.61 0 0 1-6.16-4.56H2.18v2.84A11 11 0 0 0 12 23Z" />
    <path fill="#fbbc05" d="M5.84 14.08A6.61 6.61 0 0 1 5.5 12c0-.72.13-1.42.34-2.08V7.08H2.18a11 11 0 0 0 0 9.84Z" />
    <path fill="#ea4335" d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.56 10.56 0 0 0 12 1a11 11 0 0 0-9.82 6.08l3.66 2.84A6.61 6.61 0 0 1 12 5.36Z" />
  </svg>
}

// Keep the token, decrypted storage key, and parsed catalog scoped to this
// document. Never infer a signed-in session from browser storage or a URL.
export default function Access() {
  const pwa = usePwa()
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState('')
  const [message, report] = useState('')
  const [setup, showSetup] = useState(false)
  const [session, unlock] = useState(null)
  const active = useRef(null)
  const input = useRef(null)
  const version = useRef(0)

  function lock(reason = '') {
    version.current++
    const current = active.current
    active.current = null
    if (current) {
      clearTimeout(current.timer)
      current.drive.close()
    }
    unlock(null)
    showSetup(false)
    setBusy('')
    report(reason)
    if (location.hash === '#reader') history.replaceState(null, '', location.pathname)
  }

  function logout() {
    lock()
    // Other tabs receive only an invalidation event, never a login token.
    try { localStorage.setItem(logoutKey, crypto.randomUUID()) } catch { /* Storage may be unavailable. */ }
  }

  function prepare() {
    prepareLogin().then(() => setReady(true)).catch(e => report(e.message))
  }

  useEffect(() => {
    prepare()
    const events = new AbortController()
    const options = { signal: events.signal }
    const check = () => {
      if (active.current && Date.now() >= active.current.drive.expiresAt) lock('인증이 만료됐습니다. 다시 로그인하세요.')
    }
    window.addEventListener('focus', check, options)
    document.addEventListener('visibilitychange', check, options)
    window.addEventListener('storage', e => { if (e.key === logoutKey) lock() }, options)
    window.addEventListener('pagehide', () => {
      document.getElementById('root').hidden = true
      lock()
    }, options)
    window.addEventListener('pageshow', e => {
      if (e.persisted) location.reload()
    }, options)
    return () => events.abort()
  }, [])

  async function enter(file) {
    const attempt = version.current
    report('')
    setBusy(file ? '학습 자료를 저장하고 있어요…' : '계정을 확인하고 있어요…')
    let drive = active.current?.drive
    try {
      if (!file) {
        drive = await authorize()
        if (attempt !== version.current) return drive.close()
        const user = await drive.account()
        if (attempt !== version.current) return drive.close()
        const expire = () => {
          if (active.current?.drive === drive) lock('인증이 만료됐습니다. 다시 로그인하세요.')
        }
        drive.onExpired = expire
        const timer = setTimeout(expire, Math.max(0, drive.expiresAt - Date.now()))
        active.current = { drive, user, timer }
      }
      if (!active.current || attempt !== version.current) return
      const { user } = active.current
      const { installCatalog, loadCatalog } = await import('./catalogAccess.js')
      setBusy('Google Drive에서 서재를 열고 있어요…')
      const catalog = file ? await installCatalog(drive, file) : await loadCatalog(drive)
      if (attempt !== version.current) return
      if (!catalog) return showSetup(true)
      const { unlockStorage } = await import('../reader/storage.js')
      const storage = await unlockStorage(drive, user)
      if (attempt !== version.current || !drive.token) return
      unlock({ drive, user, storage, catalog })
    } catch (error) {
      if (attempt !== version.current) return
      const text = error.name === 'OperationError' ? '이 기기의 기록을 열 수 없습니다. 기존 Google 앱 데이터를 확인하세요.'
        : error.message || '로그인하지 못했습니다. 연결을 확인하고 다시 시도하세요.'
      if (file && active.current) report(text)
      else {
        drive?.close()
        lock(text)
      }
    } finally {
      if (attempt === version.current) setBusy('')
    }
  }

  if (session) return <Suspense fallback={<div className="access-loading">서재 여는 중…</div>}>
    <App session={session} logout={logout} pwa={pwa} />
  </Suspense>
  return <div className="access">
    <div className="access-card">
      <div className="access-art" aria-hidden="true" />
      <section className="access-form" aria-label="개인 서재 로그인">
        <div className="access-logo"><img src={import.meta.env.BASE_URL + 'favicon.svg'} alt="" />Chess Study</div>
        <h1>{setup ? '학습 자료 등록' : '나의 체스 서재'}</h1>
        {setup ? <>
          <p>처음 한 번만 <b>Chess-Study.chess</b> 파일을 선택하세요. 내 Drive의 비공개 앱 데이터에 저장됩니다.</p>
          <input type="file" hidden ref={input} onChange={e => {
            const file = e.target.files[0]
            e.target.value = ''
            if (file) enter(file)
          }} />
          <button className="access-entry install" disabled={!!busy} onClick={() => input.current.click()}>
            <Upload size={19} />학습 자료 선택
          </button>
          <button className="access-exit" onClick={logout}><LogOut size={15} />로그아웃</button>
        </> : <>
          <p>등록한 Google 계정으로 로그인해<br />읽던 책과 학습 기록을 열어 보세요.</p>
          <button className="access-entry" disabled={!!busy || !ready} onClick={() => enter()}>
            <GoogleIcon />Google 계정으로 로그인
          </button>
          {!ready && message && <button className="access-exit" onClick={prepare}>다시 연결 <ArrowRight size={16} /></button>}
        </>}
        {busy && <p className="access-hint" role="status">{busy}</p>}
        {message && <p className="access-error" role="alert">{message}</p>}
        {!message && !busy && !setup && <div className="access-hint"><LockKeyhole size={14} />소유자만 이용할 수 있는 비공개 서재입니다.</div>}
      </section>
    </div>
  </div>
}
