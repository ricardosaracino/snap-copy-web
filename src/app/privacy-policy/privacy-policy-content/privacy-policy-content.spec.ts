import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PrivacyPolicyContent } from './privacy-policy-content';

describe('PrivacyPolicyContent', () => {
  let fixture: ComponentFixture<PrivacyPolicyContent>;
  let element: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [PrivacyPolicyContent] }).compileComponents();
    fixture = TestBed.createComponent(PrivacyPolicyContent);
    fixture.componentRef.setInput('idPrefix', 'policy');
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
  });

  it('labels each section with its own heading using the supplied prefix', () => {
    const sections = Array.from(element.querySelectorAll('section'));

    expect(sections).toHaveLength(6);
    for (const section of sections) {
      const heading = section.querySelector('h2')!;
      expect(heading.id).toMatch(/^policy-/);
      expect(section.getAttribute('aria-labelledby')).toBe(heading.id);
    }
    expect(new Set(sections.map((section) => section.getAttribute('aria-labelledby'))).size).toBe(
      6,
    );
  });

  it('renders the date, separate paragraphs and inline email without Markdown syntax', () => {
    const time = element.querySelector('time')!;
    expect(time.textContent).toBe(
      new Date(time.dateTime).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' }),
    );
    const storage = element.querySelectorAll('[aria-labelledby="policy-retention"] p');
    expect(storage).toHaveLength(5);
    expect(storage[0].textContent).toContain('Files and generated previews');
    expect(storage[1].textContent).toContain('browser’s download manager');
    expect(storage[1].textContent).toContain('does not request access to a folder');
    expect(storage[2].textContent).toContain('sends a receipt to the sender');
    expect(storage[2].textContent).toContain('even if your browser blocks the download');
    expect(storage[3].textContent).toContain('Secure Share saves decrypted files');
    expect(storage[4].textContent).toContain('You can remove uploaded files');

    const security = element.querySelector('[aria-labelledby="policy-security"]')!;
    expect(security.textContent).toContain('Keep the sender address private.');
    expect(security.textContent).toContain('including deleting files');

    const contact = element.querySelector('[aria-labelledby="policy-contact"] p')!;
    expect(contact.textContent.replace(/\s+/g, ' ')).toContain(
      'email support@snapcopy.cc. Updates to this policy',
    );
  });
});
