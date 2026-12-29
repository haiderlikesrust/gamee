import type { Metadata } from 'next'
import { connection } from 'next/server'
import { BuildingPage } from '@/components/building/building-page'
import { Page } from '@/components/shell'
import { buildingNow } from '@/lib/server/building'

export const metadata: Metadata = {
  title: 'Building now',
  description: 'Watch the AI build games live, step by step, with a picture before and after.',
  alternates: { canonical: '/building' },
}

export default async function BuildingRoute() {
  await connection()
  return <Page className="pb-6 pt-6 sm:pt-10"><BuildingPage initial={await buildingNow()} /></Page>
}
