import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from './api-base-url';
import { ReceiveApi } from './receive-api';
import { SecureApi } from './secure-api';
import { StandardApi } from './standard-api';
import { TransferApi } from './transfer-api';

describe.each([
  { client: StandardApi, mode: 'standard' },
  { client: SecureApi, mode: 'secure' },
])('ReceiveApi in $mode mode', ({ client, mode }) => {
  const uuid = '00000000-0000-4000-8000-000000000001';
  const url = '/custom/receive';
  const target = url + '/' + uuid + '?mode=' + mode;
  const writeToken = 'w'.repeat(43);
  const timing = { serverTime: '2026-01-01T00:00:00Z', expiresAt: '2026-01-01T00:01:00Z' };
  let api: ReceiveApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/custom/' },
        { provide: TransferApi, useClass: client },
        ReceiveApi,
      ],
    });
    api = TestBed.inject(ReceiveApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    http.verify();
  });

  it('uses the same write token to check and stop receiving, with server-adjusted deadlines', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234);
    const created = firstValueFrom(api.create());
    const create = http.expectOne({ method: 'POST', url });
    expect(create.request.body).toEqual({ mode });
    expect(create.request.headers.has('Authorization')).toBe(false);
    create.flush({ uuid, writeToken, ...timing });
    await expect(created).resolves.toEqual({ uuid, writeToken, deadline: 61234 });

    const checked = firstValueFrom(api.check(uuid, writeToken));
    const check = http.expectOne({ method: 'GET', url: target });
    expect(check.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
    const receiptToken = 'r'.repeat(43);
    check.flush({ readable: false, receiptToken, ...timing });
    await expect(checked).resolves.toEqual({ readable: false, receiptToken, deadline: 61234 });

    const stopped = firstValueFrom(api.stop(uuid, writeToken));
    const stop = http.expectOne({ method: 'DELETE', url: target });
    expect(stop.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
    stop.flush({ readable: true });
    await expect(stopped).resolves.toBe(true);
  });

  it.each([
    { uuid: 'bad' },
    { uuid: [uuid] },
    { writeToken: '' },
    { writeToken: [writeToken] },
    { expiresAt: timing.serverTime },
  ])(
    'rejects invalid transfer credentials or deadlines %j',
    async (invalid) => {
      const result = firstValueFrom(api.create());
      http.expectOne(url).flush({ uuid, writeToken, ...timing, ...invalid });
      await expect(result).rejects.toThrow();
    },
  );

  it.each([undefined, 'invalid', writeToken])('rejects missing or invalid receipt access %#', async receiptToken => {
    const checked = firstValueFrom(api.check(uuid, writeToken));
    http.expectOne(target).flush({ readable: true, receiptToken, ...timing });
    await expect(checked).rejects.toThrow('Invalid receipt token');
  });

  it('rejects malformed readiness responses and propagates authorization errors', async () => {
    const checked = firstValueFrom(api.check(uuid, writeToken));
    http.expectOne(target).flush({ readable: 'false', receiptToken: 'r'.repeat(43), ...timing });
    await expect(checked).rejects.toThrow();
    const stopped = firstValueFrom(api.stop(uuid, writeToken));
    http.expectOne(target).flush(null, { status: 401, statusText: 'Unauthorized' });
    await expect(stopped).rejects.toMatchObject({ status: 401 });
  });
});
