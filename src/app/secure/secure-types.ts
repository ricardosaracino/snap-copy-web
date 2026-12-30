export const CHUNK_SIZE = 1_048_576;

export const MAX_PREVIEW = 1_048_576;

export const MANIFEST_KDF = { algorithm: 'Argon2id', iterations: 2, memoryMiB: 64 } as const;

export const MIN_USER_SECRET_LENGTH = 4;

export const MAX_USER_SECRET_BYTES = 1024;

const STREAM_HEADER_BYTES = 24;

const RECORD_TAG_BYTES = 17;

// An empty file still has one authenticated final record.
export function encryptedSize(size: number): number {

  return STREAM_HEADER_BYTES + size + Math.max(1, Math.ceil(size / CHUNK_SIZE)) * RECORD_TAG_BYTES;
}

export function originalSize(bytes: number): number {

  const records = Math.ceil((bytes - STREAM_HEADER_BYTES) / (CHUNK_SIZE + RECORD_TAG_BYTES));

  const size = bytes - STREAM_HEADER_BYTES - records * RECORD_TAG_BYTES;

  if (size < 0 || encryptedSize(size) !== bytes) {
    throw new Error('Invalid encrypted file size.');
  }

  return size;
}

export interface SecureManifest {
  version: 2;
  kdf: typeof MANIFEST_KDF;
  salt: string;
  nonce: string;
  wrappedTransferKey: string;
}

export function isSecureManifest(value: unknown): value is SecureManifest {

  if (!value || typeof value !== 'object' || Object.keys(value).length !== 5) {
    return false;
  }

  const { version, kdf, salt, nonce, wrappedTransferKey } = value as Partial<SecureManifest>;

  return (
    version === 2 &&
    typeof kdf === 'object' &&
    kdf !== null &&
    Object.keys(kdf).length === 3 &&
    kdf.algorithm === MANIFEST_KDF.algorithm &&
    kdf.iterations === MANIFEST_KDF.iterations &&
    kdf.memoryMiB === MANIFEST_KDF.memoryMiB &&
    typeof salt === 'string' &&
    /^[A-Za-z0-9_-]{21}[AQgw]$/.test(salt) &&
    typeof nonce === 'string' &&
    /^[A-Za-z0-9_-]{32}$/.test(nonce) &&
    typeof wrappedTransferKey === 'string' &&
    /^[A-Za-z0-9_-]{64}$/.test(wrappedTransferKey)
  );
}

export interface SecureFile {
  encryptedName: string;
  size: number;
}

interface EncryptedUpload {
  entry: SecureFile;
  original: Blob;
  preview?: Blob;
}

export interface CryptoJobs {
  create: { input: { userSecret: Uint8Array<ArrayBuffer> }; output: SecureManifest };
  unlock: {
    input: { userSecret: Uint8Array<ArrayBuffer>; manifest: SecureManifest };
    output: null;
  };
  names: { input: { encryptedNames: string[] }; output: string[] };
  encrypt: { input: { file: File }; output: EncryptedUpload };
  decrypt: {
    input: { entry: SecureFile; bytes: Blob } & (
      { preview: false } | { preview: true; deadline: number }
    );
    output: Blob;
  };
}

export type CryptoRequest = {
  [K in keyof CryptoJobs]: { id: number; uuid: string; op: K; data: CryptoJobs[K]['input'] };
}[keyof CryptoJobs];

const secretEncoder = new TextEncoder();

// The UI calls the user's input a transfer key. The worker generates a separate random transferKey.
export function encodeUserSecret(userSecret: string): Uint8Array<ArrayBuffer> {

  const normalized = userSecret.normalize('NFC');

  // libsodium checks the local Uint8Array type. Reuse the buffer even across JS realms.
  const bytes = new Uint8Array(secretEncoder.encode(normalized).buffer);

  if (
    bytes.length > MAX_USER_SECRET_BYTES ||
    [...normalized.trim()].length < MIN_USER_SECRET_LENGTH
  ) {
    bytes.fill(0);

    throw new Error('Invalid user secret length.');
  }

  return bytes;
}
