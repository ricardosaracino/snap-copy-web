import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, Observable } from 'rxjs';
import { injectApiBaseUrl } from './api-base-url';
import { isGrant } from './api.models';
import { writeHeaders } from './transfer-api';
import { serverTime } from './transfer-expiry';

export type EventScope = {
  id: string;
  mode: 'standard' | 'secure';
} & (
  | { kind: 'receive'; writeToken: string }
  | { kind: 'receipt'; receiptToken: string }
  | { kind: 'transfer' }
);

export function eventToken(scope: EventScope) {

  switch (scope.kind) {
    case 'receive':
      return scope.writeToken;
    case 'receipt':
      return scope.receiptToken;
    case 'transfer':
      return undefined;
  }
}

@Service()
export class EventTicketApi {

  private readonly http = inject(HttpClient);

  private readonly url = injectApiBaseUrl() + '/event-tickets';

  issue(scope: EventScope): Observable<{ ticket: string; deadline: number }> {

    const { id, mode, kind } = scope;

    const token = eventToken(scope);

    return this.http
      .post<{ ticket: string; expiresAt: string }>(
        this.url,
        { kind, id, mode },
        { headers: token ? writeHeaders(token) : undefined, observe: 'response', timeout: 15_000 },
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
