import { HttpEventType, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../api/api-base-url';
import { SecureApi } from '../api/secure-api';
import { environmentFixture } from '../api/test/environment';
import { manifestFixture } from '../api/test/manifest';
import { TransferApi } from '../api/transfer-api';
import { transferExpiryInterceptor } from '../api/transfer-expiry';
import { downloadSignal } from '../download/download-signal';
import { EnvironmentSettings } from '../environment/environment-settings';
import { uploadSignal } from '../upload/upload-signal';
import { encryptedSize, SecureFile } from './secure-types';
import { TestWorker } from './test/worker';

const uuid = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const entry: SecureFile = {
  encFilename: 'A'.repeat(72),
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
const original = new Blob(['encrypted'], { type: 'application/octet-stream' });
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
    request.flush({ expiresAt, writeToken });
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

  function list(entries: SecureFile[], unlock = true) {
    if (unlock) {
      TestWorker.current.finish('unlock', null);
    }
    const listing = http.expectOne({ method: 'GET', url: base + '/download/' + uuid });
    expect(listing.request.headers.has('Authorization')).toBe(false);
    listing.flush({
      files: entries.map(({ encFilename, size, preview }) => ({
        encFilename, filename: encFilename, size: encryptedSize(size), expiresAt,
        thumbnailUrl: preview ? '/secure/thumbnail/' + uuid + '/' + encFilename : null,
        thumbnailLargeUrl: null,
      })),
    });
    if (unlock && entries.length) {
      expect(TestWorker.current.jobs[0].data).toEqual({ tokens: entries.map(e => e.encFilename) });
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
    http.expectOne(transfer).flush({ expiresAt, writeToken });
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
    mutation(upload, 'POST').flush({ encFilename: entry.encFilename });
    list([entry], false);
    expect(sender.canShare()).toBe(true);
    http.expectNone(() => true);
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
    const second = { ...entry, encFilename: 'B'.repeat(72), name: next.name, preview: false };
    sender.upload([next]).subscribe();
    mutation(upload, 'POST').flush({ encFilename: entry.encFilename });
    list([entry], false);
    expect(sender.results()).toHaveLength(1);
    worker.finish('encrypt', { entry: second, original });
    mutation(upload, 'POST').flush({ encFilename: second.encFilename });
    list([entry, second], false);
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
    pending.flush({ encFilename: entry.encFilename });
    list([entry], false);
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
    http.expectOne(transfer).flush({ expiresAt, writeToken });
    mutation(url).flush(null);
    mutation(upload, 'POST').flush({ encFilename: entry.encFilename });
    list([entry], false);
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
    http.expectOne(transfer).flush({ expiresAt, writeToken });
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
    http.expectOne(transfer).flush({ expiresAt, writeToken });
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
      file, status: 'failed', message: 'No response received. Check your connection and select Retry.',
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

  it('sends one encrypted multipart upload and deletes by the same encoded name', () => {
    const { sender, worker, setup } = startUpload();
    const first = mutation(upload, 'POST');
    setup.flush(null);
    const form = first.request.body as FormData;
    expect(Array.from(form.keys())).toEqual(['file', 'thumbnail']);
    expect((form.get('file') as File).name).toBe(entry.encFilename);
    expect((form.get('thumbnail') as File).name).toBe(entry.encFilename);
    expect(first.request.headers.has('Content-Type')).toBe(false);
    first.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(sender.progress()).toBe(50);
    first.error(new ProgressEvent('error'));
    const retry = mutation(upload, 'POST');
    expect((retry.request.body.get('file') as File).name).toBe(entry.encFilename);
    retry.flush({ encFilename: entry.encFilename, filename: entry.encFilename });
    expect(sender.results()).toEqual([{ status: 'uploaded', file, encFilename: entry.encFilename }]);
    list([entry], false);
    expect(sender.completedFiles().get(file)).toBe(expiresAt);
    sender.deleteUploadedFile(file).subscribe();
    mutation(upload + '/' + entry.encFilename, 'DELETE').flush(null);
    expect(sender.results()).toEqual([]);
    expect(worker.jobs).toEqual([]);
    http.expectNone(url);
  });

  it('rechecks a secure upload after verification fails without sending the file again', () => {
    const { sender, setup, worker } = startUpload();
    setup.flush(null);
    mutation(upload, 'POST').flush({ encFilename: entry.encFilename });
    const path = base + '/download/' + uuid;
    http.expectOne(path).error(new ProgressEvent('error'));
    http.expectOne(path).error(new ProgressEvent('error'));
    expect(sender.unverifiedFiles().has(file)).toBe(true);
    expect(sender.expiredFiles().size).toBe(0);

    sender.refreshExpiries();
    list([entry], false);
    expect(sender.unverifiedFiles().size).toBe(0);
    expect(sender.completedFiles().get(file)).toBe(expiresAt);
    expect(worker.jobs).toHaveLength(0);
    http.expectNone(() => true);
  });

  it('preserves the sender’s uploaded names across a stale expiry refresh', () => {
    const { sender, setup } = startUpload();
    setup.flush(null);
    mutation(upload, 'POST').flush({ encFilename: entry.encFilename, filename: entry.encFilename });
    list([], false);
    expect(sender.expiredFiles().has(file)).toBe(true);
    sender.deleteUploadedFile(file).subscribe();
    mutation(upload + '/' + entry.encFilename, 'DELETE').flush(null);
    expect(sender.results()).toEqual([]);
  });

  it('marks missing or invalid deadlines expired without using the session deadline', () => {
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    getManifest();
    TestWorker.current.finish('unlock', null);
    http.expectOne(base + '/download/' + uuid).flush({
      files: [undefined, 'invalid', expiresAt].map((deadline, i) => ({
        encFilename: String(i).repeat(72), filename: String(i).repeat(72),
        size: 141, expiresAt: deadline, thumbnailUrl: i === 2 ? null : 'preview',
      })),
    });
    TestWorker.current.finish('names', ['first', 'second', 'third']);
    expect(receiver.files().map((row) => row.expired)).toEqual([true, true, false]);
    expect(receiver.selectedCount()).toBe(1);
    expect(receiver.locked()).toBe(false);
    http.expectNone(() => true);
  });

  it('unlocks before requesting the encrypted list and rejects duplicate tokens', () => {
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    getManifest();
    http.expectNone(base + '/download/' + uuid);
    TestWorker.current.finish('unlock', null);
    const item = { encFilename: entry.encFilename, filename: entry.encFilename, size: 141, expiresAt };
    http.expectOne(base + '/download/' + uuid).flush({ files: [item, item] });
    expect(receiver.locked()).toBe(false);
    expect(receiver.error()).toBe('Could not load the file list.');
    expect(TestWorker.current.jobs).toHaveLength(0);
    expect(receiver.files()).toEqual([]);
  });

  it('retries only the listing after unlock and leaves file and transfer limits to the API', () => {
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    getManifest();
    const worker = TestWorker.current;
    worker.finish('unlock', null);
    http.expectOne(base + '/download/' + uuid).error(new ProgressEvent('error'));
    expect(receiver.locked()).toBe(false);
    expect(receiver.error()).toBe('Could not load the file list.');
    expect(worker.terminate).not.toHaveBeenCalled();

    receiver.load();
    http.expectOne(base + '/download/' + uuid).flush({
      files: [{
        encFilename: entry.encFilename, filename: entry.encFilename, size: 141,
        expiresAt, thumbnailUrl: {},
      }],
    });
    expect(receiver.error()).toBe('Could not load the file list.');
    expect(worker.jobs).toHaveLength(0);

    receiver.load();
    const entries = Array.from({ length: 1001 }, (_, i) => ({
      encFilename: String(i).padStart(72, '0'), name: String(i), size: 100_000_001, preview: false,
    }));
    http.expectOne(base + '/download/' + uuid).flush({
      files: entries.map(({ encFilename, size }) => ({
        encFilename, filename: encFilename, size: encryptedSize(size), expiresAt,
      })),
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
      { encFilename: entry.encFilename },
      { headers: { 'Transfer-Expires-At': renewed } },
    );
    setup.flush(null, { headers: { 'Transfer-Expires-At': expiresAt } });
    list([entry], false);
    expect(sender.completedFiles().get(file)).toBe(expiresAt);
    vi.advanceTimersByTime(60_000);
    expect(sender.expiredFiles().has(file)).toBe(true);
    expect(sender.locked()).toBe(false);
    http.expectNone(() => true);

    sender.refreshExpiries();
    list([], false);
    expect(sender.expiredFiles().has(file)).toBe(true);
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
    const second = { ...entry, name: 'new.txt', encFilename: 'B'.repeat(72) };
    const firstExpires = new Date(Date.now() + 1000).toISOString();
    http.expectOne(base + '/download/' + uuid).flush({
      files: [entry, second].map(({ encFilename, size }, index) => ({
        encFilename, filename: encFilename, size: size + 41, expiresAt: index ? expiresAt : firstExpires,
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
    http.expectOne(download + second.encFilename).flush(original);
    expect(worker.jobs[0].op).toBe('decrypt');
    receiver.lock();
    expect(worker.terminate).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(30_000);
    http.expectNone(() => true);
  });

  it('keeps the secure deadline when removing a file already missing on the server', () => {
    const { sender, setup, worker } = startUpload();
    setup.flush(null);
    mutation(upload, 'POST').flush({ encFilename: entry.encFilename });
    list([entry], false);
    vi.advanceTimersByTime(30_000);
    sender.deleteUploadedFile(file).subscribe();
    mutation(upload + '/' + entry.encFilename, 'DELETE').flush(null, {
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
      { encFilename: entry.encFilename },
      { headers: { 'Transfer-Expires-At': renewed } },
    );
    list([entry], false);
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

  it('generates local previews and revokes them when the unlocked transfer expires', () => {
    const revoke = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = () => 'blob:preview';
        static override revokeObjectURL = revoke;
      },
    );
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    getManifest();
    list([entry]);
    const image = http.expectOne(thumb + entry.encFilename);
    expect(image.request.headers.has('Authorization')).toBe(false);
    expect(receiver.files()[0].thumbnailSrc()).toBeNull();
    receiver.setSelected(receiver.files()[0], false);
    const rows = receiver.files();
    image.flush(preview);
    TestWorker.current.finish('decrypt', new Blob(['decoded']));
    expect(receiver.files()).toBe(rows);
    expect(receiver.files()[0].thumbnailSrc()).toBe('blob:preview');
    expect(receiver.selectedCount()).toBe(0);
    receiver.setSelected(receiver.files()[0], true);
    receiver.downloadAll();
    const pending = http.expectOne(download + entry.encFilename);
    expect(pending.request.headers.has('Authorization')).toBe(false);
    vi.advanceTimersByTime(60_001);
    const status = http.expectOne({ method: 'HEAD', url: transfer });
    expect(status.request.headers.has('Authorization')).toBe(false);
    expect(pending.cancelled).toBe(false);
    status.flush(null, { status: 404, statusText: 'Expired' });
    expect(pending.cancelled).toBe(true);
    expect(receiver.files()).toEqual([]);
    expect(receiver.locked()).toBe(true);
    expect(revoke).toHaveBeenCalledWith('blob:preview');
  });

  it('keeps two previews in flight, skips other files and cancels the queue on lock', () => {
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    getManifest();
    const images = Array.from({ length: 4 }, (_, i) => ({
      ...entry,
      encFilename: String(i).repeat(72),
      name: `photo-${i}.png`,
      preview: true,
    }));
    const document = { ...entry, name: 'report.pdf', preview: false };
    list([document, ...images]);
    const first = http.expectOne(thumb + images[0].encFilename);
    const second = http.expectOne(thumb + images[1].encFilename);
    http.expectNone(() => true);

    first.flush(null, { status: 404, statusText: 'Missing preview' });
    const third = http.expectOne(thumb + images[2].encFilename);
    http.expectNone(() => true);
    expect(receiver.files()).toHaveLength(5);
    receiver.lock();
    expect(second.cancelled).toBe(true);
    expect(third.cancelled).toBe(true);
    expect(receiver.files()).toEqual([]);
    http.expectNone(() => true);
  });

  it('releases, cancels and skips expired previews while later files remain available', () => {
    const revoke = vi.fn();
    const create = vi.fn(() => 'blob:preview');
    vi.stubGlobal('URL', class extends URL {
      static override createObjectURL = create;
      static override revokeObjectURL = revoke;
    });
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    getManifest();
    const worker = TestWorker.current;
    worker.finish('unlock', null);
    const early = new Date(Date.now() + 1000).toISOString();
    const tokens = ['A', 'B', 'C', 'D', 'E'].map((letter) => letter.repeat(72));
    http.expectOne(base + '/download/' + uuid).flush({
      files: tokens.map((token, i) => ({
        encFilename: token, filename: token, size: 141,
        expiresAt: i === 4 ? expiresAt : early, thumbnailUrl: 'preview',
      })),
    });
    worker.finish('names', ['one', 'two', 'three', 'four', 'five']);
    http.expectOne(thumb + tokens[0]).flush(preview);
    expect(worker.jobs[0].data).toMatchObject({ preview: true, deadline: Date.parse(early) });
    worker.finish('decrypt', preview);
    const pending = http.expectOne(thumb + tokens[1]);
    http.expectOne(thumb + tokens[2]).flush(preview);
    expect(receiver.files()[0].thumbnailSrc()).toBe('blob:preview');
    vi.advanceTimersByTime(1000);
    expect(receiver.files()[0].thumbnailSrc()).toBeNull();
    expect(revoke).toHaveBeenCalledWith('blob:preview');
    expect(pending.cancelled).toBe(true);
    worker.finish('decrypt', preview);
    expect(create).toHaveBeenCalledOnce();
    http.expectNone(thumb + tokens[3]);
    const last = http.expectOne(thumb + tokens[4]);
    expect(receiver.selectedCount()).toBe(1);
    expect(receiver.locked()).toBe(false);
    receiver.lock();
    expect(last.cancelled).toBe(true);
    expect(revoke).toHaveBeenCalledOnce();
  });

  it('saves only decrypted bytes under the decoded filename', () => {
    const create = vi.fn(() => 'blob:download');
    const revoke = vi.fn();
    vi.stubGlobal('URL', class extends URL {
      static override createObjectURL = create;
      static override revokeObjectURL = revoke;
    });
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });

    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    getManifest();
    list([{ ...entry, preview: false }]);
    receiver.downloadAll();
    http.expectOne(download + entry.encFilename).flush(original, {
      headers: { 'Content-Disposition': 'attachment; filename=encrypted.bin' },
    });
    expect(create).not.toHaveBeenCalled();
    expect(receiver.downloadedCount()).toBe(0);
    const decoded = new Blob(['decoded']);
    TestWorker.current.finish('decrypt', decoded);
    expect(saved).toEqual([entry.name]);
    expect(create).toHaveBeenCalledExactlyOnceWith(decoded);
    expect(receiver.downloadedCount()).toBe(1);
    receiver.lock();
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:download');
  });

  it('keeps an empty HTTP response out of the worker and allows a retry', () => {
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    getManifest();
    const worker = TestWorker.current;
    list([{ ...entry, preview: false }]);
    receiver.downloadAll();
    http.expectOne(download + entry.encFilename).flush(null);
    http.expectOne(download + entry.encFilename).flush(null);
    expect(worker.jobs).toHaveLength(0);
    expect(receiver.failedCount()).toBe(1);
    receiver.retryFailed();
    const pending = http.expectOne(download + entry.encFilename);
    receiver.lock();
    expect(pending.cancelled).toBe(true);
  });

  it('keeps files downloadable if the preview is missing and never saves corrupt bytes', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
    });
    const receiver = TestBed.runInInjectionContext(() => downloadSignal(uuid));
    receiver.load(userSecret);
    getManifest();
    const worker = TestWorker.current;
    list([entry]);
    http.expectOne(thumb + entry.encFilename).flush(null, { status: 404, statusText: 'Missing' });
    expect(receiver.files()[0].thumbnailSrc()).toBeNull();
    receiver.downloadAll();
    for (let attempt = 0; attempt < 2; attempt++) {
      http.expectOne(download + entry.encFilename).flush(original);
      worker.finish('decrypt', null, true);
    }
    expect(click).not.toHaveBeenCalled();
    expect(receiver.failedCount()).toBe(1);
    expect(receiver.downloadedCount()).toBe(0);
  });
});
