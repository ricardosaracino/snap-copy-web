import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SendSupportEmailRequest } from '../api/api.models';
import { emailSignal } from './email-signal';

describe('emailSignal', () => {
  let http: HttpTestingController;
  let email: ReturnType<typeof emailSignal>;
  const message: SendSupportEmailRequest = {
    from: 'user@example.com',
    subject: 'Upload issue',
    body: 'Please help.\nMy upload failed.',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    email = TestBed.runInInjectionContext(emailSignal);
  });

  afterEach(() => {
    http.verify();
  });

  it('starts idle and confirms success only after the API accepts the message', async () => {
    expect(email.sending()).toBe(false);
    expect(email.error()).toBeNull();
    http.expectNone(() => true);

    const result = email.send(message);
    expect(email.sending()).toBe(true);
    expect(email.error()).toBeNull();
    const request = http.expectOne('/api/v2/mail');
    expect(request.request.body).toEqual(message);
    request.flush({ sent: true });

    await expect(result).resolves.toBe(true);
    expect(email.sending()).toBe(false);
    expect(email.error()).toBeNull();

    email.reset();
    http.expectNone('/api/v2/mail');
  });

  it('ignores overlapping sends and resets while a request is pending', async () => {
    const result = email.send(message);
    const request = http.expectOne('/api/v2/mail');
    email.reset();
    await expect(email.send({ ...message, subject: 'Another message' })).resolves.toBe(false);

    expect(email.sending()).toBe(true);
    expect(email.error()).toBeNull();
    expect(request.cancelled).toBe(false);
    http.expectNone('/api/v2/mail');
    request.flush({ sent: true });
    await expect(result).resolves.toBe(true);
  });

  it.each([0, 400, 500, 502])(
    'handles failure %i and permits an unchanged manual retry',
    async (status) => {
      const result = email.send(message);
      const request = http.expectOne('/api/v2/mail');
      if (status === 0) {
        request.error(new ProgressEvent('error'));
      } else {
        request.flush({ message: 'Private server detail' }, { status, statusText: 'Failure' });
      }

      await expect(result).resolves.toBe(false);
      expect(email.sending()).toBe(false);
      expect(email.error()).toBe(
        status === 400
          ? 'Check your email address, subject, and message, then try again.'
          : 'Could not send your message. Please try again.',
      );
      http.expectNone('/api/v2/mail');

      const retried = email.send(message);
      expect(email.error()).toBeNull();
      expect(email.sending()).toBe(true);
      http.expectOne('/api/v2/mail').flush({ sent: true });
      await expect(retried).resolves.toBe(true);
    },
  );

  it.each([null, {}, { sent: false }])('rejects an unconfirmed response %j', async (response) => {
    const result = email.send(message);
    http.expectOne('/api/v2/mail').flush(response);

    await expect(result).resolves.toBe(false);
    expect(email.sending()).toBe(false);
    expect(email.error()).toBe('Could not send your message. Please try again.');
    email.reset();
    expect(email.error()).toBeNull();
  });

  it('reports each send result independently', async () => {
    const first = email.send(message);
    http.expectOne('/api/v2/mail').flush({ sent: true });
    await expect(first).resolves.toBe(true);

    const second = email.send(message);
    expect(email.sending()).toBe(true);
    expect(email.error()).toBeNull();
    http.expectOne('/api/v2/mail').error(new ProgressEvent('error'));
    await expect(second).resolves.toBe(false);
    expect(email.sending()).toBe(false);
    expect(email.error()).toBe('Could not send your message. Please try again.');
  });

  it('keeps the send locked until the response has been checked', async () => {
    const pending = email.send(message);
    http.expectOne('/api/v2/mail').flush({ sent: false });
    expect(email.sending()).toBe(true);
    const duplicate = email.send(message);
    http.expectNone('/api/v2/mail');

    await expect(pending).resolves.toBe(false);
    await expect(duplicate).resolves.toBe(false);
    expect(email.error()).toBeTruthy();
    expect(email.sending()).toBe(false);
  });

  it('cancels on destruction, settles the pending promise, and ignores later sends', async () => {
    const result = email.send(message);
    const request = http.expectOne('/api/v2/mail');
    TestBed.resetTestingModule();

    expect(request.cancelled).toBe(true);
    await expect(result).resolves.toBe(false);
    expect(email.sending()).toBe(false);
    expect(email.error()).toBeNull();
    await expect(email.send(message)).resolves.toBe(false);
    http.expectNone('/api/v2/mail');
  });
});
