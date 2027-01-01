import { HttpClient, HttpEvent, HttpEventType, HttpHeaders } from '@angular/common/http';
import { inject } from '@angular/core';
import { map, Observable } from 'rxjs';
import {
  DeliveryClaim,
  FileResponse,
  isGrant,
  ListFilesResponse,
  readFile,
  readFileList,
  readFileUuid,
  readSenderGrant,
  readSenderStatus,
  SenderGrant,
  SenderStatus,
  TransferGrant,
  UploadPayload,
} from './api.models';
import { activeTransferWindow, TransferWindow } from './transfer-expiry';

const claimHeader = 'X-Snap-Copy-Claim';

export function readDownloadClaim(headers: HttpHeaders): DeliveryClaim {

  const claimToken = headers.get(claimHeader);

  const burn = headers.get('X-Snap-Copy-Burn');

  if (!isGrant(claimToken) || (burn !== null && burn !== '1')) {
    throw new Error('Invalid download claim.');
  }

  return { claimToken, burn: burn === '1' };
}

function claimHeaders(claimToken: string) {

  return new HttpHeaders({ [claimHeader]: claimToken });
}

/** Bind each bearer to the operation it authorizes. */
export function writeHeaders(writeToken: string): HttpHeaders {

  return new HttpHeaders({ Authorization: 'Bearer ' + writeToken });
}

/** Shared HTTP contract. Only write endpoints receive the sender's token. */
export abstract class TransferApi {

  protected readonly http = inject(HttpClient);

  abstract readonly baseUrl: string;

  createTransfer(uuid: string): Observable<TransferGrant> {

    return this.http
      .put<TransferGrant>(this.url('transfer', uuid), null, {
        observe: 'response',
      })
      .pipe(
        map(({ body, headers }) => {

          if (
            !body ||
            !Number.isFinite(Date.parse(body.expiresAt)) ||
            !activeTransferWindow(headers)
          ) {
            throw new Error('Invalid transfer credentials.');
          }

          return { expiresAt: body.expiresAt, ...readSenderGrant(body) };
        }),
      );
  }

  recover(uuid: string, recoveryToken: string) {

    return this.http
      .post<SenderGrant>(this.url('transfer', uuid, 'recover'), { recoveryToken })
      .pipe(map(readSenderGrant));
  }

  senderStatus(uuid: string, token: string) {

    return this.http
      .get<SenderStatus>(this.url('transfer', uuid, 'status'), { headers: writeHeaders(token) })
      .pipe(map(readSenderStatus));
  }

  setBurn(uuid: string, token: string, fileUuids: string[], enabled: boolean) {

    return this.http.put<void>(
      this.url('transfer', uuid, 'burn'),
      { fileUuids, enabled },
      { headers: writeHeaders(token) },
    );
  }

  private claimUrl(uuid: string, fileUuid: string) {

    return this.url('transfer', uuid, 'claim', readFileUuid(fileUuid));
  }

  confirm(uuid: string, fileUuid: string, token: string) {

    return this.http.post<{ burned: boolean }>(this.claimUrl(uuid, fileUuid) + '/confirm', null, {
      headers: claimHeaders(token),
    });
  }

  release(uuid: string, fileUuid: string, token: string) {

    return this.http.delete<void>(this.claimUrl(uuid, fileUuid), { headers: claimHeaders(token) });
  }

  checkTransfer(uuid: string): Observable<TransferWindow> {

    return this.http.head(this.url('transfer', uuid), { observe: 'response' }).pipe(
      map(({ status, headers }) => {

        const active = activeTransferWindow(headers);

        if (status !== 204 || !active) {
          throw new Error('Invalid transfer deadline.');
        }

        return active;
      }),
    );
  }

  uploadFileEvents(
    uuid: string,
    { file, filename, thumbnail }: UploadPayload,
    writeToken: string,
    burn = false,
  ): Observable<HttpEvent<FileResponse>> {

    const body = new FormData();

    body.append('file', file, filename);

    if (thumbnail) {
      body.append('thumbnail', thumbnail, filename);
    }

    return this.http
      .post<FileResponse>(this.url('upload', uuid), body, {
        observe: 'events',
        reportUploadProgress: true,
        headers: burn
          ? writeHeaders(writeToken).set('X-Snap-Copy-Burn', '1')
          : writeHeaders(writeToken),
      })
      .pipe(
        map((event) => {

          if (event.type !== HttpEventType.Response) {
            return event;
          }

          const body = readFile(event.body);

          return body === event.body ? event : event.clone({ body });
        }),
      );
  }

  listFiles(uuid: string): Observable<ListFilesResponse> {

    return this.http.get<ListFilesResponse>(this.url('download', uuid)).pipe(map(readFileList));
  }

  downloadFileEvents(transferUuid: string, fileUuid: string): Observable<HttpEvent<Blob>> {

    return this.http.get(this.url('download', transferUuid, readFileUuid(fileUuid)), {
      observe: 'events',
      responseType: 'blob',
      reportDownloadProgress: true,
    });
  }

  downloadThumbnail(transferUuid: string, fileUuid: string): Observable<Blob> {

    return this.http.get(this.url('thumbnail', transferUuid, readFileUuid(fileUuid)), {
      responseType: 'blob',
    });
  }

  deleteFile(transferUuid: string, fileUuid: string, writeToken: string): Observable<void> {

    return this.http
      .delete<void>(this.url('upload', transferUuid, readFileUuid(fileUuid)), {
        headers: writeHeaders(writeToken),
      })
      .pipe(map(() => undefined));
  }

  protected url(...segments: string[]): string {

    return this.baseUrl + '/' + segments.map(encodeURIComponent).join('/');
  }
}
