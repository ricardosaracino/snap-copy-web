import { DOCUMENT, effect, inject, Service, Signal } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import {
  ActivatedRoute,
  PRIMARY_OUTLET,
  Router,
  RouterStateSnapshot,
  TitleStrategy,
} from '@angular/router';

export interface PageSeo {
  readonly description: string;
  readonly robots: 'index, follow' | 'noindex, nofollow';
  readonly canonical?: string;
}

export function syncSecureTransferTitle(locked: Signal<boolean>): void {

  const transferTitle = inject(ActivatedRoute).snapshot.title;

  if (!transferTitle) {
    return;
  }

  const seo = inject(PageSeoStrategy);

  const router = inject(Router);

  effect(() => {

    // The router reapplies the route title even when it reuses the key prompt.
    router.lastSuccessfulNavigation();

    seo.setPageTitle(locked() ? 'Secure Copy | Snap Copy' : transferTitle);
  });
}

@Service()
export class PageSeoStrategy extends TitleStrategy {

  private readonly document = inject(DOCUMENT);

  private readonly meta = inject(Meta);

  private readonly title = inject(Title);

  setPageTitle(title: string): void {

    this.title.setTitle(title);

    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ name: 'twitter:title', content: title });
  }

  privateUpload(): void {

    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });

    this.document.querySelector('link[rel="canonical"]')?.remove();

    this.meta.removeTag('property="og:url"');
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {

    let route = snapshot.root;
    let child = route.children.find((candidate) => candidate.outlet === PRIMARY_OUTLET);

    while (child) {
      route = child;
      child = route.children.find((candidate) => candidate.outlet === PRIMARY_OUTLET);
    }

    const seo: PageSeo | undefined = route.data['seo'];

    this.setPageTitle(this.buildTitle(snapshot) ?? 'Snap Copy');

    this.meta.updateTag({ name: 'robots', content: seo?.robots ?? 'noindex, nofollow' });
    this.meta.updateTag({ name: 'description', content: seo?.description ?? '' });

    this.meta.updateTag({ property: 'og:description', content: seo?.description ?? '' });
    this.meta.updateTag({ name: 'twitter:description', content: seo?.description ?? '' });

    const canonical = this.document.querySelector<HTMLLinkElement>('link[rel="canonical"]');

    if (seo?.canonical) {
      const link = canonical ?? this.document.createElement('link');

      link.rel = 'canonical';
      link.href = seo.canonical;

      if (!link.parentNode) {
        this.document.head.appendChild(link);
      }

      this.meta.updateTag({ property: 'og:url', content: seo.canonical });
    } else {
      canonical?.remove();
      this.meta.removeTag('property="og:url"');
    }
  }
}
