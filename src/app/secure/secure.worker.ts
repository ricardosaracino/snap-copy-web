import {
  createKeys,
  decryptName,
  decryptObject,
  encryptName,
  encryptObject,
  openManifest,
  TransferKeys,
} from './secure-crypto';
import { CryptoRequest, MAX_PREVIEW, SecureFile } from './secure-types';

// One worker belongs to one unlock attempt. Termination discards its keys and WASM heap.
let keys: TransferKeys | undefined;

async function previewFor(file: File): Promise<Blob | undefined> {

  if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(file.type)) {
    return;
  }

  let bitmap: ImageBitmap | undefined;

  try {

    bitmap = await createImageBitmap(file);

    const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));

    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale)),
    );

    const ctx = canvas.getContext('2d');

    if (!ctx) {
      return;
    }

    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });

    return blob.type === 'image/webp' && blob.size <= MAX_PREVIEW ? blob : undefined;

  } catch {

    // The original remains downloadable even without a local decoder or canvas.
    return;

  } finally {

    bitmap?.close();
  }
}

async function processJob(request: CryptoRequest) {

  const { uuid, op, data } = request;

  if (op === 'create') {
    const created = await createKeys(uuid, data.userSecret);

    keys = created;

    return created.manifest;
  }

  if (op === 'unlock') {
    keys = await openManifest(uuid, data.userSecret, data.manifest);

    return null;
  }

  if (!keys || keys.uuid !== uuid) {
    throw new Error('Locked.');
  }

  if (op === 'names') {
    const session = keys;

    return data.tokens.map((token) => decryptName(session, token));
  }

  if (op === 'decrypt') {
    return decryptObject(
      keys,
      data.entry,
      data.preview,
      data.bytes,
      data.preview ? data.deadline : undefined,
    );
  }

  const { file } = data;

  const encFilename = encryptName(keys, file.name);

  const image = await previewFor(file);

  const entry: SecureFile = {
    encFilename,
    name: file.name,
    size: file.size,
    preview: !!image,
  };

  const original = await encryptObject(keys, entry, false, file);

  const preview = image ? await encryptObject(keys, entry, true, image) : undefined;

  return { entry, original, preview };
}

self.onmessage = async ({ data }: MessageEvent<CryptoRequest>) => {

  try {

    const result = await processJob(data);

    self.postMessage({ id: data.id, result });

  } catch {

    self.postMessage({ id: data.id, failed: true });
  }
};
