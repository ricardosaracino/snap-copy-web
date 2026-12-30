import { HttpClient, HttpEvent, HttpEventType, HttpHeaders } from '@angular/common/http';
import { inject } from '@angular/core';
import { map, Observable } from 'rxjs';
import {
  FileResponse,
  isGrant,
  ListFilesResponse,
  readFile,
  readFileList,
  readFileUuid,
  TransferGrant,
  UploadPayload,
} from './api.models';
import { activeTransferWindow, TransferWindow } from './transfer-expiry';

/** Only attach credentials to requests that require the transfer's write token. */
export function writeHeaders(writeToken: string): HttpHeaders {

  return new HttpHeaders({ Authorization: 'Bearer ' + writeToken });
}

/** Shared HTTP contract. Only write endpoints receive the sender's token. */
export abstract class TransferApi {

  protected readonly http = inject(HttpClient);

  abstract readonly baseUrl: string;

  createTransfer(uuid: string): Observable<TransferGrant> {

    return this.http
      .put<TransferGrant>(this.url('transfer', uuid), null, { observe: 'response' })
      .pipe(
        map(({ body, headers }) => {

          if (
            !isGrant(body?.writeToken) ||
            !Number.isFinite(Date.parse(body.expiresAt)) ||
            !activeTransferWindow(headers, body.expiresAt)
          ) {
            throw new Error('Invalid transfer credentials.');
          }

          return body;
        }),
      );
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
        headers: writeHeaders(writeToken),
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
