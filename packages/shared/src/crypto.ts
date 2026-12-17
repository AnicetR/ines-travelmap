/** AES-256-GCM encryption of trip.json with a PBKDF2 key. Works in browsers and Node 20+ (WebCrypto). */

export const PBKDF2_ITERATIONS = 600_000

export interface EncryptedBlob {
  v: 1
  kdf: 'PBKDF2-SHA256'
  iterations: number
  salt: string // base64
  iv: string // base64
  data: string // base64 ciphertext+tag
}

const enc = new TextEncoder()
const dec = new TextDecoder()

export function toB64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s)
}
export function fromB64(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  )
}

export async function encryptJson(json: string, password: string, iterations = PBKDF2_ITERATIONS): Promise<EncryptedBlob> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, iterations)
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, enc.encode(json)))
  return { v: 1, kdf: 'PBKDF2-SHA256', iterations, salt: toB64(salt), iv: toB64(iv), data: toB64(ct) }
}

/** Throws if the password is wrong. */
export async function decryptJson(blob: EncryptedBlob, password: string): Promise<string> {
  const key = await deriveKey(password, fromB64(blob.salt), blob.iterations)
  return decryptWithKey(blob, key)
}

export async function decryptWithKey(blob: EncryptedBlob, key: CryptoKey): Promise<string> {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(blob.iv) as BufferSource }, key, fromB64(blob.data) as BufferSource)
  return dec.decode(pt)
}

export async function exportKeyB64(blob: EncryptedBlob, password: string): Promise<string> {
  const key = await deriveKey(password, fromB64(blob.salt), blob.iterations)
  return toB64(new Uint8Array(await crypto.subtle.exportKey('raw', key)))
}

export async function importKeyB64(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromB64(b64) as BufferSource, 'AES-GCM', false, ['decrypt'])
}

const WORDS = [
  'amber','maple','river','cedar','lotus','misty','harbor','pebble','sunrise','willow','canyon','bamboo',
  'cherry','falcon','garden','island','jasmine','lantern','meadow','orchid','pine','quartz','ripple','summit',
  'temple','valley','winter','yonder','zephyr','acorn','breeze','coral','dune','ember','fern','glacier',
  'heron','iris','juniper','koi','lagoon','moss','nectar','ocean','plum','raven','sage','tulip',
  'umber','violet','wren','yarrow','alpine','blossom','cobalt','dawn','echo','forest','granite','horizon'
]

/** Random 4-word passphrase. */
export function generatePassphrase(words = 4): string {
  const buf = crypto.getRandomValues(new Uint32Array(words))
  return Array.from(buf, (n) => WORDS[n % WORDS.length]).join('-')
}
