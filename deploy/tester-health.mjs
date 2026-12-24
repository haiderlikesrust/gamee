// Docker runs this every few seconds. A test program is fine while a browser opens there, see tester/server.ts.
const port = (process.env.TESTER_PORT ?? '3500').split(':').at(-1)
try {
  const res = await fetch(`http://127.0.0.1:${process.argv[2] ?? port}/health`, { signal: AbortSignal.timeout(4000) })
  const text = (await res.text()).slice(0, 40)
  console.log(`${res.status} ${text}`)
  process.exitCode = res.status === 200 ? 0 : 1
} catch (e) {
  console.log(`no answer: ${e.message}`)
  process.exitCode = 1
}
