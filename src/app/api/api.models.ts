import { MAX, NIL, validate } from 'uuid';

/** Write tokens and event tickets use the same unpadded Base64URL format. */
export function isGrant(value: unknown): value is string {

  return typeof value === 'string' && /^[\w-]{43}$/.test(value);
}

export function isTransferId(value: unknown): value is string {

  return typeof value === 'string' && validate(value) && value[14] === '4';
}

export interface TransferGrant {
  expiresAt: string;
  writeToken: string;
}

export interface UploadPayload {
  filename: string;
  file: Blob;
  thumbnail?: Blob;
}

/** A saved file, returned by an upload or as one entry in a listing. */
export interface FileResponse {
  uuid: string;
  filename: string;

  /** Stored bytes on the wire, including encryption overhead for Secure Share. */
  size: number;
  expiresAt: string;
  thumbnailUrl: string | null;
  thumbnailLargeUrl: string | null;
}

export interface ListFilesResponse {
  files: FileResponse[];
}

export function readFileExpiry(value: unknown): string | undefined {

  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : undefined;
}

/** Normalize case once so one publication cannot appear under two different keys. */
export function readFileUuid(value: unknown): string {

  const uuid = typeof value === 'string' ? value.toLowerCase() : '';

  if (!validate(uuid) || uuid === NIL || uuid === MAX) {
    throw new Error('Invalid file UUID.');
  }

  return uuid;
}

export function readFile(response: FileResponse | null): FileResponse {

  const uuid = readFileUuid(response?.uuid);

  if (typeof response?.filename !== 'string' || !response.filename) {
    throw new Error('Invalid file name.');
  }

  return uuid === response.uuid ? response : { ...response, uuid };
}

export function readFileList(response: ListFilesResponse): ListFilesResponse {

  if (!Array.isArray(response?.files)) {
    throw new Error('Missing file list.');
  }

  const seen = new Set<string>();

  const files = response.files.map((entry) => {

    const file = readFile(entry);

    if (
      seen.has(file.uuid) ||
      !Number.isSafeInteger(file.size) ||
      file.size < 0 ||
      (file.thumbnailUrl != null && typeof file.thumbnailUrl !== 'string') ||
      (file.thumbnailLargeUrl != null && typeof file.thumbnailLargeUrl !== 'string')
    ) {
      throw new Error('Invalid file metadata.');
    }

    seen.add(file.uuid);

    return file;
  });

  return { files };
}

export interface SendSupportEmailRequest {
  /** The user's reply address; the server controls the sender and recipient. */
  from: string;
  subject: string;

  /** Raw text, including its original whitespace and line breaks. */
  body: string;
}

export interface SendSupportEmailResponse {
  /** Mailtrap accepted the message. This does not confirm inbox delivery. */
  sent: true;
}
