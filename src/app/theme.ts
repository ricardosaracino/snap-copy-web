import { definePreset } from '@openng/optimus-ui-themes';
import badge from '@openng/optimus-ui-themes/aura/badge';
import base from '@openng/optimus-ui-themes/aura/base';
import button from '@openng/optimus-ui-themes/aura/button';
import card from '@openng/optimus-ui-themes/aura/card';
import confirmdialog from '@openng/optimus-ui-themes/aura/confirmdialog';
import css from '@openng/optimus-ui-themes/aura/css';
import dialog from '@openng/optimus-ui-themes/aura/dialog';
import fileupload from '@openng/optimus-ui-themes/aura/fileupload';
import inputtext from '@openng/optimus-ui-themes/aura/inputtext';
import menu from '@openng/optimus-ui-themes/aura/menu';
import message from '@openng/optimus-ui-themes/aura/message';
import progressbar from '@openng/optimus-ui-themes/aura/progressbar';
import ripple from '@openng/optimus-ui-themes/aura/ripple';
import textarea from '@openng/optimus-ui-themes/aura/textarea';
import tooltip from '@openng/optimus-ui-themes/aura/tooltip';

// Include tokens for the controls we render and their Optimus dependencies.
export const appTheme = definePreset(base, {
  css,
  components: {
    badge,
    button,
    card,
    confirmdialog,
    dialog,
    fileupload,
    inputtext,
    menu,
    message,
    progressbar,
    ripple,
    textarea,
    tooltip,
  },
  semantic: {
    primary: {
      50: '{fuchsia.50}',
      100: '{fuchsia.100}',
      200: '{fuchsia.200}',
      300: '{fuchsia.300}',
      400: '{fuchsia.400}',
      500: '{fuchsia.500}',
      600: '{fuchsia.600}',
      700: '{fuchsia.700}',
      800: '{fuchsia.800}',
      900: '{fuchsia.900}',
      950: '{fuchsia.950}',
    },
  },
});
