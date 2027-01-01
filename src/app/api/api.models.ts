import { MAX, NIL, validate } from 'uuid';
import type { SecureManifest } from '../secure/secure-types';

/** Write tokens and event tickets use the same unpadded Base64URL format. */
export function isGrant(value: unknown): value is string {

  return typeof value === 'string' && /^[\w-]{43}$/.test(value);
}

export function isTransferId(value: unknown): value is string {

  return typeof value === 'string' && validate(value) && value[14] === '4';
}

export interface DeliveryGrant {
  receiptToken: string;
  recoveryToken: string;
}

export interface SenderGrant extends DeliveryGrant {
  writeToken: string;
}

export interface SenderStatus {
  files: FileResponse[];
  receipts: { uuid: string; savedAt: string; burned: boolean }[];
  expiresAt: string;
  manifest?: SecureManifest;
}

export interface DeliveryClaim {
  claimToken: string;
  burn: boolean;
}

export function readSenderGrant(value: Partial<SenderGrant> | null): SenderGrant {

  const { receiptToken, recoveryToken, writeToken } = value ?? {};

  if (
    !isGrant(receiptToken) ||
    !isGrant(recoveryToken) ||
    !isGrant(writeToken) ||
    new Set([receiptToken, recoveryToken, writeToken]).size !== 3
  ) {
    throw new Error('Invalid sender grant.');
  }

  return { receiptToken, recoveryToken, writeToken };
}

export interface TransferGrant extends SenderGrant {
  expiresAt: string;
}

export interface UploadPayload {
  filename: string;
  file: Blob;
  thumbnail?: Blob;
}

/** A saved file, returned by an upload or as one entry in a listing. */
export interface FileResponse {
  burn: boolean;
  uuid: string;
  filename: string;

  /** Stored bytes on the wire, including encryption overhead for Secure Share. */
  size: number;
  expiresAt: string;
  thumbnailUrl: string | null;
  thumbnailLargeUrl: string | null;
}

export interface ListFilesResponse {
  receipts: boolean;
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

  if (typeof response.burn !== 'boolean') {
    throw new Error('Invalid burn setting.');
  }

  if (
    !Number.isSafeInteger(response.size) ||
    response.size < 0 ||
    (response.thumbnailUrl !== null && typeof response.thumbnailUrl !== 'string') ||
    (response.thumbnailLargeUrl !== null && typeof response.thumbnailLargeUrl !== 'string')
  ) {
    throw new Error('Invalid file metadata.');
  }

  return uuid === response.uuid ? response : { ...response, uuid };
}

export function readFileList(response: ListFilesResponse): ListFilesResponse {

  if (typeof response?.receipts !== 'boolean') {
    throw new Error('Invalid file listing.');
  }

  return { files: readFiles(response.files), receipts: response.receipts };
}

function readFiles(entries: FileResponse[]): FileResponse[] {

  if (!Array.isArray(entries)) {
    throw new Error('Missing file list.');
  }

  const seen = new Set<string>();

  return entries.map((entry) => {

    const file = readFile(entry);

    if (seen.has(file.uuid)) {
      throw new Error('Duplicate file UUID.');
    }

    seen.add(file.uuid);

    return file;
  });
}

export function readSenderStatus(value: SenderStatus): SenderStatus {

  const files = readFiles(value.files);

  if (!readFileExpiry(value.expiresAt) || !Array.isArray(value.receipts)) {
    throw new Error('Invalid sender status.');
  }

  const receipts = value.receipts.map(({ uuid, burned, savedAt }) => {

    if (typeof burned !== 'boolean' || !readFileExpiry(savedAt)) {
      throw new Error('Invalid download receipt.');
    }

    return { uuid: readFileUuid(uuid), burned, savedAt };
  });

  return { ...value, files, receipts };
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
