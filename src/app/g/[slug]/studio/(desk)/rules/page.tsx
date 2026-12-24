import type { Metadata } from 'next'
import { Rules } from '../../rules'
import { studioTitle } from '../../title'

export const generateMetadata = ({ params }: PageProps<'/g/[slug]/studio/rules'>): Promise<Metadata> => studioTitle('Rules', params)

export default function RulesPage() {
  return <Rules />
}
