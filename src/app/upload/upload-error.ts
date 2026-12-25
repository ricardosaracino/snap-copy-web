import { HttpErrorResponse } from '@angular/common/http';
import type { PublicEnvironment } from '../api/environment-api';

type UploadError = { status: 'rejected'; message: string } | { status: 'failed'; message?: string };

const unavailable = 'This transfer is unavailable. Start a new transfer.';

const busy = 'The server is busy. Try again in a moment.';

const timedOut = 'The upload timed out. Select Retry Upload.';

// The HTTP status alone determines whether the file stays in the retry queue.
const errors: Partial<Record<number, UploadError>> = {
  0: {
    status: 'failed',
    message: 'No response received. Check your connection and select Retry Upload.',
  },
  400: { status: 'rejected', message: 'Check the file and its name, then try again.' },
  401: { status: 'failed', message: unavailable },
  403: { status: 'failed', message: unavailable },
  404: { status: 'failed', message: unavailable },
  408: { status: 'failed', message: timedOut },
  413: { status: 'rejected', message: 'This upload exceeds a file, transfer, or storage limit.' },
  415: { status: 'rejected', message: 'This upload format isn’t supported.' },
  422: { status: 'rejected', message: 'The server couldn’t process this file.' },
  429: { status: 'failed', message: busy },
  500: { status: 'failed', message: 'The server can’t save files right now. Try again later.' },
  502: { status: 'failed', message: 'The upload service is unavailable. Try again later.' },
  503: { status: 'failed', message: busy },
  504: { status: 'failed', message: timedOut },
};

// Avoid rounding a limit up or down. Use exact bytes for nonstandard sizes.
function formatLimit(bytes: number): string {

  for (const [size, unit] of [
    [1024 ** 3, 'GiB'],
    [1_000_000_000, 'GB'],
    [1024 ** 2, 'MiB'],
    [1_000_000, 'MB'],
    [1024, 'KiB'],
    [1000, 'kB'],
  ] as const) {
    if (bytes % size === 0) {
      return `${bytes / size} ${unit}`;
    }
  }

  return bytes === 1 ? '1 byte' : `${bytes.toLocaleString('en-US')} bytes`;
}

export function sizeLimitMessage(
  code: 'FILE_TOO_LARGE' | 'TRANSFER_TOO_LARGE',
  environment: PublicEnvironment,
): string {

  return code === 'FILE_TOO_LARGE'
    ? `File exceeds the maximum size of ${formatLimit(environment.maxFileBytes)}.`
    : `Transfer exceeds the maximum size of ${formatLimit(environment.maxTransferBytes)}.`;
}

function environmentMessage(
  status: number,
  body: unknown,
  environment: PublicEnvironment,
): string | undefined {

  if (!body || typeof body !== 'object' || !('code' in body)) {
    return;
  }

  if (status === 400 && body.code === 'FILENAME_TOO_LONG') {
    return 'The filename is too long. Shorten it and choose the file again.';
  }

  if (status === 503) {
    if (body.code === 'UPLOAD_LIMIT_REACHED') {
      return 'Too many uploads are in progress. Try again later.';
    }

    if (body.code === 'TRANSFER_LIMIT_REACHED') {
      return 'Too many transfers are active. Try again later.';
    }
  }

  if (status === 413) {
    switch (body.code) {
      case 'FILE_TOO_LARGE':
      case 'TRANSFER_TOO_LARGE':
        return sizeLimitMessage(body.code, environment);
      case 'FILE_COUNT_EXCEEDED': {
        const count = environment.maxFilesPerTransfer;

        return `A transfer can contain up to ${count.toLocaleString('en-US')} ${count === 1 ? 'file' : 'files'}.`;
      }
      case 'STORAGE_FULL':
        return 'Server storage is full. Try again later.';
    }
  }

  return undefined;
}

export function uploadError(error: unknown, environment?: PublicEnvironment | null): UploadError {

  if (!(error instanceof HttpErrorResponse)) {
    return { status: 'failed' };
  }

  const result = errors[error.status] ?? { status: 'failed' };

  const message = environment && environmentMessage(error.status, error.error, environment);

  return message ? { ...result, message } : result;
}
