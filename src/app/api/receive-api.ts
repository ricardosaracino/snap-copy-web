import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { injectApiBaseUrl } from './api-base-url';
import { isGrant, isTransferId } from './api.models';
import { SecureApi } from './secure-api';
import { TransferApi, writeHeaders } from './transfer-api';

const timeout = 15_000;

interface ReceiveStatus {
  receiptToken: string;
  readable: boolean;
}

interface ReceiveWindow {
  expiresAt: string;
  serverTime: string;
}

function deadline({ expiresAt, serverTime }: ReceiveWindow): number {

  const remaining = Date.parse(expiresAt) - Date.parse(serverTime);

  if (!(remaining > 0)) {
    throw new Error('Invalid receiving deadline.');
  }

  return Date.now() + remaining;
}

function readable(body: { readable: boolean }): boolean {

  if (typeof body?.readable !== 'boolean') {
    throw new Error('Invalid transfer status.');
  }

  return body.readable;
}

@Injectable()
export class ReceiveApi {

  private readonly http = inject(HttpClient);

  private readonly url = injectApiBaseUrl() + '/receive';

  readonly mode = inject(TransferApi) instanceof SecureApi ? 'secure' : 'standard';

  create(): Observable<{ uuid: string; writeToken: string; deadline: number }> {

    return this.http
      .post<ReceiveWindow & { uuid: string; writeToken: string }>(
        this.url,
        { mode: this.mode },
        { timeout },
      )
      .pipe(
        map((body) => {

          if (!isTransferId(body?.uuid) || !isGrant(body.writeToken)) {
            throw new Error('Invalid receiving credentials.');
          }

          return { uuid: body.uuid, writeToken: body.writeToken, deadline: deadline(body) };
        }),
      );
  }

  check(uuid: string, writeToken: string): Observable<ReceiveStatus & { deadline: number }> {

    return this.http
      .get<ReceiveWindow & ReceiveStatus>(
        this.url + '/' + encodeURIComponent(uuid),
        this.options(writeToken),
      )
      .pipe(
        map((body) => {

          if (!isGrant(body?.receiptToken) || body.receiptToken === writeToken) {
            throw new Error('Invalid receipt token.');
          }

          return {
            readable: readable(body),
            deadline: deadline(body),
            receiptToken: body.receiptToken,
          };
        }),
      );
  }

  stop(uuid: string, writeToken: string): Observable<boolean> {

    return this.http
      .delete<{ readable: boolean }>(
        this.url + '/' + encodeURIComponent(uuid),
        this.options(writeToken),
      )
      .pipe(map(readable));
  }

  private options(writeToken: string) {

    return {
      params: { mode: this.mode },
      headers: writeHeaders(writeToken),
      timeout,
    };
  }
}
