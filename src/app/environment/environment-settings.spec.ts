import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../api/api-base-url';
import { environmentFixture } from '../api/test/environment';
import { EnvironmentSettings } from './environment-settings';

describe('EnvironmentSettings', () => {
  const url = '/custom/environment';
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/custom/' },
      ],
    });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  function start() {
    http = TestBed.inject(HttpTestingController);
    const settings = TestBed.inject(EnvironmentSettings);
    settings.load();
    return settings;
  }

  it('requests public settings once without credentials and starts with no limits', () => {
    const settings = start();
    settings.load();
    const pending = http.expectOne({ method: 'GET', url });
    const { request } = pending;
    expect(request.headers.has('Authorization')).toBe(false);
    expect(request.withCredentials).toBe(false);
    expect(request.body).toBeNull();
    expect(settings.current()).toBeNull();
    pending.flush({ ...environmentFixture, extra: 'ignored' });
    expect(settings.current()).toEqual(environmentFixture);
    settings.load();
    http.expectNone(url);
  });

  it('does not request the environment while prerendering', () => {
    TestBed.overrideProvider(PLATFORM_ID, { useValue: 'server' });
    expect(start().current()).toBeNull();
    http.expectNone(url);
  });

  it('leaves fallback messages available if the endpoint fails', () => {
    const settings = start();
    http.expectOne(url).flush(null, { status: 503, statusText: 'Unavailable' });
    expect(settings.current()).toBeNull();
    http.expectNone(url);
  });

  it.each([
    null,
    {},
    { ...environmentFixture, maxFileBytes: '25' },
    { ...environmentFixture, maxFilesPerTransfer: 0 },
    { ...environmentFixture, maxTransferBytes: 3.5 },
    { ...environmentFixture, uploadRetentionMinutes: -1 },
  ])('ignores invalid public settings %j', (body) => {
    const settings = start();
    http.expectOne(url).flush(body);
    expect(settings.current()).toBeNull();
  });
});
