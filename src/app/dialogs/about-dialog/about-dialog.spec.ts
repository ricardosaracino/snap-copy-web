import { ComponentFixture, TestBed } from '@angular/core/testing';
import { appConfig } from '../../app.config';
import { AboutDialog } from './about-dialog';

describe('AboutDialog', () => {
  let fixture: ComponentFixture<AboutDialog>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AboutDialog],
      providers: appConfig.providers,
    }).compileComponents();
    fixture = TestBed.createComponent(AboutDialog);
    fixture.componentRef.setInput('year', 2031);
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  it('opens a labeled About modal with sharing details, technologies, and copyright', async () => {
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    fixture.componentRef.setInput('visible', true);
    await fixture.whenStable();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;

    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'About Snap Copy',
    );
    expect(dialog.textContent).toContain('Share files between devices using a link or QR code.');
    expect(dialog.textContent).toContain('No account required.');
    expect(dialog.textContent).toContain('Keep the sender address private.');
    expect(dialog.textContent).toContain('Refreshing restores uploaded files and receipts');
    expect(dialog.textContent).toContain('Secure Copy asks for your key again.');
    expect(dialog.textContent).toContain('even if you cancel the save.');
    expect(dialog.textContent).toContain('The same link works for files you add later.');
    expect(dialog.textContent).toContain('Scan the private QR code');
    expect(dialog.textContent).toContain('keep the receiving page open until all files arrive.');
    expect(dialog.textContent).toContain('With Standard Share, anyone with the link');
    expect(dialog.textContent).toContain('With Secure Share, send the transfer key separately');
    expect(dialog.textContent).toContain('Your browser encrypts files, filenames, and previews');
    expect(dialog.textContent).toContain('Your key stays on your device.');
    expect(dialog.querySelector('small')?.textContent?.trim()).toBe('© 2031 Ricardo Saracino');
    expect(
      Array.from(dialog.querySelectorAll('h2'), (heading) => heading.textContent?.trim()),
    ).toEqual([
      'File sharing',
      'Security reporting',
      'Frontend',
      'Interface',
      'Supporting libraries',
      'Backend',
      'Infrastructure',
      'Development and testing',
    ]);
    for (const technology of [
      'Angular 22',
      'Angular CDK 22',
      'Angular SSR (prerendering)',
      'TypeScript 6',
      'Tailwind CSS 4',
      'Optimus UI',
      'angularx-qrcode',
      'libsodium',
      '@scure/bip39',
      'NestJS',
      'Cloudflare',
      'DigitalOcean',
      'Nginx',
      'Mailtrap',
      'Vitest',
    ]) {
      expect(dialog.textContent).toContain(technology);
    }
  });

  it('links to support email and opens security reporting details in a new tab', async () => {
    fixture.componentRef.setInput('visible', true);
    await fixture.whenStable();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
    const links = Array.from(dialog.querySelectorAll<HTMLAnchorElement>('a'));
    const emailLink = links.find((link) => link.textContent?.trim() === 'support@snapcopy.cc')!;
    const detailsLink = links.find(
      (link) => link.textContent?.trim() === 'Security reporting details',
    )!;

    expect(emailLink.getAttribute('href')).toBe('mailto:support@snapcopy.cc');
    expect(detailsLink.getAttribute('href')).toBe('/.well-known/security.txt');
    expect(detailsLink.target).toBe('_blank');
    expect(detailsLink.relList.contains('noopener')).toBe(true);
    expect(detailsLink.relList.contains('noreferrer')).toBe(true);
    expect(detailsLink.getAttribute('aria-label')).toBe(
      'Security reporting details (opens in a new tab)',
    );
  });
});
