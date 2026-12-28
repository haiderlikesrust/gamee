import { PlayIcon } from '../game/icons'
import { cx } from '../cx'
import { EyeCoin, Seat } from './coin'
import { LaunchLine } from './launch-line'
import { EDGE } from './part'

/** The page ends in a wallet, and the coin of the page looks out of it. The footer stands in the same wallet, see shell.tsx. */
export function End({ play }: { play: string | null }) {
  return (
    <section aria-labelledby="end" className="overflow-x-clip">
      <div aria-hidden className="-mb-[clamp(56px,9vw,170px)] flex justify-center gap-[1vw]">
        <EyeCoin className="size-[clamp(130px,23vw,440px)]" />
        <Seat id="end" className="size-[clamp(130px,23vw,440px)]" />
      </div>
      <div className="relative rounded-t-[clamp(48px,8.5vw,150px)] bg-pocket">
        <div data-theme="dark" className={cx(EDGE, 'pb-10 pt-[clamp(56px,6vw,120px)] text-center text-ink')}>
          <h2 id="end" className="loud text-[clamp(40px,7.6vw,140px)]">Name your coin.<br />The game comes next.</h2>
          <div className="mt-[clamp(28px,3.4vw,56px)] [&>form]:justify-center">
            <LaunchLine light field="outline-coin! lg:h-[clamp(76px,10svh,96px)] lg:max-w-[700px] lg:basis-0" note="basis-full text-center">
              {play && <a href={play} className="inline-flex h-15 shrink-0 items-center justify-center gap-2 rounded-full bg-ink px-8 text-lg font-semibold text-bg transition duration-200 ease-soft hover:opacity-88 active:scale-[0.98] max-sm:w-full lg:h-[clamp(76px,10svh,96px)] lg:text-xl"><PlayIcon className="-ml-1 size-6" />Play first, free</a>}
            </LaunchLine>
          </div>
        </div>
      </div>
    </section>
  )
}
