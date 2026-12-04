import type { ReactElement } from 'react'

/** One consistent line-icon set (24px grid, 1.8 stroke). Inherits the text colour. */
const PATHS: Record<string, string> = {
  sun: 'M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z',
  calendar: 'M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM4 10h16M8 3v4M16 3v4',
  inbox: 'M4 13l2-7h12l2 7M4 13v5a1 1 0 001 1h14a1 1 0 001-1v-5M4 13h4l1 2h6l1-2h4',
  chat: 'M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1h-8l-4 4v-4H5a1 1 0 01-1-1V6a1 1 0 011-1z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  scale: 'M12 4v16M6 20h12M5 8h14M5 8l-3 7a3 3 0 006 0zM19 8l-3 7a3 3 0 006 0z',
  people: 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 19c0-3 2.7-5 6-5s6 2 6 5M16 5.5a3 3 0 010 5.5M18 14.3c1.8.6 3 2.2 3 4.7',
  note: 'M6 3h9l4 4v13a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM14 3v5h5M8.5 13h7M8.5 17h5',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z',
  chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8',
  clock: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4.5l3 2',
  camera: 'M4 8h3l1.5-2h7L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7z',
  paperclip: 'M20 11.5l-8 8a5 5 0 01-7-7l8.5-8.5a3.3 3.3 0 014.7 4.7L9.5 17a1.7 1.7 0 01-2.4-2.4L15 6.7',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  settings: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19 12l2-1.2-2-3.5-2.3.7a7 7 0 00-1.5-.9L14.8 4h-4l-.4 3.1a7 7 0 00-1.5.9L6.6 7.3l-2 3.5L6.6 12l-2 1.2 2 3.5 2.3-.7c.5.4 1 .7 1.5.9l.4 3.1h4l.4-3.1c.5-.2 1-.5 1.5-.9l2.3.7 2-3.5z',
  sliders: 'M5 6h8M17 6h2M5 12h2M11 12h8M5 18h10M19 18h0M15 4v4M9 10v4M17 16v4',
  command: 'M9 9v6M15 9v6M9 9H7a2 2 0 110-4 2 2 0 012 2zM15 9h2a2 2 0 100-4 2 2 0 00-2 2zM9 15H7a2 2 0 100 4 2 2 0 002-2zM15 15h2a2 2 0 110 4 2 2 0 01-2-2zM9 9h6v6H9z',
  mic: 'M12 4a3 3 0 00-3 3v5a3 3 0 006 0V7a3 3 0 00-3-3zM6 11a6 6 0 0012 0M12 17v3',
  speaker: 'M4 10v4h3.5L12 18V6L7.5 10zM15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11',
  wave: 'M4 12h0M7 9v6M10 6v12M13 8v8M16 10v4M19 12h0',
  globe: 'M12 4a8 8 0 100 16 8 8 0 000-16zM4 12h16M12 4c2.5 2.2 3.5 5 3.5 8s-1 5.800-3.500 8c-2.500-2.200-3.500-5-3.500-8s1-5.800 3.500-8z',
  cursor: 'M6 4l12 6.500-5.500 1.500L10.500 18z',
  bell: 'M6 16V11a6 6 0 0112 0v5l1.500 2h-15zM10 20a2 2 0 004 0',
  save: 'M5 4h11l3 3v12a1 1 0 01-1 1H6a1 1 0 01-1-1zM8 4v5h7V4M8 20v-6h8v6',
  moon: 'M20 14.500A8 8 0 019.500 4 8 8 0 1020 14.500z',
  shield: 'M12 3l7 3v5c0 4.500-3 8-7 10-4-2-7-5.500-7-10V6z',
  plus: 'M12 5v14M5 12h14',
  stop: 'M7 7h10v10H7z',
  keyboard: 'M3 7h18a1 1 0 011 1v8a1 1 0 01-1 1H3a1 1 0 01-1-1V8a1 1 0 011-1zM6 11h1M10 11h1M14 11h1M18 11h0M7 14.500h10'
}

export function Icon({ name, size = 18, className }: { name: string; size?: number; className?: string }): ReactElement {
  return (
    <svg
      className={`icon${className ? ' ' + className : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name] ?? PATHS.sun} />
    </svg>
  )
}

export const ICON_NAMES = Object.keys(PATHS)
