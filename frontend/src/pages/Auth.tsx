import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ErrorBox } from '../components'
import { useAuth } from '../state'
import { CheckIcon } from '../icons'

/** Only allow redirects to our own pages (prevents open-redirect via ?next=https://evil.com) */
// Only a local path is allowed after login. "//evil.com" and "/\evil.com" are other sites to a browser.
function safeNext(next: string | null) {
  return next && /^\/(?![/\\])/.test(next) ? next : '/'
}

export function Login() {
  const { user, login } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const next = safeNext(params.get('next'))

  if (user) return <Navigate to={next} replace />

  return (
    <div className="container auth">
      <form className="auth-card" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try { await login(email, password); navigate(next, { replace: true }) } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
      }}>
        <h1>Log in</h1>
        <p className="muted">Log in to check out and see your keys.</p>
        <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></label>
        <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
        {error && <ErrorBox message={error} />}
        <button className="btn btn-primary full" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        <p className="muted">New here? <Link to={`/register?next=${encodeURIComponent(next)}`}>Create an account</Link></p>
      </form>
    </div>
  )
}

export function Register() {
  const { user, register } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [form, setForm] = useState({ displayName: '', email: '', password: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const next = safeNext(params.get('next'))

  if (user) return <Navigate to={next} replace />

  const p = form.password
  const rules = [
    [p.length >= 8, '8+ characters'],
    [/[A-Z]/.test(p), 'an upper-case letter'],
    [/[a-z]/.test(p), 'a lower-case letter'],
    [/\d/.test(p), 'a number'],
  ] as const

  return (
    <div className="container auth">
      <form className="auth-card" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try { await register(form.displayName, form.email, form.password); navigate(next, { replace: true }) } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
      }}>
        <h1>Create account</h1>
        <p className="muted">One account keeps every key you buy.</p>
        <label>Display name<input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} maxLength={40} required /></label>
        <label>E-mail<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" required /></label>
        <label>Password<input type="password" value={p} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" required /></label>
        <ul className="pw-rules">
          {rules.map(([ok, text]) => <li key={text} className={ok ? 'ok' : ''}><span className="rule-mark" aria-hidden="true">{ok && <CheckIcon size={12} />}</span>{text}<span className="visually-hidden">{ok ? ' (done)' : ' (needed)'}</span></li>)}
        </ul>
        {error && <ErrorBox message={error} />}
        <button className="btn btn-primary full" disabled={busy || rules.some(([ok]) => !ok)}>{busy ? 'Creating…' : 'Create account'}</button>
        <p className="muted">Already have an account? <Link to={`/login?next=${encodeURIComponent(next)}`}>Log in</Link></p>
      </form>
    </div>
  )
}
