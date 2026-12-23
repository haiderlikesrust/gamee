import type { Metadata } from 'next'
import { CreateForm } from './create-form'

export const metadata: Metadata = {
  title: 'Create',
  description: 'Name your coin, describe the game, and launch both with one signature.',
}

const text = (v: string | string[] | undefined, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export default async function CreatePage({ searchParams }: PageProps<'/create'>) {
  const { name, symbol } = await searchParams
  return <CreateForm incoming={{ name: text(name, 32), symbol: text(symbol, 40).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) }} />
}
