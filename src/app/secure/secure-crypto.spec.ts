import { manifestFixture } from '../api/test/manifest';
import { fileUuid } from '../api/test/sender';
import {
  createKeys,
  decryptName,
  decryptObject,
  encryptName,
  encryptObject,
  openManifest,
} from './secure-crypto';
import { CHUNK_SIZE, encodeUserSecret, encryptedSize, originalSize, SecureFile } from './secure-types';

const uuid = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const filename = 'résumé 北.txt';
const file = {
  uuid: fileUuid(1),
  encryptedName: 'CwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLIyUgTT5AzfxUo55ridBc7A3POpsEoIBPjx1QWZ6KW38',
  size: 0,
} satisfies SecureFile & { uuid: string };
const fixtureUserSecret = () => encodeUserSecret('fixture words for café');

// The original libsodium test vector uses fixed keys and nonces.
const emptyObject = 'B4DBgYzn0WK6OeuQb3UwzEGznEdG42eQr/ikJEaEd+9iNqMKRo2VSCM=';

function bytes(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

describe('Secure Share v2', () => {
  it.each([0, 1, CHUNK_SIZE - 1, CHUNK_SIZE, CHUNK_SIZE + 1, 2 * CHUNK_SIZE])(
    'recovers the original size of a %i-byte file from the encrypted listing',
    (size) => {
      expect(originalSize(encryptedSize(size))).toBe(size);
    },
  );

  it('rejects stored sizes that cannot contain complete records', () => {
    expect(() => originalSize(encryptedSize(0) - 1)).toThrow();
    expect(() => originalSize(encryptedSize(CHUNK_SIZE) + 1)).toThrow();
  });

  it('opens the JSON manifest with NFC and authenticates the filename and empty final record', async () => {
    const userSecret = encodeUserSecret('fixture words for cafe\u0301');
    const keys = await openManifest(uuid, userSecret, manifestFixture);
    expect(userSecret.every((value) => value === 0)).toBe(true);
    expect(decryptName(keys, file.encryptedName)).toBe(filename);
    const publication = { ...file, uuid: other };
    const blob = await decryptObject(keys, publication, false, new Blob([bytes(emptyObject)]));
    expect(blob.size).toBe(0);
    expect(blob.type).toBe('application/octet-stream');
  });

  it('keeps filenames out of the JSON manifest and authenticates each independently', async () => {
    const first = await createKeys(uuid, fixtureUserSecret());
    const second = await createKeys(uuid, fixtureUserSecret());
    expect(first.manifest).toEqual({
      version: 2,
      kdf: { algorithm: 'Argon2id', iterations: 2, memoryMiB: 64 },
      salt: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
      nonce: expect.stringMatching(/^[A-Za-z0-9_-]{32}$/),
      wrappedTransferKey: expect.stringMatching(/^[A-Za-z0-9_-]{64}$/),
    });
    expect(first.manifest.salt).not.toBe(second.manifest.salt);
    const encryptedName = encryptName(first, filename);
    expect(encryptedName).not.toBe(encryptName(first, filename));
    expect(encryptedName).toMatch(/^[A-Za-z0-9_-]+$/);
    const opened = await openManifest(uuid, fixtureUserSecret(), JSON.parse(JSON.stringify(first.manifest)));
    expect(decryptName(opened, encryptedName)).toBe(filename);
    expect(opened.nameKey).not.toEqual(opened.streamKey);
    expect(() => decryptName(second, encryptedName)).toThrow();
    expect(() => decryptName(first, (encryptedName[0] === 'A' ? 'B' : 'A') + encryptedName.slice(1))).toThrow();
    expect(() => encryptName(first, '../outside')).toThrow();
    expect(encryptName(first, 'x'.repeat(151))).toHaveLength(255);
    const longName = 'é'.repeat(76);
    expect(decryptName(opened, encryptName(first, longName))).toBe(longName);
  });

  it('rejects wrong credentials, another UUID and corrupt or unsupported manifests', async () => {
    await expect(openManifest(uuid, encodeUserSecret('wrong key'), manifestFixture)).rejects.toThrow();
    await expect(openManifest(other, fixtureUserSecret(), manifestFixture)).rejects.toThrow();
    for (const field of ['salt', 'nonce', 'wrappedTransferKey'] as const) {
      const changed = { ...manifestFixture, [field]: 'A' + manifestFixture[field].slice(1) };
      await expect(openManifest(uuid, fixtureUserSecret(), changed)).rejects.toThrow();
    }
    const secret = fixtureUserSecret();
    await expect(openManifest(uuid, secret, { ...manifestFixture, version: 3 })).rejects.toThrow();
    expect(secret.every(value => value === 0)).toBe(true);
  });

  it('applies the length limits after normalization', async () => {
    const keys = await createKeys(uuid, encodeUserSecret('1234'));
    const opened = await openManifest(uuid, encodeUserSecret('1234'), keys.manifest);
    expect(opened.nameKey).toEqual(keys.nameKey);
    expect(() => encodeUserSecret('123')).toThrow();
    expect(() => encodeUserSecret(' 123 ')).toThrow();
    expect(() => encodeUserSecret('abe\u0301')).toThrow();
    expect(() => encodeUserSecret('abc北')).not.toThrow();
    expect(() => encodeUserSecret('北'.repeat(500))).toThrow();
  });

  it('requires the UUID, object, purpose and final record before releasing a Blob', async () => {
    const keys = await createKeys(uuid, fixtureUserSecret());
    const entry = { ...file, size: CHUNK_SIZE + 1 };
    const payload = new Uint8Array(entry.size);
    payload[0] = 1;
    payload[CHUNK_SIZE - 1] = 2;
    payload[CHUNK_SIZE] = 3;
    const source = new Blob([payload]);
    const encrypted = await encryptObject(keys, entry, false, source);
    expect(encrypted.size).toBe(encryptedSize(entry.size));
    const replacement = { ...entry, uuid: other };
    const opened = await decryptObject(keys, replacement, false, encrypted);
    expect(opened.size).toBe(entry.size);
    const restored = new Uint8Array(await opened.arrayBuffer());
    expect(restored.every((byte, index) => byte === payload[index])).toBe(true);
    await expect(
      decryptObject({ ...keys, uuid: other }, entry, false, encrypted),
    ).rejects.toThrow();
    await expect(decryptObject(keys, { ...entry, encryptedName: uuid }, false, encrypted)).rejects.toThrow();
    const truncated = encrypted.slice(0, encrypted.size - 18);
    await expect(
      decryptObject(keys, { ...entry, size: CHUNK_SIZE }, false, truncated),
    ).rejects.toThrow();
    const extra = new Blob([encrypted, 'x']);
    await expect(decryptObject(keys, entry, false, extra)).rejects.toThrow();
    const altered = new Uint8Array(await encrypted.arrayBuffer());
    altered[30] ^= 1;
    await expect(decryptObject(keys, entry, false, new Blob([altered]))).rejects.toThrow();
    const exact = { ...file, size: CHUNK_SIZE };
    const preview = await encryptObject(keys, exact, true, source.slice(0, exact.size));
    const published = { ...exact, uuid: other };
    expect((await decryptObject(keys, published, true, preview)).size).toBe(exact.size);
    await expect(
      decryptObject(keys, { ...exact, encryptedName: other }, true, preview),
    ).rejects.toThrow();
    await expect(decryptObject(keys, exact, true, preview, Date.now())).rejects.toThrow('Preview expired.');
    await expect(decryptObject(keys, exact, false, preview)).rejects.toThrow();
  });
});
