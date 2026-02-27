import StyleDictionary from 'style-dictionary';
import { register, expandTypesMap } from '@tokens-studio/sd-transforms';

register(StyleDictionary);

const themes = ['light', 'dark'];

for (const theme of themes) {
  const isDefault = theme === themes[0];
  const selector = isDefault
    ? `:root, [data-theme="${theme}"]`
    : `[data-theme="${theme}"]`;

  const sd = new StyleDictionary({
    source: [
      'src/tokens/primitives.json',
      `src/tokens/semantic.${theme}.json`,
      'src/tokens/components.json',
    ],
    preprocessors: ['tokens-studio'],
    expand: { typesMap: expandTypesMap },
    platforms: {
      css: {
        transformGroup: 'tokens-studio',
        transforms: ['name/kebab'],
        prefix: 'ds',
        buildPath: 'src/build/css/',
        files: [{
          destination: `variables.${theme}.css`,
          format: 'css/variables',
          options: { selector, outputReferences: true },
        }],
      },
    },
  });
  await sd.buildAllPlatforms();
}
