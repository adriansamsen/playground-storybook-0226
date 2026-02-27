import type { Preview, Renderer } from '@storybook/react-vite';
import { withThemeByDataAttribute } from '@storybook/addon-themes';

import '../src/build/css/variables.light.css';
import '../src/build/css/variables.dark.css';

import '../src/styles/global.css';

const preview: Preview = {
  tags: ['autodocs'],
  decorators: [
    withThemeByDataAttribute<Renderer>({
      themes: {
        Light: 'light',
        Dark: 'dark',
      },
      defaultTheme: 'Light',
      attributeName: 'data-theme',
    }),
  ],
  parameters: {
    layout: 'centered',
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    a11y: {
      test: 'error',
    },
    options: {
      storySort: {
        order: [
          'Primitives',
          'Elements',
          'Patterns',
          '*',
        ],
      },
    },
  },
};

export default preview;
