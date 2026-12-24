import type { Metadata } from 'next'
import { Build } from '../build'
import { studioTitle } from '../title'

export const generateMetadata = ({ params }: PageProps<'/g/[slug]/studio'>): Promise<Metadata> => studioTitle('Studio', params)

export default function BuildPage() {
  return <Build />
}
