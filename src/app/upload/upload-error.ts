import { HttpErrorResponse } from '@angular/common/http';

type UploadError = { status: 'rejected'; message: string } | { status: 'failed'; message?: string };

const unavailable = 'This transfer is unavailable. Start a new transfer.';

const busy = 'The server is busy. Try again in a moment.';

const timedOut = 'The upload timed out. Select Retry.';

// A single status can cover several limits. Keep the explanation independent of the response body.
const errors: Partial<Record<number, UploadError>> = {
  0: { status: 'failed', message: 'No response received. Check your connection and select Retry.' },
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

export function uploadError(error: unknown): UploadError {

  const result = error instanceof HttpErrorResponse ? errors[error.status] : undefined;

  return result ?? { status: 'failed' };
}
