export interface OnboardingFacts {
  userName: string
  itemCount: number
  moodCheckins: number
  scheduleCount: number
  approvedFolders: number
  claudeOk: boolean
}

export interface OnboardingStep {
  key: string
  label: string
  hint: string
  done: boolean
  route: string
}

export function onboardingSteps(f: OnboardingFacts): OnboardingStep[] {
  return [
    { key: 'claude', label: 'Connect Claude Code', hint: 'Install it and run `claude` once so Ziko can sort and chat.', done: f.claudeOk, route: '/settings' },
    { key: 'name', label: 'Tell Ziko your name', hint: 'Settings → Your name.', done: !!f.userName.trim(), route: '/settings' },
    { key: 'dump', label: 'Capture your first dump', hint: 'Type anything above, or press Ctrl+Shift+Space.', done: f.itemCount > 0, route: '/' },
    { key: 'mood', label: 'Do a mood check-in', hint: 'Takes 10 seconds.', done: f.moodCheckins > 0, route: '/mind' },
    { key: 'schedule', label: 'Set up a morning briefing', hint: 'Schedules → pick a preset.', done: f.scheduleCount > 0, route: '/schedules' },
    { key: 'folders', label: 'Allow a folder for Ziko', hint: 'Lets Ziko find and organize your files.', done: f.approvedFolders > 0, route: '/settings' }
  ]
}
