import { HttpErrorResponse } from '@angular/common/http';
import { uploadError } from './upload-error';

describe('uploadError', () => {
  it.each([400, 413, 415, 422])('rejects HTTP %i without reading the error body', (status) => {
    const response = new HttpErrorResponse({ status, error: { message: 'Private server details' } });
    const result = uploadError(response);
    expect(result.status).toBe('rejected');
    expect(result.message).toBeTruthy();
    expect(result.message).not.toContain('Private server details');
  });

  it.each([401, 403, 404])('explains unavailable transfers for HTTP %i', (status) => {
    expect(uploadError(new HttpErrorResponse({ status }))).toEqual({
      status: 'failed',
      message: 'This transfer is unavailable. Start a new transfer.',
    });
  });

  it.each([
    [0, 'No response received. Check your connection and select Retry.'],
    [408, 'The upload timed out. Select Retry.'],
    [502, 'The upload service is unavailable. Try again later.'],
    [504, 'The upload timed out. Select Retry.'],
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
