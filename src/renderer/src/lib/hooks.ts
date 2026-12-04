import { useEffect, useState } from 'react'
import { useApp } from './store'

/** Load data and reload whenever anything changes in the main process. */
export function useData<T>(load: () => Promise<T>, deps: unknown[] = [], initial: T): [T, () => void] {
  const version = useApp((s) => s.version)
  const [data, setData] = useState<T>(initial)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    load().then((d) => alive && setData(d)).catch(() => undefined)
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, tick, ...deps])
  return [data, () => setTick((t) => t + 1)]
}
