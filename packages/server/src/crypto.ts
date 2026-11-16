import {
  base64ToBytes,
  bytesToBase64,
  hex,
  utf8,
} from "@opendevsociety/sendpool-core";

const PREFIX = "v1";

export async function encryptString(
  secret: string,
  plaintext: string,
): Promise<string> {
  const key = await aesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, utf8(plaintext)),
  );
  return `${PREFIX}.${bytesToBase64(iv)}.${bytesToBase64(cipher)}`;
}

export async function decryptString(
  secret: string,
  payload: string,
): Promise<string> {
  const [version, iv, cipher] = payload.split(".");
  if (version !== PREFIX || !iv || !cipher)
    throw new Error("Unknown secret encoding.");
  try {
    const key = await aesKey(secret);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(iv) },
      key,
      base64ToBytes(cipher),
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error(
      "Could not decrypt provider secrets. SENDPOOL_SECRET does not match the key that encrypted them.",
    );
  }
}

export async function hmacSha256Hex(
  secret: string,
  value: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, utf8(value)));
}

async function aesKey(secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", utf8(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
