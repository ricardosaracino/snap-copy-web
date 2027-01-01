import { Location } from '@angular/common';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { NEVER } from 'rxjs';
import { API_BASE_URL } from '../api/api-base-url';
import { SenderStatus } from '../api/api.models';
import { SecureApi } from '../api/secure-api';
import { StandardApi } from '../api/standard-api';
import { manifestFixture } from '../api/test/manifest';
import { fileUuid, senderGrant, uploadResponse } from '../api/test/sender';
import { TransferApi } from '../api/transfer-api';
import { appConfig } from '../app.config';
import { mockObjectUrls } from '../files/test/object-urls';
import { TestWorker } from '../secure/test/worker';
import { TransferEvents } from '../transfer/transfer-events';
import { Upload } from './upload';

describe.each([false, true])('Manage an upload after refresh (secure = %s)', secure => {
  const uuid = fileUuid(15);
  const api = '/api/v2' + (secure ? '/secure' : '') + '/transfer/' + uuid;
  const token = 'q'.repeat(43);
  const grant = senderGrant();
  const path = (secure ? '/secure' : '') + '/upload/' + uuid;
  let http: HttpTestingController;

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });

  function open(fragment: string | null = 'uploadToken=' + token) {
    vi.stubGlobal('Worker', TestWorker);
    TestBed.configureTestingModule({
      imports: [Upload],
      providers: [
        ...appConfig.providers,
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/api/v2' },
        { provide: TransferApi, useClass: secure ? SecureApi : StandardApi },
        { provide: TransferEvents, useValue: { refreshes: () => NEVER } },
        { provide: ActivatedRoute, useValue: { snapshot: { fragment, paramMap: convertToParamMap({ uuid }) } } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.createComponent(Upload);
  }

  function submitKey(fixture: ComponentFixture<Upload>, value: string) {
    const element = fixture.nativeElement as HTMLElement;
    const field = element.querySelector<HTMLInputElement>('#transfer-key')!;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    field.form!.dispatchEvent(new Event('submit', { cancelable: true }));
  }

  function flushStatus(files: SenderStatus['files'], receipts: SenderStatus['receipts'] = []) {
    const request = http.expectOne(api + '/status');
    expect(request.request.headers.get('Authorization')).toBe('Bearer ' + grant.receiptToken);
    request.flush({
      files,
      receipts,
      expiresAt: grant.expiresAt,
      ...(secure ? { manifest: manifestFixture } : {}),
    });
  }

  it.each([null, 'uploadToken=123456', 'uploadToken=' + token + '&extra', token])(
    'does not send a missing or invalid sender fragment (%s)',
    async (fragment) => {
      const fixture = open(fragment);
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('incomplete, expired or already used');
      expect(fixture.nativeElement.querySelector('input[type=file]')).toBeNull();
    },
  );

  it('rejects a spent link without opening a new transfer', async () => {
    const fixture = open();
    http.expectOne(api + '/recover').flush(null, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('already used');
    expect(fixture.nativeElement.querySelector('input[type=file]')).toBeNull();
  });

  it('retries a failed snapshot without spending the link again', async () => {
    const fixture = open();
    http.expectOne(api + '/recover').flush(grant);
    http.expectOne(api + '/status').flush(null, { status: 503, statusText: 'Unavailable' });
    await fixture.whenStable();
    expect(TestBed.inject(Location).path(true)).toBe(path + '#uploadToken=' + grant.recoveryToken);
    fixture.nativeElement.querySelector('button').click();
    flushStatus([]);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector(secure ? '#transfer-key' : 'input[type=file]')).toBeTruthy();
  });

  it('restores thumbnails for transferred files without fetching a listing or original', async () => {
    const { create, revoke } = mockObjectUrls(() => 'blob:restored-preview');
    const fixture = open();
    const element = fixture.nativeElement as HTMLElement;
    const file = {
      ...uploadResponse(new File([new Uint8Array(64)], secure ? 'A'.repeat(72) : 'photo.png')),
      thumbnailUrl: '/thumbnail/available',
      thumbnailLargeUrl: secure ? null : '/thumbnail/large/available',
    };
    const thumbnail = '/api/v2' + (secure ? '/secure' : '') + '/thumbnail/' + uuid + '/' + file.uuid;
    http.expectOne(api + '/recover').flush(grant);
    flushStatus([file], [{ uuid: file.uuid, burned: false, savedAt: file.expiresAt }]);
    await fixture.whenStable();

    if (secure) {
      http.expectNone(thumbnail);
      expect(element.querySelector('app-file-preview img')).toBeNull();
      submitKey(fixture, 'valid key');
      TestWorker.current.finish('unlock', undefined);
      TestWorker.current.finish('names', ['photo.png']);
      http.expectOne(thumbnail).flush(new Blob(['encrypted preview']));
      expect(TestWorker.current.jobs[0]).toMatchObject({
        op: 'decrypt',
        data: { preview: true, entry: { encryptedName: file.filename, size: 23 } },
      });
      const preview = new Blob(['preview'], { type: 'image/webp' });
      TestWorker.current.finish('decrypt', preview);
      await fixture.whenStable();
      expect(create).toHaveBeenCalledExactlyOnceWith(preview);
    }

    const image = element.querySelector<HTMLImageElement>('app-file-preview img')!;
    expect(image.alt).toBe('Preview of photo.png');
    expect(image.getAttribute('src')).toBe(secure ? 'blob:restored-preview' : thumbnail);
    const flame = element.querySelector<HTMLButtonElement>('[aria-label="Burn after download photo.png"]')!;
    expect(flame.disabled).toBe(true);
    flame.click();
    http.expectNone(() => true);
    fixture.destroy();
    if (secure) {
      expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:restored-preview');
    } else {
      expect(create).not.toHaveBeenCalled();
    }
  });

  it('restores the editable upload list and receipts with the new credentials', async () => {
    const fixture = open();
    const element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();

    const redeem = http.expectOne({ method: 'POST', url: api + '/recover' });
    expect(redeem.request.body).toEqual({ recoveryToken: token });
    const file = uploadResponse(new File([new Uint8Array(64)], secure ? 'A'.repeat(72) : 'report.pdf'));
    const active = { ...file, uuid: fileUuid(27), burn: true, filename: secure ? 'B'.repeat(72) : 'second.pdf' };
    redeem.flush(grant);

    flushStatus([file, active], [
      { uuid: file.uuid, burned: false, savedAt: file.expiresAt },
      { uuid: fileUuid(26), burned: true, savedAt: file.expiresAt },
    ]);
    await fixture.whenStable();
    expect(TestBed.inject(Location).path(true)).toBe(path + '#uploadToken=' + grant.recoveryToken);
    expect(element.textContent).not.toContain(grant.recoveryToken);
    if (secure) {
      expect(element.textContent).not.toContain(file.filename);
      submitKey(fixture, 'wrong key');
      TestWorker.current.finish('unlock', null, true);
      await fixture.whenStable();
      expect(element.textContent).toContain('Check the original key');
      submitKey(fixture, 'valid key');
      TestWorker.current.finish('unlock', undefined);
      TestWorker.current.finish('names', ['report.pdf', 'second.pdf']);
      await fixture.whenStable();
    }
    expect(element.textContent).toContain('report.pdf');
    expect(element.textContent).toContain('Transferred');
    expect(element.textContent).toContain('3 of 3 files uploaded');
    expect(element.textContent).toContain('2 transferred');
    expect(element.textContent).toContain('1 burned');
    expect(element.querySelector('input[type=file]')).toBeTruthy();
    expect(element.textContent).toContain('Delete all');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(element.textContent).not.toContain('Drag and drop');
    const toggle = element.querySelector<HTMLButtonElement>('button[aria-label="Burn after download second.pdf"]')!;
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    toggle.click();
    const update = http.expectOne(api + '/burn');
    expect(update.request.headers.get('Authorization')).toBe('Bearer ' + grant.writeToken);
    expect(update.request.body).toEqual({ fileUuids: [active.uuid], enabled: false });
    update.flush(null);
    await fixture.whenStable();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
  });
});
