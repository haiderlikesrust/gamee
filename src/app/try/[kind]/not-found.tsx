import Image from 'next/image'
import { ThemeAgain } from '@/components/game/theme-again'
import { Page } from '@/components/shell'
import { ButtonLink } from '@/components/ui'

export const metadata = { title: 'Game not found' }

export default function NoStarter() {
  return (
    <Page className="flex flex-col items-center py-16 text-center">
      <ThemeAgain />
      <Image src="/brand/empty.png" alt="" width={214} height={240} preload />
      <h1 className="mt-8 text-4xl">No game to try here</h1>
      <p className="mt-3 max-w-md text-lg text-ink-2">We have no starting game with this name. If you typed the address, check the spelling.</p>
      <ButtonLink href="/" tone="ink" className="mt-7">See all games</ButtonLink>
    </Page>
  )
}
