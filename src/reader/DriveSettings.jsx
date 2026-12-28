import { useState } from 'react'
import { CloudAlert, CloudCheck, CloudUpload, LogOut, RefreshCw } from 'lucide-react'
import { Modal } from './controls'
import { putSetting } from './storage'

export function DriveButton({ shelf, onClick, compact }) {
  const { syncError } = shelf.state
  const syncing = shelf.state.syncing || shelf.state.checkingFolders
  const dirty = shelf.dirty().length
  const Icon = syncError ? CloudAlert : syncing ? RefreshCw : dirty ? CloudUpload : CloudCheck
  const text = syncError ? '연결 확인' : syncing ? '동기화 중' : dirty ? '동기화 대기' : '동기화 완료'
  return <button className={'drive-button' + (compact ? ' compact' : '') + (syncError ? ' warning' : '')}
    onClick={onClick} title={syncError || text} aria-label={text}>
    <Icon size={19} className={syncing ? 'spinning' : ''} /><span>{text}</span>
  </button>
}

export function DriveSettings({ shelf, close, logout }) {
  const { account, config, error, syncing, synced, syncError, folder } = shelf.state
  const [apiKey, setKey] = useState(config.apiKey)
  return <Modal title="Google Drive" close={close}>
    <p><b>{account}</b> 계정에 연결되어 있습니다.</p>
    <p>{syncing ? '학습 기록을 동기화하고 있습니다.' : synced ? '최근 동기화 · ' + new Date(synced).toLocaleString('ko-KR') : '동기화 대기 중'}</p>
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
    <p>로그아웃하면 모든 탭이 잠깁니다. 동기화 대기 중인 기록은 다음 로그인 시 다시 전송됩니다.</p>
    <div className="modal-actions">
      <button className="quiet-btn" onClick={logout}><LogOut size={16} />로그아웃</button>
      <button className="forest-btn" disabled={syncing || shelf.state.checkingFolders} onClick={shelf.refreshLibrary}>지금 동기화</button>
    </div>
    {(error || syncError) && <p role="alert">{error || syncError}</p>}
  </Modal>
}
