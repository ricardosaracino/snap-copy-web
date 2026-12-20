import { ActivatedRouteSnapshot, BaseRouteReuseStrategy, Routes } from '@angular/router';
import { SecureApi } from './api/secure-api';
import { TransferApi } from './api/transfer-api';
import { PageSeo } from './page-seo';

const loadUpload = () => import('./upload/upload').then((module) => module.Upload);

const loadDownload = () => import('./download/download').then((module) => module.Download);

const uploadTitle = 'Send Files to Your Phone with a QR Code | Snap Copy';

const downloadTitle = 'Download Files | Snap Copy';

// Home starts a fresh transfer even on the current upload URL. Downloads handle UUID changes in place.
export class TransferRouteReuseStrategy extends BaseRouteReuseStrategy {

  override shouldReuseRoute(
    future: ActivatedRouteSnapshot,
    current: ActivatedRouteSnapshot,
  ): boolean {

    return (
      future.routeConfig?.loadComponent !== loadUpload && super.shouldReuseRoute(future, current)
    );
  }
}

const secureData = {
  seo: {
    description:
      'Share files encrypted in your browser. Send the transfer key separately from the link.',
    robots: 'noindex, nofollow',
  } satisfies PageSeo,
};

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: uploadTitle,
    data: {
      seo: {
        description:
          'Send files from your computer to your phone with a QR code. Upload, scan, and download with no account required. Files stay available for up to one hour.',
        robots: 'index, follow',
        canonical: 'https://snapcopy.cc/',
      } satisfies PageSeo,
    },
    loadComponent: loadUpload,
  },

  {
    path: 'secure',
    pathMatch: 'full',
    title: uploadTitle,
    data: secureData,
    providers: [{ provide: TransferApi, useClass: SecureApi }],
    loadComponent: loadUpload,
  },

  {
    path: 'secure/download/:uuid',
    pathMatch: 'full',
    title: downloadTitle,
    data: secureData,
    providers: [{ provide: TransferApi, useClass: SecureApi }],
    loadComponent: loadDownload,
  },

  {
    path: 'privacy-policy',
    pathMatch: 'full',
    title: 'Privacy Policy | Snap Copy',
    data: {
      seo: {
        description:
          'Learn how Snap Copy handles shared files, temporary storage, support messages, and your information.',
        robots: 'index, follow',
        canonical: 'https://snapcopy.cc/privacy-policy',
      } satisfies PageSeo,
    },
    loadComponent: () =>
      import('./privacy-policy/privacy-policy').then((module) => module.PrivacyPolicy),
  },

  {
    path: 'download/:uuid',
    pathMatch: 'full',
    title: downloadTitle,
    data: {
      seo: {
        description:
          'Download files shared with Snap Copy. Files stay available for up to one hour.',
        robots: 'noindex, nofollow',
      } satisfies PageSeo,
    },
    loadComponent: loadDownload,
  },
];
