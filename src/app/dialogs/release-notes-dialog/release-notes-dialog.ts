import { Component, model, output } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import markdown from '../../../../CHANGES_STORE.md' with { loader: 'text' };

@Component({
  imports: [Button, Dialog],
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
