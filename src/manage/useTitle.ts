// Document title.
//
// Pages are titled "<player name> · Schedule Overview", which is what
// makes a wall of browser tabs (or a fleet of remote sessions) tellable
// apart. The Settings copy promises the player name shows up here, so
// it has to.

import { useEffect } from 'react'

import { useSettings } from './state.tsx'

const FALLBACK = 'Anthias Web'

export function usePageTitle(page?: string): void {
  const { player_name: playerName } = useSettings()

  useEffect(() => {
    const parts = [playerName.trim(), page].filter(Boolean)
    document.title = parts.length ? parts.join(' · ') : FALLBACK
  }, [playerName, page])
}
