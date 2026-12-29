import { Nothing } from '@/components/game-card'
import { Page } from '@/components/shell'
import { ButtonLink } from '@/components/ui'

/** The same for a name nobody has and for a page that its owner has closed. */
export default function NoPlayer() {
  return <Page className="pt-10"><Nothing title="There is no player page here" text="Players decide themselves whether they have a page." action={<ButtonLink href="/explore" tone="ink">Find a game</ButtonLink>} /></Page>
}
