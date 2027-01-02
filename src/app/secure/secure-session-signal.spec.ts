import { HttpEventType, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { API_BASE_URL } from '../api/api-base-url';
import { SecureApi } from '../api/secure-api';
import { environmentFixture } from '../api/test/environment';
import { manifestFixture } from '../api/test/manifest';
import { fileUuid, flushSender, senderGrant } from '../api/test/sender';
import { TransferApi } from '../api/transfer-api';
import { transferExpiryInterceptor } from '../api/transfer-expiry';
import { downloadSignal } from '../download/download-signal';
import { mockBrowserDownloads, mockDownloadClaims, originalHeaders } from '../download/test/browser-download';
import { EnvironmentSettings } from '../environment/environment-settings';
import { mockObjectUrls } from '../files/test/object-urls';
import { TransferEvents } from '../transfer/transfer-events';
import { uploadSignal } from '../upload/upload-signal';
import { encryptedSize, SecureFile } from './secure-types';
import { TestWorker } from './test/worker';

interface ListedFile extends SecureFile {
  uuid: string;
  name: string;
  preview: boolean;
}

const uuid = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const entry: ListedFile = {
  uuid: fileUuid(1), encryptedName: 'A'.repeat(72),
  name: 'private 北.png',
  size: 100,
  preview: true,
};
const file = new File(['secret'], entry.name, { type: 'image/png' });
const userSecret = 'a test transfer key for sender';
const base = '/custom/secure';
const transfer = base + '/transfer/' + uuid;
const url = base + '/manifest/' + uuid;
const upload = base + '/upload/' + uuid;
const thumb = base + '/thumbnail/' + uuid + '/';
const writeToken = 's'.repeat(43);
const download = base + '/download/' + uuid + '/';
const original = new Blob([new Uint8Array(encryptedSize(entry.size))], { type: 'application/octet-stream' });
const preview = new Blob(['thumbnail'], { type: 'application/octet-stream' });

describe('Secure Share signals', () => {
  let http: HttpTestingController;
  let expiresAt: string;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', TestWorker);
    expiresAt = new Date(Date.now() + 60_000).toISOString();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([transferExpiryInterceptor])),
        provideHttpClientTesting(),
        { provide: TransferApi, useClass: SecureApi },
        { provide: TransferEvents, useValue: { refreshes: () => NEVER } },
        { provide: API_BASE_URL, useValue: '/custom/' },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function initializeSender() {
    const sender = TestBed.runInInjectionContext(() => uploadSignal(uuid));
    sender.upload([file]).subscribe();
    sender.initialize('');
    http.expectNone(() => true);
    expect(sender.locked()).toBe(true);
    sender.initialize(userSecret);
    const worker = TestWorker.current;
    sender.initialize(userSecret);
    expect(TestWorker.current).toBe(worker);
    expect(sender.unlocking()).toBe(true);
    worker.finish('create', manifestFixture);
    expect(sender.locked()).toBe(false);
    expect(sender.unlocking()).toBe(false);
    http.expectNone(() => true);
    return { sender, worker };
  }

  function startUpload() {
    const { sender, worker } = initializeSender();
    sender.upload([file]).subscribe();
    worker.finish('encrypt', { entry, original, preview });
    const request = http.expectOne({ url: transfer, method: 'PUT' });
    expect(request.request.body).toBeNull();
    expect(request.request.headers.has('Authorization')).toBe(false);
    flushSender(request, senderGrant(writeToken, expiresAt));
    const setup = mutation(url);
    expect(setup.request.body).toEqual(manifestFixture);
    expect(setup.request.serializeBody()).toBe(JSON.stringify(manifestFixture));
    return { sender, worker, setup };
  }

  function mutation(path: string, method = 'PUT') {
    const request = http.expectOne({ url: path, method });
    expect(request.request.headers.get('Authorization')).toBe('Bearer ' + writeToken);
    if (method === 'PUT') {
      expect(request.request.headers.get('Content-Type')).toBe('application/json');
    }
    return request;
  }

  function getManifest(path = url) {
    const request = http.expectOne({ method: 'GET', url: path });
    expect(request.request.headers.has('Authorization')).toBe(false);
    expect(request.request.responseType).toBe('json');
    request.flush(manifestFixture, { headers: { 'Transfer-Expires-At': expiresAt } });
  }

  it('names Secure Copy in the error when setup fails', () => {
    const sender = TestBed.runInInjectionContext(() => uploadSignal(uuid));
    sender.initialize(userSecret);
    TestWorker.current.finish('create', null, true);
    http.expectNone(() => true);
    expect(sender.error()).toContain('Could not start Secure Copy.');
  });

  function startDownload() {
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    getManifest();
    return receiver;
  }

  function storedFile({ uuid: id, encryptedName, size, preview }: ListedFile) {
    return {
      uuid: id, filename: encryptedName, burn: false, size: encryptedSize(size), expiresAt,
      thumbnailUrl: preview ? '/secure/thumbnail/' + uuid + '/' + id : null,
      thumbnailLargeUrl: null,
    };
  }

  function list(entries: ListedFile[]) {
    mockDownloadClaims();
    TestWorker.current.finish('unlock', null);
    const listing = http.expectOne({ method: 'GET', url: base + '/download/' + uuid });
    expect(listing.request.headers.has('Authorization')).toBe(false);
    listing.flush({ files: entries.map(storedFile) });
    if (entries.length) {
      expect(TestWorker.current.jobs[0].data).toEqual({ encryptedNames: entries.map(e => e.encryptedName) });
      TestWorker.current.finish('names', entries.map(e => e.name));
    }
  }

  it('isolates two sessions sharing the same secure HTTP client', () => {
    const { sender, worker } = initializeSender();
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(other));
    receiver.load(userSecret);
    const recipient = TestWorker.current;
    expect(recipient).not.toBe(worker);
    getManifest(base + '/manifest/' + other);
    sender.lock();
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(recipient.terminate).not.toHaveBeenCalled();
    recipient.finish('unlock', null);
    http.expectOne(base + '/download/' + other).flush({ files: [] });
    expect(receiver.locked()).toBe(false);
    expect(receiver.error()).toBeNull();
    receiver.lock();
    expect(recipient.terminate).toHaveBeenCalledOnce();
  });

  it('keeps manifest publication active after a file is cancelled', () => {
    const { sender, worker } = initializeSender();
    const pending = sender.upload([file]).subscribe();
    worker.finish('encrypt', { entry, original, preview });
    flushSender(http.expectOne(transfer), senderGrant(writeToken, expiresAt));
    const setup = mutation(url);
    const first = mutation(upload, 'POST');
    pending.unsubscribe();
    expect(first.cancelled).toBe(true);
    expect(setup.cancelled).toBe(false);
    setup.flush(null);
    expect(sender.manifestStatus()).toBe('ready');
    expect(sender.canShare()).toBe(false);
    sender.upload([file]).subscribe();
    expect(worker.jobs).toHaveLength(0);
    mutation(upload, 'POST').flush(storedFile(entry));
    expect(sender.canShare()).toBe(true);
    http.expectNone(() => true);
  });

  it('continues with the same encrypted upload and shares confirmed files while paused', () => {
    const { sender, worker, setup } = startUpload();
    const next = new File(['second'], 'second.txt');
    const second = { ...entry, uuid: fileUuid(2), encryptedName: 'B'.repeat(72), name: next.name, preview: false };
    sender.upload([next]).subscribe();
    setup.flush(null);
    mutation(upload, 'POST').flush(storedFile(entry));
    worker.finish('encrypt', { entry: second, original });
    const pending = mutation(upload, 'POST');
    expect(sender.canShare()).toBe(false);

    sender.pauseUploads();
    expect(pending.cancelled).toBe(true);
    expect(sender.paused()).toBe(true);
    expect(sender.canShare()).toBe(true);
    expect(sender.failures()).toEqual([]);
    expect(worker.terminate).not.toHaveBeenCalled();

    sender.resumeUploads().subscribe();
    expect(sender.canShare()).toBe(false);
    expect(worker.jobs).toHaveLength(0);
    const resumed = mutation(upload, 'POST');
    expect((resumed.request.body.get('file') as File).name).toBe(second.encryptedName);
    resumed.flush(storedFile(second));
    expect(sender.canShare()).toBe(true);
    expect(sender.results().map((result) => result.file)).toEqual([file, next]);
  });

  it('ignores encryption results arriving after Cancel', () => {
    const { sender, worker } = initializeSender();
    sender.upload([file]).subscribe();
    sender.pauseUploads();
    worker.finish('encrypt', { entry, original, preview });
    http.expectNone(() => true);
    expect(sender.paused()).toBe(true);
    expect(sender.canShare()).toBe(false);
    sender.resumeUploads().subscribe();
    worker.finish('encrypt', { entry, original, preview });
    flushSender(http.expectOne(transfer), senderGrant(writeToken, expiresAt));
    mutation(url).flush(null);
    mutation(upload, 'POST').flush(storedFile(entry));
    expect(sender.canShare()).toBe(true);
  });

  it('keeps key setup local until a file is ready to upload', () => {
    const { sender, worker } = initializeSender();
    vi.advanceTimersByTime(3_600_001);
    expect(sender.locked()).toBe(false);
    sender.upload([]).subscribe();
    sender.upload([file]).subscribe();
    worker.finish('encrypt', null, true);
    worker.finish('encrypt', null, true);
    expect(sender.failures()).toHaveLength(1);
    http.expectNone(() => true);
  });

  it('lets the first and subsequent files finish before the single manifest request', () => {
    const { sender, worker, setup } = startUpload();
    const next = new File(['second'], 'second.txt');
    const second = { ...entry, uuid: fileUuid(2), encryptedName: 'B'.repeat(72), name: next.name, preview: false };
    sender.upload([next]).subscribe();
    mutation(upload, 'POST').flush(storedFile(entry));
    expect(sender.results()).toHaveLength(1);
    worker.finish('encrypt', { entry: second, original });
    mutation(upload, 'POST').flush(storedFile(second));
    expect(sender.canShare()).toBe(false);
    expect(sender.results()).toHaveLength(2);
    expect(sender.uploading()).toBe(false);
    expect(sender.manifestStatus()).toBe('pending');
    sender.retryManifest();
    http.expectNone(() => true);
    setup.flush(null);
    expect(sender.canShare()).toBe(true);
    expect(sender.manifestStatus()).toBe('ready');
    sender.retryManifest();
    http.expectNone(() => true);
  });

  it('retries the same manifest independently and preserves successful uploads', () => {
    const { sender, worker, setup } = startUpload();
    const pending = mutation(upload, 'POST');
    setup.error(new ProgressEvent('error'));
    const retry = mutation(url);
    expect(retry.request.body).toEqual(manifestFixture);
    retry.error(new ProgressEvent('error'));
    expect(sender.manifestStatus()).toBe('failed');
    expect(pending.cancelled).toBe(false);
    pending.flush(storedFile(entry));
    expect(sender.results()).toHaveLength(1);
    expect(sender.failures()).toHaveLength(0);
    sender.retryManifest();
    sender.retryManifest();
    expect(sender.manifestStatus()).toBe('pending');
    const manual = mutation(url);
    expect(manual.request.body).toEqual(manifestFixture);
    manual.flush(null, { status: 204, statusText: 'No Content' });
    expect(sender.manifestStatus()).toBe('ready');
    expect(worker.jobs).toHaveLength(0);
    http.expectNone(() => true);
  });

  it('reuses the encrypted file when transfer creation needs a retry', () => {
    const { sender, worker } = initializeSender();
    sender.upload([file]).subscribe();
    worker.finish('encrypt', { entry, original, preview });
    http.expectOne(transfer).error(new ProgressEvent('error'));
    http.expectNone(url);
    http.expectNone(upload);
    flushSender(http.expectOne(transfer), senderGrant(writeToken, expiresAt));
    mutation(url).flush(null);
    mutation(upload, 'POST').flush(storedFile(entry));
    expect(sender.results()).toHaveLength(1);
    expect(worker.jobs).toHaveLength(0);
  });

  it.each([
    [file.size - 1, 512, 'File exceeds the maximum size of 5 bytes.'],
    [file.size, encryptedSize(file.size) - 1, 'Transfer exceeds the maximum size of 46 bytes.'],
  ] as const)('skips encryption and transfer creation when the file cannot fit (%i, %i)', (maxFileBytes, maxTransferBytes, message) => {
    TestBed.inject(EnvironmentSettings).load();
    http.expectOne('/custom/environment').flush({ ...environmentFixture, maxFileBytes, maxTransferBytes });
    const { sender, worker } = initializeSender();
    const result = vi.fn();
    sender.upload([file]).subscribe(result);
    expect(result).toHaveBeenCalledExactlyOnceWith({ status: 'rejected', file, message });
    expect(worker.jobs).toEqual([]);
    expect(sender.uploading()).toBe(false);
    expect(sender.canRetry()).toBe(false);
    http.expectNone(() => true);
  });

  it('uses public settings for secure errors and never retries a rejected file', () => {
    TestBed.inject(EnvironmentSettings).load();
    http.expectOne('/custom/environment').flush(environmentFixture);
    const { sender, worker } = initializeSender();
    const outcome = vi.fn();
    sender.upload([file]).subscribe(outcome);
    worker.finish('encrypt', { entry, original, preview });
    flushSender(http.expectOne(transfer), senderGrant(writeToken, expiresAt));
    mutation(url).flush(null);
    mutation(upload, 'POST').flush(
      { code: 'FILE_TOO_LARGE' },
      { status: 413, statusText: 'Payload Too Large' },
    );
    expect(outcome).toHaveBeenCalledExactlyOnceWith({
      file, status: 'rejected', message: 'File exceeds the maximum size of 25 MB.',
    });
    expect(sender.failures()).toEqual([]);
    expect(sender.canRetry()).toBe(false);
    expect(sender.results()).toEqual([]);
    expect(sender.uploading()).toBe(false);
    http.expectNone(() => true);
  });

  it('submits large encrypted uploads and reports API limits without resending rejected bytes', () => {
    const { sender, worker } = initializeSender();
    const large = new File([], 'large.bin');
    Object.defineProperty(large, 'size', { value: 100_000_001 });
    const outcome = vi.fn();
    sender.upload([large]).subscribe(outcome);
    worker.finish('encrypt', {
      entry: { ...entry, name: large.name, size: large.size, preview: false },
      original,
    });
    flushSender(http.expectOne(transfer), senderGrant(writeToken, expiresAt));
    mutation(url).flush(null);
    mutation(upload, 'POST').flush(
      { message: 'File limit reached' },
      { status: 413, statusText: 'Payload Too Large' },
    );
    expect(outcome).toHaveBeenCalledExactlyOnceWith({
      file: large, status: 'rejected', message: 'This upload exceeds a file, transfer, or storage limit.',
    });
    expect(sender.failures()).toEqual([]);
    expect(sender.results()).toEqual([]);
    expect(sender.uploading()).toBe(false);
    http.expectNone(() => true);
  });

  it('removes a failed encrypted upload when a manual retry returns HTTP 413', () => {
    const { sender, setup, worker } = startUpload();
    setup.flush(null);
    mutation(upload, 'POST').error(new ProgressEvent('error'));
    mutation(upload, 'POST').error(new ProgressEvent('error'));
    expect(sender.failures()).toEqual([{
      file,
      status: 'failed',
      message: 'No response received. Check your connection and select Retry upload.',
    }]);
    expect(sender.canRetry()).toBe(true);

    const outcome = vi.fn();
    sender.retryFailed([file]).subscribe(outcome);
    mutation(upload, 'POST').flush(null, { status: 413, statusText: 'Payload Too Large' });
    expect(outcome).toHaveBeenCalledExactlyOnceWith({
      file, status: 'rejected', message: 'This upload exceeds a file, transfer, or storage limit.',
    });
    expect(sender.failures()).toEqual([]);
    expect(sender.canRetry()).toBe(false);
    expect(worker.jobs).toHaveLength(0);
    http.expectNone(() => true);
  });

  it.each([
    { uuid: 'malformed' },
    { filename: 'Z'.repeat(72) },
  ])('retains the staged payload when a publication returns %j', (invalid) => {
    const { sender, worker, setup } = startUpload();
    setup.flush(null);
    const saved = storedFile(entry);
    mutation(upload, 'POST').flush({ ...saved, ...invalid });
    expect(sender.results()).toEqual([]);
    expect(sender.canShare()).toBe(false);
    expect(worker.jobs).toEqual([]);
    const retry = mutation(upload, 'POST');
    const form = retry.request.body as FormData;
    expect(form.get('file')).toMatchObject({ name: entry.encryptedName, size: original.size });
    expect(form.get('thumbnail')).toMatchObject({ name: entry.encryptedName, size: preview.size });
    retry.flush(saved);
    expect(sender.results()[0].uuid).toBe(entry.uuid);
    expect(sender.canShare()).toBe(true);
  });

  it('retries with the same encrypted multipart names and deletes by the returned UUID', () => {
    const { sender, worker, setup } = startUpload();
    const first = mutation(upload, 'POST');
    setup.flush(null);
    const form = first.request.body as FormData;
    expect(Array.from(form.keys())).toEqual(['file', 'thumbnail']);
    expect((form.get('file') as File).name).toBe(entry.encryptedName);
    expect((form.get('thumbnail') as File).name).toBe(entry.encryptedName);
    expect(first.request.headers.has('Content-Type')).toBe(false);
    first.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(sender.progress()).toBe(50);
    first.error(new ProgressEvent('error'));
    const retry = mutation(upload, 'POST');
    expect((retry.request.body.get('file') as File).name).toBe(entry.encryptedName);
    retry.flush(storedFile(entry));
    expect(sender.results()).toEqual([{ status: 'uploaded', file, uuid: entry.uuid, storedName: entry.encryptedName, expiresAt }]);
    http.expectNone((request) => request.url.includes('/download/'));
    expect(sender.completedFiles().get(file)).toBe(expiresAt);
    sender.deleteUploadedFile(file).subscribe();
    mutation(upload + '/' + entry.uuid, 'DELETE').flush(null);
    expect(sender.results()).toEqual([]);
    expect(worker.jobs).toEqual([]);
    http.expectNone(url);
  });

  it('clears failed and paused files locally and deletes encrypted uploads in reverse display order', () => {
    const { sender, worker, setup } = startUpload();
    const next = new File(['second'], 'second.txt');
    const second = { ...entry, uuid: fileUuid(2), encryptedName: 'B'.repeat(72), name: next.name, preview: false };
    const failed = new File([], 'failed.txt');
    const pending = new File([], 'paused.txt');
    setup.flush(null);
    mutation(upload, 'POST').flush(storedFile(entry));
    sender.upload([next, failed, pending]).subscribe();
    worker.finish('encrypt', { entry: second, original });
    mutation(upload, 'POST').flush(storedFile(second));
    worker.finish('encrypt', {
      entry: { ...second, uuid: fileUuid(3), encryptedName: 'C'.repeat(72), name: failed.name },
      original,
    });
    mutation(upload, 'POST').flush(null, { status: 500, statusText: 'Server Error' });
    mutation(upload, 'POST').flush(null, { status: 500, statusText: 'Server Error' });
    sender.pauseUploads();
    expect(sender.failures()[0].file).toBe(failed);

    const outcomes = vi.fn();
    sender.deleteAll([next, failed, pending, file]).subscribe(outcomes);
    expect(sender.deletingAll()).toBe(true);
    expect(sender.canShare()).toBe(false);
    const firstDelete = mutation(upload + '/' + entry.uuid, 'DELETE');
    sender.deleteAll([file]).subscribe(outcomes);
    sender.resumeUploads().subscribe();
    http.expectNone(() => true);
    expect(sender.paused()).toBe(true);
    firstDelete.flush(null, { status: 500, statusText: 'Server Error' });
    mutation(upload + '/' + second.uuid, 'DELETE').flush(null);

    expect(outcomes.mock.calls).toEqual([
      [{ file, deleted: false }],
      [{ file: pending, deleted: true }],
      [{ file: failed, deleted: true }],
      [{ file: next, deleted: true }],
    ]);
    expect(sender.failures()).toEqual([]);
    expect(sender.paused()).toBe(false);
    expect(sender.deleting()).toBe(false);
    expect(sender.results().map((result) => result.file)).toEqual([file]);
    expect(sender.canShare()).toBe(true);
    sender.deleteAll([file]).subscribe();
    mutation(upload + '/' + entry.uuid, 'DELETE').flush(null, {
      status: 404, statusText: 'Not Found',
    });
    expect(sender.results()).toEqual([]);
    expect(sender.locked()).toBe(false);
    http.expectNone(() => true);
  });

  it('uses the Secure upload response without fetching the listing or exposing the encrypted name', () => {
    const { sender, setup, worker } = startUpload();
    setup.flush(null);
    mutation(upload, 'POST').flush(storedFile(entry));
    expect(sender.completedFiles().get(file)).toBe(expiresAt);
    expect(sender.results()[0].file.name).toBe(entry.name);
    expect(sender.canShare()).toBe(true);
    expect(worker.jobs).toHaveLength(0);
    http.expectNone(() => true);
  });

  it('keeps the file UUID for removal when the upload deadline is invalid', () => {
    const { sender, setup } = startUpload();
    setup.flush(null);
    mutation(upload, 'POST').flush({ ...storedFile(entry), expiresAt: 'invalid' });
    http.expectNone(() => true);
    expect(sender.canShare()).toBe(false);
    expect(sender.expiredFiles().has(file)).toBe(true);
    sender.deleteUploadedFile(file).subscribe();
    mutation(upload + '/' + entry.uuid, 'DELETE').flush(null);
    expect(sender.results()).toEqual([]);
  });

  it('marks missing or invalid deadlines expired without using the session deadline', () => {
    const receiver = startDownload();
    TestWorker.current.finish('unlock', null);
    http.expectOne(base + '/download/' + uuid).flush({
      files: [undefined, 'invalid', expiresAt].map((deadline, i) => ({
        ...storedFile({ ...entry, uuid: fileUuid(i), encryptedName: String(i).repeat(72), preview: i !== 2 }),
        expiresAt: deadline,
      })),
    });
    TestWorker.current.finish('names', ['first', 'second', 'third']);
    expect(receiver.files().map((row) => row.expired)).toEqual([true, true, false]);
    expect(receiver.selectedCount()).toBe(1);
    expect(receiver.locked()).toBe(false);
    http.expectNone(() => true);
  });

  it('unlocks before requesting the encrypted list and rejects duplicate file UUIDs', () => {
    const receiver = startDownload();
    http.expectNone(base + '/download/' + uuid);
    TestWorker.current.finish('unlock', null);
    const item = storedFile(entry);
    http.expectOne(base + '/download/' + uuid).flush({ files: [item, item] });
    expect(receiver.locked()).toBe(false);
    expect(receiver.error()).toBe('Could not load the file list.');
    expect(TestWorker.current.jobs).toHaveLength(0);
    expect(receiver.files()).toEqual([]);
  });

  it('retries only the listing after unlock and leaves file and transfer limits to the API', () => {
    const receiver = startDownload();
    const worker = TestWorker.current;
    worker.finish('unlock', null);
    http.expectOne(base + '/download/' + uuid).error(new ProgressEvent('error'));
    expect(receiver.locked()).toBe(false);
    expect(receiver.error()).toBe('Could not load the file list.');
    expect(receiver.canRefresh()).toBe(true);
    expect(worker.terminate).not.toHaveBeenCalled();

    receiver.refresh();
    http.expectOne(base + '/download/' + uuid).flush({
      files: [{ ...storedFile(entry), thumbnailUrl: {} }],
    });
    expect(receiver.error()).toBe('Could not load the file list.');
    expect(worker.jobs).toHaveLength(0);

    receiver.load();
    const entries = Array.from({ length: 1001 }, (_, i) => ({
      uuid: fileUuid(i), encryptedName: String(i).padStart(72, '0'), name: String(i), size: 100_000_001, preview: false,
    }));
    http.expectOne(base + '/download/' + uuid).flush({
      files: entries.map(storedFile),
    });
    worker.finish('names', entries.map(({ name }) => name));
    expect(receiver.error()).toBeNull();
    expect(receiver.selectedCount()).toBe(entries.length);
    expect(receiver.files()[0].size).toBe(100_000_001);
    receiver.lock();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('keeps individual sender deadlines when an upload renews access before a late manifest', () => {
    const { sender, setup, worker } = startUpload();
    const renewed = new Date(Date.now() + 120_000).toISOString();
    mutation(upload, 'POST').flush(
      storedFile(entry),
      { headers: { 'Transfer-Expires-At': renewed } },
    );
    setup.flush(null, { headers: { 'Transfer-Expires-At': expiresAt } });
    expect(sender.completedFiles().get(file)).toBe(expiresAt);
    vi.advanceTimersByTime(60_000);
    expect(sender.expiredFiles().has(file)).toBe(true);
    expect(sender.locked()).toBe(false);
    http.expectNone(() => true);

    vi.advanceTimersByTime(60_000);
    http.expectOne({ method: 'HEAD', url: transfer }).flush(null, {
      status: 404, statusText: 'Expired',
    });
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(sender.locked()).toBe(true);
  });

  it('requires the shared transfer deadline before unlocking a manifest', () => {
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    http.expectOne(url).flush(manifestFixture, { headers: { 'X-Expires-At': expiresAt } });
    expect(TestWorker.current.jobs).toHaveLength(0);
    expect(TestWorker.current.terminate).toHaveBeenCalledOnce();
    expect(receiver.locked()).toBe(true);
    http.expectNone(base + '/download/' + uuid);
  });

  it('honors each secure file deadline and checks for renewal without the sender token', () => {
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    const initial = new Date(Date.now() + 30_000).toISOString();
    http.expectOne(url).flush(manifestFixture, {
      headers: { 'Transfer-Expires-At': initial },
    });
    const worker = TestWorker.current;
    worker.finish('unlock', null);
    mockDownloadClaims();
    const second = { ...entry, name: 'new.txt', uuid: fileUuid(2), encryptedName: 'B'.repeat(72) };
    const firstExpires = new Date(Date.now() + 1000).toISOString();
    http.expectOne(base + '/download/' + uuid).flush({
      files: [entry, second].map((file, index) => ({
        ...storedFile({ ...file, preview: false }),
        expiresAt: index ? expiresAt : firstExpires,
      })),
    });
    worker.finish('names', [entry.name, second.name]);
    expect(receiver.files().map((item) => item.expiresAt)).toEqual([firstExpires, expiresAt]);
    vi.advanceTimersByTime(1000);
    expect(receiver.files()[0].expired).toBe(true);
    expect(receiver.selectedCount()).toBe(1);
    receiver.download(receiver.files()[0]);
    http.expectNone(() => true);
    vi.advanceTimersByTime(29_000);
    const status = http.expectOne({ method: 'HEAD', url: transfer });
    expect(status.request.headers.has('Authorization')).toBe(false);
    expect(worker.terminate).not.toHaveBeenCalled();
    status.flush(null, {
      status: 204, statusText: 'No Content', headers: { 'Transfer-Expires-At': expiresAt },
    });
    expect(receiver.locked()).toBe(false);
    expect(receiver.files()[0].expired).toBe(true);
    receiver.downloadAll();
    http.expectOne(download + second.uuid).flush(original, { headers: originalHeaders });
    expect(worker.jobs[0].op).toBe('decrypt');
    receiver.lock();
    expect(worker.terminate).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(30_000);
    http.expectNone(() => true);
  });

  it('keeps the secure deadline when removing a file already missing on the server', () => {
    const { sender, setup, worker } = startUpload();
    setup.flush(null);
    mutation(upload, 'POST').flush(storedFile(entry));
    vi.advanceTimersByTime(30_000);
    sender.deleteUploadedFile(file).subscribe();
    mutation(upload + '/' + entry.uuid, 'DELETE').flush(null, {
      status: 404, statusText: 'Missing file',
      headers: { 'Transfer-Expires-At': new Date(Date.now() + 60_000).toISOString() },
    });
    expect(sender.results()).toEqual([]);
    expect(sender.locked()).toBe(false);
    vi.advanceTimersByTime(30_000);
    const check = http.expectOne({ method: 'HEAD', url: transfer });
    expect(check.request.headers.has('Authorization')).toBe(false);
    check.flush(null, { status: 404, statusText: 'Expired' });
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(sender.locked()).toBe(true);
  });

  it('cancels an obsolete status check when a successful write arrives', () => {
    const { sender, setup } = startUpload();
    const pending = mutation(upload, 'POST');
    setup.flush(null);
    vi.advanceTimersByTime(60_000);
    const checking = http.expectOne({ method: 'HEAD', url: transfer });
    const renewed = new Date(Date.now() + 30_000).toISOString();
    pending.flush(
      { ...storedFile(entry), expiresAt: renewed },
      { headers: { 'Transfer-Expires-At': renewed } },
    );
    expect(checking.cancelled).toBe(true);
    expect(sender.locked()).toBe(false);
    vi.advanceTimersByTime(30_000);
    const next = http.expectOne({ method: 'HEAD', url: transfer });
    vi.advanceTimersByTime(10_000);
    expect(next.cancelled).toBe(true);
    expect(sender.locked()).toBe(true);
    expect(sender.error()).toContain('Could not verify');
  });

  it('cancels expired uploads and resets the key prompt without an error', () => {
    const { sender, worker, setup } = startUpload();
    const pending = mutation(upload, 'POST');
    vi.advanceTimersByTime(60_001);
    const status = http.expectOne({ method: 'HEAD', url: transfer });
    expect(status.request.headers.has('Authorization')).toBe(false);
    expect(pending.cancelled).toBe(false);
    status.flush(null, { status: 404, statusText: 'Expired' });
    expect(pending.cancelled).toBe(true);
    expect(setup.cancelled).toBe(true);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(sender.locked()).toBe(true);
    expect(sender.uuid()).not.toBe(uuid);
    expect(sender.uploading()).toBe(false);
    expect(sender.error()).toBeNull();
    expect(sender.failures()).toHaveLength(0);
  });

  it.each([
    null,
    {},
    { ...manifestFixture, version: 3 },
    { ...manifestFixture, kdf: null },
    { ...manifestFixture, kdf: { ...manifestFixture.kdf, memoryMiB: 4096 } },
    { ...manifestFixture, kdf: { ...manifestFixture.kdf, iterations: 0 } },
    { ...manifestFixture, kdf: { ...manifestFixture.kdf, algorithm: 'other' } },
    { ...manifestFixture, salt: 'A'.repeat(21) + 'B' },
    { ...manifestFixture, nonce: 'A'.repeat(31) },
    { ...manifestFixture, wrappedTransferKey: manifestFixture.wrappedTransferKey + '=' },
    { ...manifestFixture, files: [] },
  ])('rejects invalid JSON encryption details before sending them to the worker (#%#)', (body) => {
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    http.expectOne(url).flush(body, { headers: { 'Transfer-Expires-At': expiresAt } });
    expect(TestWorker.current.jobs).toHaveLength(0);
    expect(TestWorker.current.terminate).toHaveBeenCalledOnce();
    expect(receiver.locked()).toBe(true);
    expect(receiver.unlocking()).toBe(false);
    expect(receiver.error()).toBeTruthy();
  });

  it('keeps the gallery locked on failure and cancels requests and late unlocks on navigation', () => {
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    expect(receiver.locked()).toBe(true);
    receiver.load();
    http.expectNone(() => true);
    receiver.load(userSecret);
    receiver.load(userSecret);
    getManifest();
    const job = TestWorker.current.jobs[0];
    expect(job.op).toBe('unlock');
    if (job.op === 'unlock') {
      expect(job.data.manifest).toEqual(manifestFixture);
      expect(TestWorker.current.transfer).toEqual([job.data.userSecret.buffer]);
    }
    TestWorker.current.finish('unlock', null, true);
    expect(receiver.locked()).toBe(true);
    expect(receiver.unlocking()).toBe(false);
    expect(receiver.error()).toBeTruthy();
    expect(receiver.files()).toEqual([]);
    receiver.load(userSecret);
    getManifest();
    const previous = TestWorker.current;
    receiver.changeUuid(other);
    previous.finish('unlock', { expiresAt, files: [entry] });
    expect(previous.terminate).toHaveBeenCalledOnce();
    expect(receiver.files()).toEqual([]);
    expect(receiver.locked()).toBe(true);
    receiver.load(userSecret);
    const pending = http.expectOne(base + '/manifest/' + other);
    receiver.changeUuid(uuid);
    expect(pending.cancelled).toBe(true);
    receiver.load(userSecret);
    getManifest();
    const last = TestWorker.current;
    TestBed.resetTestingModule();
    last.finish('unlock', { expiresAt, files: [entry] });
    expect(receiver.files()).toEqual([]);
    expect(last.terminate).toHaveBeenCalledOnce();
  });

  it('rejects an already expired list and releases a cancelled creation', () => {
    const { sender, worker } = initializeSender();
    sender.upload([file]).subscribe();
    worker.finish('encrypt', { entry, original, preview });
    const creation = http.expectOne({ url: transfer, method: 'PUT' });
    sender.lock();
    expect(creation.cancelled).toBe(true);
    expect(sender.locked()).toBe(true);

    const receiver = TestBed.runInInjectionContext(() => downloadSignal(other));
    receiver.load(userSecret);
    expiresAt = new Date(Date.now() - 1).toISOString();
    getManifest(base + '/manifest/' + other);
    expect(TestWorker.current.jobs).toHaveLength(0);
    expect(receiver.locked()).toBe(true);
    expect(receiver.files()).toEqual([]);
    expect(receiver.error()).toContain('expired');
  });

  it('only decodes added names and releases removed previews on a live refresh', () => {
    const { revoke } = mockObjectUrls(() => 'blob:kept');
    const receiver = startDownload();
    const second = { ...entry, uuid: fileUuid(2), encryptedName: 'B'.repeat(72), name: 'second.png' };
    const third = { ...entry, uuid: fileUuid(3), encryptedName: 'C'.repeat(72), name: 'third.png' };
    const added = { ...entry, uuid: fileUuid(4), encryptedName: 'D'.repeat(72), name: 'new.txt', preview: false };
    list([entry, second, third]);
    http.expectOne(thumb + entry.uuid).flush(preview);
    const worker = TestWorker.current;
    worker.finish('decrypt', preview);
    const active = http.expectOne(thumb + second.uuid);
    receiver.setSelected(receiver.files()[0], false);
    const kept = receiver.files()[0];

    receiver.refresh();
    http.expectOne(base + '/download/' + uuid).flush({ files: [added, entry].map(storedFile) });
    expect(worker.jobs[0].data).toEqual({ encryptedNames: [added.encryptedName] });
    worker.finish('names', [added.name]);
    expect(active.cancelled).toBe(true);
    http.expectNone(thumb + third.uuid);
    expect(receiver.files()[0].filename).toBe(added.name);
    expect(receiver.files()[1]).toBe(kept);
    expect(kept.selected).toBe(false);
    expect(kept.thumbnailSrc()).toBe('blob:kept');
    expect(revoke).not.toHaveBeenCalled();

    receiver.refresh();
    http.expectOne(base + '/download/' + uuid).flush({ files: [storedFile(added)] });
    expect(worker.jobs).toHaveLength(0);
    expect(kept.thumbnailSrc()).toBeNull();
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:kept');
  });

  it('releases a replaced preview and ignores late decryption from an old UUID', () => {
    const { create, revoke } = mockObjectUrls(() => 'blob:preview');
    const receiver = startDownload();
    const worker = TestWorker.current;
    list([entry]);
    http.expectOne(thumb + entry.uuid).flush(preview);
    worker.finish('decrypt', preview);
    const previous = receiver.files()[0];
    receiver.setSelected(previous, false);

    function replace(index: number) {
      receiver.refresh();
      http.expectOne(base + '/download/' + uuid).flush({
        files: [storedFile({ ...entry, uuid: fileUuid(index) })],
      });
      expect(worker.jobs[0].data).toEqual({ encryptedNames: [entry.encryptedName] });
      worker.finish('names', [entry.name]);
      return http.expectOne(thumb + fileUuid(index));
    }

    const second = replace(2);
    expect(previous.thumbnailSrc()).toBeNull();
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:preview');
    expect(receiver.files()[0].selected).toBe(true);
    second.flush(preview);
    const late = worker.jobs.shift()!;
    expect(late.op).toBe('decrypt');
    const current = replace(3);
    worker.dispatchEvent(new MessageEvent('message', { data: { id: late.id, result: preview } }));
    expect(create).toHaveBeenCalledOnce();
    expect(receiver.files()[0].thumbnailSrc()).toBeNull();
    current.flush(preview);
    worker.finish('decrypt', preview);
    expect(receiver.files()[0].thumbnailSrc()).toBe('blob:preview');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('generates local previews and revokes them when the unlocked transfer expires', () => {
    const { revoke } = mockObjectUrls(() => 'blob:preview');
    const receiver = startDownload();
    list([entry]);
    const image = http.expectOne(thumb + entry.uuid);
    expect(image.request.headers.has('Authorization')).toBe(false);
    expect(receiver.files()[0].thumbnailSrc()).toBeNull();
    receiver.setSelected(receiver.files()[0], false);
    const rows = receiver.files();
    image.flush(preview);
    expect(TestWorker.current.jobs[0].data).toHaveProperty('entry', {
      encryptedName: entry.encryptedName, size: entry.size,
    });
    TestWorker.current.finish('decrypt', new Blob(['decoded']));
    expect(receiver.files()).toBe(rows);
    expect(receiver.files()[0].thumbnailSrc()).toBe('blob:preview');
    expect(receiver.selectedCount()).toBe(0);
    receiver.setSelected(receiver.files()[0], true);
    receiver.downloadAll();
    const pending = http.expectOne(download + entry.uuid);
    expect(pending.request.headers.has('Authorization')).toBe(false);
    vi.advanceTimersByTime(60_001);
    const status = http.expectOne({ method: 'HEAD', url: transfer });
    expect(status.request.headers.has('Authorization')).toBe(false);
    expect(pending.cancelled).toBe(false);
    status.flush(null, { status: 404, statusText: 'Expired' });
    expect(pending.cancelled).toBe(true);
    expect(receiver.files()).toEqual([]);
    expect(receiver.locked()).toBe(true);
    expect(receiver.error()).toBe('This transfer has expired.');
    expect(receiver.canRefresh()).toBe(false);
    receiver.refresh();
    http.expectNone(base + '/download/' + uuid);
    expect(revoke).toHaveBeenCalledWith('blob:preview');
  });

  it('loads one preview at a time, skips other files and cancels the queue on lock', () => {
    mockObjectUrls(() => 'blob:preview');
    const receiver = startDownload();
    const images = Array.from({ length: 4 }, (_, i) => ({
      ...entry,
      uuid: fileUuid(i + 2),
      encryptedName: String(i).repeat(72),
      name: `photo-${i}.png`,
      preview: true,
    }));
    const document = { ...entry, name: 'report.pdf', preview: false };
    list([document, ...images]);
    const first = http.expectOne(thumb + images[0].uuid);
    http.expectNone(() => true);

    first.flush(null, { status: 404, statusText: 'Missing preview' });
    http.expectOne(thumb + images[1].uuid).flush(preview);
    http.expectNone(() => true);
    TestWorker.current.finish('decrypt', preview);
    const third = http.expectOne(thumb + images[2].uuid);
    http.expectNone(() => true);
    expect(receiver.files()).toHaveLength(5);
    receiver.lock();
    expect(third.cancelled).toBe(true);
    expect(receiver.files()).toEqual([]);
    http.expectNone(() => true);
  });

  it('releases, cancels and skips expired previews while later files remain available', () => {
    const { create, revoke } = mockObjectUrls(() => 'blob:preview');
    const receiver = startDownload();
    const worker = TestWorker.current;
    worker.finish('unlock', null);
    const first = new Date(Date.now() + 500).toISOString();
    const early = new Date(Date.now() + 1000).toISOString();
    const encryptedNames = ['A', 'B', 'C', 'D', 'E'].map((letter) => letter.repeat(72));
    http.expectOne(base + '/download/' + uuid).flush({
      files: encryptedNames.map((filename, i) => ({
        ...storedFile({ ...entry, uuid: fileUuid(i), encryptedName: filename }),
        expiresAt: [early, first, early, early, expiresAt][i],
      })),
    });
    worker.finish('names', ['one', 'two', 'three', 'four', 'five']);
    http.expectOne(thumb + fileUuid(0)).flush(preview);
    expect(worker.jobs[0].data).toMatchObject({ preview: true, deadline: Date.parse(early) });
    worker.finish('decrypt', preview);
    const pending = http.expectOne(thumb + fileUuid(1));
    http.expectNone(() => true);
    vi.advanceTimersByTime(500);
    expect(pending.cancelled).toBe(true);
    http.expectOne(thumb + fileUuid(2)).flush(preview);
    http.expectNone(() => true);
    expect(receiver.files()[0].thumbnailSrc()).toBe('blob:preview');
    vi.advanceTimersByTime(500);
    expect(receiver.files()[0].thumbnailSrc()).toBeNull();
    expect(revoke).toHaveBeenCalledWith('blob:preview');
    worker.finish('decrypt', preview);
    expect(create).toHaveBeenCalledOnce();
    http.expectNone(thumb + fileUuid(3));
    const last = http.expectOne(thumb + fileUuid(4));
    expect(receiver.selectedCount()).toBe(1);
    expect(receiver.locked()).toBe(false);
    receiver.lock();
    expect(last.cancelled).toBe(true);
    expect(revoke).toHaveBeenCalledOnce();
  });

  it.each([true, false])('uses the original GET claim only after decryption and browser dispatch (decrypt %s)', async decrypts => {
    const browser = mockBrowserDownloads();
    const receiver = startDownload();
    const item = { ...entry, preview: false };
    TestWorker.current.finish('unlock', null);
    http.expectOne(base + '/download/' + uuid).flush({
      files: [{ ...storedFile(item), burn: true }],
    });
    TestWorker.current.finish('names', [item.name]);
    receiver.downloadAll();
    await vi.advanceTimersByTimeAsync(0);
    const claimUrl = transfer + '/claim/' + item.uuid;
    const token = 't'.repeat(43);
    const headers = {
      'X-Snap-Copy-Claim': token,
      'X-Snap-Copy-Burn': '1',
    };
    const original = new Blob([new Uint8Array(encryptedSize(item.size))]);
    const read = http.expectOne({ method: 'GET', url: download + item.uuid });
    expect(read.request.headers.has('X-Snap-Copy-Claim')).toBe(false);
    read.flush(original, { headers });
    http.expectNone(claimUrl + '/confirm');
    expect(browser.dispatch).not.toHaveBeenCalled();
    if (!decrypts) {
      TestWorker.current.finish('decrypt', null, true);
      const release = http.expectOne({ method: 'DELETE', url: claimUrl });
      expect(release.request.headers.get('X-Snap-Copy-Claim')).toBe(token);
      release.flush(null);
      http.expectOne(download + item.uuid).flush(original, { headers: { ...headers, 'X-Snap-Copy-Claim': 'r'.repeat(43) } });
      TestWorker.current.finish('decrypt', null, true);
      http.expectOne({ method: 'DELETE', url: claimUrl }).flush(null);
      http.expectNone(claimUrl + '/confirm');
      expect(browser.dispatch).not.toHaveBeenCalled();
      expect(receiver.failedCount()).toBe(1);
      return;
    }
    const decoded = new Blob([new Uint8Array(item.size)]);
    TestWorker.current.finish('decrypt', decoded);
    await vi.advanceTimersByTimeAsync(0);
    expect(browser.create).toHaveBeenCalledExactlyOnceWith(decoded);
    expect(browser.names).toEqual([item.name]);
    const confirm = http.expectOne({ method: 'POST', url: claimUrl + '/confirm' });
    expect(confirm.request.headers.get('X-Snap-Copy-Claim')).toBe(token);
    confirm.flush({ burned: true });
    expect(receiver.burned()).toBe(1);
  });

  it('downloads in parallel by default and pairs each decrypted file with its own name', () => {
    const browser = mockBrowserDownloads(() => 'blob:local');
    const receiver = startDownload();
    const first = { ...entry, preview: false };
    const second = { ...first, uuid: fileUuid(2), encryptedName: 'B'.repeat(72), name: 'second.png' };
    const third = { ...first, uuid: fileUuid(3), encryptedName: 'C'.repeat(72), name: 'third.png' };
    list([first, second, third]);
    receiver.downloadAll();
    const pending = http.expectOne(download + first.uuid);
    http.expectOne(download + second.uuid).flush(original, { headers: originalHeaders });
    http.expectOne(download + third.uuid).flush(original, { headers: originalHeaders });
    expect(browser.names).toEqual([]);
    const decoded = new Blob(['second']);
    TestWorker.current.finish('decrypt', decoded);
    expect(browser.create).toHaveBeenCalledExactlyOnceWith(decoded);
    expect(browser.names).toEqual([second.name]);
    expect(receiver.files().map((row) => row.status())).toEqual(['active', 'complete', 'active']);
    receiver.lock();
    expect(pending.cancelled).toBe(true);
    expect(TestWorker.current.terminate).toHaveBeenCalledOnce();
    expect(receiver.files()).toEqual([]);
  });

  it('finishes the active preview, saves the batch in order, then resumes previews', () => {
    vi.setSystemTime(new Date().setMilliseconds(250));
    const browser = mockBrowserDownloads(() => 'blob:local');
    const receiver = startDownload();
    const second = { ...entry, uuid: fileUuid(2), encryptedName: 'B'.repeat(72), name: 'second.png' };
    list([entry, second]);
    const worker = TestWorker.current;
    const active = http.expectOne(thumb + entry.uuid);
    receiver.downloadAll('sequential');
    http.expectNone(() => true);
    active.flush(preview);
    http.expectNone(() => true);
    worker.finish('decrypt', preview);

    http.expectOne(download + entry.uuid).flush(original, { headers: originalHeaders });
    vi.advanceTimersByTime(5_000);
    http.expectNone(() => true);
    expect(browser.names).toEqual([]);
    worker.finish('decrypt', new Blob(['first']));
    expect(browser.names).toEqual([entry.name]);
    http.expectOne(download + second.uuid).flush(original, { headers: originalHeaders });
    http.expectNone(() => true);
    vi.advanceTimersByTime(500);
    worker.finish('decrypt', new Blob(['second']));
    vi.advanceTimersByTime(249);
    expect(browser.names).toEqual([entry.name]);
    vi.advanceTimersByTime(1);
    expect(browser.names).toEqual([entry.name, second.name]);
    expect(receiver.queuing()).toBe(false);
    const last = http.expectOne(thumb + second.uuid);
    receiver.lock();
    expect(last.cancelled).toBe(true);
  });

  it('queues behind previews and cancels a waiting sequential download on relock', async () => {
    const browser = mockBrowserDownloads();
    const receiver = startDownload();
    const next = { ...entry, name: 'second.png', uuid: fileUuid(2), encryptedName: 'B'.repeat(72), preview: false };
    const last = { ...next, name: 'last.png', uuid: fileUuid(3), encryptedName: 'C'.repeat(72) };
    list([entry, next, last]);
    const image = http.expectOne(thumb + entry.uuid);
    receiver.downloadAll('sequential');
    await vi.advanceTimersByTimeAsync(0);
    http.expectNone(() => true);
    image.flush(null, { status: 404, statusText: 'Missing preview' });
    http.expectOne(download + entry.uuid).flush(original, {
      headers: { ...originalHeaders, 'Content-Disposition': 'attachment; filename=encrypted.bin' },
    });
    expect(browser.dispatch).not.toHaveBeenCalled();
    const decoded = new Blob(['decrypted']);
    TestWorker.current.finish('decrypt', decoded);
    await vi.advanceTimersByTimeAsync(0);
    expect(browser.create).toHaveBeenCalledExactlyOnceWith(decoded);
    expect(browser.names).toEqual([entry.name]);
    http.expectOne(download + next.uuid).flush(original, { headers: originalHeaders });
    TestWorker.current.finish('decrypt', decoded);
    receiver.lock();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(browser.names).toEqual([entry.name]);
    expect(browser.revoke).toHaveBeenCalledOnce();
    expect(receiver.locked()).toBe(true);
    http.expectNone(() => true);
  });

  it('saves only decrypted bytes under the decoded filename', () => {
    const browser = mockBrowserDownloads(() => 'blob:download');

    const receiver = startDownload();
    list([{ ...entry, preview: false }]);
    receiver.downloadAll();
    http.expectOne(download + entry.uuid).flush(original, {
      headers: { ...originalHeaders, 'Content-Disposition': 'attachment; filename=encrypted.bin' },
    });
    expect(browser.create).not.toHaveBeenCalled();
    expect(receiver.downloadedCount()).toBe(0);
    expect(TestWorker.current.jobs[0].data).toHaveProperty('entry', {
      encryptedName: entry.encryptedName, size: entry.size,
    });
    const decoded = new Blob(['decoded']);
    TestWorker.current.finish('decrypt', decoded);
    expect(browser.names).toEqual([entry.name]);
    expect(browser.create).toHaveBeenCalledExactlyOnceWith(decoded);
    expect(receiver.downloadedCount()).toBe(1);
    receiver.lock();
    expect(browser.revoke).toHaveBeenCalledExactlyOnceWith('blob:download');
  });

  it('retries local browser dispatch without downloading or decrypting a secure file again', async () => {
    const browser = mockBrowserDownloads();
    const receiver = startDownload();
    const first = { ...entry, preview: false };
    const second = { ...first, uuid: fileUuid(2), encryptedName: 'B'.repeat(72), name: 'second.png' };
    list([first, second]);
    browser.dispatch.mockImplementationOnce(() => { throw new Error('Download failed'); });
    receiver.downloadAll('sequential');
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne(download + first.uuid).flush(original, { headers: originalHeaders });
    const decoded = new Blob(['decoded']);
    TestWorker.current.finish('decrypt', decoded);
    await vi.advanceTimersByTimeAsync(0);
    expect(browser.dispatch).toHaveBeenCalledTimes(2);
    expect(browser.create).toHaveBeenLastCalledWith(decoded);
    expect(browser.names).toEqual([first.name]);
    expect(TestWorker.current.jobs).toHaveLength(0);
    expect(receiver.downloadedCount()).toBe(1);
    http.expectNone(download + first.uuid);
    const pending = http.expectOne(download + second.uuid);
    receiver.lock();
    expect(pending.cancelled).toBe(true);
  });

  it('skips a file already saved individually and cancels the remaining download on relock', () => {
    const browser = mockBrowserDownloads();
    const receiver = startDownload();
    const first = { ...entry, preview: false };
    const second = { ...first, uuid: fileUuid(2), encryptedName: 'B'.repeat(72), name: 'report.pdf' };
    list([first, second]);
    receiver.download(receiver.files()[0]);
    http.expectOne(download + first.uuid).flush(original, { headers: originalHeaders });
    TestWorker.current.finish('decrypt', new Blob(['decoded']));

    receiver.downloadAll();
    http.expectNone(download + first.uuid);
    const pending = http.expectOne(download + second.uuid);
    expect(receiver.downloadedCount()).toBe(1);
    expect(receiver.files()[0].status()).toBe('complete');
    receiver.lock();
    expect(pending.cancelled).toBe(true);
    expect(browser.names).toEqual([first.name]);
  });

  it('keeps an empty HTTP response out of the worker and allows a retry', () => {
    const receiver = startDownload();
    const worker = TestWorker.current;
    list([{ ...entry, preview: false }]);
    receiver.downloadAll();
    http.expectOne(download + entry.uuid).flush(null, { headers: originalHeaders });
    http.expectOne(download + entry.uuid).flush(null, { headers: originalHeaders });
    expect(worker.jobs).toHaveLength(0);
    expect(receiver.failedCount()).toBe(1);
    receiver.retryFailed();
    const pending = http.expectOne(download + entry.uuid);
    receiver.lock();
    expect(pending.cancelled).toBe(true);
  });

  it('keeps files downloadable if the preview is missing and never saves corrupt bytes', () => {
    const browser = mockBrowserDownloads();
    const receiver = startDownload();
    const worker = TestWorker.current;
    list([entry]);
    http.expectOne(thumb + entry.uuid).flush(null, { status: 404, statusText: 'Missing' });
    expect(receiver.files()[0].thumbnailSrc()).toBeNull();
    receiver.downloadAll();
    for (let attempt = 0; attempt < 2; attempt++) {
      http.expectOne(download + entry.uuid).flush(original, { headers: originalHeaders });
      worker.finish('decrypt', null, true);
    }
    expect(browser.dispatch).not.toHaveBeenCalled();
    expect(receiver.failedCount()).toBe(1);
    expect(receiver.downloadedCount()).toBe(0);
  });
});
