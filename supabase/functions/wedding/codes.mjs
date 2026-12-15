import { ApiError } from './domain.mjs';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const bytes = (value) => Uint8Array.from(value.match(/../g), (pair) => Number.parseInt(pair, 16));

export async function codeHash(code) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(code))));
}

export function invitationCodes(secret) {
  let key;
  function encryptionKey() {
    if (!/^[0-9a-f]{64}$/i.test(secret ?? '')) {
      throw new ApiError(503, 'Invitation code printing is unavailable until the server encryption key is configured.');
    }
    key ??= crypto.subtle.importKey('raw', bytes(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
    return key;
  }

  return {
    async seal(code, digest) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = await crypto.subtle.encrypt({
        name: 'AES-GCM', iv, additionalData: encoder.encode(digest),
      }, await encryptionKey(), encoder.encode(code));
      return hex(iv) + '.' + hex(new Uint8Array(encrypted));
    },
    async open(stored, digest) {
      const [iv, encrypted] = stored.split('.');
      const activeKey = await encryptionKey();
      try {
        const result = await crypto.subtle.decrypt({
          name: 'AES-GCM', iv: bytes(iv), additionalData: encoder.encode(digest),
        }, activeKey, bytes(encrypted));
        return decoder.decode(result);
      } catch {
        throw new ApiError(503, 'The stored code could not be opened. Check the server encryption key.');
      }
    },
  };
}
