// The sandbox a game runs in. The playtest applies it so that a build is tested
// under exactly the rules players get. Keep it equal to gameHeaders() in play.ts.

export const SANDBOX = 'allow-scripts allow-pointer-lock'
/** The Connection-Allowlist header. A CSP does not cover WebRTC, this does: a game reaches the server it came from and nothing else. */
export const CONNECTIONS = '(response-origin)'

export function gameCsp(origin: string, nonce: string) {
  return [
    `sandbox ${SANDBOX}`,
    `default-src 'none'`,
    `script-src ${origin}/engine/ ${origin}/api/play/ 'nonce-${nonce}'`,
    `style-src 'unsafe-inline'`,
    `img-src ${origin}/game-assets/ ${origin}/api/play/ data: blob:`,
    `connect-src ${origin}/game-assets/ ${origin}/api/play/`,
    `media-src data: blob:`,
    `font-src data:`,
    `form-action 'none'`,
    `base-uri 'none'`,
    `frame-ancestors ${origin}`,
  ].join('; ')
}
