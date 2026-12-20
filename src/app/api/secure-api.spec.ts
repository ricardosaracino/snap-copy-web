import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { SecureApi } from './secure-api';
import { manifestFixture } from './test/manifest';

describe('SecureApi', () => {
  const url = '/api/v2/secure/manifest/group%2Fone';
  let api: SecureApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), SecureApi],
    });
    api = TestBed.inject(SecureApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('reads a manifest without credentials or a worker', async () => {
    const result = firstValueFrom(api.getManifest('group/one'));
    const request = http.expectOne({ method: 'GET', url });
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush(manifestFixture, {
      headers: { 'Transfer-Expires-At': new Date(Date.now() + 60_000).toISOString() },
    });
    await expect(result).resolves.toEqual(manifestFixture);
  });

  it('publishes JSON once and preserves HTTP errors for the caller', async () => {
    const publication = api.publishManifest('group/one', manifestFixture, 'token');
    http.expectNone(url);
    const result = firstValueFrom(publication);
    const request = http.expectOne({ method: 'PUT', url });
    expect(request.request.headers.get('Authorization')).toBe('Bearer token');
    expect(request.request.headers.get('Content-Type')).toBe('application/json');
    expect(request.request.body).toEqual(manifestFixture);
    request.flush(null, { status: 503, statusText: 'Busy' });
    await expect(result).rejects.toMatchObject({ status: 503 });
  });
});
