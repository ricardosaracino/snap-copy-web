/** An opaque, unpadded Base64URL file identifier returned by the API. */
export type Slug = string;

export function isSlug(value: unknown): value is Slug {

  return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value);
}

/** Write tokens and event tickets use the same unpadded Base64URL format. */
export function isGrant(value: unknown): value is string {

  return typeof value === 'string' && /^[\w-]{43}$/.test(value);
}

export function isTransferId(value: unknown): value is string {

  return (
    typeof value === 'string' &&
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value)
  );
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
  slug: Slug;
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

// Both modes use slugs for row identity and requests. Quotas belong to the API.
export function readFileList(response: ListFilesResponse): ListFilesResponse {

  if (!Array.isArray(response?.files)) {
    throw new Error('Missing file list.');
  }

  const slugs = new Set<Slug>();

  for (const file of response.files) {
    if (
      !isSlug(file?.slug) ||
      slugs.has(file.slug) ||
      typeof file.filename !== 'string' ||
      !file.filename ||
      !Number.isSafeInteger(file.size) ||
      file.size < 0 ||
      (file.thumbnailUrl != null && typeof file.thumbnailUrl !== 'string') ||
      (file.thumbnailLargeUrl != null && typeof file.thumbnailLargeUrl !== 'string')
    ) {
      throw new Error('Invalid file metadata.');
    }

    slugs.add(file.slug);
  }

  return response;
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
