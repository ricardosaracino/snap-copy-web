import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { appConfig } from '../app.config';
import { policy } from './policy-document';
import { PrivacyPolicy } from './privacy-policy';

describe('PrivacyPolicy', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideHttpClientTesting()],
    }).compileComponents();
  });

  it('opens the policy directly at /privacy-policy with page metadata and readable content', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/privacy-policy', PrivacyPolicy);
    const element = harness.routeNativeElement!;
    const meta = TestBed.inject(Meta);

    expect(TestBed.inject(Router).url).toBe('/privacy-policy');
    expect(element.querySelector('h1')?.textContent?.trim()).toBe('Privacy Policy');
    expect(element.querySelector('time')?.getAttribute('datetime')).toBe(policy.date);
    expect(element.querySelectorAll('section')).toHaveLength(6);
    expect(element.textContent).toContain('Standard Share');
    expect(element.textContent).toContain('Secure Share');
    expect(element.querySelector<HTMLAnchorElement>('a')?.getAttribute('href')).toBe(
      'mailto:support@snapcopy.cc',
    );
    expect(element.querySelector('[role="dialog"]')).toBeNull();
    expect(TestBed.inject(Title).getTitle()).toBe('Privacy Policy | Snap Copy');
    expect(meta.getTag('name="robots"')?.content).toBe('index, follow');
    expect(meta.getTag('name="description"')?.content).toContain('Learn how Snap Copy handles');
    expect(meta.getTag('property="og:url"')?.content).toBe('https://snapcopy.cc/privacy-policy');
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
      'https://snapcopy.cc/privacy-policy',
    );
  });
});
