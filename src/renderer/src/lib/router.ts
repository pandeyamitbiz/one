import { useEffect, useState } from 'react'

export function currentRoute(): { path: string; query: URLSearchParams } {
  const raw = window.location.hash.replace(/^#/, '') || '/'
  const [path, q] = raw.split('?')
  return { path: path || '/', query: new URLSearchParams(q ?? '') }
}

export function navigate(to: string): void {
  window.location.hash = to
}

export function useRoute(): { path: string; query: URLSearchParams } {
  const [r, setR] = useState(currentRoute)
  useEffect(() => {
    const on = (): void => setR(currentRoute())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return r
}
