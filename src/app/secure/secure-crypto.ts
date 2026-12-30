import sodium from 'libsodium-wrappers-sumo';
import {
  CHUNK_SIZE,
  isSecureManifest,
  MANIFEST_KDF,
  MAX_PREVIEW,
  MAX_USER_SECRET_BYTES,
  SecureFile,
  SecureManifest,
} from './secure-types';

const encoder = new TextEncoder();

// Authenticate the same v2 bytes regardless of JSON whitespace or field order.
const AUTH_PREFIX = new Uint8Array([
  ...encoder.encode('SCP2'),
  MANIFEST_KDF.iterations,
  MANIFEST_KDF.memoryMiB,
]);

export interface TransferKeys {
  uuid: string;
  nameContext: Uint8Array;
  nameKey: Uint8Array;
  streamKey: Uint8Array;
}

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {

  const bytes = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));

  let offset = 0;

  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }

  return bytes;
}

function context(uuid: string, purpose: 'name' | 'wrap', ...parts: Uint8Array[]): Uint8Array {

  return join(encoder.encode(`snap-copy/v2/${uuid}/${purpose}`), AUTH_PREFIX, ...parts);
}

function deriveWrappingKey(userSecret: Uint8Array, salt: Uint8Array): Uint8Array {

  try {

    if (!userSecret.length || userSecret.length > MAX_USER_SECRET_BYTES) {
      throw new Error('Invalid user secret.');
    }

    return sodium.crypto_pwhash(
      32,
      userSecret,
      salt,
      MANIFEST_KDF.iterations,
      MANIFEST_KDF.memoryMiB * 1024 * 1024,
      sodium.crypto_pwhash_ALG_ARGON2ID13,
    );

  } finally {

    userSecret.fill(0);
  }
}

function deriveSubkeys(
  uuid: string,
  salt: Uint8Array,
  nonce: Uint8Array,
  wrappedTransferKey: Uint8Array,
  transferKey: Uint8Array,
): TransferKeys {

  return {
    uuid,
    nameContext: context(uuid, 'name', salt, nonce, wrappedTransferKey),
    nameKey: sodium.crypto_kdf_derive_from_key(32, 1, 'SnapCopy', transferKey),
    streamKey: sodium.crypto_kdf_derive_from_key(32, 2, 'SnapCopy', transferKey),
  };
}

export async function createKeys(uuid: string, userSecret: Uint8Array) {

  await sodium.ready;

  const salt = sodium.randombytes_buf(16);

  const nonce = sodium.randombytes_buf(24);

  const wrappingKey = deriveWrappingKey(userSecret, salt);

  const transferKey = sodium.randombytes_buf(32);

  try {

    const wrappedTransferKey = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
      transferKey,
      context(uuid, 'wrap', salt, nonce),
      null,
      nonce,
      wrappingKey,
    );

    const variant = sodium.base64_variants.URLSAFE_NO_PADDING;

    const manifest: SecureManifest = {
      version: 2,
      kdf: MANIFEST_KDF,
      salt: sodium.to_base64(salt, variant),
      nonce: sodium.to_base64(nonce, variant),
      wrappedTransferKey: sodium.to_base64(wrappedTransferKey, variant),
    };

    return { ...deriveSubkeys(uuid, salt, nonce, wrappedTransferKey, transferKey), manifest };

  } finally {

    sodium.memzero(transferKey);
    sodium.memzero(wrappingKey);
  }
}

function validateName(name: string) {

  if (
    !name ||
    name === '.' ||
    name === '..' ||
    name.includes('/') ||
    name.includes('\\') ||
    name.includes(String.fromCharCode(0))
  ) {
    throw new Error('Invalid filename.');
  }
}

export function encryptName(keys: TransferKeys, name: string) {

  validateName(name);

  const bytes = new Uint8Array(encoder.encode(name).buffer);

  const nonce = sodium.randombytes_buf(24);

  const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
    bytes,
    keys.nameContext,
    null,
    nonce,
    keys.nameKey,
  );

  return sodium.to_base64(join(nonce, ciphertext), sodium.base64_variants.URLSAFE_NO_PADDING);
}

export function decryptName(keys: TransferKeys, encryptedName: string) {

  if (!/^[A-Za-z0-9_-]{55,}$/.test(encryptedName)) {
    throw new Error('Invalid encrypted filename.');
  }

  const bytes = sodium.from_base64(encryptedName, sodium.base64_variants.URLSAFE_NO_PADDING);

  const plaintext = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
    null,
    bytes.subarray(24),
    keys.nameContext,
    bytes.subarray(0, 24),
    keys.nameKey,
  );

  const name = new TextDecoder('utf-8', { fatal: true }).decode(plaintext);

  validateName(name);

  return name;
}

export async function openManifest(uuid: string, userSecret: Uint8Array, manifest: unknown) {

  let wrappingKey: Uint8Array | undefined;
  let transferKey: Uint8Array | undefined;

  try {

    if (!isSecureManifest(manifest)) {
      throw new Error('Invalid encryption details.');
    }

    await sodium.ready;

    const variant = sodium.base64_variants.URLSAFE_NO_PADDING;

    const salt = sodium.from_base64(manifest.salt, variant);

    const nonce = sodium.from_base64(manifest.nonce, variant);

    const wrappedTransferKey = sodium.from_base64(manifest.wrappedTransferKey, variant);

    wrappingKey = deriveWrappingKey(userSecret, salt);
    transferKey = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
      null,
      wrappedTransferKey,
      context(uuid, 'wrap', salt, nonce),
      nonce,
      wrappingKey,
    );

    return deriveSubkeys(uuid, salt, nonce, wrappedTransferKey, transferKey);

  } finally {

    userSecret.fill(0);

    if (transferKey) {
      sodium.memzero(transferKey);
    }

    if (wrappingKey) {
      sodium.memzero(wrappingKey);
    }
  }
}

function objectContext(keys: TransferKeys, entry: SecureFile, preview: boolean): Uint8Array {

  const path = (preview ? 'preview/' : 'file/') + entry.encryptedName;

  return new Uint8Array(encoder.encode(`snap-copy/v2/${keys.uuid}/${path}`).buffer);
}

async function read(blob: Blob, offset: number, length: number): Promise<Uint8Array> {

  return new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
}

// Blob snapshots the view. Only a shared buffer needs a separate copy first.
function recordBlob(bytes: Uint8Array): Blob {

  const { buffer, byteOffset, byteLength } = bytes;

  const view =
    buffer instanceof ArrayBuffer
      ? new Uint8Array(buffer, byteOffset, byteLength)
      : Uint8Array.from(bytes);

  return new Blob([view]);
}

export async function encryptObject(
  keys: TransferKeys,
  entry: SecureFile,
  preview: boolean,
  source: Blob,
): Promise<Blob> {

  if (preview && source.size > MAX_PREVIEW) {
    throw new Error('Preview too large.');
  }

  const aad = objectContext(keys, entry, preview);

  const stream = sodium.crypto_secretstream_xchacha20poly1305_init_push(keys.streamKey);

  // Build a composite Blob incrementally instead of retaining a full second JS copy.
  const parts = [recordBlob(stream.header)];

  const count = Math.max(1, Math.ceil(source.size / CHUNK_SIZE));

  for (let index = 0; index < count; index++) {
    const chunk = await read(source, index * CHUNK_SIZE, CHUNK_SIZE);

    const tag =
      index === count - 1
        ? sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL
        : sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;

    const encrypted = sodium.crypto_secretstream_xchacha20poly1305_push(
      stream.state,
      chunk,
      aad,
      tag,
    );

    parts.push(recordBlob(encrypted));
  }

  return new Blob(parts, { type: 'application/octet-stream' });
}

export async function decryptObject(
  keys: TransferKeys,
  entry: SecureFile,
  preview: boolean,
  source: Blob,
  previewDeadline = Infinity,
): Promise<Blob> {

  const headerSize = sodium.crypto_secretstream_xchacha20poly1305_HEADERBYTES;

  const overhead = sodium.crypto_secretstream_xchacha20poly1305_ABYTES;

  const frame = CHUNK_SIZE + overhead;

  const size = source.size - headerSize;

  const count = Math.ceil(size / frame);

  const plaintextSize = size - count * overhead;

  if (
    size < overhead ||
    (preview ? plaintextSize > MAX_PREVIEW : plaintextSize !== entry.size) ||
    count !== Math.max(1, Math.ceil(plaintextSize / CHUNK_SIZE))
  ) {
    throw new Error('Invalid stream length.');
  }

  const aad = objectContext(keys, entry, preview);

  const state = sodium.crypto_secretstream_xchacha20poly1305_init_pull(
    await read(source, 0, headerSize),
    keys.streamKey,
  );

  const parts: Blob[] = [];

  for (let index = 0; index < count; index++) {
    const chunk = await read(source, headerSize + index * frame, frame);

    // The preview may have expired while the worker was busy or reading the Blob.
    if (preview && Date.now() >= previewDeadline) {
      throw new Error('Preview expired.');
    }

    const record = sodium.crypto_secretstream_xchacha20poly1305_pull(state, chunk, aad);

    const expected =
      index === count - 1
        ? sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL
        : sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;

    if (!record || record.tag !== expected) {
      throw new Error('Invalid stream record.');
    }

    parts.push(recordBlob(record.message));
  }

  return new Blob(parts, { type: preview ? 'image/webp' : 'application/octet-stream' });
}
