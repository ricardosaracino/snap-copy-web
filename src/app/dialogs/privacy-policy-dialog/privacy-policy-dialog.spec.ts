import { ComponentFixture, TestBed } from '@angular/core/testing';
import { appConfig } from '../../app.config';
import { policy } from '../../privacy-policy/policy-document';
import { PrivacyPolicyDialog } from './privacy-policy-dialog';

describe('PrivacyPolicyDialog', () => {
  let fixture: ComponentFixture<PrivacyPolicyDialog>;
  let element: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PrivacyPolicyDialog],
      providers: appConfig.providers,
    }).compileComponents();
    fixture = TestBed.createComponent(PrivacyPolicyDialog);
    fixture.componentRef.setInput('visible', true);
    await fixture.whenStable();
    element = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
  });

  afterEach(() => fixture.destroy());

  it('provides dated, labeled sections for the privacy policy', () => {
    expect(element.querySelector('time')?.getAttribute('datetime')).toBe(policy.date);
    expect(
      Array.from(element.querySelectorAll('section'), (section) =>
        section.querySelector(`#${section.getAttribute('aria-labelledby')}`)?.textContent?.trim(),
      ),
    ).toEqual([
      'Files and sharing',
      'Storage and deletion',
      'Security',
      'Support messages',
      'Infrastructure and browser data',
      'Contact and updates',
    ]);
  });

  it('provides a working email link for privacy questions', () => {
    const contact = element.querySelector<HTMLAnchorElement>('a');

    expect(contact?.getAttribute('href')).toBe('mailto:support@snapcopy.cc');
    expect(contact?.textContent?.trim()).toBe('support@snapcopy.cc');
  });
});
