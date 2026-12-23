import Image from 'next/image'
import { Page } from '@/components/shell'
import { ButtonLink } from '@/components/ui'
import { ThemeAgain } from './theme-again'

/** The 404 of the game page and of the player window. */
export function NoGame() {
  return (
    <Page className="flex flex-col items-center py-16 text-center">
      <ThemeAgain />
      <Image src="/brand/empty.png" alt="" width={214} height={240} preload />
      <h1 className="mt-8 text-4xl">No game at this address</h1>
      <p className="mt-3 max-w-md text-lg text-ink-2">It may still be launching, which takes about a minute. If you typed the address, check the spelling.</p>
      <ButtonLink href="/explore" tone="ink" className="mt-7">See all games</ButtonLink>
    </Page>
  )
}
