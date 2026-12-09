import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api, setCsrfToken } from './api'
import type { User } from './types'

// ---------------- Auth ----------------

interface AuthState {
  user: User | null
  ready: boolean
  login: (email: string, password: string) => Promise<void>
  register: (displayName: string, email: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

type AuthResponse = { user: User | null; csrfToken: string | null }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)

  const apply = (r: AuthResponse) => {
    setUser(r.user)
    setCsrfToken(r.csrfToken)
  }

  useEffect(() => {
    api.get<AuthResponse>('/api/auth/me').then(apply).catch(() => {}).finally(() => setReady(true))
  }, [])

  const value = useMemo<AuthState>(() => ({
    user,
    ready,
    login: async (email, password) => apply(await api.post<AuthResponse>('/api/auth/login', { email, password })),
    register: async (displayName, email, password) =>
      apply(await api.post<AuthResponse>('/api/auth/register', { displayName, email, password })),
    logout: async () => {
      await api.post('/api/auth/logout')
      apply({ user: null, csrfToken: null })
    },
  }), [user, ready])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}

// ---------------- Cart ----------------
// The cart stores only offer IDs and quantities. Titles/prices shown in the cart always come
// from the server's /api/cart/quote, so nothing the browser stores can change a price.

export interface CartItem {
  offerId: number
  quantity: number
}

interface CartState {
  items: CartItem[]
  count: number
  add: (offerId: number, quantity?: number) => void
  setQuantity: (offerId: number, quantity: number) => void
  remove: (offerId: number) => void
  clear: () => void
}

const CartContext = createContext<CartState | null>(null)
const STORAGE_KEY = 'eneba-cart-v1'
const MAX_QTY = 5

function loadCart(): CartItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter((i) => Number.isInteger(i?.offerId) && Number.isInteger(i?.quantity))
      .map((i) => ({ offerId: i.offerId, quantity: Math.min(MAX_QTY, Math.max(1, i.quantity)) }))
      .slice(0, 10)
  } catch {
    return []
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(loadCart)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
  }, [items])

  const add = useCallback((offerId: number, quantity = 1) => {
    setItems((cur) => {
      const found = cur.find((i) => i.offerId === offerId)
      if (found) {
        return cur.map((i) => (i.offerId === offerId ? { ...i, quantity: Math.min(MAX_QTY, i.quantity + quantity) } : i))
      }
      return [...cur, { offerId, quantity }].slice(0, 10)
    })
  }, [])

  const value = useMemo<CartState>(() => ({
    items,
    count: items.reduce((n, i) => n + i.quantity, 0),
    add,
    setQuantity: (offerId, quantity) =>
      setItems((cur) => cur.map((i) => (i.offerId === offerId ? { ...i, quantity: Math.min(MAX_QTY, Math.max(1, quantity)) } : i))),
    remove: (offerId) => setItems((cur) => cur.filter((i) => i.offerId !== offerId)),
    clear: () => setItems([]),
  }), [items, add])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart outside CartProvider')
  return ctx
}

// ---------------- Toasts ----------------
// One polite live region for short confirmations ("Added to cart", "Removed · Undo").

export interface Toast {
  id: number
  message: string
  action?: { label: string; onClick: () => void }
  link?: { label: string; to: string }
}

interface ToastState {
  toasts: Toast[]
  show: (t: Omit<Toast, 'id'>) => void
  dismiss: (id: number) => void
}

const ToastContext = createContext<ToastState | null>(null)
let toastSeq = 0

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const dismiss = useCallback((id: number) => setToasts((cur) => cur.filter((t) => t.id !== id)), [])
  const show = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++toastSeq
    setToasts((cur) => [...cur.slice(-2), { ...t, id }])
    // Short-lived so it doesn't sit over the next button; a toast with Undo gets a little longer
    setTimeout(() => dismiss(id), t.action ? 6000 : 4000)
  }, [dismiss])
  const value = useMemo(() => ({ toasts, show, dismiss }), [toasts, show, dismiss])
  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast outside ToastProvider')
  return ctx
}
