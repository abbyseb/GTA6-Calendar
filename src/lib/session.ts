// Sealed cookies: JSON encrypted with AES-GCM under a key derived from AUTH_SECRET.
// The browser can hold the session but can neither read nor change it.

const enc = new TextEncoder();
const dec = new TextDecoder();

async function keyFrom(secret: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function toB64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.from(s, "base64url"));
}

export async function seal(value: unknown, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFrom(secret), enc.encode(JSON.stringify(value)));
  return `${toB64url(iv)}.${toB64url(new Uint8Array(data))}`;
}

/** Returns null for a missing, tampered or undecryptable value. */
export async function unseal(sealed: string | undefined, secret: string): Promise<unknown> {
  if (!sealed) return null;
  const [iv, data] = sealed.split(".");
  if (!iv || !data) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv) }, await keyFrom(secret), fromB64url(data));
    return JSON.parse(dec.decode(plain));
  } catch {
    return null;
  }
}

export function randomToken(bytes = 32): string {
  return toB64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256B64url(s: string): Promise<string> {
  return toB64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
}
