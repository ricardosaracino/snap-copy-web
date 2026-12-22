import { Component, model, output } from '@angular/core';
import markdown from '../../../../CHANGES_STORE.md' with { loader: 'text' };
import { InformationDialog } from '../information-dialog/information-dialog';

@Component({
  imports: [InformationDialog],
  selector: 'app-release-notes-dialog',
  styleUrl: './release-notes-dialog.scss',
  templateUrl: './release-notes-dialog.html',
})
export class ReleaseNotesDialog {

  readonly visible = model(false);

  readonly hidden = output<void>();

  protected readonly releases = markdown
    .split(/^## Release /m)
    .slice(1)
    .map((section) => {

      const [version, ...lines] = section.trim().split(/\r?\n/);

      const notes = lines.filter((line) => line.startsWith('- ')).map((line) => line.slice(2));

      return { version, notes };
    });
}
