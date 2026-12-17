import { describe, expect, it } from 'vitest'
import { decryptJson, encryptJson, exportKeyB64, generatePassphrase, importKeyB64, decryptWithKey } from './crypto'

const FAST = 1000 // iterations: keep tests quick; production default is 600k

describe('crypto', () => {
  it('round-trips with the right password', async () => {
    const blob = await encryptJson('{"hello":"fuji"}', 'correct-horse', FAST)
    expect(await decryptJson(blob, 'correct-horse')).toBe('{"hello":"fuji"}')
  })

  it('rejects a wrong password', async () => {
    const blob = await encryptJson('secret', 'right', FAST)
    await expect(decryptJson(blob, 'wrong')).rejects.toBeTruthy()
  })

  it('uses a fresh salt and iv each time', async () => {
    const a = await encryptJson('x', 'pw', FAST)
    const b = await encryptJson('x', 'pw', FAST)
    expect(a.salt).not.toBe(b.salt)
    expect(a.data).not.toBe(b.data)
  })

  it('can remember a derived key instead of the password', async () => {
    const blob = await encryptJson('remember me', 'pw', FAST)
    const key = await importKeyB64(await exportKeyB64(blob, 'pw'))
    expect(await decryptWithKey(blob, key)).toBe('remember me')
  })

  it('defaults to 600k PBKDF2 iterations', async () => {
    expect((await encryptJson('x', 'pw')).iterations).toBe(600000)
  })

  it('generates 4-word passphrases', () => {
    const p = generatePassphrase()
    expect(p.split('-')).toHaveLength(4)
    expect(generatePassphrase()).not.toBe(p)
  })
})
