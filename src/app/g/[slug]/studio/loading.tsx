import { Page } from '@/components/shell'

export default function Loading() {
  return <Page className="pb-6"><Waiting /></Page>
}

/** Also stands in while the wallet is looked up. Same boxes as the studio, so nothing jumps. */
export function Waiting() {
  return (
    <>
      <div role="status" className="sr-only">Loading the studio</div>
      <div aria-hidden className="animate-pulse pt-4">
        <div className="h-11 w-64 rounded-xl bg-sunken" />
        <div className="mt-8 h-64 rounded-card bg-sunken" />
        <div className="mt-10 space-y-4">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-16 rounded-card bg-sunken" />)}</div>
      </div>
    </>
  )
}
