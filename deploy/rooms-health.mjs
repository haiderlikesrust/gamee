// Docker runs this every few seconds. "ok" is all that the program for matches says to somebody without its key.
// 503 means that it lets the last matches end before it leaves, and that is no fault.
const port = (process.env.ROOMS_PORT ?? '3400').split(':').at(-1)
try {
  const res = await fetch(`http://127.0.0.1:${process.argv[2] ?? port}/rooms/health`, { signal: AbortSignal.timeout(4000) })
  const text = (await res.text()).slice(0, 40)
  console.log(`${res.status} ${text}`)
  process.exitCode = res.status === 200 || text === 'restarting' ? 0 : 1
} catch (e) {
  console.log(`no answer: ${e.message}`)
  process.exitCode = 1
}
