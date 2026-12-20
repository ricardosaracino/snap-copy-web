import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from './api-base-url';
import { SendSupportEmailRequest } from './api.models';
import { EmailApi } from './email-api';

describe('EmailApi', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  const message: SendSupportEmailRequest = {
    from: 'user+support@example.com',
    subject: 'Upload & download + café? #1',
    body: '  Hello <support> & thanks.\r\nSecond line: café ☕\n\tLast line.  ',
  };

  it('sends raw JSON only after subscription', async () => {
    const api = TestBed.inject(EmailApi);
    const http = TestBed.inject(HttpTestingController);
    const send = api.sendSupportEmail(message);
    http.expectNone(() => true);
    const result = firstValueFrom(send);
    const request = http.expectOne('/api/v2/mail');

    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(message);
    expect(request.request.serializeBody()).toBe(JSON.stringify(message));
    expect(request.request.detectContentTypeHeader()).toBe('application/json');
    expect(request.request.headers.has('Authorization')).toBe(false);
    expect(request.request.withCredentials).toBe(false);
    request.flush({ sent: true });
    await expect(result).resolves.toEqual({ sent: true });
  });

  it.each([
    ['/support-api/', '/support-api/mail'],
    ['https://example.com/api///', 'https://example.com/api/mail'],
    ['', '/mail'],
    ['/', '/mail'],
  ])('uses the configured base URL %j', async (baseUrl, url) => {
    TestBed.overrideProvider(API_BASE_URL, { useValue: baseUrl });
    const result = firstValueFrom(TestBed.inject(EmailApi).sendSupportEmail(message));
    TestBed.inject(HttpTestingController).expectOne(url).flush({ sent: true });
    await expect(result).resolves.toEqual({ sent: true });
  });

  it.each([400, 500, 502])('propagates HTTP %i without retrying', async (status) => {
    const http = TestBed.inject(HttpTestingController);
    const result = firstValueFrom(TestBed.inject(EmailApi).sendSupportEmail(message));
    const error = { statusCode: status, message: 'Unable to send support email' };
    const rejected = expect(result).rejects.toMatchObject({ status, error });

    http.expectOne('/api/v2/mail').flush(error, { status, statusText: 'Failure' });
    await rejected;
    http.expectNone('/api/v2/mail');
  });

  it('propagates a network failure', async () => {
    const result = firstValueFrom(TestBed.inject(EmailApi).sendSupportEmail(message));
    const rejected = expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v2/mail')
      .error(new ProgressEvent('error'));
    await rejected;
  });
});
