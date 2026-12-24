import type { Metadata } from 'next'
import { Diary } from '../../diary'
import { studioTitle } from '../../title'

export const generateMetadata = ({ params }: PageProps<'/g/[slug]/studio/diary'>): Promise<Metadata> => studioTitle('Diary', params)

export default function DiaryPage() {
  return <Diary />
}
