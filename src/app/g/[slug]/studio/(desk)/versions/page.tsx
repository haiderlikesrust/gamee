import type { Metadata } from 'next'
import { Versions } from '../../versions'
import { studioTitle } from '../../title'

export const generateMetadata = ({ params }: PageProps<'/g/[slug]/studio/versions'>): Promise<Metadata> => studioTitle('Versions', params)

export default function VersionsPage() {
  return <Versions />
}
