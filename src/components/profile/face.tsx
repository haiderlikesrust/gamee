import { cx } from '@/components/ui'
import { faceUrl } from '@/lib/faces'

/** One of our player pictures. The name always stands next to it, so it stays silent for screen readers. */
export function Face({ n, size, className }: { n: number; size: number; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- the files are small and already in their final size
  return <img src={faceUrl(n)} alt="" width={size} height={size} className={cx('shrink-0 rounded-[28%]', className)} />
}
