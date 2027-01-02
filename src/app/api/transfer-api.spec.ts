import { HttpErrorResponse, HttpEvent, HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, lastValueFrom } from 'rxjs';
import { API_BASE_URL } from './api-base-url';
import { FileResponse, ListFilesResponse } from './api.models';
import { SecureApi } from './secure-api';
import { StandardApi } from './standard-api';
import { fileUuid as fixtureUuid, flushSender, senderGrant, uploadResponse } from './test/sender';
import { TransferApi } from './transfer-api';

function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe.each([
  { client: StandardApi, prefix: '' },
  { client: SecureApi, prefix: '/secure' },
])('TransferApi /api/v2$prefix', ({ client, prefix }) => {
  const base = '/api/v2' + prefix;
  const uuid = '00000000-0000-4000-8000-000000000001';
  const fileUuid = fixtureUuid(42);

  const writeToken = 'a'.repeat(43);
  const fileErrors = [
    { statusCode: 400, message: 'Invalid file UUID', error: 'Bad Request' },
    { statusCode: 404, message: 'File not found', error: 'Not Found' },
    { statusCode: 500, message: 'Internal server error' },
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TransferApi, useClass: client },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('creates a transfer only on subscription and returns its grant', async () => {
    const http = TestBed.inject(HttpTestingController);
    const creation = TestBed.inject(TransferApi).createTransfer(uuid);
    http.expectNone(() => true);
    const result = firstValueFrom(creation);
    const request = http.expectOne({ url: base + '/transfer/' + uuid, method: 'PUT' });
    expect(request.request.body).toBeNull();
    expect(request.request.headers.keys()).toEqual([]);
    const grant = senderGrant(writeToken);
    flushSender(request, grant);
    await expect(result).resolves.toEqual(grant);
  });

  it.each(['writeToken', 'receiptToken', 'recoveryToken'] as const)(
    'rejects a sender grant without %s',
    async field => {
      const result = firstValueFrom(TestBed.inject(TransferApi).createTransfer(uuid));
      const request = TestBed.inject(HttpTestingController).expectOne(base + '/transfer/' + uuid);
      const grant = senderGrant();
      request.flush({ ...grant, [field]: undefined }, {
        headers: { 'Transfer-Expires-At': grant.expiresAt },
      });
      await expect(result).rejects.toThrow('Invalid sender grant.');
    },
  );

  it.each([null, '123456', writeToken, 'b'.repeat(43)])(
    'rejects an invalid or reused recovery credential on refresh (%s)',
    async recoveryToken => {
      const result = firstValueFrom(TestBed.inject(TransferApi).recover(uuid, 'x'.repeat(43)));
      const request = TestBed.inject(HttpTestingController).expectOne(base + '/transfer/' + uuid + '/recover');
      request.flush({ ...senderGrant(), recoveryToken });
      await expect(result).rejects.toThrow('Invalid sender grant.');
    },
  );

  it('rejects a receipt without an explicit burn result', async () => {
    const result = firstValueFrom(TestBed.inject(TransferApi).senderStatus(uuid, 'b'.repeat(43)));
    const request = TestBed.inject(HttpTestingController).expectOne(base + '/transfer/' + uuid + '/status');
    const { expiresAt } = senderGrant();
    request.flush({ files: [], expiresAt, receipts: [{ uuid: fileUuid, savedAt: expiresAt }] });
    await expect(result).rejects.toThrow('Invalid download receipt.');
  });

  it('rejects a transfer without its deadline header even when the body has a deadline', async () => {
    const result = firstValueFrom(TestBed.inject(TransferApi).createTransfer(uuid));
    TestBed.inject(HttpTestingController).expectOne(base + '/transfer/' + uuid).flush(senderGrant());
    await expect(result).rejects.toThrow('Invalid transfer credentials.');
  });

  it.each(['invalid', '2026-01-01T00:00:00Z'])(
    'rejects an invalid or expired header (%s) even when the grant has a later deadline',
    async (deadline) => {
      const result = firstValueFrom(TestBed.inject(TransferApi).createTransfer(uuid));
      const request = TestBed.inject(HttpTestingController).expectOne(base + '/transfer/' + uuid);
      request.flush(
        senderGrant(writeToken, '2026-01-01T00:05:00Z'),
        { headers: { Date: 'Thu, 01 Jan 2026 00:00:00 GMT', 'Transfer-Expires-At': deadline } },
      );
      await expect(result).rejects.toThrow('Invalid transfer credentials.');
    },
  );

  it('compares a transfer deadline against server time when the clocks differ', async () => {
    const result = firstValueFrom(TestBed.inject(TransferApi).checkTransfer(uuid));
    const request = TestBed.inject(HttpTestingController).expectOne(base + '/transfer/' + uuid);
    const time = Date.UTC(2026, 0, 1);
    const deadline = time + 60_000;
    request.flush(null, {
      status: 204,
      statusText: 'No Content',
      headers: {
        Date: new Date(time).toUTCString(),
        'Transfer-Expires-At': new Date(deadline).toISOString(),
      },
    });
    await expect(result).resolves.toEqual({ deadline, time });
  });

  it('keeps reads anonymous even after an authenticated write', async () => {
    const http = TestBed.inject(HttpTestingController);
    const api = TestBed.inject(TransferApi);
    const deleted = firstValueFrom(api.deleteFile(uuid, fileUuid, writeToken));
    const deletion = http.expectOne({
      method: 'DELETE',
      url: `${base}/upload/${uuid}/${fileUuid}`,
    });
    expect(deletion.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
    deletion.flush(null, { status: 204, statusText: 'No Content' });
    await expect(deleted).resolves.toBeUndefined();

    const check = firstValueFrom(api.checkTransfer(uuid));
    const head = http.expectOne({ method: 'HEAD', url: `${base}/transfer/${uuid}` });
    expect(head.request.headers.has('Authorization')).toBe(false);
    const deadline = Date.now() + 60_000;
    head.flush(null, {
      status: 204, statusText: 'No Content',
      headers: { 'Transfer-Expires-At': new Date(deadline).toISOString() },
    });
    await expect(check).resolves.toMatchObject({ deadline });

    const thumbnail = firstValueFrom(api.downloadThumbnail(uuid, fileUuid));
    const get = http.expectOne(base + '/thumbnail/' + uuid + '/' + fileUuid);
    expect(get.request.headers.has('Authorization')).toBe(false);
    const blob = new Blob(['image']);
    get.flush(blob);
    await expect(thumbnail).resolves.toBe(blob);
  });

  it.each([undefined, 'report.pdf', '1234', '../other', 'ffffffff-ffff-ffff-ffff-ffffffffffff'])(
    'rejects an upload with an invalid file UUID (%j)',
    async (invalid) => {
      const api = TestBed.inject(TransferApi);
      const file = new File(['content'], 'report.pdf');
      const result = lastValueFrom(api.uploadFileEvents(uuid, { file, filename: file.name }, writeToken));
      TestBed.inject(HttpTestingController).expectOne(base + '/upload/' + uuid).flush({
        ...uploadResponse(file), uuid: invalid,
      });
      await expect(result).rejects.toThrow('Invalid file UUID.');
    },
  );

  it.each([true, false])('uses the upload burn header only when enabled (%s)', async burn => {
    const api = TestBed.inject(TransferApi);
    const file = new File(['content'], 'report.pdf');
    const result = lastValueFrom(api.uploadFileEvents(uuid, { file, filename: file.name }, writeToken, burn));
    const upload = TestBed.inject(HttpTestingController).expectOne(base + '/upload/' + uuid);
    expect(upload.request.headers.get('X-Snap-Copy-Burn')).toBe(burn ? '1' : null);
    upload.flush({ ...uploadResponse(file), burn });
    await expect(result).resolves.toMatchObject({ body: { burn } });
  });

  it.each([
    { burn: undefined },
    { burn: null },
    { burn: 'false' },
    { burn: 0 },
    { size: undefined },
    { size: -1 },
    { size: 1.5 },
    { size: Number.MAX_SAFE_INTEGER + 1 },
    { thumbnailUrl: undefined },
    { thumbnailUrl: {} },
    { thumbnailLargeUrl: undefined },
    { thumbnailLargeUrl: [] },
  ])('rejects invalid metadata %j on uploads, listings and sender status', async invalid => {
    const api = TestBed.inject(TransferApi);
    const http = TestBed.inject(HttpTestingController);
    const file = new File(['content'], 'report.pdf');
    const row = { ...uploadResponse(file), ...invalid };
    const message = 'burn' in invalid ? 'Invalid burn setting.' : 'Invalid file metadata.';
    const upload = lastValueFrom(api.uploadFileEvents(uuid, { file, filename: file.name }, writeToken));
    http.expectOne(base + '/upload/' + uuid).flush(row);
    await expect(upload).rejects.toThrow(message);
    const listing = firstValueFrom(api.listFiles(uuid));
    http.expectOne(base + '/download/' + uuid).flush({ files: [row] });
    await expect(listing).rejects.toThrow(message);
    const status = firstValueFrom(api.senderStatus(uuid, 'b'.repeat(43)));
    http.expectOne(base + '/transfer/' + uuid + '/status').flush({
      files: [row], receipts: [], expiresAt: row.expiresAt,
    });
    await expect(status).rejects.toThrow(message);
  });

  it('cancels an upload when unsubscribed without issuing another request', () => {
    const http = TestBed.inject(HttpTestingController);
    const payload = { file: new Blob(), filename: 'report.pdf' };
    const upload = TestBed.inject(TransferApi).uploadFileEvents(uuid, payload, writeToken).subscribe();
    const pending = http.expectOne({ method: 'POST', url: base + '/upload/' + uuid });
    upload.unsubscribe();
    expect(pending.cancelled).toBe(true);
    http.expectNone(() => true);
  });

  it.each([
    { name: 'résumé 北.pdf', bytes: [0, 1, 128, 255] },
    { name: 'empty.txt', bytes: [] },
  ])('uploads $name with its original name and bytes', async ({ name, bytes }) => {
    const api = TestBed.inject(TransferApi);
    const http = TestBed.inject(HttpTestingController);
    const file = new File([new Uint8Array(bytes)], name, { type: 'application/octet-stream' });
    const result = lastValueFrom(api.uploadFileEvents(uuid, { file, filename: file.name }, writeToken));

    const request = http.expectOne(`${base}/upload/${uuid}`);
    expect(request.request.method).toBe('POST');
    expect(request.request.headers.has('Content-Type')).toBe(false);
    expect(request.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
    expect(request.request.withCredentials).toBe(false);

    const body = request.request.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect(Array.from(body.keys())).toEqual(['file']);
    const uploadedFile = body.get('file') as File;
    expect(uploadedFile).toBeInstanceOf(File);
    expect(uploadedFile.name).toBe(name);
    expect(Array.from(await readBytes(uploadedFile))).toEqual(bytes);

    const response = { ...uploadResponse(file), uuid: fileUuid };
    request.flush(response);
    await expect(result).resolves.toMatchObject({ type: HttpEventType.Response, body: response });
  });

  it.each([
    {
      files: [
        {
          uuid: fixtureUuid(44),
          filename: '😀.txt',
          burn: false,
          size: 0,
          expiresAt: '2026-12-15T14:30:00.000Z',
          thumbnailUrl: null,
          thumbnailLargeUrl: null,
        },
        {
          uuid: fixtureUuid(45),
          filename: 'photo.png',
          burn: true,
          size: 16384,
          expiresAt: '2026-12-15T14:45:12.345Z',
          thumbnailUrl: `${prefix}/thumbnail/${uuid}/${fixtureUuid(45)}`,
          thumbnailLargeUrl: prefix ? null : `/thumbnail/large/${uuid}/${fixtureUuid(45)}`,
        },
        {
          uuid: fileUuid,
          filename: 'report.pdf',
          burn: false,
          size: 5 * 1024 ** 3,
          expiresAt: '2026-12-15T15:00:00.000Z',
          thumbnailUrl: null,
          thumbnailLargeUrl: null,
        },
      ],
    },
    { files: [] },
  ] satisfies ListFilesResponse[])(
    'returns the server file list unchanged: $files',
    async (response) => {
      const result = firstValueFrom(TestBed.inject(TransferApi).listFiles(uuid));
      const request = TestBed.inject(HttpTestingController).expectOne(
        `${base}/download/${uuid}`,
      );

      expect(request.request.method).toBe('GET');
      expect(request.request.responseType).toBe('json');
      request.flush(response);

      await expect(result).resolves.toEqual(response);
    },
  );

  it('rejects non-v4 file identifiers even with complete metadata', async () => {
    const result = firstValueFrom(TestBed.inject(TransferApi).listFiles(uuid));
    TestBed.inject(HttpTestingController).expectOne(base + '/download/' + uuid).flush({
      files: [{ ...uploadResponse(new File(['a'], 'a.txt')), uuid: '00000000-0000-1000-8000-000000000001' }],
    });
    await expect(result).rejects.toThrow('Invalid file UUID.');
  });

  it('rejects a duplicate file UUID regardless of casing', async () => {
    const file = { ...uploadResponse(new File(['a'], 'first.txt')), uuid: fileUuid };
    const result = firstValueFrom(TestBed.inject(TransferApi).listFiles(uuid));
    TestBed.inject(HttpTestingController).expectOne(base + '/download/' + uuid).flush({
      files: [file, { ...file, uuid: file.uuid.toUpperCase(), filename: 'second.txt' }],
    });
    await expect(result).rejects.toThrow('Duplicate file UUID.');
  });

  it.each([
    null,
    {},
    { files: 'invalid' },
    { files: [null] },
    { files: [{ filename: 'missing-uuid', size: 5 }] },
    { files: [{ uuid: '  ', filename: 'empty-uuid', size: 5 }] },
    { files: [{ uuid: '../other', filename: 'invalid-uuid', size: 5 }] },
    { files: [{ uuid: '00000000-0000-0000-0000-000000000000', filename: 'nil', size: 1 }] },
  ])('rejects invalid listings before rendering them (%j)', async (response) => {
    const result = firstValueFrom(TestBed.inject(TransferApi).listFiles(uuid));
    const request = TestBed.inject(HttpTestingController).expectOne(`${base}/download/${uuid}`);
    request.flush(response);
    await expect(result).rejects.toThrow(/file/i);
  });

  it('reports upload events and the final response for the same multipart endpoint', async () => {
    const file = new File(['contents'], 'résumé 北.txt');
    const events: HttpEvent<FileResponse>[] = [];
    const complete = vi.fn();
    TestBed.inject(TransferApi)
      .uploadFileEvents(uuid, { file, filename: file.name }, writeToken)
      .subscribe({
        next: (event) => events.push(event),
        complete,
      });
    const request = TestBed.inject(HttpTestingController).expectOne(`${base}/upload/${uuid}`);

    expect(request.request.method).toBe('POST');
    expect(request.request.reportUploadProgress).toBe(true);
    expect(request.request.reportDownloadProgress).toBe(false);
    expect(request.request.headers.has('Content-Type')).toBe(false);
    const body = request.request.body as FormData;
    const uploaded = body.get('file') as File;
    expect(Array.from(body.keys())).toEqual(['file']);
    expect(uploaded.name).toBe(file.name);
    expect(await readBytes(uploaded)).toEqual(await readBytes(file));

    request.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(events).toEqual([
      { type: HttpEventType.Sent },
      { type: HttpEventType.UploadProgress, loaded: 50, total: 100 },
    ]);
    expect(complete).not.toHaveBeenCalled();
    const response = { ...uploadResponse(file), uuid: fileUuid };
    request.flush({ ...response, uuid: fileUuid.toUpperCase() });
    expect(events.at(-1)).toMatchObject({ type: HttpEventType.Response, body: response });
    expect(complete).toHaveBeenCalledOnce();
  });

  it('encodes a literal percent sequence in the original identifier exactly once', async () => {
    const api = TestBed.inject(TransferApi);
    const http = TestBed.inject(HttpTestingController);
    const result = firstValueFrom(api.listFiles('group%2Fname'));
    http.expectOne(base + '/download/group%252Fname').flush({ files: [] });

    await expect(result).resolves.toEqual({ files: [] });

    const download = lastValueFrom(api.downloadFileEvents('group%2Fname', fileUuid));
    http.expectOne(`${base}/download/group%252Fname/${fileUuid}`).flush(new Blob([]));
    await expect(download).resolves.toMatchObject({ type: HttpEventType.Response, status: 200 });

    const deleted = firstValueFrom(api.deleteFile('group%2Fname', fileUuid, writeToken));
    http
      .expectOne(`${base}/upload/group%252Fname/${fileUuid}`)
      .flush(null, { status: 204, statusText: 'No Content' });
    await expect(deleted).resolves.toBeUndefined();
  });

  it.each([
    { label: 'binary', bytes: [0, 128, 255, 10] },
    { label: 'empty', bytes: [] },
  ])('reports progress and the final $label download with headers', async ({ bytes }) => {
    const events: HttpEvent<Blob>[] = [];
    const complete = vi.fn();
    TestBed.inject(TransferApi)
      .downloadFileEvents(uuid, fileUuid)
      .subscribe({ next: (event) => events.push(event), complete });
    const request = TestBed.inject(HttpTestingController).expectOne(
      `${base}/download/${uuid}/${fileUuid}`,
    );

    expect(request.request.method).toBe('GET');
    expect(request.request.responseType).toBe('blob');
    expect(request.request.reportDownloadProgress).toBe(true);
    expect(request.request.reportUploadProgress).toBe(false);
    const progress: HttpEvent<Blob> = {
      type: HttpEventType.DownloadProgress,
      loaded: bytes.length,
      total: bytes.length,
    };
    request.event(progress);
    expect(events).toEqual([{ type: HttpEventType.Sent }, progress]);
    expect(complete).not.toHaveBeenCalled();

    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
    const disposition = 'attachment; filename=report.pdf; filename*=UTF-8\'\'r%C3%A9sum%C3%A9.pdf';
    request.flush(blob, {
      headers: { 'Content-Disposition': disposition, 'Content-Length': String(bytes.length) },
    });
    const response = events.at(-1);
    if (response?.type !== HttpEventType.Response) {
      throw new Error('Expected a final HTTP response.');
    }
    expect(response.status).toBe(200);
    expect(response.body).toBe(blob);
    expect(Array.from(await readBytes(response.body!))).toEqual(bytes);
    expect(response.headers.get('Content-Disposition')).toBe(disposition);
    expect(response.headers.get('Content-Length')).toBe(String(bytes.length));
    expect(complete).toHaveBeenCalledOnce();
  });

  it.each(fileErrors)('preserves download event error Blobs with status $statusCode', async (error) => {
    const result = lastValueFrom(TestBed.inject(TransferApi).downloadFileEvents(uuid, fileUuid));
    const blob = new Blob([JSON.stringify(error)], { type: 'application/json' });
    const rejected = expect(result).rejects.toMatchObject({
      status: error.statusCode,
      error: blob,
    });
    TestBed.inject(HttpTestingController)
      .expectOne(`${base}/download/${uuid}/${fileUuid}`)
      .flush(blob, {
        status: error.statusCode,
        statusText: error.error ?? 'Internal Server Error',
      });

    await rejected;
  });

  it('propagates download event network failures', async () => {
    const result = lastValueFrom(TestBed.inject(TransferApi).downloadFileEvents(uuid, fileUuid));
    const error = new ProgressEvent('error');
    const rejected = expect(result).rejects.toMatchObject({ status: 0, error });
    TestBed.inject(HttpTestingController)
      .expectOne(`${base}/download/${uuid}/${fileUuid}`)
      .error(error);

    await rejected;
  });

  it('deletes a file with no request body and emits undefined after HTTP 204', () => {
    const next = vi.fn();
    const complete = vi.fn();
    TestBed.inject(TransferApi).deleteFile(uuid, fileUuid, writeToken).subscribe({ next, complete });
    const request = TestBed.inject(HttpTestingController).expectOne(
      `${base}/upload/${uuid}/${fileUuid}`,
    );

    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toBeNull();
    expect(request.request.headers.has('Content-Type')).toBe(false);
    expect(request.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
    expect(request.request.withCredentials).toBe(false);
    expect(next).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(next).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(complete).toHaveBeenCalledOnce();
  });

  it.each(fileErrors)('propagates delete errors with status $statusCode', async (error) => {
    const result = firstValueFrom(TestBed.inject(TransferApi).deleteFile(uuid, fileUuid, writeToken));
    const url = `${base}/upload/${uuid}/${fileUuid}`;
    const rejected = expect(result).rejects.toMatchObject({ status: error.statusCode, error, url });
    TestBed.inject(HttpTestingController)
      .expectOne(url)
      .flush(error, {
        status: error.statusCode,
        statusText: error.error ?? 'Internal Server Error',
      });

    await rejected;
  });

  it('preserves HTTP 404 when the same file is deleted again', async () => {
    const api = TestBed.inject(TransferApi);
    const http = TestBed.inject(HttpTestingController);
    const url = `${base}/upload/${uuid}/${fileUuid}`;
    const first = firstValueFrom(api.deleteFile(uuid, fileUuid, writeToken));
    http.expectOne(url).flush(null, { status: 204, statusText: 'No Content' });
    await expect(first).resolves.toBeUndefined();

    const repeated = firstValueFrom(api.deleteFile(uuid, fileUuid, writeToken));
    const error = { statusCode: 404, message: 'File not found', error: 'Not Found' };
    const rejected = expect(repeated).rejects.toMatchObject({ status: 404, error });
    http.expectOne(url).flush(error, { status: 404, statusText: 'Not Found' });

    await rejected;
  });

  it.each([
    { statusCode: 400, message: 'File is required', error: 'Bad Request' },
    { statusCode: 413, message: 'Upload rejected', error: 'Payload Too Large' },
    { statusCode: 500, message: 'Internal server error' },
  ])('propagates upload errors with status $statusCode', async (error) => {
    const result = lastValueFrom(
      TestBed.inject(TransferApi).uploadFileEvents(uuid, { file: new Blob(), filename: 'file.txt' }, writeToken),
    );
    const rejected = expect(result).rejects.toMatchObject({
      status: error.statusCode,
      error,
      url: `${base}/upload/${uuid}`,
    });
    TestBed.inject(HttpTestingController)
      .expectOne(`${base}/upload/${uuid}`)
      .flush(error, {
        status: error.statusCode,
        statusText: error.error ?? 'Internal Server Error',
      });

    await rejected;
  });

  it('propagates list errors instead of returning an empty list', async () => {
    const result = firstValueFrom(TestBed.inject(TransferApi).listFiles(uuid));
    const error = { statusCode: 500, message: 'Internal server error' };
    const rejected = expect(result).rejects.toMatchObject({ status: 500, error });
    TestBed.inject(HttpTestingController)
      .expectOne(`${base}/download/${uuid}`)
      .flush(error, { status: 500, statusText: 'Internal Server Error' });

    await rejected;
  });

  it('propagates a network failure as an HttpErrorResponse', async () => {
    const result = firstValueFrom(TestBed.inject(TransferApi).listFiles(uuid));
    const error = new ProgressEvent('error');
    const rejected = expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
    const networkFailure = expect(result).rejects.toMatchObject({ status: 0, error });
    TestBed.inject(HttpTestingController).expectOne(`${base}/download/${uuid}`).error(error);

    await rejected;
    await networkFailure;
  });

  it.each([
    { baseUrl: '', expected: '' },
    { baseUrl: '/', expected: '' },
    { baseUrl: '/api/v2/', expected: '/api/v2' },
    { baseUrl: '/gateway///', expected: '/gateway' },
    {
      baseUrl: 'https://files.example.test/',
      expected: 'https://files.example.test',
    },
    {
      baseUrl: 'https://files.example.test/api///',
      expected: 'https://files.example.test/api',
    },
  ])('supports the configured base URL "$baseUrl"', async ({ baseUrl, expected }) => {
    TestBed.overrideProvider(API_BASE_URL, { useValue: baseUrl });
    expected += prefix;
    const api = TestBed.inject(TransferApi);
    const http = TestBed.inject(HttpTestingController);
    const result = firstValueFrom(api.listFiles('group'));
    http.expectOne(`${expected}/download/group`).flush({ files: [] });

    await expect(result).resolves.toEqual({ files: [] });

    const download = lastValueFrom(api.downloadFileEvents('group', fileUuid));
    http.expectOne(`${expected}/download/group/${fileUuid}`).flush(new Blob([]));
    await expect(download).resolves.toMatchObject({ type: HttpEventType.Response, status: 200 });

    const deleted = firstValueFrom(api.deleteFile('group', fileUuid, writeToken));
    http
      .expectOne(`${expected}/upload/group/${fileUuid}`)
      .flush(null, { status: 204, statusText: 'No Content' });
    await expect(deleted).resolves.toBeUndefined();
  });
});
