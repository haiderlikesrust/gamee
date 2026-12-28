import { getImageProps } from 'next/image'
import Link from 'next/link'
import type { Star } from '@/lib/server/stars'
import { PlayIcon } from '../game/icons'
import { cx } from '../cx'
import { Seat } from './coin'
import { MotionButton, Moving } from './moving'
import { EDGE, Head, INK } from './part'

/** The three stars again, each as wide as the page. They show another moment of the footage than the first screen does. */
export function Stars({ stars }: { stars: Star[] }) {
  return (
    <section aria-labelledby="stars" className="overflow-x-clip">
      <div className={cx(EDGE, 'mb-9 sm:mb-14')}>
        <Head id="stars" title={<>Games that look real<Seat id="stars" className="ml-[0.05em] size-[0.19em]" /></>}>
          <p>No paintings and no film. Every picture here comes straight out of our own engine.</p>
          <MotionButton className="mt-4" />
        </Head>
      </div>
      <ul className="grid gap-9 sm:gap-3.5 trio:grid-cols-3">
        {stars.map((s, i) => <Scene key={s.id} star={s} at={i} />)}
      </ul>
    </section>
  )
}

/** Drawn at most as large as its clip is, and the server has the still in all sizes up to that. */
const SIZES = '(min-width: 3900px) and (min-aspect-ratio: 23/10) 37vw, (min-width: 2600px) 2600px, 100vw'
const still = (src: string, width: number, height: number, sizes: string) => getImageProps({ src, width, height, sizes, alt: '' }).props

function Scene({ star: s, at }: { star: Star; at: number }) {
  /** It touches the right edge of the screen, and not the left one. */
  const right = at % 2 === 1, wide = still(s.scene?.still ?? s.clip?.still ?? s.still, 2560, 1440, SIZES)
  return (
    <li className={cx('relative', right ? 'sm:pl-8 lg:pl-10' : 'sm:pr-8 lg:pr-10', 'beside:flex beside:items-end beside:gap-12 trio:p-0', right && 'beside:flex-row-reverse')}>
      <div className={cx('relative aspect-[4/5] overflow-hidden bg-sunken max-sm:mx-2.5 max-sm:rounded-[56px] sm:max-lg:aspect-[16/9] lg:aspect-[2/1] sm:max-h-[86svh] sm:w-full beside:w-[min(2600px,172svh,100%-480px)] beside:shrink-0 trio:aspect-[16/10]', ['trio:rounded-r-[260px]', 'trio:rounded-[260px]', 'trio:rounded-l-[260px] trio:rounded-r-none!'][at], right ? 'sm:rounded-l-[clamp(80px,19vw,340px)]' : 'sm:rounded-r-[clamp(80px,19vw,340px)]')}>
        <picture>
          {s.scene?.tall && <source media="(max-width: 639px)" sizes="100vw" srcSet={still(s.scene.tall, 1080, 1920, '100vw').srcSet} />}
          {/* Another picture for an upright phone, which <Image> cannot choose. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={wide.src} srcSet={wide.srcSet} sizes={SIZES} alt={s.alt} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
        </picture>
        {s.clip && <Moving clip={s.clip} first={1} from={s.scene?.at} />}
      </div>
      <div className={cx('max-sm:mt-4 max-sm:px-5 sm:absolute sm:bottom-[7%] sm:flex sm:max-w-[min(620px,46%)] sm:flex-col sm:items-start sm:rounded-[40px] sm:bg-surface sm:p-7 lg:p-8', right ? 'sm:right-[4%]' : 'sm:left-[3%]', 'beside:static! beside:max-w-none! beside:min-w-0 beside:flex-1 beside:bg-transparent! beside:p-0! beside:pb-10! trio:max-w-[70%]!', at === 1 && 'trio:right-[14%]!', at === 2 && 'trio:left-[22%]!')}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h3 className="loud text-[40px] lg:text-[clamp(40px,3.6vw,64px)] beside:text-[clamp(56px,4.4vw,130px)]">{s.name}</h3>
          {s.making && <span className="inline-flex h-9 items-center rounded-full bg-sunken px-4 text-[15px] font-semibold dark:bg-line/60">In the making</span>}
        </div>
        <p className="mt-2 text-lg text-ink-2 lg:text-xl beside:mt-4 beside:text-2xl">{s.line}</p>
        {s.game && (
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
            <a href={s.game.tryPath} aria-label={`Play ${s.name}`} className={cx(INK, 'h-14 px-7 text-lg')}><PlayIcon className="-ml-1 size-5.5" />Play</a>
            <Link href={s.game.createPath} className="inline-flex min-h-11 items-center rounded-lg font-semibold underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">Launch a coin with it<span className="sr-only">: {s.name}</span></Link>
          </div>
        )}
      </div>
    </li>
  )
}
