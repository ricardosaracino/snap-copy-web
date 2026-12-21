import { ComponentFixture, TestBed } from '@angular/core/testing';
import markdown from '../../../../CHANGES_STORE.md' with { loader: 'text' };
import { appConfig } from '../../app.config';
import { ReleaseNotesDialog } from './release-notes-dialog';

describe('ReleaseNotesDialog', () => {
  let fixture: ComponentFixture<ReleaseNotesDialog>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ReleaseNotesDialog],
      providers: appConfig.providers,
    }).compileComponents();
    fixture = TestBed.createComponent(ReleaseNotesDialog);
    fixture.componentRef.setInput('visible', true);
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  it('renders each release and its bullets in CHANGES_STORE.md order', () => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
    const sections = Array.from(dialog.querySelectorAll('section'));
    expect(sections.length).toBeGreaterThan(0);

    const rendered = sections.flatMap((section) => {
      const heading = section.querySelector('h2')!;
      expect(section.getAttribute('aria-labelledby')).toBe(heading.id);
      expect(document.getElementById(heading.id)).toBe(heading);
      const notes = Array.from(section.querySelectorAll('ul > li'), (item) =>
        item.textContent.trim(),
      );
      expect(notes.length).toBeGreaterThan(0);
      return [`## ${heading.textContent.trim()}`, ...notes.map((note) => `- ${note}`)];
    });

    expect(rendered).toEqual(markdown.split(/\r?\n/).filter(Boolean));
  });
});
