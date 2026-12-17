import { describe, expect, it } from 'vitest'
import { checkPassword, generatePassphrase, makeAccess, sha256Hex } from './access'

describe('password access', () => {
  it('sha256 matches the standard test vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1')
    // multi-byte input and a message that needs a second block
    expect(sha256Hex('富士山 '.repeat(30)).length).toBe(64)
  })

  it('accepts the right password (ignoring stray spaces) and rejects others', () => {
    const a = makeAccess('amber-maple-river-cedar')
    expect(checkPassword(a, 'amber-maple-river-cedar')).toBe(true)
    expect(checkPassword(a, '  amber-maple-river-cedar ')).toBe(true)
    expect(checkPassword(a, 'amber-maple-river')).toBe(false)
    expect(checkPassword(a, '')).toBe(false)
  })

  it('does not contain the password, and is salted', () => {
    const a = makeAccess('open sesame')
    const b = makeAccess('open sesame')
    expect(JSON.stringify(a)).not.toContain('sesame')
    expect(a.hash).not.toBe(b.hash)
  })

  it('generates readable passwords', () => {
    const p = generatePassphrase()
    expect(p.split('-')).toHaveLength(4)
    expect(generatePassphrase()).not.toBe(p)
  })
})
