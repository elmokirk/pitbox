import { afterEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'
import { localOnly } from '../server/utils/pitbox'

const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as H3Event
function headers(extra: Record<string, string> = {}) {
  const values: Record<string, string> = { host: '127.0.0.1:3690', ...extra }
  vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => values[key])
  vi.stubGlobal('createError', (error: { statusCode: number; statusMessage: string }) => Object.assign(new Error(error.statusMessage), error))
}
afterEach(() => vi.unstubAllGlobals())

describe('local browser security', () => {
  it.each(['cross-site', 'same-site'])('rejects %s GET before a route can start a process', site => {
    headers({ 'sec-fetch-site': site })
    expect(() => localOnly(event)).toThrowError(expect.objectContaining({ statusCode: 403 }))
  })
  it('blocks framing and sends the other security headers', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('defineNuxtConfig', (config: unknown) => config)
    const config = (await import('../nuxt.config')).default
    const response = config.nitro!.routeRules!['/**']!.headers!
    expect(response['Content-Security-Policy']).toContain("frame-ancestors 'none'")
    expect(response['X-Frame-Options']).toBe('DENY')
    expect(response['X-Content-Type-Options']).toBe('nosniff')
    expect(response['Referrer-Policy']).toBe('no-referrer')
  })
  it('rejects a foreign Host', () => {
    headers({ host: 'foreign.example' })
    expect(() => localOnly(event)).toThrowError(expect.objectContaining({ statusCode: 403 }))
  })
  it.each([undefined, 'http://foreign.example', 'https://127.0.0.1:3690'])('rejects a write without a matching origin: %s', origin => {
    headers({ 'content-type': 'application/json', 'content-length': '2', ...(origin ? { origin } : {}) })
    expect(() => localOnly(event, true)).toThrowError(expect.objectContaining({ statusCode: 403 }))
  })
  it('accepts same-origin writes and non-browser local reads', () => {
    headers(); expect(() => localOnly(event)).not.toThrow()
    headers({ origin: 'http://127.0.0.1:3690', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': '2' })
    expect(() => localOnly(event, true)).not.toThrow()
  })
  it('rejects option-shaped request IDs before invoking the CLI', async () => {
    headers()
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getQuery', () => ({ id: '--yes' }))
    const detail = (await import('../server/api/requests/detail.get')).default
    await expect(detail(event)).rejects.toMatchObject({ statusCode: 400 })
  })
});
