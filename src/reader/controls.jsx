import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

export function Tool({ icon, label, children, size = 18, ...props }) {
  const Icon = icon
  return <button type="button" className="study-tool" title={label} aria-label={label} {...props}>
    <Icon size={size} aria-hidden="true" />{children}
  </button>
}

export function Modal({ title, close, children, className = '' }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className={'study-modal ' + className} aria-label={title}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); close() }} onClick={e => { if (e.target === ref.current) close() }}>
    <div className="modal-body">
      <div className="modal-heading"><h2>{title}</h2><Tool label="닫기" icon={X} onClick={close} /></div>
      {children}
    </div>
  </dialog>
}
