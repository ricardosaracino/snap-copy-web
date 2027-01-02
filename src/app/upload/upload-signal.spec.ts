import { HttpErrorResponse, HttpEventType, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { EMPTY, Observable, of, take } from 'rxjs';
import { FileResponse } from '../api/api.models';
import { ReceiveApi } from '../api/receive-api';
import { SecureApi } from '../api/secure-api';
import { StandardApi } from '../api/standard-api';
import { environmentFixture } from '../api/test/environment';
import { manifestFixture } from '../api/test/manifest';
import { flushSender, flushUpload, mockSender, senderGrant, uploadedName, uploadResponse } from '../api/test/sender';
import { TransferApi } from '../api/transfer-api';
import { EnvironmentSettings } from '../environment/environment-settings';
import { TestWorker } from '../secure/test/worker';
import { UploadOutcome, uploadSignal } from './upload-signal';

describe.each(['standard', 'secure'])('QR uploads in %s mode', (mode) => {
  const secure = mode === 'secure';
  const uuid = '00000000-0000-4000-8000-000000000001';
  const token = 's'.repeat(43);
  const base = secure ? '/api/v2/secure' : '/api/v2';
  const upload = base + '/upload/' + uuid;
  const manifest = base + '/manifest/' + uuid;
  const first = new File(['a'], 'a.txt');
  const second = new File(['b'], 'b.txt');
  let http: HttpTestingController;
  let uploads: ReturnType<typeof uploadSignal>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', TestWorker);
    const info = { writeToken: token };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TransferApi, useClass: secure ? SecureApi : StandardApi },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ uuid }) } } },
        { provide: Router, useValue: { currentNavigation: () => ({ extras: { info } }) } },
        ReceiveApi,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    uploads = TestBed.runInInjectionContext(() => uploadSignal());
    expect(info.writeToken).toBeUndefined();
    uploads.upload([first]).subscribe();
    http.expectOne('/api/v2/receive/' + uuid + '?mode=' + mode).flush({
      readable: false,
      receiptToken: 'r'.repeat(43),
      serverTime: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 5000).toISOString(),
    });
    http.expectNone(() => true);
    if (secure) {
      uploads.initialize('test key');
      TestWorker.current.finish('create', manifestFixture);
    }
    uploads.upload([first, second]).subscribe();
    if (secure) {
      TestWorker.current.finish('encrypt', { entry: { encryptedName: 'A'.repeat(72), size: first.size }, original: first });
      http.expectNone(upload);
    }
  });

  afterEach(() => {
    try {
      http.verify();
    } finally {
      TestBed.resetTestingModule();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('cancels the active request and queue at the fixed QR deadline', () => {
    const pending = http.expectOne(secure ? manifest : upload);
    vi.advanceTimersByTime(5000);
    expect(pending.cancelled).toBe(true);
    expect(uploads.link()).toBe('unavailable');
    expect(uploads.uuid()).toBe('');
    expect(uploads.uploading()).toBe(false);
    uploads.upload([second]).subscribe();
    http.expectNone(() => true);
  });

  it('stops the queue on revoked access or a conflicting Secure manifest', () => {
    const path = secure ? manifest : upload;
    http.expectOne(path).error(new ProgressEvent('error'));
    http.expectOne(path).flush(null, { status: secure ? 409 : 401, statusText: 'Unavailable' });
    expect(uploads.link()).toBe('unavailable');
    expect(uploads.canRetry()).toBe(false);
    http.expectNone(() => true);
  });

  it('reuses the scanned token and confirmed manifest for later files', () => {
    if (secure) {
      http.expectOne(manifest).error(new ProgressEvent('error'));
      http.expectOne(manifest).flush(null);
    }
    http.expectOne(upload).flush({ ...uploadResponse(first), filename: secure ? 'A'.repeat(72) : first.name });
    if (secure) {
      TestWorker.current.finish('encrypt', { entry: { encryptedName: 'B'.repeat(72), size: second.size }, original: second });
    }
    const request = http.expectOne(upload);
    expect(request.request.headers.get('Authorization')).toBe('Bearer ' + token);
    request.flush({ ...uploadResponse(second), filename: secure ? 'B'.repeat(72) : second.name });
    expect(uploads.results()).toHaveLength(2);
    expect(uploads.canShare()).toBe(false);
  });
});

describe('uploadSignal', () => {
  let http: HttpTestingController;
  let uploads: ReturnType<typeof uploadSignal>;
  const first = new File(['a'], 'a.txt');
  const second = new File(['b'], 'b.txt');

  beforeEach(() => {
    mockSender();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TransferApi, useExisting: StandardApi },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    uploads = TestBed.runInInjectionContext(() => uploadSignal('group/one'));
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  function isUploadOf(name: string): (request: HttpRequest<unknown>) => boolean {
    return (request) =>
      request.method === 'POST' &&
      request.url === '/api/v2/upload/group%2Fone' &&
      uploadedName(request) === name;
  }

  function firstDeleteUrl(): string {
    const saved = uploads.results().find((entry) => entry.file === first)!;
    return '/api/v2/upload/group%2Fone/' + saved.uuid;
  }

  function succeed(name: string): void {
    flushUpload(http.expectOne(isUploadOf(name), name));
  }

  function failUpload(name: string): void {
    http.expectOne(isUploadOf(name)).error(new ProgressEvent('error'));
    http.expectOne(isUploadOf(name)).error(new ProgressEvent('error'));
  }

  it('starts idle without making a request', () => {
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.deleting()).toBe(false);
    expect(uploads.completedFiles().size).toBe(0);
    expect(uploads.progress()).toBe(0);
    expect(uploads.results()).toEqual([]);
    expect(uploads.failures()).toEqual([]);
    http.expectNone(() => true);
  });

  it('keeps the same sender grant when one upload is cancelled during creation', () => {
    vi.mocked(TestBed.inject(TransferApi).createTransfer).mockRestore();
    const initial = uploads.upload([first]).subscribe();
    const creation = http.expectOne({ method: 'PUT', url: '/api/v2/transfer/group%2Fone' });
    initial.unsubscribe();
    expect(creation.cancelled).toBe(false);
    const writeToken = 'a'.repeat(43);
    flushSender(creation, senderGrant(writeToken));
    uploads.upload([first]).subscribe();
    const upload = http.expectOne(isUploadOf(first.name));
    expect(upload.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
    flushUpload(upload);
    uploads.lock();
    expect(uploads.results()).toEqual([]);
    uploads.upload([first]).subscribe();
    const next = http.expectOne({ method: 'PUT', url: '/api/v2/transfer/' + uploads.uuid() });
    uploads.lock();
    expect(next.cancelled).toBe(true);
  });

  it('ends a pending creation without retrying or reporting a failure on page exit', () => {
    vi.mocked(TestBed.inject(TransferApi).createTransfer).mockRestore();
    const outcome = vi.fn();
    const complete = vi.fn();
    uploads.upload([first, second]).subscribe({ next: outcome, complete });
    const creation = http.expectOne({ method: 'PUT', url: '/api/v2/transfer/group%2Fone' });
    TestBed.resetTestingModule();
    expect(creation.cancelled).toBe(true);
    expect(outcome).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledOnce();
    expect(uploads.failures()).toEqual([]);
    expect(uploads.uploading()).toBe(false);
  });

  it('enables sharing from the upload response until deletion starts', () => {
    uploads.upload([first]).subscribe();
    expect(uploads.canShare()).toBe(false);
    const saved = uploadResponse(first);
    http.expectOne(isUploadOf(first.name)).flush(saved);
    http.expectNone(() => true);
    expect(uploads.completedFiles().get(first)).toBe(saved.expiresAt);
    expect(uploads.canShare()).toBe(true);
    uploads.deleteUploadedFile(first).subscribe();
    expect(uploads.canShare()).toBe(false);
    http.expectOne(firstDeleteUrl()).flush(null, {
      status: 404, statusText: 'Already gone',
    });
    expect(uploads.results()).toEqual([]);
    expect(uploads.canShare()).toBe(false);
  });

  it('rechecks waiting files when settings load without blocking the first upload', () => {
    TestBed.inject(EnvironmentSettings).load();
    const settings = http.expectOne('/api/v2/environment');
    const oversized = new File(['xx'], 'large.txt');
    const outcomes: UploadOutcome[] = [];
    uploads.upload([first, oversized, second]).subscribe((result) => outcomes.push(result));
    const active = http.expectOne(isUploadOf(first.name));
    settings.flush({ ...environmentFixture, maxFileBytes: 1 });
    flushUpload(active);
    succeed(second.name);
    expect(outcomes.map((result) => result.status)).toEqual(['uploaded', 'rejected', 'uploaded']);
    expect(outcomes[1]).toMatchObject({ file: oversized, message: 'File exceeds the maximum size of 1 byte.' });
    expect(uploads.canRetry()).toBe(false);
    expect(uploads.progress()).toBe(100);
  });

  it('uses status feedback and sends normally when the environment request fails', () => {
    TestBed.inject(EnvironmentSettings).load();
    http.expectOne('/api/v2/environment').error(new ProgressEvent('error'));
    const result = vi.fn();
    uploads.upload([first]).subscribe(result);
    http.expectOne(isUploadOf(first.name)).flush(
      { code: 'FILE_TOO_LARGE' }, { status: 413, statusText: 'Payload Too Large' },
    );
    expect(result).toHaveBeenCalledExactlyOnceWith({
      file: first, status: 'rejected', message: 'This upload exceeds a file, transfer, or storage limit.',
    });
    expect(uploads.canRetry()).toBe(false);
  });

  it('reports each completed file in a readonly selection as soon as it succeeds', () => {
    const outcomes: UploadOutcome[] = [];
    uploads.upload([first, second] as const).subscribe((outcome) => outcomes.push(outcome));

    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(first);
    expect(uploads.results()).toEqual([]);
    http.expectNone(isUploadOf(second.name));
    succeed(first.name);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(second);
    expect(uploads.completedFiles().has(second)).toBe(false);
    expect(uploads.results()).toEqual([
      { status: 'uploaded', file: first, uuid: expect.any(String), storedName: first.name, expiresAt: expect.any(String) },
    ]);

    succeed(second.name);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.results()).toEqual(outcomes);
    expect(uploads.failures()).toEqual([]);
    expect(outcomes).toEqual([
      { status: 'uploaded', file: first, uuid: expect.any(String), storedName: first.name, expiresAt: expect.any(String) },
      { status: 'uploaded', file: second, uuid: expect.any(String), storedName: second.name, expiresAt: expect.any(String) },
    ]);
  });

  it.each([undefined, 123, ' ', 'file/other', '..', 'not-a-uuid'])('retries invalid UUID %j before sharing', (uuid) => {
    uploads.upload([first]).subscribe();
    http.expectOne(isUploadOf(first.name)).flush({ ...uploadResponse(first), uuid });
    expect(uploads.results()).toHaveLength(0);
    expect(uploads.uploading()).toBe(true);
    succeed(first.name);
    expect(uploads.results()).toHaveLength(1);
  });

  it('keeps the completed file map stable while unrelated queue state changes', () => {
    uploads.upload([first]).subscribe();
    succeed(first.name);
    const completed = uploads.completedFiles();

    uploads.upload([second]).subscribe();
    expect(uploads.completedFiles()).toBe(completed);
    failUpload(second.name);
    expect(uploads.completedFiles()).toBe(completed);
    uploads.removePendingFile(second);
    expect(uploads.completedFiles()).toBe(completed);

    uploads.deleteUploadedFile(first).subscribe();
    expect(uploads.completedFiles()).toBe(completed);
    http.expectOne(firstDeleteUrl()).flush(null);
    expect(uploads.completedFiles().size).toBe(0);
  });

  it.each([undefined, 'invalid'])('keeps a file with deadline %s unavailable without another request', (expiresAt) => {
    uploads.upload([first]).subscribe();
    http.expectOne(isUploadOf(first.name)).flush({ ...uploadResponse(first), expiresAt });
    expect(uploads.completedFiles().has(first)).toBe(true);
    expect(uploads.completedFiles().get(first)).toBeUndefined();
    expect(uploads.expiredFiles().has(first)).toBe(true);
    expect(uploads.canShare()).toBe(false);
    http.expectNone(() => true);
  });

  it('keeps individual deadlines from successive uploads and clears them on reset', () => {
    vi.useFakeTimers();
    try {
      const early = new Date(Date.now() + 1000).toISOString();
      const later = new Date(Date.now() + 2000).toISOString();
      uploads.upload([first, second]).subscribe();
      http.expectOne(isUploadOf(first.name)).flush(uploadResponse(first, early));
      http.expectOne(isUploadOf(second.name)).flush(uploadResponse(second, later));
      expect(uploads.completedFiles()).toEqual(new Map([[first, early], [second, later]]));
      vi.advanceTimersByTime(1000);
      expect(uploads.expiredFiles()).toEqual(new Set([first]));
      expect(uploads.canShare()).toBe(true);
      vi.advanceTimersByTime(1000);
      expect(uploads.expiredFiles()).toEqual(new Set([first, second]));
      expect(uploads.canShare()).toBe(false);
      uploads.lock();
      expect(uploads.completedFiles().size).toBe(0);
      expect(uploads.expiredFiles().size).toBe(0);
      expect(uploads.uuid()).not.toBe('group/one');
      http.expectNone(() => true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reschedules a file after a backwards clock correction', () => {
    vi.useFakeTimers();
    try {
      const start = Date.now();
      uploads.upload([first]).subscribe();
      flushUpload(http.expectOne(isUploadOf(first.name)), new Date(start + 1000).toISOString());
      vi.advanceTimersByTime(1000);
      expect(uploads.expiredFiles().has(first)).toBe(true);

      vi.setSystemTime(start);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(uploads.expiredFiles().has(first)).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(uploads.expiredFiles().has(first)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a shared deadline after deletion and accepts an earlier deadline on a later upload', () => {
    vi.useFakeTimers();
    try {
      const third = new File([], 'c.txt');
      const early = new Date(Date.now() + 1000).toISOString();
      const late = new Date(Date.now() + 2000).toISOString();
      uploads.upload([first, second, third]).subscribe();
      http.expectOne(isUploadOf(first.name)).flush(uploadResponse(first, late));
      http.expectOne(isUploadOf(second.name)).flush(uploadResponse(second, late));
      http.expectOne(isUploadOf(third.name)).flush(uploadResponse(third, early));

      vi.advanceTimersByTime(1000);
      expect(uploads.expiredFiles()).toEqual(new Set([third]));
      uploads.deleteUploadedFile(first).subscribe();
      http.expectOne(firstDeleteUrl()).flush(null);
      expect(uploads.canShare()).toBe(true);

      vi.advanceTimersByTime(1000);
      expect(uploads.expiredFiles()).toEqual(new Set([second, third]));
      expect(uploads.canShare()).toBe(false);
      http.expectNone(() => true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('uploads from index zero forward without reordering or mutating the supplied array', () => {
    const files = Object.freeze([
      new File([], 'z.txt', { lastModified: 2000 }),
      new File([], 'a.txt', { lastModified: 3000 }),
      new File([], 'm.txt', { lastModified: 1000 }),
    ]);
    const outcomes: UploadOutcome[] = [];
    uploads.upload(files).subscribe((outcome) => outcomes.push(outcome));

    for (const file of files) {
      expect(uploads.uploadingFile()).toBe(file);
      const request = http.expectOne(isUploadOf(file.name));
      http.expectNone(() => true);
      flushUpload(request);
    }

    expect(outcomes.map((outcome) => outcome.file)).toEqual(files);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.results().map((result) => result.file)).toEqual(files);
  });

  it('accepts the FileList contract and snapshots it before subscription', () => {
    const files = [first, second];
    const fileList: FileList = Object.assign(files, {
      item: (index: number) => files[index] ?? null,
    });
    const attempt = uploads.upload(fileList);
    files.pop();

    expect(uploads.uploading()).toBe(false);
    http.expectNone(() => true);
    attempt.subscribe();
    succeed('a.txt');
    succeed('b.txt');

    expect(uploads.results().map((result) => result.file)).toEqual([first, second]);
    expect(uploads.uploading()).toBe(false);
  });

  it('blends file count and size and waits for responses before reporting 100%', () => {
    const small = new File(['a'.repeat(100)], 'small.txt');
    const large = new File(['b'.repeat(300)], 'large.txt');
    const outcomes: UploadOutcome[] = [];
    const complete = vi.fn();
    uploads.upload([small, large]).subscribe({
      next: (outcome) => outcomes.push(outcome),
      complete,
    });
    const smallRequest = http.expectOne(isUploadOf(small.name));
    http.expectNone(isUploadOf(large.name));
    smallRequest.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 200 });

    expect(uploads.progress()).toBe(19);
    expect(outcomes).toEqual([]);
    expect(uploads.results()).toEqual([]);
    expect(complete).not.toHaveBeenCalled();
    flushUpload(smallRequest);
    expect(uploads.progress()).toBe(38);
    const largeRequest = http.expectOne(isUploadOf(large.name));
    largeRequest.event({ type: HttpEventType.UploadProgress, loaded: 300, total: 1200 });
    expect(uploads.progress()).toBe(53);
    largeRequest.event({ type: HttpEventType.UploadProgress, loaded: 1200, total: 1200 });
    expect(uploads.progress()).toBe(99);
    expect(uploads.uploading()).toBe(true);
    expect(outcomes).toHaveLength(1);
    expect(largeRequest.cancelled).toBe(false);

    flushUpload(largeRequest);
    expect(uploads.progress()).toBe(100);
    expect(uploads.results()).toEqual(outcomes);
    expect(outcomes).toHaveLength(2);
    expect(complete).toHaveBeenCalledOnce();
  });

  it('waits for each response before starting the next file even after all bytes are sent', () => {
    const files = Array.from({ length: 4 }, (_, index) => new File(['a'], String(index) + '.txt'));
    const outcomes: UploadOutcome[] = [];
    uploads.upload(files).subscribe((outcome) => outcomes.push(outcome));

    for (const [index, file] of files.entries()) {
      const request = http.expectOne(isUploadOf(file.name));
      request.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
      expect(uploads.uploadingFile()).toBe(file);
      expect(uploads.progress()).toBe(Math.min(99, (index + 1) * 25));
      expect(outcomes).toHaveLength(index);
      expect(request.cancelled).toBe(false);
      http.expectNone(() => true);
      flushUpload(request);
    }

    expect(uploads.progress()).toBe(100);
    expect(outcomes).toHaveLength(4);
    expect(uploads.uploadingFile()).toBeNull();
  });

  it('includes overlapping selections and resets only when new work is accepted while idle', () => {
    uploads.upload([first]).subscribe();
    const firstRequest = http.expectOne(isUploadOf(first.name));
    firstRequest.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(uploads.progress()).toBe(50);
    uploads.upload([second]).subscribe();
    expect(uploads.progress()).toBe(25);
    uploads.upload([first, second]).subscribe();
    uploads.upload([]).subscribe();
    expect(uploads.progress()).toBe(25);

    flushUpload(firstRequest);
    expect(uploads.progress()).toBe(50);
    succeed(second.name);
    expect(uploads.progress()).toBe(100);
    uploads.upload([]).subscribe();
    expect(uploads.progress()).toBe(100);

    const later = new File(['contents'], 'later.txt');
    uploads.upload([later]).subscribe();
    expect(uploads.progress()).toBe(0);
    expect(uploads.results()).toHaveLength(2);
    succeed(later.name);
    expect(uploads.progress()).toBe(100);
    expect(uploads.results()).toHaveLength(3);
  });

  it('uses file size when a progress event has no usable total and clamps the result', () => {
    const file = new File(['a'.repeat(100)], 'file.txt');
    uploads.upload([file]).subscribe();
    const request = http.expectOne(isUploadOf(file.name));
    request.event({ type: HttpEventType.UploadProgress, loaded: 25 });
    expect(uploads.progress()).toBe(25);
    request.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 0 });
    expect(uploads.progress()).toBe(50);
    request.event({ type: HttpEventType.UploadProgress, loaded: 150 });
    expect(uploads.progress()).toBe(99);
    flushUpload(request);
    expect(uploads.progress()).toBe(100);
  });

  it('handles empty files with and without a computable transfer total', () => {
    uploads.upload([new File([], 'empty.txt')]).subscribe();
    const request = http.expectOne(isUploadOf('empty.txt'));
    request.event({ type: HttpEventType.UploadProgress, loaded: 50 });
    expect(uploads.progress()).toBe(0);
    request.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(uploads.progress()).toBe(50);
    request.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    expect(uploads.progress()).toBe(99);
    flushUpload(request);
    expect(uploads.progress()).toBe(100);
  });

  it('retries immediately with reset progress and one outcome before starting the next file', () => {
    const outcomes: UploadOutcome[] = [];
    uploads.upload([first, second]).subscribe((outcome) => outcomes.push(outcome));
    const failed = http.expectOne(isUploadOf(first.name));
    failed.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(uploads.progress()).toBe(25);
    failed.error(new ProgressEvent('error'));

    const retry = http.expectOne(isUploadOf(first.name));
    http.expectNone(() => true);
    expect(uploads.uploadingFile()).toBe(first);
    expect(uploads.progress()).toBe(0);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.failures()).toEqual([]);
    expect(uploads.results()).toEqual([]);
    expect(outcomes).toEqual([]);

    retry.event({ type: HttpEventType.UploadProgress, loaded: 80, total: 100 });
    expect(uploads.progress()).toBe(40);
    flushUpload(retry);
    expect(outcomes).toHaveLength(1);
    expect(uploads.uploadingFile()).toBe(second);
    expect(uploads.results().map((result) => result.file)).toEqual([first]);
    succeed(second.name);

    expect(uploads.progress()).toBe(100);
    expect(uploads.results()).toEqual(outcomes);
    expect(uploads.failures()).toEqual([]);
    expect(outcomes.map((outcome) => outcome.file)).toEqual([first, second]);
    expect(uploads.uploadingFile()).toBeNull();
    http.expectNone(() => true);
  });

  it('replaces failed progress on retry without counting the file twice', () => {
    uploads.upload([first, second]).subscribe();
    const failed = http.expectOne(isUploadOf(first.name));
    failed.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(uploads.progress()).toBe(25);
    failed.error(new ProgressEvent('error'));
    const automaticRetry = http.expectOne(isUploadOf(first.name));
    automaticRetry.event({ type: HttpEventType.UploadProgress, loaded: 80, total: 100 });
    automaticRetry.error(new ProgressEvent('error'));
    http.expectNone(isUploadOf(first.name));
    const active = http.expectOne(isUploadOf(second.name));
    active.event({ type: HttpEventType.UploadProgress, loaded: 20, total: 100 });
    expect(uploads.progress()).toBe(10);

    uploads.upload([first]).subscribe();
    expect(uploads.progress()).toBe(10);
    expect(uploads.uploadingFile()).toBe(second);
    http.expectNone(isUploadOf(first.name));
    flushUpload(active);
    expect(uploads.uploadingFile()).toBe(first);
    const retry = http.expectOne(isUploadOf(first.name));
    retry.event({ type: HttpEventType.UploadProgress, loaded: 80, total: 100 });
    expect(uploads.progress()).toBe(90);
    retry.error(new ProgressEvent('error'));
    http.expectOne(isUploadOf(first.name)).error(new ProgressEvent('error'));
    expect(uploads.progress()).toBe(50);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.failures()).toEqual([{
      status: 'failed',
      file: first,
      message: 'No response received. Check your connection and select Retry upload.',
    }]);

    uploads.upload([first]).subscribe();
    expect(uploads.progress()).toBe(0);
    expect(uploads.uploadingFile()).toBe(first);
    succeed(first.name);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.progress()).toBe(100);
    expect(uploads.results()).toHaveLength(2);
  });

  it('removes cancelled work from the progress total without affecting another selection', () => {
    const small = new File(['a'.repeat(100)], 'small.txt');
    const large = new File(['b'.repeat(300)], 'large.txt');
    const subscription = uploads.upload([small]).subscribe();
    uploads.upload([large]).subscribe();
    const cancelled = http.expectOne(isUploadOf(small.name));
    cancelled.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    expect(uploads.progress()).toBe(38);
    http.expectNone(isUploadOf(large.name));

    subscription.unsubscribe();

    expect(cancelled.cancelled).toBe(true);
    expect(uploads.progress()).toBe(0);
    const active = http.expectOne(isUploadOf(large.name));
    active.event({ type: HttpEventType.UploadProgress, loaded: 150, total: 300 });
    expect(uploads.progress()).toBe(50);
    flushUpload(active);
    expect(uploads.progress()).toBe(100);
  });

  it('keeps exactly one request active and uploads files in selection order', () => {
    const files = Array.from({ length: 5 }, (_, index) => new File([], String(index + 1) + '.txt'));
    const uploadingAtOutcome: boolean[] = [];
    uploads.upload(files).subscribe(() => uploadingAtOutcome.push(uploads.uploading()));

    for (const file of files) {
      const request = http.expectOne(isUploadOf(file.name));
      http.expectNone(() => true);
      expect(uploads.uploading()).toBe(true);
      flushUpload(request);
    }

    expect(uploadingAtOutcome).toEqual([true, true, true, true, false]);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.failures()).toEqual([]);
    expect(uploads.results().map((result) => result.file)).toEqual(files);
  });

  it.each([
    { body: null },
    { body: { message: 'Storage limit reached' } },
    { body: { statusCode: 500, message: ['Internal error', 'Private server details'] } },
  ])('uses HTTP 413 regardless of the response body ($body)', ({ body }) => {
    const outcomes: UploadOutcome[] = [];
    uploads.upload([first]).subscribe((outcome) => outcomes.push(outcome));
    http.expectOne(isUploadOf(first.name)).flush(body, {
      status: 413, statusText: 'Payload Too Large',
    });
    expect(outcomes).toEqual([{
      status: 'rejected',
      file: first,
      message: 'This upload exceeds a file, transfer, or storage limit.',
    }]);
    expect(uploads.failures()).toHaveLength(0);
  });

  it.each([429, 503])('retries HTTP %i once and ignores conflicting response text', (status) => {
    uploads.upload([first]).subscribe();
    for (let attempt = 0; attempt < 2; attempt++) {
      http.expectOne(isUploadOf(first.name)).flush(
        { message: 'Invalid image', statusCode: 422 },
        { status, statusText: 'Unavailable' },
      );
    }
    expect(uploads.failures()).toEqual([{
      status: 'failed',
      file: first,
      message: 'The server is busy. Try again in a moment.',
    }]);
  });

  it('continues queued uploads after a failure and retains their outcomes', () => {
    const third = new File([], 'c.txt');
    const fourth = new File([], 'd.txt');
    const outcomes: UploadOutcome[] = [];
    const complete = vi.fn();
    const unexpectedError = vi.fn();
    uploads.upload([first, second, third, fourth]).subscribe({
      next: (outcome) => outcomes.push(outcome),
      complete,
      error: unexpectedError,
    });

    for (let attempt = 0; attempt < 2; attempt++) {
      http
        .expectOne(isUploadOf('a.txt'))
        .flush(
          { statusCode: 500, message: 'Storage unavailable' },
          { status: 500, statusText: 'Internal Server Error' },
        );
    }
    expect(uploads.uploading()).toBe(true);
    expect(uploads.failures()).toHaveLength(1);
    expect(uploads.failures()[0]).toEqual({
      status: 'failed', file: first, message: 'The server can’t save files right now. Try again later.',
    });

    succeed('b.txt');
    succeed('c.txt');
    succeed('d.txt');

    expect(uploads.uploading()).toBe(false);
    expect(uploads.failures()).toHaveLength(1);
    expect(uploads.results().map((result) => result.file)).toEqual([second, third, fourth]);
    expect(outcomes).toHaveLength(4);
    expect(complete).toHaveBeenCalledOnce();
    expect(unexpectedError).not.toHaveBeenCalled();
  });

  it.each(['empty body', 'empty UUID', 'no response', 'thrown error'] as const)(
    'continues uploading after an invalid response or request error (%s)',
    (failure) => {
      const uploadFile = vi.spyOn(TestBed.inject(TransferApi), 'uploadFileEvents');
      for (let attempt = 0; attempt < 2; attempt++) {
        uploadFile.mockImplementationOnce(() => {
          if (failure === 'thrown error') {
            throw new Error('Could not start the upload.');
          }
          if (failure === 'empty UUID') {
            return of(new HttpResponse({ body: { ...uploadResponse(first), uuid: '' } }));
          }
          return failure === 'no response'
            ? EMPTY
            : of(new HttpResponse<FileResponse>({ body: null }));
        });
      }
      const outcomes: UploadOutcome[] = [];
      uploads.upload([first, second]).subscribe((outcome) => outcomes.push(outcome));
      expect(uploads.failures().map((outcome) => outcome.file)).toEqual([first]);
      expect(uploads.uploading()).toBe(true);
      succeed(second.name);

      expect(uploadFile).toHaveBeenCalledTimes(3);
      expect(outcomes.map((outcome) => outcome.status)).toEqual(['failed', 'uploaded']);
      expect(uploads.results().map((outcome) => outcome.file)).toEqual([second]);
      expect(uploads.uploading()).toBe(false);
      expect(uploads.failures()).toEqual([{ status: 'failed', file: first }]);
    },
  );

  it('retains successes and unrelated failures when retrying a file with the same UUID', () => {
    const third = new File([], 'c.txt');
    uploads.upload([first, second, third]).subscribe();
    succeed('a.txt');
    failUpload('b.txt');
    failUpload('c.txt');

    expect(uploads.failures()).toHaveLength(2);
    expect(uploads.results()).toHaveLength(1);
    expect(uploads.completedFiles().size).toBe(1);

    uploads.upload([second]).subscribe();
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(second);
    expect(uploads.results().map((result) => result.file)).toEqual([first]);
    expect(uploads.failures().map((failure) => failure.file)).toEqual([third]);
    http.expectNone(isUploadOf('a.txt'));
    succeed('b.txt');

    expect(uploads.failures().map((failure) => failure.file)).toEqual([third]);
    expect(uploads.results().map((result) => result.file)).toEqual([first, second]);
    uploads.upload([third]).subscribe();
    succeed('c.txt');
    expect(uploads.uploading()).toBe(false);
    expect(uploads.failures()).toEqual([]);
    expect(uploads.results().map((result) => result.file)).toEqual([first, second, third]);
  });

  it('ignores empty selections without changing idle or completed state', () => {
    uploads.upload([]).subscribe();
    expect(uploads.uploading()).toBe(false);
    expect(uploads.results()).toEqual([]);
    http.expectNone(() => true);

    uploads.upload([first]).subscribe();
    succeed('a.txt');
    const results = uploads.results();
    uploads.upload([]).subscribe();

    expect(uploads.progress()).toBe(100);
    expect(uploads.results()).toBe(results);
    http.expectNone(() => true);
  });

  it('queues overlapping selections in order with separate outcome streams', () => {
    const files = Array.from({ length: 6 }, (_, index) => new File([], String(index + 1) + '.txt'));
    const firstOutcomes: UploadOutcome[] = [];
    const secondOutcomes: UploadOutcome[] = [];
    const firstComplete = vi.fn();
    const secondComplete = vi.fn();
    uploads.upload(files.slice(0, 4)).subscribe({
      next: (outcome) => firstOutcomes.push(outcome),
      complete: firstComplete,
    });
    uploads.upload(files.slice(4)).subscribe({
      next: (outcome) => secondOutcomes.push(outcome),
      complete: secondComplete,
    });

    for (const file of files.slice(0, 4)) {
      const request = http.expectOne(isUploadOf(file.name));
      expect(uploads.uploadingFile()).toBe(file);
      http.expectNone(() => true);
      expect(firstComplete).not.toHaveBeenCalled();
      flushUpload(request);
    }

    expect(firstComplete).toHaveBeenCalledOnce();
    expect(secondComplete).not.toHaveBeenCalled();
    expect(firstOutcomes.map((outcome) => outcome.file)).toEqual(files.slice(0, 4));
    expect(secondOutcomes).toEqual([]);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.results()).toHaveLength(4);
    for (const file of files.slice(4)) {
      const request = http.expectOne(isUploadOf(file.name));
      expect(uploads.uploadingFile()).toBe(file);
      http.expectNone(() => true);
      flushUpload(request);
    }

    expect(secondComplete).toHaveBeenCalledOnce();
    expect(secondOutcomes.map((outcome) => outcome.file)).toEqual(files.slice(4));
    expect(uploads.results()).toHaveLength(6);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.failures()).toEqual([]);
  });

  it('retains previous outcomes when adding a later selection', () => {
    uploads.upload([first, second]).subscribe();
    succeed('a.txt');
    failUpload('b.txt');
    const third = new File([], 'c.txt');
    uploads.upload([third]).subscribe();

    expect(uploads.results().map((result) => result.file)).toEqual([first]);
    expect(uploads.failures().map((failure) => failure.file)).toEqual([second]);
    succeed('c.txt');
    expect(uploads.results().map((result) => result.file)).toEqual([first, third]);
    expect(uploads.failures().map((failure) => failure.file)).toEqual([second]);
  });

  it('uploads same-name files in order and retains only the latest publication', () => {
    const replacement = new File(['new contents'], first.name);
    const lastReplacement = new File(['latest contents'], first.name);
    uploads.upload([first]).subscribe();
    uploads.upload([replacement, second, lastReplacement]).subscribe();

    for (const file of [first, replacement, second, lastReplacement]) {
      const request = http.expectOne(isUploadOf(file.name));
      expect(uploads.uploadingFile()).toBe(file);
      expect((request.request.body as FormData).get('file')).toMatchObject({ size: file.size });
      http.expectNone(() => true);
      flushUpload(request);
    }

    expect(uploads.results().map((result) => result.file)).toEqual([
      second,
      lastReplacement,
    ]);
    expect(uploads.failures()).toEqual([]);
  });

  it('deduplicates the same File object within a selection and while it is active or queued', () => {
    const files = [first, second, new File([], 'c.txt'), new File([], 'd.txt')];
    uploads.upload([...files, first, files[3]]).subscribe();
    const active = http.match(() => true);
    expect(active).toHaveLength(1);
    const duplicateOutcome = vi.fn();
    const duplicateComplete = vi.fn();
    uploads.upload([first, files[3]]).subscribe({
      next: duplicateOutcome,
      complete: duplicateComplete,
    });
    expect(duplicateComplete).toHaveBeenCalledOnce();
    expect(duplicateOutcome).not.toHaveBeenCalled();
    http.expectNone(() => true);

    flushUpload(active[0]);
    succeed('b.txt');
    succeed('c.txt');
    succeed('d.txt');
    expect(uploads.results()).toHaveLength(4);
    expect(uploads.failures()).toEqual([]);
  });

  it('cancels an automatic retry and queued work before completing callers on destruction', () => {
    const files = Array.from({ length: 5 }, (_, index) => new File([], String(index + 1) + '.txt'));
    const firstComplete = vi.fn(completionState);
    const secondComplete = vi.fn(completionState);
    uploads.upload(files).subscribe({ complete: firstComplete });
    uploads.upload([first]).subscribe({ complete: secondComplete });
    succeed('1.txt');
    http.expectOne(isUploadOf('2.txt')).error(new ProgressEvent('error'));
    const active = http.expectOne(isUploadOf('2.txt'));
    http.expectNone(() => true);

    function completionState() {
      return {
        cancelled: active.cancelled,
        uploading: uploads.uploading(),
        uploadingFile: uploads.uploadingFile(),
        completedFiles: uploads.completedFiles().size,
        progress: uploads.progress(),
      };
    }

    TestBed.resetTestingModule();

    expect(active.cancelled).toBe(true);
    expect(firstComplete).toHaveBeenCalledOnce();
    expect(secondComplete).toHaveBeenCalledOnce();
    const expectedCompletionState = {
      cancelled: true,
      uploading: false,
      uploadingFile: null,
      completedFiles: 1,
      progress: 0,
    };
    expect(firstComplete).toHaveReturnedWith(expectedCompletionState);
    expect(secondComplete).toHaveReturnedWith(expectedCompletionState);
    expect(uploads.results()).toHaveLength(1);
    uploads.upload([first]).subscribe();
    http.expectNone(() => true);
  });

  it('keeps earlier failures separate from interrupted retries and skips removed files', () => {
    const third = new File([], 'c.txt');
    uploads.upload([first, second, third]).subscribe();
    failUpload(first.name);
    http.expectOne(isUploadOf(second.name)).error(new ProgressEvent('error'));
    const retry = http.expectOne(isUploadOf(second.name));
    uploads.pauseUploads();
    expect(retry.cancelled).toBe(true);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.uploading()).toBe(false);
    expect(uploads.canRetry()).toBe(false);
    expect(uploads.failures().map((failure) => failure.file)).toEqual([first]);
    uploads.removePendingFile(third);
    uploads.retryFailed([first]).subscribe();
    http.expectNone(() => true);

    uploads.resumeUploads().subscribe();
    uploads.resumeUploads().subscribe();
    succeed(second.name);
    expect(uploads.canRetry()).toBe(true);
    expect(uploads.uploading()).toBe(false);
    uploads.retryFailed([first]).subscribe();
    succeed(first.name);
    expect(uploads.results().map((result) => result.file)).toEqual([second, first]);
  });

  it('allows deletion while paused and clears the queue when the transfer ends', () => {
    uploads.upload([first, second]).subscribe();
    succeed(first.name);
    const request = http.expectOne(isUploadOf(second.name));
    uploads.pauseUploads();
    expect(request.cancelled).toBe(true);
    uploads.deleteUploadedFile(first).subscribe();
    const deletion = http.expectOne(firstDeleteUrl());
    uploads.resumeUploads().subscribe();
    deletion.flush(null);
    expect(uploads.paused()).toBe(true);
    http.expectNone(() => true);
    uploads.lock();
    expect(uploads.paused()).toBe(false);
    uploads.resumeUploads().subscribe();
    http.expectNone(() => true);
  });

  it('cancels an automatic retry on unsubscribe and permits another upload', () => {
    const subscription = uploads.upload([first]).subscribe();
    http.expectOne(isUploadOf('a.txt')).error(new ProgressEvent('error'));
    const request = http.expectOne(isUploadOf('a.txt'));
    subscription.unsubscribe();

    expect(request.cancelled).toBe(true);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.results()).toEqual([]);
    uploads.upload([second]).subscribe();
    expect(uploads.uploadingFile()).toBe(second);
    succeed('b.txt');
    expect(uploads.results().map((result) => result.file)).toEqual([second]);
  });

  it('cancels only one subscription and immediately starts waiting work from other selections', () => {
    const cancelledFiles = Array.from({ length: 4 }, (_, index) => new File([], `${index}.txt`));
    const subscription = uploads.upload(cancelledFiles).subscribe();
    const cancelledRequests = http.match(() => true);
    uploads.upload([first, second]).subscribe();
    http.expectNone(() => true);
    expect(uploads.uploadingFile()).toBe(cancelledFiles[0]);

    subscription.unsubscribe();

    expect(cancelledRequests.every((request) => request.cancelled)).toBe(true);
    http.expectNone(isUploadOf('3.txt'));
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(first);
    succeed('a.txt');
    expect(uploads.uploadingFile()).toBe(second);
    succeed('b.txt');
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.results().map((result) => result.file)).toEqual([first, second]);
    expect(uploads.failures()).toEqual([]);
  });

  it('withdraws a queued selection without affecting active uploads', () => {
    const files = [first, second, new File([], 'c.txt')];
    uploads.upload(files).subscribe();
    const active = http.expectOne(isUploadOf(first.name));
    const subscription = uploads.upload([new File([], 'cancelled.txt')]).subscribe();
    subscription.unsubscribe();

    expect(active.cancelled).toBe(false);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(first);
    flushUpload(active);
    succeed(second.name);
    succeed('c.txt');
    http.expectNone(() => true);
    expect(uploads.failures()).toEqual([]);
    expect(uploads.results()).toHaveLength(3);
  });

  it('dismisses only the removed failure while idle and preserves completed results', () => {
    const third = new File([], 'c.txt');
    uploads.upload([first, second, third]).subscribe();
    failUpload('a.txt');
    failUpload('b.txt');
    uploads.removePendingFile(first);
    expect(uploads.failures()).toHaveLength(2);
    succeed('c.txt');

    uploads.removePendingFile(first);
    expect(uploads.failures().map((failure) => failure.file)).toEqual([second]);
    expect(uploads.progress()).toBe(50);
    expect(uploads.completedFiles().has(second)).toBe(false);
    uploads.removePendingFile(second);
    expect(uploads.failures()).toEqual([]);
    expect(uploads.results().map((result) => result.file)).toEqual([third]);
    expect(uploads.progress()).toBe(100);
    expect(uploads.completedFiles().has(third)).toBe(true);
  });

  it('does not report completion when every failed file was removed without any success', () => {
    uploads.upload([first]).subscribe();
    failUpload('a.txt');
    uploads.removePendingFile(first);

    expect(uploads.failures()).toEqual([]);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.results()).toEqual([]);
  });

  it.each([204, 404])('removes an uploaded file using its server UUID after HTTP %s', (status) => {
    const file = new File(['contents'], 'résumé.txt');
    uploads.upload([file]).subscribe();
    const saved = uploadResponse(file);
    http.expectOne(isUploadOf(file.name)).flush(saved);
    expect(uploads.results()).toEqual([{ status: 'uploaded', file, uuid: saved.uuid, storedName: file.name, expiresAt: saved.expiresAt }]);

    const next = vi.fn();
    const deletion = uploads.deleteUploadedFile(file);
    expect(uploads.deleting()).toBe(false);
    http.expectNone(() => true);
    deletion.subscribe(next);
    expect(uploads.deleting()).toBe(true);
    expect(uploads.deletingFile()).toBe(file);
    expect(uploads.results()).toHaveLength(1);
    const request = http.expectOne({
      method: 'DELETE',
      url: `/api/v2/upload/group%2Fone/${saved.uuid}`,
    });
    expect(request.request.body).toBeNull();

    request.flush(null, { status, statusText: status === 204 ? 'No Content' : 'Not Found' });

    expect(next).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(uploads.deleting()).toBe(false);
    expect(uploads.deletingFile()).toBeNull();
    expect(uploads.results()).toEqual([]);
    expect(uploads.progress()).toBe(0);
    expect(uploads.completedFiles().size).toBe(0);
  });

  it('retains uploaded files after a delete error and permits retry', () => {
    uploads.upload([first, second]).subscribe();
    succeed(first.name);
    succeed(second.name);
    const results = uploads.results();
    const error = vi.fn();
    uploads.deleteUploadedFile(first).subscribe({ error });
    http
      .expectOne(firstDeleteUrl())
      .flush(
        { statusCode: 500, message: 'Storage unavailable' },
        { status: 500, statusText: 'Internal Server Error' },
      );

    expect(error).toHaveBeenCalledExactlyOnceWith(expect.any(HttpErrorResponse));
    expect(uploads.results()).toBe(results);
    expect(uploads.deleting()).toBe(false);
    expect(uploads.completedFiles().has(first)).toBe(true);
    expect(uploads.progress()).toBe(100);

    uploads.deleteUploadedFile(first).subscribe();
    http.expectOne(firstDeleteUrl()).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    expect(uploads.results().map((result) => result.file)).toEqual([second]);
  });

  it('never deletes a replacement through a stale selection or delayed subscription', () => {
    const replacement = new File(['replacement'], first.name);
    uploads.upload([first, second]).subscribe();
    succeed(first.name);
    succeed(second.name);
    const previous = uploads.results()[0];
    const delayed = uploads.deleteUploadedFile(first);
    uploads.upload([replacement]).subscribe();
    succeed(replacement.name);

    const current = uploads.results()[1];
    expect(current.uuid).not.toBe(previous.uuid);
    expect(uploads.results().map((result) => result.file)).toEqual([second, replacement]);
    expect(uploads.completedFiles().has(first)).toBe(false);
    const error = vi.fn();
    delayed.subscribe({ error });
    uploads.deleteUploadedFile(first).subscribe({ error });
    expect(error).toHaveBeenCalledTimes(2);
    http.expectNone(() => true);

    uploads.deleteUploadedFile(replacement).subscribe();
    http.expectOne('/api/v2/upload/group%2Fone/' + current.uuid).flush(null);
    expect(uploads.results().map((result) => result.file)).toEqual([second]);
    expect(uploads.completedFiles().size).toBe(1);
  });

  it('binds delayed Delete all and single deletes to the original publication of a File', () => {
    uploads.upload([first]).subscribe();
    succeed(first.name);
    const original = uploads.results()[0];
    const remove = uploads.deleteUploadedFile(first);
    const removeAll = uploads.deleteAll([first]);
    uploads.upload([first]).subscribe();
    succeed(first.name);
    const replacement = uploads.results()[0];
    expect(replacement.uuid).not.toBe(original.uuid);
    const error = vi.fn();
    const result = vi.fn();
    remove.subscribe({ error });
    removeAll.subscribe(result);
    expect(error).toHaveBeenCalledOnce();
    expect(result).toHaveBeenCalledExactlyOnceWith({ file: first, deleted: false });
    expect(uploads.results()).toEqual([replacement]);
    http.expectNone(() => true);
  });

  it('waits for deletion before starting a replacement queued during the request', () => {
    uploads.upload([first]).subscribe();
    succeed(first.name);
    uploads.deleteUploadedFile(first).subscribe();
    const deletion = http.expectOne(firstDeleteUrl());
    const replacement = new File(['replacement'], first.name);
    uploads.upload([replacement]).subscribe();
    http.expectNone(isUploadOf(first.name));
    expect(uploads.uploadingFile()).toBeNull();

    deletion.flush(null, { status: 204, statusText: 'No Content' });
    expect(uploads.deleting()).toBe(false);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(replacement);
    succeed(replacement.name);
    expect(uploads.uploadingFile()).toBeNull();

    expect(uploads.results().map((result) => result.file)).toEqual([replacement]);
    expect(uploads.completedFiles().has(first)).toBe(false);
  });

  it.each(['failure', 'unsubscribe'] as const)(
    'starts waiting uploads after deletion ends with %s',
    (outcome) => {
      uploads.upload([first]).subscribe();
      succeed(first.name);
      const error = vi.fn();
      const subscription = uploads.deleteUploadedFile(first).subscribe({ error });
      const deletion = http.expectOne(firstDeleteUrl());
      uploads.upload([second]).subscribe();
      http.expectNone(isUploadOf(second.name));

      if (outcome === 'failure') {
        deletion.error(new ProgressEvent('error'));
        expect(error).toHaveBeenCalledExactlyOnceWith(expect.any(HttpErrorResponse));
      } else {
        subscription.unsubscribe();
        expect(deletion.cancelled).toBe(true);
        expect(error).not.toHaveBeenCalled();
      }

      expect(uploads.deleting()).toBe(false);
      expect(uploads.uploading()).toBe(true);
      succeed(second.name);
      expect(uploads.results().map((result) => result.file)).toEqual([first, second]);
      expect(uploads.uploading()).toBe(false);
      expect(uploads.failures()).toEqual([]);
    },
  );

  it('rejects deleting untracked files or overlapping upload and delete operations', () => {
    const error = vi.fn();
    uploads.deleteUploadedFile(first).subscribe({ error });
    http.expectNone(() => true);
    uploads.upload([first, second]).subscribe();
    succeed(first.name);
    uploads.deleteUploadedFile(first).subscribe({ error });
    http.expectNone((request) => request.method === 'DELETE');
    succeed(second.name);

    uploads.deleteUploadedFile(first).subscribe();
    const deletion = http.expectOne(firstDeleteUrl());
    uploads.deleteUploadedFile(second).subscribe({ error });
    expect(error).toHaveBeenCalledTimes(3);
    expect(uploads.deleting()).toBe(true);
    http.expectNone(() => true);
    deletion.flush(null, { status: 204, statusText: 'No Content' });

    expect(uploads.results().map((result) => result.file)).toEqual([second]);
    expect(uploads.deleting()).toBe(false);
  });

  it('cancels deletion and queued uploads when its injection context is destroyed', () => {
    uploads.upload([first]).subscribe();
    succeed(first.name);
    const next = vi.fn();
    const error = vi.fn();
    uploads.deleteUploadedFile(first).subscribe({ next, error });
    const deletion = http.expectOne(firstDeleteUrl());
    uploads.upload([second]).subscribe();
    http.expectNone(isUploadOf(second.name));

    TestBed.resetTestingModule();

    expect(deletion.cancelled).toBe(true);
    expect(uploads.deleting()).toBe(false);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.results().map((result) => result.file)).toEqual([first]);
    expect(next).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    uploads.deleteUploadedFile(first).subscribe({ next, error });
    http.expectNone(() => true);
  });

  it.each(['upload', 'deletion'])(
    'ignores a deferred %s subscribed after destruction',
    (operation) => {
      uploads.upload([first]).subscribe();
      succeed(first.name);
      const attempt: Observable<UploadOutcome | void> =
        operation === 'upload' ? uploads.upload([second]) : uploads.deleteUploadedFile(first);
      TestBed.resetTestingModule();
      const results = uploads.results();
      const failures = uploads.failures();
      const next = vi.fn();
      const error = vi.fn();
      const complete = vi.fn();

      attempt.subscribe({ next, error, complete });

      expect(complete).toHaveBeenCalledOnce();
      expect(next).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      expect(uploads.results()).toBe(results);
      expect(uploads.failures()).toBe(failures);
      expect(uploads.uploading()).toBe(false);
      expect(uploads.deleting()).toBe(false);
      expect(uploads.uploadingFile()).toBeNull();
      expect(uploads.progress()).toBe(0);
      http.expectNone(() => true);
    },
  );

  it('honors early unsubscribe even when a request completes synchronously', () => {
    const uploadFile = vi
      .spyOn(TestBed.inject(TransferApi), 'uploadFileEvents')
      .mockReturnValue(
        of(new HttpResponse({ body: uploadResponse(first) })),
      );
    uploads.upload([first, second]).pipe(take(1)).subscribe();

    expect(uploadFile).toHaveBeenCalledExactlyOnceWith(
      'group/one', { file: first, filename: first.name }, 'a'.repeat(43), false,
    );
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.results().map((result) => result.file)).toEqual([first]);
  });

  it('preserves the uploading state of an attempt started in a completion callback', () => {
    uploads.upload([first]).subscribe({
      complete: () => uploads.upload([second]).subscribe(),
    });
    succeed('a.txt');

    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(second);
    expect(uploads.results()).toHaveLength(1);
    succeed('b.txt');
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.results()).toHaveLength(2);
  });
});
