/** An opaque, unpadded Base64URL filename token returned by the API. */
export type EncodedFilename = string;

export function isEncodedFilename(value: unknown): value is EncodedFilename {

  return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value);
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

export interface UploadFileResponse {
  encFilename: EncodedFilename;
  filename: string;
}

export interface FileListItem {
  encFilename: EncodedFilename;
  filename: string;

  /** Stored bytes on the wire. Secure listings include encryption overhead. */
  size: number;

  /** A missing or invalid deadline makes only this file unavailable. */
  expiresAt?: string;
  thumbnailUrl: string | null;
  thumbnailLargeUrl: string | null;
}

export interface ListFilesResponse {
  files: FileListItem[];
}

// Both modes use tokens for row identity and requests. Quotas belong to the API.
export function readFileList(response: ListFilesResponse): ListFilesResponse {

  if (!Array.isArray(response?.files)) {
    throw new Error('Missing file list.');
  }

  const tokens = new Set<EncodedFilename>();

  const files = response.files.map((file) => {

    if (
      !isEncodedFilename(file?.encFilename) ||
      tokens.has(file.encFilename) ||
      typeof file.filename !== 'string' ||
      !file.filename ||
      !Number.isSafeInteger(file.size) ||
      file.size < 0 ||
      (file.thumbnailUrl != null && typeof file.thumbnailUrl !== 'string') ||
      (file.thumbnailLargeUrl != null && typeof file.thumbnailLargeUrl !== 'string')
    ) {
      throw new Error('Invalid file metadata.');
    }

    tokens.add(file.encFilename);

    return typeof file.expiresAt === 'string' && Number.isFinite(Date.parse(file.expiresAt))
      ? file
      : { ...file, expiresAt: undefined };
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
