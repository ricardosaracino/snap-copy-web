import { inject } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  BaseRouteReuseStrategy,
  CanActivateFn,
  RedirectCommand,
  Router,
  Routes,
} from '@angular/router';
import { ReceiveApi } from './api/receive-api';
import { SecureApi } from './api/secure-api';
import { TransferApi } from './api/transfer-api';
import { PageSeo } from './page-seo';

const loadUpload = () => import('./upload/upload').then((module) => module.Upload);

const managementData = {
  seo: {
    description: 'Manage uploaded files and view download receipts.',
    robots: 'noindex, nofollow',
  } satisfies PageSeo,
};

const loadDownload = () => import('./download/download').then((module) => module.Download);

const uploadTitle = 'Send Files to Your Phone with a QR Code | Snap Copy';

const downloadTitle = 'Download Files | Snap Copy';

const secureProvider = { provide: TransferApi, useClass: SecureApi };

// Home starts a fresh transfer even on the current upload URL. Downloads handle UUID changes in place.
export class TransferRouteReuseStrategy extends BaseRouteReuseStrategy {

  override shouldReuseRoute(
    future: ActivatedRouteSnapshot,
    current: ActivatedRouteSnapshot,
  ): boolean {

    return (
      future.routeConfig?.loadComponent !== loadUpload &&
      !future.data['receiving'] &&
      super.shouldReuseRoute(future, current)
    );
  }
}

// Redirect before activating the upload page. Navigation info stays out of history.state.
const scrubWriteToken: CanActivateFn = (route, state) => {

  if (route.fragment === null) {
    return true;
  }

  const clean = inject(Router).parseUrl(state.url.split('#')[0]);

  return new RedirectCommand(clean, { replaceUrl: true, info: { writeToken: route.fragment } });
};

const reverseCopyData = {
  seo: {
    description: 'Scan a QR code to send files from your phone to your computer.',
    robots: 'noindex, nofollow',
  } satisfies PageSeo,
};

const receiveData = { ...reverseCopyData, receiving: true };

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
    providers: [secureProvider],
    loadComponent: loadUpload,
  },

  {
    path: 'upload/:uuid',
    pathMatch: 'full',
    title: 'Manage Files | Snap Copy',
    data: managementData,
    loadComponent: loadUpload,
  },
  {
    path: 'secure/upload/:uuid',
    pathMatch: 'full',
    title: 'Manage Files | Snap Copy',
    data: managementData,
    providers: [secureProvider],
    loadComponent: loadUpload,
  },

  {
    path: 'receive',
    pathMatch: 'full',
    title: 'Receive Files | Snap Copy',
    data: receiveData,
    providers: [ReceiveApi],
    loadComponent: loadDownload,
  },

  {
    path: 'secure/receive',
    pathMatch: 'full',
    title: 'Receive Encrypted Files | Snap Copy',
    data: receiveData,
    providers: [secureProvider, ReceiveApi],
    loadComponent: loadDownload,
  },

  {
    path: 'send/:uuid',
    pathMatch: 'full',
    title: 'Send Files | Snap Copy',
    data: reverseCopyData,
    canActivate: [scrubWriteToken],
    runGuardsAndResolvers: 'always',
    providers: [ReceiveApi],
    loadComponent: loadUpload,
  },

  {
    path: 'secure/send/:uuid',
    pathMatch: 'full',
    title: 'Send Encrypted Files | Snap Copy',
    data: reverseCopyData,
    canActivate: [scrubWriteToken],
    runGuardsAndResolvers: 'always',
    providers: [secureProvider, ReceiveApi],
    loadComponent: loadUpload,
  },

  {
    path: 'secure/download/:uuid',
    pathMatch: 'full',
    title: downloadTitle,
    data: secureData,
    providers: [secureProvider],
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
