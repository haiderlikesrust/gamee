import type { Metadata } from 'next'
import { MyProfilePage } from '@/components/profile/my-profile'
import { Page } from '@/components/shell'

export const metadata: Metadata = { title: 'Your player page', description: 'Choose a name and what others may see.', robots: { index: false } }

export default function MeRoute() {
  return <Page className="pb-6 pt-6 sm:pt-10"><MyProfilePage /></Page>
}
