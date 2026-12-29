import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, Observable } from 'rxjs';
import { injectApiBaseUrl } from './api-base-url';
import { isGrant } from './api.models';
import { writeHeaders } from './transfer-api';
import { serverTime } from './transfer-expiry';

export interface ReceiveScope {
  id: string;
  writeToken: string;
  mode: 'standard' | 'secure';
}

@Service()
export class EventTicketApi {

  private readonly http = inject(HttpClient);

  private readonly url = injectApiBaseUrl() + '/event-tickets';

  issue({ id, writeToken, mode }: ReceiveScope): Observable<{ ticket: string; deadline: number }> {

    return this.http
      .post<{ ticket: string; expiresAt: string }>(
        this.url,
        { kind: 'receive', id, mode },
        { headers: writeHeaders(writeToken), observe: 'response', timeout: 15_000 },
      )
      .pipe(
        map(({ body, headers }) => {

          const remaining = Date.parse(body?.expiresAt ?? '') - serverTime(headers);

          if (!body || !isGrant(body.ticket) || !(remaining > 0)) {
            throw new Error('Invalid event ticket.');
          }

          return { ticket: body.ticket, deadline: Date.now() + remaining };
        }),
      );
  }
}
