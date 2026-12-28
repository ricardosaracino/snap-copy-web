import { HttpErrorResponse } from '@angular/common/http';

/** Only send a private upload link between secure pages on this app's origin. */
export function canUseUploadLink(document: Document): boolean {

  return (
    globalThis.isSecureContext !== false &&
    new URL(document.baseURI).origin === document.location.origin
  );
}

export function receiveAccessEnded(error: unknown): boolean {

  return error instanceof HttpErrorResponse && [401, 403, 404, 410].includes(error.status);
}
