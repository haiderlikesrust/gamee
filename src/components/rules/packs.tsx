'use client'

import { PluginsPanel } from '@/components/plugins-panel'
import { useDesk } from './context'

export function Packs() {
  const { plugins, setPlugins, game, problem } = useDesk()
  const { live } = game
  return <PluginsPanel value={plugins} onChange={setPlugins} config={game.config} prompt={game.prompt} words={live ? [live.name, live.symbol, live.description] : []} refused={problem('packs.said')} />
}
