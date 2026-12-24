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
    expect(storage).toHaveLength(4);
    expect(storage[0].textContent).toContain('Files and generated previews');
    expect(storage[1].textContent).toContain('choose a folder');
    expect(storage[1].textContent).toContain('only for this batch');
    expect(storage[1].textContent).toContain('the batch does not start');
    expect(storage[2].textContent).toContain('Secure Share saves decrypted files');
    expect(storage[3].textContent).toContain('You can remove uploaded files');

    const contact = element.querySelector('[aria-labelledby="policy-contact"] p')!;
    expect(contact.textContent.replace(/\s+/g, ' ')).toContain(
      'email support@snapcopy.cc. Updates to this policy',
    );
  });
});
