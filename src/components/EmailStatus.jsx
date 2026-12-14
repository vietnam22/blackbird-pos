import { useState, useEffect, useRef } from 'react'
import { api } from '../utils/api'

// The day-end email must go out. Both pieces here call POST /api/emails/send, which
// tries every unsent email in the server's outbox (server/outbox.js) for up to 20 seconds.

const NO_INTERNET = 'Email isn\'t sent. Please check the WiFi is connected and the internet is working, or use the shop phone\'s Mobile Data Hotspot.'
const TRIES_BEFORE_SKIP = 3
const SLOW_AFTER_MS = 10_000

// One send attempt, with "Still trying…" after 10 seconds
function useSender() {
  const [status, setStatus] = useState('sending') // 'sending' | 'sent' | 'failed'
  const [slow, setSlow] = useState(false)
  const [failures, setFailures] = useState(0)
  const [detail, setDetail] = useState('')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const run = async () => {
    const timer = setTimeout(() => { if (alive.current) setSlow(true) }, SLOW_AFTER_MS)
    const res = await api.sendPendingEmails()
    clearTimeout(timer)
    if (!alive.current) return res
    setSlow(false)
    if (res.success) { setStatus('sent'); setDetail('') }
    else {
      setStatus('failed')
      setFailures(f => f + 1)
      setDetail(res.pending?.find(p => p.lastError)?.lastError || res.message || '')
    }
    return res
  }
  const retry = () => { setStatus('sending'); setSlow(false); return run() }
  return { status, slow, failures, detail, run, retry }
}

// Shown on top of the Day Closed screen right after End Day. It can only be closed once
// the email is sent, or, after 3 failed tries, with "Close without email" (the email
// stays in the outbox and goes out by itself when the internet is back).
export function EmailSendDialog({ onDone }) {
  const { status, slow, failures, detail, run, retry } = useSender()
  const started = useRef(false) // first try once only (React dev mode runs effects twice)
  useEffect(() => {
    if (started.current) return
    started.current = true
    run()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={S.overlay} role="dialog" aria-label="Summary email">
      <div style={S.box}>
        {status === 'sending' && (
          <>
            <div style={S.big}>📧</div>
            <h3 style={S.title}>Sending summary email…</h3>
            <p style={S.text}>Please wait, don't close this window.</p>
            <div style={S.spinner} />
            {slow && <p style={{ ...S.text, color: '#fbbf24' }}>Still trying… the internet seems slow.</p>}
          </>
        )}
        {status === 'sent' && (
          <>
            <div style={S.big}>✅</div>
            <h3 style={S.title}>Email sent</h3>
            <p style={S.text}>The day's summary has been emailed.</p>
          </>
        )}
        {status === 'failed' && (
          <>
            <div style={S.big}>❌</div>
            <p style={S.failText}>{NO_INTERNET}</p>
            {detail && <p style={S.detail}>{detail}</p>}
            <button onClick={retry} style={S.resend}>🔄 Resend email</button>
            {failures >= TRIES_BEFORE_SKIP && (
              <button onClick={() => onDone('skipped')} style={S.skip}>Close without email (it will send by itself when the internet is back)</button>
            )}
          </>
        )}
        {status !== 'failed' && (
          <button onClick={() => onDone('sent')} disabled={status !== 'sent'} style={{ ...S.ok, opacity: status === 'sent' ? 1 : 0.35, cursor: status === 'sent' ? 'pointer' : 'not-allowed' }}>OK</button>
        )}
      </div>
    </div>
  )
}

// Red bar on the home screen while any day-end or monthly email is still unsent.
// refreshKey: anything that should make it check again (e.g. the day opening or closing)
export function PendingEmailsBar({ refreshKey }) {
  const [pending, setPending] = useState([])
  const [sending, setSending] = useState(false)
  const [failedOnce, setFailedOnce] = useState(false)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const res = await api.getPendingEmails()
      if (!cancelled) setPending(res.pending || [])
    }
    load()
    const interval = setInterval(load, 30_000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [refreshKey])

  if (pending.length === 0) return null

  const resend = async () => {
    setSending(true)
    const res = await api.sendPendingEmails()
    setSending(false)
    if (res.pending) setPending(res.pending)
    setFailedOnce(!res.success)
  }

  return (
    <div style={S.bar} role="alert">
      <div style={{ flex: 1 }}>
        <strong>📧 Not sent yet: {pending.map(p => p.label).join(', ')}</strong>
        <div style={S.barNote}>
          {sending ? 'Sending… please wait.' : failedOnce ? NO_INTERNET : 'It will keep trying by itself. Check the internet and tap Resend.'}
        </div>
      </div>
      <button onClick={resend} disabled={sending} style={{ ...S.barBtn, opacity: sending ? 0.5 : 1 }}>{sending ? 'Sending…' : 'Resend email'}</button>
    </div>
  )
}

const S = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 },
  box: { background: '#2a2a2a', border: '1px solid #444', borderRadius: 14, padding: 30, width: 400, maxWidth: '90vw', textAlign: 'center' },
  big: { fontSize: 48, marginBottom: 6 },
  title: { margin: '0 0 8px', fontSize: 22 },
  text: { color: '#aaa', fontSize: 15, margin: '6px 0' },
  failText: { color: '#fca5a5', fontSize: 16, lineHeight: 1.45, margin: '6px 0 10px' },
  detail: { color: '#777', fontSize: 11, margin: '0 0 14px', wordBreak: 'break-word' },
  spinner: { width: 34, height: 34, margin: '14px auto', border: '4px solid #444', borderTopColor: '#60a5fa', borderRadius: '50%', animation: 'spin 0.9s linear infinite' },
  ok: { width: '100%', marginTop: 18, padding: 16, fontSize: 18, fontWeight: 'bold', background: '#2d5a2d', color: '#fff', border: 'none', borderRadius: 10 },
  resend: { width: '100%', padding: 16, fontSize: 18, fontWeight: 'bold', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 10, cursor: 'pointer' },
  skip: { marginTop: 14, background: 'none', border: 'none', color: '#888', textDecoration: 'underline', cursor: 'pointer', fontSize: 13 },
  bar: { display: 'flex', alignItems: 'center', gap: 12, background: '#5a1e1e', border: '1px solid #dc2626', color: '#fecaca', borderRadius: 8, padding: '12px 16px', marginBottom: 20 },
  barNote: { fontSize: 13, marginTop: 4, color: '#fca5a5' },
  barBtn: { background: '#dc2626', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 16px', fontWeight: 'bold', cursor: 'pointer', whiteSpace: 'nowrap' },
}
