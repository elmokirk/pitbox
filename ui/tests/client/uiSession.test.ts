import { expect, it } from 'vitest'
import { captureSession, sessionHeaders } from '../../app/utils/uiSession'

function memoryStorage() {
  const values = new Map<string, string>()
  const setItem = (key: string, value: string) => { values.set(key, value) }
  return { getItem: (key: string) => values.get(key) ?? null, setItem } as Storage
}

it('RISK-I1 takes the launch secret from the fragment once, clears the address bar and sends it only as a header', () => {
  const storage = memoryStorage(), urls: string[] = []
  const history = { state: { back: null }, replaceState: (_: unknown, __: string, url: string) => { urls.push(url) } } as unknown as History
  expect(sessionHeaders(storage)).toEqual({})
  captureSession({ hash: '#pitbox-session=' + 'z'.repeat(64), pathname: '/', search: '' }, history, storage)
  expect(sessionHeaders(storage)).toEqual({})
  captureSession({ hash: '#pitbox-session=' + 'a1'.repeat(32), pathname: '/inbox', search: '?tab=requests' }, history, storage)
  expect(urls).toEqual(['/inbox?tab=requests'])
  expect(sessionHeaders(storage)).toEqual({ 'x-pitbox-session': 'a1'.repeat(32) })
})
