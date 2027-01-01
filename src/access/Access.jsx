import { Component, lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { authorize, prepareLogin } from '../reader/drive.js'
import { removeLoginKey, unlockStorage } from '../reader/storage.js'
import { forgetSession, logoutKey, logoutStamp } from './tabSession.js'
import { expired, LibrarySession, resumeLibrary, temporary } from './librarySession.js'
import { usePwa } from '../usePwa.js'
import { isModuleFailure, openLatest, updateMessage } from '../update.js'
import './access.css'

const loadApp = () => import('../App')
const App = lazy(loadApp)
const prepareApp = () => { loadApp().catch(() => {}) }

class UpdateBoundary extends Component {
  state = { failed:false }
  static getDerivedStateFromError(error) {
    if (!isModuleFailure(error.message)) throw error
    return { failed:true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="access-loading" role="alert">
      <section className="access-form"><p>{updateMessage}</p>
        <button className="access-entry" onClick={openLatest}>최신 버전 열기</button>
        <button className="access-exit" onClick={this.props.logout}>로그아웃</button>
      </section>
    </div>
  }
}

function GoogleIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285f4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z" />
    <path fill="#34a853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.23 1.06-3.72 1.06a6.61 6.61 0 0 1-6.16-4.56H2.18v2.84A11 11 0 0 0 12 23Z" />
    <path fill="#fbbc05" d="M5.84 14.08A6.61 6.61 0 0 1 5.5 12c0-.72.13-1.42.34-2.08V7.08H2.18a11 11 0 0 0 0 9.84Z" />
    <path fill="#ea4335" d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.56 10.56 0 0 0 12 1a11 11 0 0 0-9.82 6.08l3.66 2.84A6.61 6.61 0 0 1 12 5.36Z" />
  </svg>
}

export default function Access() {
  const pwa = usePwa()
  const [ready, setReady] = useState(null)
  const [busy, setBusy] = useState('')
  const [restoring, setRestoring] = useState(true)
  const [remember, setRemember] = useState(false)
  const [retry, setRetry] = useState(false)
  const [message, report] = useState('')
  const [session, unlock] = useState(null)
  const active = useRef(null)
  const version = useRef(0)

  function lock(reason = '', preserve = false) {
    version.current++
    const current = active.current
    active.current = null
    current?.close()
    if (!preserve) forgetSession()
    setRemember(false)
    unlock(null)
    setRestoring(false)
    setRetry(false)
    setBusy('')
    report(reason)
    if (location.hash === '#reader') history.replaceState(null, '', location.pathname)
  }

  function endSession(reason, invalidate) {
    lock(reason)
    if (!invalidate) return
    // Other tabs receive only an invalidation event, never a login token.
    try { localStorage.setItem(logoutKey, crypto.randomUUID()) } catch { /* Storage may be unavailable. */ }
    removeLoginKey().catch(()=>{})
  }

  function logout() {
    endSession('', true)
  }

  function prepare() {
    prepareLogin().then(() => setReady(true)).catch(() => setReady(false))
  }

  const resumeLogin = useEffectEvent(()=>enter(true))
  useEffect(() => {
    prepare()
    const resume = setTimeout(()=>resumeLogin(),0)
    const events = new AbortController()
    const options = { signal: events.signal }
    const check = () => active.current?.check()
    window.addEventListener('online', prepare, options)
    window.addEventListener('focus', check, options)
    document.addEventListener('visibilitychange', check, options)
    window.addEventListener('storage', e => { if (e.key === logoutKey) lock() }, options)
    window.addEventListener('pagehide', () => {
      document.getElementById('root').hidden = true
      lock('',true)
    }, options)
    window.addEventListener('pageshow', e => {
      if (e.persisted) location.reload()
    }, options)
    return () => { clearTimeout(resume); events.abort() }
  }, [])

  async function enter(restore = false) {
    const attempt = ++version.current
    const stamp = logoutStamp()
    const stale = () => attempt !== version.current || stamp !== logoutStamp()
    report('')
    setRetry(false)
    setRestoring(restore)
    setBusy('계정을 확인하고 있어요…')
    let drive
    try {
      let details
      if (restore) {
        details = await resumeLibrary(stamp, stale, prepareApp)
        if (!details || details.expired) {
          if (!stale()) lock(details?.expired ? expired : '')
          return
        }
        drive = details.drive
      } else {
        forgetSession()
        prepareApp()
        drive = await authorize()
        if (stale()) return drive.close()
        const user = await drive.account()
        if (stale()) return drive.close()
        setBusy('Google Drive에서 서재를 열고 있어요…')
        details = { drive, user, storage: await unlockStorage(drive, user) }
      }
      if (stale()) return drive?.close()
      const current = new LibrarySession(details, stamp, endSession)
      active.current = current
      await current.start(!restore && remember)
      if (!stale()) unlock(current)
    } catch (error) {
      if (attempt !== version.current) return
      drive?.close()
      if (isModuleFailure(error.message)) return lock(updateMessage,true)
      if (restore && temporary(error)) {
        lock('로그인을 확인하지 못했어요. 인터넷 연결을 확인하고 다시 시도하세요.',true)
        setRetry(true)
        return
      }
      endSession(error.name === 'OperationError' ? '이 기기의 기록을 열 수 없습니다. 기존 Google 앱 데이터를 확인하세요.'
        : error.message || '로그인하지 못했습니다. 연결을 확인하고 다시 시도하세요.', restore)
    } finally {
      if (attempt === version.current) { setBusy(''); setRestoring(false) }
    }
  }

  if (session) return <UpdateBoundary logout={logout}><Suspense fallback={<div className="access-loading">서재 여는 중…</div>}>
    <App session={session} logout={logout} pwa={pwa} />
  </Suspense></UpdateBoundary>
  if (restoring) return <div className="access-loading" role="status">이전 로그인을 확인하고 있어요…</div>
  return <div className="access">
    <div className="access-card">
      <div className="access-art" aria-hidden="true" />
      <section className="access-form" aria-label="개인 서재 로그인">
        <div className="access-logo"><img src={import.meta.env.BASE_URL + 'favicon.svg'} alt="" />Chess Study</div>
        <h1>나의 체스 서재</h1>
        <p>등록한 Google 계정으로 로그인해<br />읽던 책과 학습 기록을 열어 보세요.</p>
        <label className="access-remember">
          <input type="checkbox" checked={remember} disabled={!!busy}
            onChange={event => setRemember(event.target.checked)} aria-describedby="remember-hint" />
          이 기기에서 30일간 로그인 유지
        </label>
        <p className="access-privacy" id="remember-hint">잠금이 풀린 기기에서 누구나 저장된 책과 기록을 볼 수 있어요. 개인 기기에서만 켜세요.</p>
        {message===updateMessage && <button className="access-entry" onClick={openLatest}>최신 버전 열기</button>}
        {retry && <button className="access-entry" onClick={()=>enter(true)}>기존 로그인 다시 확인</button>}
        <button className="access-entry" disabled={!!busy || !ready} onClick={()=>enter()}>
          <GoogleIcon />Google 계정으로 로그인
        </button>
        {ready === false && <button className="access-exit" onClick={prepare}>Google에 다시 연결 <ArrowRight size={16} /></button>}
        {busy && <p className="access-hint" role="status">{busy}</p>}
        {message && <p className="access-error" role="alert">{message}</p>}
        {!message && !busy && <div className="access-hint"><LockKeyhole size={14} />소유자만 이용할 수 있는 비공개 서재입니다.</div>}
      </section>
    </div>
  </div>
}
