import { fail, readBody } from '@/lib/server/http'
import { onlyOff } from '@/lib/server/off'
import { HOUR } from '@/lib/server/rate'
import { saveImage } from '@/lib/server/uploads'
import { route } from '../handler'

const MAX_FILE = 4 * 1024 * 1024
/** Shown up to 128 px large and used for home screen icons of 512 px. */
const LOGO = { width: 512, height: 512, minSide: 128 }

export const POST = route({ name: 'upload', auth: 'wallet', limits: [{ per: 'ip', max: 120, every: HOUR }, { per: 'wallet', max: 20, every: HOUR }] }, async ({ req }) => {
  const type = req.headers.get('content-type') ?? ''
  if (!type.startsWith('multipart/form-data')) fail(415, 'bad_upload', 'Send the picture as a form upload.')
  const bytes = await readBody(req, MAX_FILE + 64 * 1024)
  const form = await new Response(bytes, { headers: { 'content-type': type } }).formData().catch(() => fail(400, 'bad_upload', 'That upload did not arrive in one piece. Try again.'))
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) fail(400, 'no_file', 'Choose a picture to upload.')
  if (file.size > MAX_FILE) fail(413, 'too_large', 'That picture is too large. The limit is 4 MB.')
  const path = await saveImage(new Uint8Array(await file.arrayBuffer()), LOGO)
  // Its picture is hidden everywhere, so the new coin would have none and nobody would know why.
  if (onlyOff(path)) fail(409, 'picture_off', 'This picture belongs to a coin that was taken off this site. Use another one.')
  return { path }
})
