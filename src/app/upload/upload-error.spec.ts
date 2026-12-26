import { HttpErrorResponse } from '@angular/common/http';
import { environmentFixture } from '../api/test/environment';
import { uploadError } from './upload-error';

describe('uploadError', () => {
  it.each([400, 413, 415, 422])('rejects HTTP %i without displaying server text', (status) => {
    const response = new HttpErrorResponse({ status, error: { message: 'Private server details' } });
    const result = uploadError(response);
    expect(result.status).toBe('rejected');
    expect(result.message).toBeTruthy();
    expect(result.message).not.toContain('Private server details');
  });

  it.each([
    [400, 'FILENAME_TOO_LONG', 'The filename is too long. Shorten it and choose the file again.'],
    [413, 'FILE_TOO_LARGE', 'File exceeds the maximum size of 25 MB.'],
    [413, 'TRANSFER_TOO_LARGE', 'Transfer exceeds the maximum size of 512 MiB.'],
    [413, 'FILE_COUNT_EXCEEDED', 'A transfer can contain up to 12 files.'],
    [413, 'STORAGE_FULL', 'Server storage is full. Try again later.'],
    [503, 'UPLOAD_LIMIT_REACHED', 'Too many uploads are in progress. Try again later.'],
    [503, 'TRANSFER_LIMIT_REACHED', 'Too many transfers are active. Try again later.'],
  ] as const)('uses %s %s only with settings and preserves retry behavior', (status, code, message) => {
    const response = new HttpErrorResponse({ status, error: { code, message: 'private' } });
    const fallback = uploadError(new HttpErrorResponse({ status }));
    expect(uploadError(response, environmentFixture)).toEqual({ ...fallback, message });
    expect(uploadError(response, null)).toEqual(fallback);
  });

  it.each([
    null,
    'proxy error',
    { code: 'UNKNOWN' },
    { code: 'UPLOAD_LIMIT_REACHED' },
    { code: 413 },
    { message: 'FILE_TOO_LARGE' },
  ])('falls back to the HTTP status for unexpected 413 bodies %j', (error) => {
    const response = new HttpErrorResponse({ status: 413, error });
    expect(uploadError(response, environmentFixture)).toEqual(uploadError(response));
  });

  it.each([
    [100_000_000, '100 MB'],
    [1024 ** 3, '1 GiB'],
    [1_234_567, '1,234,567 bytes'],
    [1, '1 byte'],
  ] as const)('displays the exact configured byte limit %i', (maxFileBytes, size) => {
    const response = new HttpErrorResponse({ status: 413, error: { code: 'FILE_TOO_LARGE' } });
    expect(uploadError(response, { ...environmentFixture, maxFileBytes }).message)
      .toBe(`File exceeds the maximum size of ${size}.`);
  });

  it.each([401, 403, 404])('explains unavailable transfers for HTTP %i', (status) => {
    expect(uploadError(new HttpErrorResponse({ status }))).toEqual({
      status: 'failed',
      message: 'This transfer is unavailable. Start a new transfer.',
    });
  });

  it.each([
    [0, 'No response received. Check your connection and select Retry upload.'],
    [408, 'The upload timed out. Select Retry upload.'],
    [502, 'The upload service is unavailable. Try again later.'],
    [504, 'The upload timed out. Select Retry upload.'],
  ] as const)('keeps transport failures retryable for status %i', (status, message) => {
    const response = new HttpErrorResponse({ status, error: { statusCode: 413 } });
    expect(uploadError(response)).toEqual({ status: 'failed', message });
  });

  it('uses the retry fallback for unknown statuses and non-HTTP failures', () => {
    expect(uploadError(new HttpErrorResponse({ status: 599, error: 'Not Found' }))).toEqual({
      status: 'failed',
    });
    expect(uploadError(new Error('Bad request'))).toEqual({ status: 'failed' });
  });
});
