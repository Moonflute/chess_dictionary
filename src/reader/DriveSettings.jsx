import { useState } from 'react'
import { CloudAlert, CloudCheck, CloudOff, CloudUpload, LogOut, RefreshCw } from 'lucide-react'
import { Modal } from './controls'
import { putSetting } from './storage'

export function DriveButton({ shelf, onClick, compact }) {
  const { syncError, connected, connecting } = shelf.state
  const syncing = connecting || shelf.state.syncing || shelf.state.checkingFolders
  const dirty = shelf.pending()
  const Icon = connecting ? RefreshCw : !connected ? CloudOff : syncError ? CloudAlert : syncing ? RefreshCw : dirty ? CloudUpload : CloudCheck
  const text = connecting ? 'Drive 연결 중' : !connected ? '기기에 저장' : syncError ? '연결 확인' : syncing ? '동기화 중' : dirty ? '동기화 대기' : '동기화 완료'
  return <button className={'drive-button' + (compact ? ' compact' : '') + (syncError ? ' warning' : '')}
    onClick={onClick} title={!connected && !connecting ? '기기에 저장 · Drive 다시 연결' : syncError || text} aria-label={text}>
    <Icon size={19} className={syncing ? 'spinning' : ''} /><span>{text}</span>
  </button>
}

export function DriveSettings({ shelf, close, logout }) {
  const { account, config, error, syncing, synced, syncError, folder, connected, connecting, until } = shelf.state
  const id = shelf.state.reader?.id
  const cache = shelf.state.cacheBooks.get(id)
  const [apiKey, setKey] = useState(config.apiKey)
  return <Modal title="Google Drive" close={close}>
    {id && (shelf.state.caching === id || cache) && <p role="status">
      {shelf.state.caching === id ? '이 책의 남은 쪽을 기기에 저장하고 있어요.'
        : cache?.complete ? '캐시 완료 · 이 책은 Drive 없이도 바로 열 수 있어요.'
        : '일부 캐시 · 아직 저장되지 않은 쪽은 Drive 연결이 필요해요.'}
    </p>}
    {connected ? <p><b>{account}</b> 계정에 연결되어 있습니다.</p>
      : connecting ? <p role="status">Drive에 연결하고 있어요.</p>
      : <p>지금은 이 기기에 기록을 저장해요. Drive를 다시 연결하면 새 책을 받고 진도와 메모를 다른 기기와 동기화할 수 있어요.</p>}
    <p>{syncing ? '학습 기록을 동기화하고 있습니다.' : synced ? '최근 동기화 · ' + new Date(synced).toLocaleString('ko-KR')
      : !connected && !shelf.pending() ? 'Drive 연결 대기 중' : '동기화 대기 중'}</p>
    {until ? <p><b>이 기기에서 로그인 유지 중</b> · {new Date(until).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}까지<br />
      {shelf.state.popupBlocked ? '브라우저가 자동 연결을 막았어요. 이 사이트의 팝업을 허용해 주세요.'
        : '앱을 사용하는 동안 Drive 권한이 만료되기 전에 자동 갱신을 시도해요. Google에서 다시 확인을 요청할 수 있어요.'}</p>
      : <><p>잠금이 풀린 기기에서는 누구나 저장된 책과 기록을 볼 수 있어요. 개인 기기에서만 켜세요.</p>
        <button className="quiet-btn wide" onClick={() => shelf.session.save(true)}>이 기기에서 30일간 로그인 유지</button></>}
    {folder && <a className="inline-link" target="_blank" rel="noreferrer"
      href={'https://drive.google.com/drive/folders/' + folder}>Drive에서 Chess Library 열기 ↗</a>}
    <details>
      <summary>기존 Drive PDF 직접 선택하기 (선택)</summary>
      <p>같은 프로젝트에서 Google Picker API를 켜고 현재 사이트와 Picker API로 제한한 브라우저 키를 입력하세요. ‘PDF 추가’에는 필요 없습니다.</p>
      <label>Picker API 키<input value={apiKey} autoComplete="off" onChange={e => setKey(e.target.value.trim())} /></label>
      <button className="quiet-btn wide" disabled={apiKey === config.apiKey} onClick={async () => {
        await putSetting('config', { apiKey })
        shelf.set({ config: { ...config, apiKey } })
        close()
      }}>키 저장</button>
    </details>
    <p>로그아웃하면 이 브라우저의 로그인 유지가 해제되고 모든 탭이 잠겨요. 동기화 대기 중인 기록은 다음 로그인 시 전송돼요.</p>
    <div className="modal-actions">
      <button className="quiet-btn" onClick={logout}><LogOut size={16} />로그아웃</button>
      {connected
        ? <button className="forest-btn" disabled={syncing || shelf.state.checkingFolders} onClick={shelf.refreshLibrary}>지금 동기화</button>
        : <button className="forest-btn" disabled={connecting} onClick={shelf.reconnect}>{connecting ? '연결 중…' : 'Drive 다시 연결'}</button>}
    </div>
    {(error || syncError) && <p role="alert">{error || syncError}</p>}
  </Modal>
}
