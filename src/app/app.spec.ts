import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, RouterOutlet } from '@angular/router';
import { NEVER, of } from 'rxjs';
import { SecureApi } from './api/secure-api';
import { environmentFixture } from './api/test/environment';
import { manifestFixture } from './api/test/manifest';
import { fileUuid } from './api/test/sender';
import { App } from './app';
import { appConfig } from './app.config';
import {
  dialogButton,
  dialogWithTitle,
  dismissalActions,
  dismissDialog,
  expectEmptySupportForm,
  fillSupport,
  supportDialog,
  supportInput,
  waitForSupport,
} from './dialogs/test/dialog';
import { encryptedSize } from './secure/secure-types';
import { TestWorker } from './secure/test/worker';
import { TransferEvents } from './transfer/transfer-events';

describe('App', () => {
  const settingsDialogs =
    'app-about-dialog, app-release-notes-dialog, app-privacy-policy-dialog, app-support-dialog';

  let fixture: ComponentFixture<App>;
  let element: HTMLElement;
  let http: HttpTestingController;

  beforeEach(async () => {
    vi.stubGlobal('Worker', TestWorker);
    vi.spyOn(window, 'open').mockReturnValue(null);

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        ...appConfig.providers,
        provideHttpClientTesting(),
        { provide: TransferEvents, useValue: { refreshes: () => NEVER } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(App);
    http = TestBed.inject(HttpTestingController);
    http.expectOne({ method: 'GET', url: '/api/v2/environment' }).flush(environmentFixture);
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    try {
      TestBed.inject(HttpTestingController).verify();
    } finally {
      fixture.destroy();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  function optionsButton(): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>('nav button[aria-label="More options"]')!;
  }

  function optionsMenu(): HTMLElement | null {
    return document.querySelector<HTMLElement>('[role="menu"][aria-label="More options"]');
  }

  function modeButton(): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>('nav button[aria-controls="header-modes_list"]')!;
  }

  async function openModes(): Promise<HTMLElement> {
    modeButton().focus();
    modeButton().click();
    await fixture.whenStable();
    const menu = document.querySelector<HTMLElement>('[role="menu"][aria-label="Transfer options"]')!;
    expect(menu).not.toBeNull();
    expect(menu.id).toBe(modeButton().getAttribute('aria-controls'));
    expect(modeButton().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(menu);
    expect(optionsMenu()).toBeNull();
    return menu;
  }

  function modeIcon(container: Element): string {
    const icon = container.querySelector('svg')!;
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    return Array.from(icon.querySelectorAll('path'), (path) => path.getAttribute('d')).join(' ');
  }

  function expectTransferNavigation(secure: boolean, receiving = false): void {
    const home = element.querySelector('nav a[aria-label="Home"]');
    const label = `${receiving ? 'Receive' : 'Send'} with ${secure ? 'Secure' : 'Standard'} Copy`;
    const button = modeButton();
    const homePath = secure ? '/secure' : '/';
    const receivePath = secure ? '/secure/receive' : '/receive';
    expect(home?.getAttribute('href')).toBe(receiving ? receivePath : homePath);
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-label')).toContain(label);
    expect(button.title).toBe(label);
    expect(button.textContent.trim()).toBe(label);
    const chevron = button.querySelector('.pi-chevron-down');
    expect(chevron?.getAttribute('aria-hidden')).toBe('true');
    expect(chevron?.previousElementSibling?.textContent).toBe(label);
    expect(modeIcon(button)).toBeTruthy();
  }

  function expectTitle(title: string): void {
    expect(document.title).toBe(title);
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(
      title,
    );
    expect(document.querySelector('meta[name="twitter:title"]')?.getAttribute('content')).toBe(
      title,
    );
  }

  function aboutDialog(): HTMLElement | null {
    return dialogWithTitle('About Snap Copy');
  }

  function releaseNotesDialog(): HTMLElement | null {
    return dialogWithTitle('Release Notes');
  }

  function privacyDialog(): HTMLElement | null {
    return dialogWithTitle('Privacy Policy');
  }

  function footerSupportButton(): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>(
      'footer button[aria-label="Email Snap Copy support"]',
    )!;
  }

  function closeButton(): HTMLButtonElement {
    return dialogButton(aboutDialog()!, 'Close');
  }

  async function openMenu(): Promise<HTMLElement> {
    optionsButton().focus();
    optionsButton().click();
    await fixture.whenStable();
    expect(optionsMenu()).not.toBeNull();
    return optionsMenu()!;
  }

  async function openAbout(): Promise<HTMLElement> {
    const menu = await openMenu();
    menu.querySelector<HTMLAnchorElement>('[aria-label="About"] a')!.click();
    await fixture.whenStable();
    expect(aboutDialog()).not.toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(closeButton()));
    return aboutDialog()!;
  }

  async function openPrivacy(): Promise<HTMLElement> {
    const menu = await openMenu();
    menu.querySelector<HTMLAnchorElement>('[aria-label="Privacy Policy"] a')!.click();
    await fixture.whenStable();
    expect(privacyDialog()).not.toBeNull();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(dialogButton(privacyDialog()!, 'Close')),
    );
    return privacyDialog()!;
  }

  async function openSupport(source: 'header' | 'footer' = 'footer'): Promise<HTMLElement> {
    if (source === 'header') {
      const menu = await openMenu();
      menu.querySelector<HTMLAnchorElement>('[aria-label="Support"] a')!.click();
    } else {
      footerSupportButton().focus();
      footerSupportButton().click();
    }
    return waitForSupport(fixture);
  }

  it('loads only the popup menus on the first activation', async () => {
    expect(element.querySelectorAll('p-menu')).toHaveLength(0);
    const blocks = await fixture.getDeferBlocks();
    expect(blocks).toHaveLength(1);
    await openMenu();
    expect(element.querySelectorAll('p-menu')).toHaveLength(2);
  });

  it('renders labeled navigation with the welcome title and Home logo link', () => {
    const navigation = element.querySelector('nav');
    const homeLink = navigation?.querySelector<HTMLAnchorElement>('a[href="/"]');

    expect(navigation?.getAttribute('aria-label')).toBe('Main navigation');
    expect(navigation?.textContent).toContain('Welcome to Snap Copy');
    expect(homeLink?.getAttribute('aria-label')).toBe('Home');
    expect(homeLink?.querySelector('img')?.getAttribute('alt')).toBe('');
    expectTransferNavigation(false);
  });

  it('renders the route outlet inside the main content', () => {
    expect(element.querySelector('main router-outlet')).not.toBeNull();
  });

  it('offers four transfer modes in a separate menu and restores focus on Escape', async () => {
    const menu = await openModes();
    http.expectNone(() => true);
    expect(menu.querySelector('[role="menuitem"][aria-disabled="true"]')).toBeNull();
    expect(menu.parentElement?.querySelector('h2, .pi-chevron-right')).toBeNull();
    const links = Array.from(menu.querySelectorAll('a'));
    expect(links.map((link) => {
      const [label, description] = link.querySelectorAll('span > span');
      expect(link.closest('[role="menuitem"]')?.getAttribute('aria-label')).toBe(label.textContent);
      return [label.textContent, description.textContent, link.getAttribute('href')];
    })).toEqual([
      [
        'Send with Standard Copy',
        'Choose files on your PC. Scan the QR code with your phone to download them.',
        '/',
      ],
      [
        'Receive with Standard Copy',
        'Scan the QR code and choose files on your phone. Download them on your PC.',
        '/receive',
      ],
      [
        'Send with Secure Copy',
        'Set a key and choose files on your PC. Scan the QR code and enter the key on your phone.',
        '/secure',
      ],
      [
        'Receive with Secure Copy',
        'Scan the QR code, set a key and choose files on your phone. Enter the key on your PC.',
        '/secure/receive',
      ],
    ]);
    expect(new Set(links.map(modeIcon)).size).toBe(4);
    expect(modeIcon(modeButton())).toBe(modeIcon(links[0]));
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(document.activeElement).toBe(modeButton());
    expect(modeButton().getAttribute('aria-expanded')).toBe('false');
  });

  it('switches to Secure Copy with the keyboard', async () => {
    const menu = await openModes();
    const icon = modeIcon(menu.querySelector('a[href="/secure"]')!);
    for (const key of ['End', 'ArrowUp', 'Enter']) {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true }));
      await fixture.whenStable();
    }
    expect(TestBed.inject(Router).url).toBe('/secure');
    expectTransferNavigation(true);
    expect(modeIcon(modeButton())).toBe(icon);
    expect(modeIcon(element.querySelector('app-transfer-key-prompt h1')!)).toBe(icon);
  });

  it.each([false, true])(
    'keeps Home in the selected receive mode and requests a fresh transfer (secure=%s)',
    async (secure) => {
      const path = secure ? '/secure/receive' : '/receive';
      const menu = await openModes();
      const link = menu.querySelector<HTMLAnchorElement>(`a[href="${path}"]`)!;
      const icon = modeIcon(link);
      link.click();
      const expectTransferRequest = async () => {
        await fixture.whenStable();
        expect(TestBed.inject(Router).url).toBe(path);
        expectTransferNavigation(secure, true);
        expect(modeIcon(modeButton())).toBe(icon);
        if (secure) {
          expect(modeIcon(element.querySelector('app-download h1')!)).toBe(icon);
        }
        http.expectOne({ method: 'POST', url: '/api/v2/receive' })
          .flush(null, { status: 503, statusText: 'Unavailable' });
        await fixture.whenStable();
      };
      await expectTransferRequest();
      const first = element.querySelector('app-download');
      expect(first).not.toBeNull();
      element.querySelector<HTMLAnchorElement>('nav a[aria-label="Home"]')!.click();
      await expectTransferRequest();
      expect(element.querySelector('app-download')).not.toBe(first);
    },
  );

  it.each(['/download/old-link', '/secure/download/00000000-0000-1000-8000-000000000001'])(
    'rejects an invalid download link without requesting files or a key at %s',
    async (path) => {
      await TestBed.inject(Router).navigateByUrl(path);
      await fixture.whenStable();
      expect(element.textContent).toContain('This download link is invalid.');
      expect(element.querySelector('app-transfer-key-prompt')).toBeNull();
      http.expectNone(() => true);
    },
  );

  it('keeps canonical URLs on public pages and clears them on transfer links', async () => {
    const router = TestBed.inject(Router);
    for (const [path, canonical] of [
      ['/', 'https://snapcopy.cc/'],
      ['/download/00000000-0000-4000-8000-000000000001', null],
      ['/privacy-policy', 'https://snapcopy.cc/privacy-policy'],
      ['/secure', null],
      ['/secure/download/00000000-0000-4000-8000-000000000001', null],
      ['/', 'https://snapcopy.cc/'],
    ] as const) {
      await router.navigateByUrl(path);
      if (path === '/download/00000000-0000-4000-8000-000000000001') {
        http.expectOne('/api/v2/download/00000000-0000-4000-8000-000000000001').flush({ files: [] });
      }
      await fixture.whenStable();
      const links = document.head.querySelectorAll<HTMLLinkElement>('link[rel="canonical"]');
      const ogUrl = document.head.querySelector<HTMLMetaElement>('meta[property="og:url"]');
      const robots = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
      expect(links).toHaveLength(canonical ? 1 : 0);
      expect(links[0]?.href ?? null).toBe(canonical);
      expect(ogUrl?.content ?? null).toBe(canonical);
      expect(robots?.content).toBe(canonical ? 'index, follow' : 'noindex, nofollow');
    }
  });

  it('groups the download links before GitHub and the other social links in the footer', () => {
    const links = Array.from(
      element.querySelectorAll<HTMLAnchorElement>('footer a[href^="https://"]'),
    );
    const [android, windows, snapScrape] = links;

    expect(element.querySelector('nav a[href^="https://"]')).toBeNull();
    expect(links.map((link) => link.href)).toEqual([
      'https://github.com/ricardosaracino/snap-copy-android/raw/refs/heads/main/releases/latest/download/snapcopy.apk',
      'https://apps.microsoft.com/detail/9n5r51nhg5rn?hl=en-US&gl=CA',
      'https://chromewebstore.google.com/detail/snap-scrape/phjhhaebghiidafogammhkgmnodakgfa',
      'https://github.com/ricardosaracino',
      'https://www.linkedin.com/in/ricardo-saracino/',
      'https://www.facebook.com/profile.php?id=100025263383397',
      'https://x.com/ricardosaracino',
    ]);
    const downloads = element.querySelector('footer [role="group"][aria-label="Downloads"]')!;
    expect(Array.from(downloads.querySelectorAll('a'))).toEqual([android, windows, snapScrape]);
    const social = element.querySelector(
      'footer [role="group"][aria-label="Social links and support"]',
    )!;
    expect(Array.from(social.querySelectorAll('a'))).toEqual(links.slice(3));
    expect(social.contains(footerSupportButton())).toBe(true);
    expect(android.textContent.trim()).toBe('Android App');
    expect(windows.textContent.trim()).toBe('Windows App');
    expect(snapScrape.textContent.trim()).toBe('Snap Scrape');
    expect(android.getAttribute('aria-label')).toBe('Download the Android app (opens in a new tab)');
    expect(windows.getAttribute('aria-label')).toBe(
      'Download the Windows app from the Microsoft Store (opens in a new tab)',
    );
    expect(snapScrape.getAttribute('aria-label')).toBe(
      'Get Snap Scrape from the Chrome Web Store (opens in a new tab)',
    );
    expect(snapScrape.querySelector('img')?.getAttribute('src')).toBe('snap-scrape.svg');
    expect(footerSupportButton().title).toBe('Email Snap Copy support');
    for (const link of links) {
      expect(link.getAttribute('aria-label')).toContain('opens in a new tab');
      expect(link.title).toBe(link.getAttribute('aria-label'));
      expect(link.target).toBe('_blank');
      expect(link.relList.contains('noopener')).toBe(true);
      expect(link.relList.contains('noreferrer')).toBe(true);
    }
  });

  it('routes header clicks in place and starts a fresh upload when Home is already active', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    await fixture.whenStable();
    const nav = element.querySelector('nav')!;
    const main = element.querySelector('main')!;
    const click = async (label: string, destination: string) => {
      main.scrollTop = 200;
      if (label === 'Home') {
        nav.querySelector<HTMLAnchorElement>('a[aria-label="Home"]')!.click();
      } else {
        const menu = await openModes();
        menu.querySelector<HTMLAnchorElement>(`[aria-label="Send with ${label}"] a`)!.click();
      }
      await fixture.whenStable();
      expect(router.url).toBe(destination);
      expect(element.querySelector('nav')).toBe(nav);
      expect(main.scrollTop).toBe(0);
    };

    const firstUpload = element.querySelector('app-upload')!;
    await click('Home', '/');
    expect(element.querySelector('app-upload')).not.toBe(firstUpload);
    await click('Secure Copy', '/secure');
    const input = element.querySelector<HTMLInputElement>('#transfer-key')!;
    input.value = 'discard on home';
    await click('Home', '/secure');
    expectTitle('Secure Copy | Snap Copy');
    expect(element.querySelector<HTMLInputElement>('#transfer-key')?.value).toBe('');
    await click('Standard Copy', '/');
    expect(element.querySelector('app-upload input[type="file"]')).not.toBeNull();

    await router.navigateByUrl('/secure/download/00000000-0000-4000-8000-000000000001');
    await fixture.whenStable();
    await click('Home', '/secure');
    expect(element.querySelector('app-upload app-transfer-key-prompt')).not.toBeNull();
    await click('Standard Copy', '/');
    http.expectNone(() => true);
  });

  it.each([false, true])(
    'clears the key and returns to Standard Copy on Cancel (setup started=%s)',
    async (started) => {
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/secure');
      await fixture.whenStable();
      const prompt = element.querySelector<HTMLElement>('app-transfer-key-prompt')!;
      const fields = prompt.querySelectorAll('input');
      for (const field of fields) {
        field.value = 'example key';
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await fixture.whenStable();
      if (started) {
        prompt.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await fixture.whenStable();
        expect(TestWorker.current.jobs[0].op).toBe('create');
      }

      dialogButton(prompt, 'Cancel').click();
      await fixture.whenStable();
      expect(router.url).toBe('/');
      expectTransferNavigation(false);
      expect(element.querySelector('app-upload input[type="file"]')).not.toBeNull();
      expect(Array.from(fields, (field) => field.value)).toEqual(['', '']);
      if (started) {
        expect(TestWorker.current.terminate).toHaveBeenCalledOnce();
      }
      http.expectNone(() => true);
    },
  );

  it('reuses both pages with secure routes and resets the prompt on UUID changes', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/secure');
    await fixture.whenStable();
    expect(element.querySelector('app-upload app-transfer-key-prompt')).not.toBeNull();
    expect(element.querySelector('input[type="file"]')).toBeNull();
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
    expectTransferNavigation(true);
    await router.navigateByUrl('/secure/download/00000000-0000-4000-8000-000000000001');
    await fixture.whenStable();
    expectTransferNavigation(true);
    const page = element.querySelector('app-download')!;
    const input = page.querySelector<HTMLInputElement>('#transfer-key')!;
    input.value = 'private input';
    await router.navigateByUrl('/secure/download/00000000-0000-4000-8000-000000000002');
    await fixture.whenStable();
    expect(element.querySelector('app-download')).toBe(page);
    expect(input.value).toBe('');
    expect(page.querySelector('app-file-preview')).toBeNull();
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
    http.expectNone(() => true);
    await router.navigateByUrl('/');
    await fixture.whenStable();
    expectTransferNavigation(false);
    expect(element.querySelector('app-upload input[type="file"]')).not.toBeNull();
  });

  async function submitTransferKey(): Promise<void> {
    for (const field of element.querySelectorAll<HTMLInputElement>('app-key-field input:enabled')) {
      field.value = 'test transfer key';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await fixture.whenStable();
    element.querySelector<HTMLButtonElement>('app-transfer-key-prompt button[type="submit"]')!.click();
  }

  it('shows the share icon with the matching title and label for each upload mode', async () => {
    const router = TestBed.inject(Router);
    const uploadText = () =>
      element.querySelector('app-upload section[aria-label="Uploads"]')?.textContent.trim();
    const share = () => element.querySelector('app-upload button[aria-haspopup="dialog"]:has(.pi-share-alt)');
    await router.navigateByUrl('/');
    await fixture.whenStable();
    const standardTitle = document.title;
    expect(standardTitle).toBe('Send Files to Your Phone with a QR Code | Snap Copy');
    const standardText = uploadText();
    expect(standardText).toContain('Send files from your computer to your phone with a QR code.');
    expect(standardText).toContain('How it works');
    expect(standardText).toContain('Select Standard share after uploading');
    expect(share()?.textContent?.trim()).toBe('Standard share');
    expect(share()?.getAttribute('title')).toBe('Standard share');
    expect(share()?.querySelector('.pi-share-alt')?.getAttribute('aria-hidden')).toBe('true');

    await router.navigateByUrl('/secure');
    await fixture.whenStable();
    expectTitle('Secure Copy | Snap Copy');
    await submitTransferKey();
    TestWorker.current.finish('create', manifestFixture);
    await fixture.whenStable();
    expectTitle(standardTitle);
    expect(uploadText()).toContain('Select Secure share after uploading');
    expect(uploadText()).toContain('Send the transfer key separately from the link.');
    expect(standardText).not.toContain('transfer key');
    expect(share()?.textContent?.trim()).toBe('Secure share');
    expect(share()?.getAttribute('title')).toBe('Secure share');
    expect(share()?.querySelector('.pi-share-alt')?.getAttribute('aria-hidden')).toBe('true');
    expect(element.querySelector('app-upload')?.textContent).not.toContain('End session');

    window.dispatchEvent(new Event('pagehide'));
    await fixture.whenStable();
    expect(element.querySelector('app-upload app-transfer-key-prompt')).not.toBeNull();
    expectTitle('Secure Copy | Snap Copy');
  });

  it('lets recipients relock files directly in the secure download gallery', async () => {
    const router = TestBed.inject(Router);
    const uuid = '00000000-0000-4000-8000-000000000001';
    const listing = {
      files: [
        {
          uuid: fileUuid(1),
          filename: 'report.pdf',
          burn: false,
          size: 123,
          expiresAt: '2035-01-01T00:00:00Z',
          thumbnailUrl: null,
          thumbnailLargeUrl: null,
        },
      ],
    };
    const gallery = () => element.querySelector('app-download section[aria-label="Downloads"]');
    const download = () => gallery()?.querySelector('button[aria-label="Download selected files"]');
    const relock = () =>
      gallery()?.querySelector<HTMLButtonElement>('button[aria-label="Relock files"]');
    const main = element.querySelector('main')!;
    await router.navigateByUrl('/download/' + uuid);
    http.expectOne('/api/v2/download/' + uuid).flush(listing);
    await fixture.whenStable();
    expectTitle('Download Files | Snap Copy');
    const standardList = gallery()?.querySelector('ul')?.textContent;
    expect(standardList).toContain('report.pdf');
    expect(relock()).toBeNull();
    expect(download()?.textContent.trim()).toBe('Download');
    expect(download()?.querySelector('.pi-download')).not.toBeNull();

    vi.spyOn(SecureApi.prototype, 'getManifest').mockReturnValue(of(manifestFixture));
    vi.spyOn(SecureApi.prototype, 'listFiles').mockReturnValue(of({
      files: [{ ...listing.files[0], size: encryptedSize(listing.files[0].size) }],
    }));
    await router.navigateByUrl('/secure/download/' + uuid);
    await fixture.whenStable();
    expectTitle('Secure Copy | Snap Copy');
    expect(element.querySelector('app-download app-share-dialog')).toBeNull();
    const unlock = async () => {
      await submitTransferKey();
      TestWorker.current.finish('unlock', null);
      TestWorker.current.finish('names', ['report.pdf']);
      await fixture.whenStable();
    };
    main.scrollTop = 165;
    await unlock();
    expectTitle('Download Files | Snap Copy');
    expect(main.scrollTop).toBe(0);
    expect(element.querySelector('app-download')?.hasAttribute('data-locked')).toBe(false);
    expect(gallery()?.querySelector('ul')?.textContent).toBe(standardList);
    expect(download()?.textContent.trim()).toBe('Download');
    expect(download()?.querySelector('.pi-download')).not.toBeNull();
    expect(gallery()?.querySelector('li .pi-download')).not.toBeNull();
    main.scrollTop = 200;
    gallery()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    await fixture.whenStable();
    expect(main.scrollTop).toBe(200);
    const menu = await openMenu();
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(4);
    optionsButton().click();
    await fixture.whenStable();

    expect(relock()?.textContent.trim()).toBe('Relock');
    expect(relock()?.querySelector('.pi-lock')).not.toBeNull();
    expect(relock()?.classList).not.toContain('p-button-outlined');
    expect(relock()?.classList).not.toContain('p-button-secondary');
    relock()!.click();
    await fixture.whenStable();
    expectTitle('Secure Copy | Snap Copy');
    expect(main.scrollTop).toBe(0);
    expect(element.querySelector('app-download')?.hasAttribute('data-locked')).toBe(true);
    expect(gallery()).toBeNull();
    expect(element.textContent).not.toContain('report.pdf');
    expect(element.querySelector<HTMLInputElement>('#transfer-key')?.value).toBe('');

    await router.navigateByUrl('/secure/download/' + uuid);
    await fixture.whenStable();
    expectTitle('Secure Copy | Snap Copy');
    await unlock();
    expectTitle('Download Files | Snap Copy');
    expect(gallery()?.textContent).toContain('report.pdf');
    expect(relock()).not.toBeNull();

    expect(gallery()!.querySelector('app-share-dialog')).toBeNull();
    expect(gallery()!.querySelector('.p-card-header button')).toBe(relock());
    window.dispatchEvent(new Event('pagehide'));
    await fixture.whenStable();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(gallery()).toBeNull();
  });

  it('retries a secure listing without another key and keeps undated rows visible as expired', async () => {
    const unlock = vi.spyOn(SecureApi.prototype, 'getManifest').mockReturnValue(of(manifestFixture));
    const path = '/secure/download/00000000-0000-4000-8000-000000000001';
    const list = { method: 'GET', url: '/api/v2' + path };
    await TestBed.inject(Router).navigateByUrl(path);
    await fixture.whenStable();
    await submitTransferKey();
    TestWorker.current.finish('unlock', null);
    http.expectOne(list).error(new ProgressEvent('error'));
    await fixture.whenStable();
    const gallery = element.querySelector('app-download')!;
    expect(gallery.textContent).toContain('Could not load the file list.');
    expect(gallery.querySelector('app-transfer-key-prompt')).toBeNull();
    const [relock, retry] = gallery.querySelectorAll('button');
    expect(retry.textContent.trim()).toBe('Retry download');
    expect(retry.getAttribute('aria-label')).toBe('Retry download');
    expect(retry.title).toBe('Retry loading files');
    expect(retry.classList).not.toContain('p-button-outlined');
    expect(relock.getAttribute('aria-label')).toBe('Relock files');
    retry.click();
    http.expectOne(list).flush({
      files: [{
        uuid: fileUuid(2), filename: 'photo', burn: false, size: encryptedSize(20),
        thumbnailUrl: null, thumbnailLargeUrl: null,
      }],
    });
    TestWorker.current.finish('names', ['photo.jpg']);
    await fixture.whenStable();
    expect(unlock).toHaveBeenCalledOnce();
    expect(gallery.querySelector('button[aria-label="Retry download"]')).toBeNull();
    const row = gallery.querySelector('li')!;
    expect(row.textContent).toContain('photo.jpg');
    expect(row.querySelector('app-transfer-status')?.textContent.trim()).toBe('Expired');
    expect(row.querySelector('img, time')).toBeNull();
    expect(row.querySelector<HTMLInputElement>('input')?.checked).toBe(false);
    expect(row.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true);
    expect(gallery.querySelector<HTMLButtonElement>('button[aria-label="Download selected files"]')?.disabled).toBe(true);
  });

  it('keeps support email on the standard API while a secure upload is locked', async () => {
    await TestBed.inject(Router).navigateByUrl('/secure');
    await fixture.whenStable();
    const userSecretInput = element.querySelector<HTMLInputElement>('#transfer-key')!;
    userSecretInput.value = 'sensitive transfer key';
    const dialog = await openSupport();
    await fillSupport(fixture, 'Help', 'Request');
    dialogButton(dialog, 'Send email').click();
    const request = http.expectOne('/api/v2/mail');
    expect(request.request.body).toEqual({ from: 'user@example.com', subject: 'Help', body: 'Request' });
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ sent: true });
    await fixture.whenStable();
    expect(userSecretInput.value).toBe('sensitive transfer key');
  });

  it('starts with a labeled menu button, a three-line icon, and closed overlays', () => {
    const button = optionsButton();

    expect(button).not.toBeNull();
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.querySelector('.pi-bars')?.getAttribute('aria-hidden')).toBe('true');
    expect(optionsMenu()).toBeNull();
    expect(aboutDialog()).toBeNull();
    expect(releaseNotesDialog()).toBeNull();
    expect(privacyDialog()).toBeNull();
    expect(supportDialog()).toBeNull();
    expect(element.querySelector(settingsDialogs)).toBeNull();
  });

  it('opens the controlled menu with Release Notes immediately after About', async () => {
    const menu = await openMenu();

    expect(optionsButton().getAttribute('aria-expanded')).toBe('true');
    expect(optionsButton().getAttribute('aria-controls')).toBe(menu.id);
    expect(document.querySelectorAll('#header-options')).toHaveLength(1);
    expect(
      Array.from(menu.querySelectorAll('[role="menuitem"]'), (item) =>
        item.getAttribute('aria-label'),
      ),
    ).toEqual(['About', 'Release Notes', 'Privacy Policy', 'Support']);
    expect(menu.querySelectorAll('.p-menu-item-icon.text-primary')).toHaveLength(4);
    expect(menu.querySelector('.p-menu-item-label.text-primary')).toBeNull();
    expect(element.querySelector(settingsDialogs)).toBeNull();
    expect(document.activeElement).toBe(menu);
    expect(aboutDialog()).toBeNull();
    expect(releaseNotesDialog()).toBeNull();
    expect(privacyDialog()).toBeNull();
    expect(supportDialog()).toBeNull();
  });

  it.each(['About', 'Release Notes', 'Privacy Policy', 'Support'])(
    'opens only the selected %s dialog with a secondary Close button',
    async (label) => {
      const menu = await openMenu();
      menu.querySelector<HTMLAnchorElement>(`[aria-label="${label}"] a`)!.click();
      await fixture.whenStable();

      expect(element.querySelectorAll(settingsDialogs)).toHaveLength(1);
      const dialog = dialogWithTitle(label === 'About' ? 'About Snap Copy' : label)!;
      expect(dialog).not.toBeNull();
      expect(dialog.querySelector(`button[aria-label="Close ${label}"]`)).not.toBeNull();
      expect(dialogButton(dialog, 'Close').classList).toContain('p-button-secondary');
    },
  );

  it('opens Release Notes with the keyboard and restores focus on Escape', async () => {
    const menu = await openMenu();
    for (const key of ['Home', 'ArrowDown', 'Enter']) {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true }));
      await fixture.whenStable();
    }

    const dialog = releaseNotesDialog()!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector('.p-dialog-content')?.getAttribute('tabindex')).toBe('0');
    expect(dialog.querySelector('[aria-label="Close Release Notes"]')).not.toBeNull();
    expect(optionsMenu()).toBeNull();
    expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
    await vi.waitFor(() => expect(document.activeElement).toBe(dialogButton(dialog, 'Close')));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(releaseNotesDialog()).toBeNull();
    expect(document.activeElement).toBe(optionsButton());
  });

  it('opens a labeled Privacy Policy modal from the menu', async () => {
    const dialog = await openPrivacy();

    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'Privacy Policy',
    );
    expect(dialog.querySelector('#privacy-files')?.textContent?.trim()).toBe('Files and sharing');
    expect(optionsMenu()).toBeNull();
    expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
    expect(aboutDialog()).toBeNull();
    expect(supportDialog()).toBeNull();
    expect(window.open).not.toHaveBeenCalled();
  });

  it.each(['footer', 'About'] as const)(
    'opens the policy from Private by Design in the %s and restores focus on close',
    async (source) => {
      const container = source === 'footer' ? element.querySelector('footer')! : await openAbout();
      const opener = dialogButton(container, 'Private by Design');
      expect(opener.getAttribute('aria-haspopup')).toBe('dialog');
      expect(opener.querySelector('.pi-lock')?.getAttribute('aria-hidden')).toBe('true');
      expect(privacyDialog()).toBeNull();

      opener.focus();
      opener.click();
      await fixture.whenStable();

      const policy = privacyDialog()!;
      expect(policy.querySelector('#privacy-files')?.textContent.trim()).toBe('Files and sharing');
      await vi.waitFor(() => expect(document.activeElement).toBe(dialogButton(policy, 'Close')));
      dialogButton(policy, 'Close').click();
      await fixture.whenStable();

      expect(privacyDialog()).toBeNull();
      expect(document.activeElement).toBe(opener);
      expect(window.open).not.toHaveBeenCalled();
      if (source === 'About') {
        expect(aboutDialog()).toBe(container);
        closeButton().click();
        await fixture.whenStable();
        expect(document.activeElement).toBe(optionsButton());
      }
    },
  );

  it.each(['Enter', 'Space'] as const)(
    'opens Privacy Policy using arrow navigation and %s',
    async (code) => {
      const menu = await openMenu();
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', code: 'End', bubbles: true }));
      await fixture.whenStable();
      menu.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', code: 'ArrowUp', bubbles: true }),
      );
      await fixture.whenStable();

      const activeItem = document.getElementById(menu.getAttribute('aria-activedescendant')!);
      expect(activeItem?.getAttribute('aria-label')).toBe('Privacy Policy');
      menu.dispatchEvent(
        new KeyboardEvent('keydown', { key: code === 'Space' ? ' ' : code, code, bubbles: true }),
      );
      await fixture.whenStable();

      expect(privacyDialog()).not.toBeNull();
      expect(optionsMenu()).toBeNull();
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(dialogButton(privacyDialog()!, 'Close')),
      );
    },
  );

  it.each(dismissalActions)(
    'dismisses Privacy Policy with %s, restores focus, and supports reopening',
    async (action) => {
      const dialog = await openPrivacy();

      dismissDialog(dialog, 'Privacy Policy', action);
      await fixture.whenStable();

      expect(privacyDialog()).toBeNull();
      expect(document.activeElement).toBe(optionsButton());
      expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
      await openPrivacy();
    },
  );

  it.each(['header', 'footer'] as const)('opens the support form from the %s', async (source) => {
    const dialog = await openSupport(source);

    expect(dialog.textContent).toContain('To: support@snapcopy.cc');
    expect(dialog.textContent).toContain('We\'ll reply to your email address.');
    expect(supportInput('from').value).toBe('');
    expect(supportInput('from').getAttribute('type')).toBe('email');
    expect(supportInput('from').getAttribute('autocomplete')).toBe('email');
    expect(supportInput('subject').value).toBe('');
    expect(supportInput('body').value).toBe('');
    expect(dialog.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(optionsMenu()).toBeNull();
    expect(aboutDialog()).toBeNull();
    expect(window.open).not.toHaveBeenCalled();

    dialogButton(dialog, 'Close').click();
    await fixture.whenStable();

    expect(supportDialog()).toBeNull();
    expect(document.activeElement).toBe(
      source === 'header' ? optionsButton() : footerSupportButton(),
    );
  });

  it.each(['header', 'footer'] as const)(
    'sends from the %s, closes the dialog, restores focus, and resets the form',
    async (source) => {
      const dialog = await openSupport(source);
      const subject = '  Upload & download + café? #1  ';
      const body = '  Hello <support> & thanks + 50%.\n\tSecond line: café ☕? #fragment  ';
      await fillSupport(fixture, subject, body, '  user+support@example.com  ');

      dialogButton(dialog, 'Send email').click();
      const request = http.expectOne('/api/v2/mail');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({
        from: 'user+support@example.com',
        subject: subject.trim(),
        body,
      });
      request.flush({ sent: true });
      await fixture.whenStable();

      expect(supportDialog()).toBeNull();
      expect(document.activeElement).toBe(
        source === 'header' ? optionsButton() : footerSupportButton(),
      );
      expect(element.querySelector('[role="alert"]')).toBeNull();
      expect(window.open).not.toHaveBeenCalled();

      const reopened = await openSupport();
      expectEmptySupportForm(reopened);
      expect(dialogButton(reopened, 'Send email').disabled).toBe(false);
    },
  );

  it.each(['Enter', 'Space'] as const)('opens Support using the keyboard and %s', async (code) => {
    const menu = await openMenu();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', code: 'End', bubbles: true }));
    await fixture.whenStable();

    const activeItem = document.getElementById(menu.getAttribute('aria-activedescendant')!);
    expect(activeItem?.getAttribute('aria-label')).toBe('Support');
    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: code === 'Space' ? ' ' : code, code, bubbles: true }),
    );
    await fixture.whenStable();

    expect(supportDialog()).not.toBeNull();
    expect(optionsMenu()).toBeNull();
    expect(window.open).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.activeElement).toBe(supportInput('from')));
  });

  it.each(['Escape', 'outside click', 'toggle'] as const)(
    'dismisses the menu with %s and updates the expanded state',
    async (action) => {
      const menu = await openMenu();

      if (action === 'Escape') {
        menu.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
        );
      } else if (action === 'outside click') {
        document.body.click();
      } else {
        optionsButton().click();
      }
      await fixture.whenStable();

      expect(optionsMenu()).toBeNull();
      expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
      expect(aboutDialog()).toBeNull();
      if (action === 'Escape') {
        expect(document.activeElement).toBe(optionsButton());
      }
    },
  );

  it.each(['Enter', 'Space'] as const)('opens About with arrow navigation and %s', async (code) => {
    const menu = await openMenu();
    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }),
    );
    await fixture.whenStable();

    const activeItem = document.getElementById(menu.getAttribute('aria-activedescendant')!);
    expect(activeItem?.getAttribute('aria-label')).toBe('About');
    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: code === 'Space' ? ' ' : code, code, bubbles: true }),
    );
    await fixture.whenStable();

    expect(aboutDialog()).not.toBeNull();
    expect(optionsMenu()).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(closeButton()));
  });

  it.each(dismissalActions)(
    'dismisses About with %s, restores focus, and supports reopening',
    async (action) => {
      const dialog = await openAbout();

      dismissDialog(dialog, 'About', action);
      await fixture.whenStable();

      expect(aboutDialog()).toBeNull();
      expect(document.activeElement).toBe(optionsButton());
      expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
      await openAbout();
    },
  );

  it('shares the policy content between the page and modal with unique section labels', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/privacy-policy');
    await fixture.whenStable();
    const pageContent = element.querySelector<HTMLElement>('main app-privacy-policy-content')!;
    expect(element.querySelector(settingsDialogs)).toBeNull();
    const dialog = await openPrivacy();
    const dialogContent = dialog.querySelector<HTMLElement>('app-privacy-policy-content')!;

    expect(pageContent).not.toBeNull();
    expect(dialogContent).not.toBeNull();
    expect(dialogContent.textContent).toBe(pageContent.textContent);
    const headings = [
      ...pageContent.querySelectorAll('h2'),
      ...dialogContent.querySelectorAll('h2'),
    ];
    expect(headings).toHaveLength(12);
    expect(new Set(headings.map((heading) => heading.id)).size).toBe(headings.length);
    for (const heading of headings) {
      expect(heading.parentElement?.getAttribute('aria-labelledby')).toBe(heading.id);
      expect(document.getElementById(heading.id)).toBe(heading);
    }

    dialogButton(dialog, 'Close').click();
    await fixture.whenStable();

    expect(router.url).toBe('/privacy-policy');
    expect(privacyDialog()).toBeNull();
    expect(element.querySelector('main app-privacy-policy-content')).toBe(pageContent);
    expect(document.activeElement).toBe(optionsButton());
  });

  it.each(['/', '/download/00000000-0000-4000-8000-000000000001', '/privacy-policy'])(
    'opens and closes the app dialogs without leaving %s',
    async (route) => {
      const router = TestBed.inject(Router);
      await router.navigateByUrl(route);
      if (route.startsWith('/download/')) {
        TestBed.inject(HttpTestingController)
          .expectOne('/api/v2/download/00000000-0000-4000-8000-000000000001')
          .flush({ files: [] });
      }
      await fixture.whenStable();
      expectTransferNavigation(false);

      const outlet = fixture.debugElement.query(By.directive(RouterOutlet))
        .componentInstance as RouterOutlet;
      const pageComponent = outlet.component;

      await openAbout();
      closeButton().click();
      await fixture.whenStable();

      expect(router.url).toBe(route);
      expect(aboutDialog()).toBeNull();
      expect(document.activeElement).toBe(optionsButton());

      const menu = await openMenu();
      menu.querySelector<HTMLAnchorElement>('[aria-label="Release Notes"] a')!.click();
      await fixture.whenStable();
      expect(outlet.component).toBe(pageComponent);
      dialogButton(releaseNotesDialog()!, 'Close').click();
      await fixture.whenStable();

      expect(router.url).toBe(route);
      expect(outlet.component).toBe(pageComponent);
      expect(releaseNotesDialog()).toBeNull();
      expect(document.activeElement).toBe(optionsButton());

      const privacy = await openPrivacy();
      expect(router.url).toBe(route);
      expect(outlet.component).toBe(pageComponent);
      dialogButton(privacy, 'Close').click();
      await fixture.whenStable();

      expect(router.url).toBe(route);
      expect(outlet.component).toBe(pageComponent);
      expect(privacyDialog()).toBeNull();
      expect(document.activeElement).toBe(optionsButton());

      const support = await openSupport();
      dialogButton(support, 'Close').click();
      await fixture.whenStable();

      expect(router.url).toBe(route);
      expect(supportDialog()).toBeNull();
      expect(document.activeElement).toBe(footerSupportButton());
    },
  );
});
