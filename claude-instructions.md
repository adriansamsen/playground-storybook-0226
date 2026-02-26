# Figma → Storybook: Implementation Instructions for Claude Code

You are implementing a design system in React + Storybook from a Figma file. These instructions define exactly how to translate Figma's architecture into code. Follow every rule. When a rule conflicts with what you see in the Figma file, the Figma file wins — these rules are defaults, not overrides.

---

## 1. Prerequisites

### Stack

- React 19 + TypeScript (strict mode)
- Vite
- Storybook 10.x (ESM-only, requires Node 20.16+ / 22.19+ / 24+)
- CSS Modules with CSS custom properties (no Tailwind, no CSS-in-JS runtime)
- Style Dictionary v4 + `@tokens-studio/sd-transforms`

### Setup

If starting from scratch:

```bash
npm create vite@latest [project-name] -- --template react-ts
cd [project-name]
npx storybook@latest init --type react
```

Then install additional dependencies:

```bash
npm install clsx
npm install -D style-dictionary@^4.0.0 @tokens-studio/sd-transforms@^1.0.0
npm install -D @storybook/addon-themes @storybook/addon-a11y
# addon-designs is optional — verify compatibility with your Storybook major version before installing:
# npm install -D @storybook/addon-designs
```

Install the font package used in the Figma file. Font families are rarely stored as variables — discover them by querying text nodes via `figma_execute` (see "Common `figma_execute` patterns" in Section 2) or by checking Figma text styles via `figma_get_styles`. Then:

```bash
npm install @fontsource-variable/[font-name]
# Example: npm install @fontsource-variable/inter
```

If the font has no `@fontsource` package, download the font files from the foundry and self-host them in `src/assets/fonts/`.

### package.json scripts

```json
{
  "scripts": {
    "build:tokens": "node sd.config.mjs",
    "dev": "npm run build:tokens && storybook dev -p 6006",
    "build": "npm run build:tokens && storybook build",
    "check:types": "tsc --noEmit",
    "check:tokens": "node scripts/check-tokens.js",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:coverage": "vitest run --coverage",
    "test:update-snapshots": "vitest run --update"
  }
}
```

**Build order matters.** Always run `build:tokens` before Storybook or tests. Token CSS files must exist before Storybook imports them. If token CSS files are missing, Storybook will fail with unresolved `@import` errors. Run tests with: `npm run build:tokens && npm test`.

---

## 2. Reading the Figma file

Before implementing ANY component, gather design context. Do not guess. Do not infer colors, spacing, or structure from memory or screenshots alone.

### Path A — Figma MCP available (Desktop Bridge)

The Figma Console MCP communicates with Figma Desktop through the **Desktop Bridge plugin**. This must be running before any tool calls will work.

**Setup:** In Figma Desktop, go to Plugins → Development → Figma Desktop Bridge. The plugin must stay open during the session. Verify the connection with `figma_get_status` — it should report `"✅ Connected"`.

**Two access layers exist:**

- **REST API tools** (`figma_get_file_data`, `figma_get_styles`, `figma_get_component_image`, `figma_get_variables`) require a `FIGMA_ACCESS_TOKEN` environment variable. These may return 403 if the token is missing or invalid.
- **Desktop Bridge tools** (`figma_execute`, `figma_get_selection`, `figma_capture_screenshot`, `figma_get_component`) work through the plugin without an API token. These are always available when the bridge is connected.

If the REST API is unavailable, fall back to Desktop Bridge tools. `figma_execute` can query almost anything via the plugin API.

**Gather design data in this order:**

1. **Get token definitions.** Call `figma_get_variables` (or use `figma_execute` to call `figma.variables.getLocalVariableCollectionsAsync()` if the REST API is unavailable). This returns all variable collections, modes, values, and aliases. Use this output to generate the token JSON files.
2. **Get component context.** For each component, call `figma_get_component` or `figma_get_component_for_development` with that component's node ID. This returns: layer hierarchy, auto layout settings, variable bindings, fills, strokes, effects, text styles, and Code Connect data if available.
3. **Get a visual reference.** Call `figma_capture_screenshot` (Desktop Bridge, reflects current state) or `figma_take_screenshot` (REST API) for the component. Use this to verify layout and visual fidelity after implementation.
4. **Check for Code Connect mappings.** If the component data returns Code Connect snippets, these contain existing prop mappings. Use them as the starting point for your React interface.

### Path B — No MCP

If the Figma MCP server is not available:

1. Ask the user to provide token JSON files exported from Tokens Studio (or equivalent).
2. Ask for component specifications: property names, variant values, layer structure.
3. Ask for screenshots or Figma links for visual reference.
4. Skip `parameters.design.url` in stories (or ask the user for node URLs to add later).

Proceed to the token pipeline once you have the data.

### Common `figma_execute` patterns

When the REST API is unavailable, use these `figma_execute` snippets to extract design data:

**Extract all variables and resolved values:**
```javascript
const collections = await figma.variables.getLocalVariableCollectionsAsync();
const result = [];
for (const c of collections) {
  const modes = c.modes.map(m => ({ id: m.modeId, name: m.name }));
  const variables = [];
  for (const id of c.variableIds) {
    const v = await figma.variables.getVariableByIdAsync(id);
    const valuesByMode = {};
    for (const mode of modes) {
      const val = v.valuesByMode[mode.id];
      if (val && typeof val === 'object' && val.type === 'VARIABLE_ALIAS') {
        const aliased = await figma.variables.getVariableByIdAsync(val.id);
        valuesByMode[mode.name] = { alias: aliased?.name, resolved: aliased?.valuesByMode[Object.keys(aliased.valuesByMode)[0]] };
      } else {
        valuesByMode[mode.name] = val;
      }
    }
    variables.push({ name: v.name, type: v.resolvedType, valuesByMode });
  }
  result.push({ collection: c.name, modes, variables });
}
return result;
```

**Discover fonts used in the file:**
```javascript
const textNodes = figma.currentPage.findAll(n => n.type === 'TEXT');
const fonts = new Set();
for (const node of textNodes) {
  const len = node.characters.length;
  for (let i = 0; i < len; i++) {
    const font = node.getRangeFontName(i, i + 1);
    if (font !== figma.mixed) fonts.add(`${font.family} (${font.style})`);
  }
}
return [...fonts];
```

**Extract SVG path data from an icon component:**
```javascript
const node = await figma.getNodeByIdAsync('NODE_ID');
const svg = await node.exportAsync({ format: 'SVG_STRING' });
return svg;
```

**Read auto-layout properties from a node:**
```javascript
const node = await figma.getNodeByIdAsync('NODE_ID');
return {
  layoutMode: node.layoutMode,
  primaryAxisAlignItems: node.primaryAxisAlignItems,
  counterAxisAlignItems: node.counterAxisAlignItems,
  paddingTop: node.paddingTop, paddingRight: node.paddingRight,
  paddingBottom: node.paddingBottom, paddingLeft: node.paddingLeft,
  itemSpacing: node.itemSpacing,
  layoutSizingHorizontal: node.layoutSizingHorizontal,
  layoutSizingVertical: node.layoutSizingVertical,
};
```

### Handling hardcoded values

If the Figma data shows raw hex values, pixel numbers, or unnamed styles instead of variable references:

- Do not implement the raw value directly
- Find the nearest semantic token that matches the intent
- Use that token and leave a comment: `/* TODO: Figma hardcodes [value] here — mapped to [token-name] as nearest match */`
- Flag the gap to the user so it can be fixed in the Figma source

**Hardcoded values inside semantic tokens:** Sometimes the semantic collection itself contains hardcoded values instead of aliasing primitives — especially in secondary modes (e.g., Dark mode may have raw hex values where Light mode aliases a primitive). When exporting tokens:

- Export the raw value as-is in the semantic JSON — do not invent a primitive that doesn't exist in Figma
- Add a comment in the token JSON `$description` field: `"Hardcoded in Figma — no primitive alias"`
- Flag these to the user as gaps in the Figma token architecture that should be resolved upstream

---

## 3. Project structure

```
src/
├── components/
│   └── [ComponentName]/
│       ├── [ComponentName].tsx
│       ├── [ComponentName].module.css
│       ├── [ComponentName].stories.tsx
│       └── index.ts
├── icons/
│   └── [IconName].tsx
├── tokens/
│   ├── primitives.json
│   ├── semantic.[mode].json        # One file per mode (e.g., light, dark)
│   └── components.json             # Optional: component-scoped tokens
├── build/css/                       # Generated by Style Dictionary (gitignored)
│   └── variables.[mode].css
├── styles/
│   └── global.css
├── stories/                         # Documentation-only MDX pages
│   ├── Introduction.mdx
│   └── Tokens.mdx
└── scripts/
    └── check-tokens.js              # Token audit script
```

Rules:

- Co-locate component files. Stories live next to the component they test.
- `build/css/` is generated output. Add it to `.gitignore`. Regenerate on every build.
- Icons get their own directory with a barrel `index.ts`.

### Cleaning up the Storybook scaffold

If the project was initialized with `npx storybook@latest init`, it will contain default example stories (typically in `src/stories/`) with sample components like `Button`, `Header`, and `Page`. Before implementing components from the Figma file:

1. **Delete the default example components and stories** (`src/stories/Button.tsx`, `src/stories/Header.tsx`, etc.) — they will conflict with your real components.
2. **Keep `src/stories/` only for documentation MDX pages** (e.g., `Introduction.mdx`, `Tokens.mdx`).
3. **Move or delete the default CSS files** (`src/stories/button.css`, etc.) — your components will use CSS Modules with token-based styling.
4. **Update `.storybook/main.ts`** if the `stories` glob needs adjusting to match the new structure.

---

## 4. Design tokens

### Three-tier architecture

Preserve the Figma file's variable structure. Most Figma files use two or three tiers:


| Tier          | Figma collection                     | Modes                        | Purpose                                                | CSS example                                      |
| ------------- | ------------------------------------ | ---------------------------- | ------------------------------------------------------ | ------------------------------------------------ |
| **Primitive** | Usually named "Primitives" or "Core" | Single                       | Raw values. Brand colors, spacing scale, font sizes.   | `--ds-blue-500: #1A73E8`                         |
| **Semantic**  | Usually named "Semantic" or "Theme"  | Multiple (Light, Dark, etc.) | Context and intent. References primitives via aliases. | `--ds-color-bg-surface: var(--ds-white)`         |
| **Component** | Optional, may be inline              | Inherits from semantic       | Component-scoped overrides. References semantics.      | `--ds-button-bg: var(--ds-color-action-primary)` |


If the Figma file uses only two tiers (primitives + semantic), skip the component tier for tokens that exist in Figma. However, you will likely still need a `components.json` file for **interaction state tokens** not represented in Figma (hover, focus, disabled, transitions). This is not a third design tier — it is an implementation supplement. Keep it clearly separated and document that these tokens are code-side additions, not sourced from Figma.

### Token JSON format (W3C DTCG)

All token files use the W3C DTCG format. Aliases use `{path.to.token}` syntax. Never resolve aliases to raw values in the JSON — preserve the references.

```json
{
  "category": {
    "token-name": {
      "$type": "color",
      "$value": "{primitives.color-name}",
      "$description": "What this token is for"
    }
  }
}
```

### Token types to extract

Extract these from `get_variable_defs` and Figma styles:


| Figma source                   | DTCG `$type` | Notes                                                                 |
| ------------------------------ | ------------ | --------------------------------------------------------------------- |
| Color variables                | `color`      | Hex + opacity                                                         |
| Number variables (spacing)     | `dimension`  | Append `px` to the value                                              |
| Number variables (radius)      | `dimension`  | Append `px`                                                           |
| Number variables (font size)   | `dimension`  | Append `px`                                                           |
| Number variables (line height) | `dimension`  | Figma stores as px, not ratios. Keep as px.                           |
| Number variables (font weight) | `number`     | No unit                                                               |
| String variables (font family) | `fontFamily` | Quoted string                                                         |
| Text styles                    | `typography` | Composed: fontFamily, fontSize, fontWeight, lineHeight, letterSpacing |
| Effect styles (shadows)        | `shadow`     | Composed: offsetX, offsetY, blur, spread, color                       |
| Border styles                  | `border`     | Composed: color, width, style                                         |


**Line height warning:** Figma variables may store line height as absolute pixel values (e.g., `24` means `24px`) or as unitless ratios (e.g., `1.5`). Check the actual values in the Figma file before assuming either format. Export them as-is. If the values are px-based, Style Dictionary can convert to unitless ratios via a custom transform if your CSS strategy requires it. If they are already ratios, no conversion is needed. Verify by inspecting the variable values — ratios are typically between `1.0` and `2.0`, while px values match or exceed the corresponding font size.

### Composed tokens

Text styles and effect styles bundle multiple properties. Export them as composed types:

**Typography:**

```json
{
  "$type": "typography",
  "$value": {
    "fontFamily": "{font.family.sans}",
    "fontWeight": 400,
    "fontSize": "{font.size.md}",
    "lineHeight": "{font.lineheight.md}"
  }
}
```

**Shadow:**

```json
{
  "$type": "shadow",
  "$value": {
    "offsetX": "0px",
    "offsetY": "8px",
    "blur": "24px",
    "spread": "0px",
    "color": "#00000033"
  }
}
```

Style Dictionary with `expandTypesMap` decomposes these into individual CSS custom properties automatically. A composed typography token `font.body-medium` produces: `--ds-font-body-medium-font-family`, `--ds-font-body-medium-font-size`, `--ds-font-body-medium-font-weight`, `--ds-font-body-medium-line-height`.

**Decide which naming strategy to use and be consistent.** Either:

- **Use composed token output** (expanded names) — cleaner, self-documenting, but verbose
- **Use primitive-level tokens directly** (e.g., `--ds-font-size-md`) — shorter, but you manually compose in CSS

Pick one. Document the decision. Use it everywhere. If you use primitive-level tokens directly, you don't need composed typography tokens in the JSON at all.

### Tokens you might need to create

If the Figma file doesn't define these as variables, create them as component-level tokens:

- **Hover/active state colors** — derive from base: one step darker for hover, two steps for active
- **Focus ring** — color, width, offset
- **Border width** — commonly `1px`, rarely tokenized in Figma
- **Transition duration** — commonly `150ms` (fast), `250ms` (normal), `400ms` (slow)
- **Transition easing** — commonly `ease`, `ease-in-out`
- **Opacity (disabled)** — commonly `0.5`

Add these to `components.json` and note them as additions not present in the Figma source.

### Style Dictionary config

```javascript
// sd.config.mjs
import StyleDictionary from 'style-dictionary';
import { register, expandTypesMap } from '@tokens-studio/sd-transforms';

register(StyleDictionary);

// List every mode from the Figma semantic collection
const themes = ['light', 'dark'];

for (const theme of themes) {
  const isDefault = theme === themes[0]; // First theme is the default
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
```

If Style Dictionary throws **"Reference token not found"**: the `{path.to.token}` alias in your JSON doesn't match any real token path. Check: is the alias path correct? Is the referenced token in a file that's included in `source`? Does the alias use dots where the file uses slashes?

If Style Dictionary throws **"Token collisions"**: two token files define the same path. This usually means the same token exists in both primitives and semantics. The semantic file should alias the primitive, not redefine it.

### Token naming convention

Figma variable names use `/` separators. Style Dictionary converts to kebab-case with the `ds` prefix:

- Figma `color/bg/surface` → CSS `--ds-color-bg-surface`
- Figma `spacing/md` → CSS `--ds-spacing-md`

Match this pattern exactly. If the Figma naming is inconsistent, normalize it in the JSON files and document the mapping.

---

## 5. Global styles

```css
/* src/styles/global.css */
@import '@fontsource-variable/[font-name]';

*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: '[Font Name] Variable', '[Font Name]', system-ui, -apple-system, sans-serif;
  font-size: var(--ds-font-size-md, 16px);
  line-height: var(--ds-font-lineheight-md, 24px);
  color: var(--ds-color-text-primary);
  background-color: var(--ds-color-bg-surface);
  -webkit-font-smoothing: antialiased;
}
```

Replace `[font-name]` and `[Font Name]` with the actual font from the Figma file.

---

## 6. Component implementation

### Every visual value must come from a token

Never hardcode colors, spacing, radii, font sizes, shadows, or border widths. Every visual property references a CSS custom property.

Exceptions — these values may appear as literals:

- `0`, `0px` (zero)
- `none`, `transparent`, `inherit`, `currentColor`, `auto`
- `100%`, `50%` (for border-radius pills or full-width)
- `fit-content`, `min-content`, `max-content`
- `1px` (borders, outlines — only if no border-width token exists)
- `2px` (outline offset — only if no token exists)
- Layout keywords: `flex`, `grid`, `block`, `inline-flex`, `relative`, `absolute`

Everything else uses `var(--ds-...)`. If no token exists for a value, create one in `components.json`.

### Figma properties → React props

Map every Figma component property to a typed React prop:


| Figma property type                             | React implementation                                                     | TypeScript type                     |
| ----------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------- |
| **Variant** (e.g., Size, Type, State)           | Prop with string union, default to Figma's default variant               | `'value-a' | 'value-b' | 'value-c'` |
| **Boolean** (e.g., Show Icon, Show Description) | Optional boolean prop, default to Figma's default                        | `boolean`                           |
| **Text** (e.g., Label, Title)                   | `children` for the primary text content; named string prop for secondary | `React.ReactNode` or `string`       |
| **Instance swap** (e.g., Icon, Action, Leading) | Prop accepting ReactNode                                                 | `React.ReactNode`                   |
| **Slot** (content area, Schema 2025)            | `children`                                                               | `React.ReactNode`                   |


Additional rules:

- Add JSDoc comments to every prop explaining its Figma origin: `/** Figma variant "Size" */`
- If the Figma component extends a native HTML element (button, input, anchor), extend the corresponding HTML attributes interface: `extends React.ButtonHTMLAttributes<HTMLButtonElement>`
- Always accept `className` as a prop and merge it with internal classes via `clsx`
- Always spread remaining props (`...rest`) onto the root element

### Variant styling pattern

Use CSS Modules. Each variant value gets its own CSS class. Apply with `clsx`:

```tsx
// Pattern — adapt to the actual component
import styles from './[Component].module.css';
import clsx from 'clsx';

className={clsx(
  styles.root,           // Base class (always applied)
  styles[variant],       // Variant class (matches CSS class name)
  styles[size],          // Size class
  className,             // Consumer override (always last)
)}
```

The CSS module file structure:

```css
/* Base styles — shared across all variants */
.root {
  display: inline-flex;
  align-items: center;
  /* ... common layout, transitions */
}

/* Variant: each value is a separate class */
.primary { /* ... */ }
.secondary { /* ... */ }

/* Size: each value is a separate class */
.small { /* ... */ }
.medium { /* ... */ }
.large { /* ... */ }
```

CSS class names must match the lowercase variant value strings used in the React prop types. If the Figma variant value is `"Medium"`, the prop value is `'medium'` and the CSS class is `.medium`.

### Interactive states

Figma often does NOT show hover, focus, active, or disabled states as explicit variants. Derive them systematically:


| State                | CSS selector                            | Implementation                                                                                                                                                              |
| -------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Hover**            | `:hover:not(:disabled)`                 | Use a hover token if one exists. Otherwise derive: `color-mix(in srgb, [base-token], black 8%)` for backgrounds, `color-mix(in srgb, [base-token], black 12%)` for borders. |
| **Active / Pressed** | `:active:not(:disabled)`                | Darken further: `color-mix(in srgb, [base-token], black 16%)`                                                                                                               |
| **Focus visible**    | `:focus-visible`                        | Always add: `outline: 2px solid var(--ds-color-focus-ring, [action-color-token]); outline-offset: 2px;`                                                                     |
| **Disabled**         | `:disabled` or `[aria-disabled="true"]` | `opacity: var(--ds-opacity-disabled, 0.5); cursor: not-allowed; pointer-events: none;`                                                                                      |


`**:focus-visible` is mandatory on every interactive element.** This is a WCAG 2.4.7 requirement. Never skip it.

If `color-mix()` is not acceptable for your browser targets, create explicit hover/active tokens in the token JSON instead.

### Shadows and elevation

Map Figma effect styles to CSS `box-shadow` via tokens. If the Figma file has an elevation scale (e.g., xSmall through XLarge), each level becomes a shadow token.

If shadow tokens are not available from the token pipeline, extract values from `get_design_context` and create them in `components.json`. A Figma shadow with `X=0, Y=4, Blur=12, Spread=0, Color=#000 at 10%` becomes:

```json
{
  "$type": "shadow",
  "$value": { "offsetX": "0px", "offsetY": "4px", "blur": "12px", "spread": "0px", "color": "rgba(0,0,0,0.1)" }
}
```

Apply in CSS: `box-shadow: var(--ds-shadow-[level]);`

### Figma Auto Layout → CSS


| Figma Auto Layout property            | CSS equivalent                                                                                |
| ------------------------------------- | --------------------------------------------------------------------------------------------- |
| Direction: Horizontal                 | `flex-direction: row`                                                                         |
| Direction: Vertical                   | `flex-direction: column`                                                                      |
| Gap                                   | `gap: var(--ds-spacing-...)`                                                                  |
| Padding (all sides linked)            | `padding: var(--ds-spacing-...)`                                                              |
| Padding (unlinked)                    | `padding: [top] [right] [bottom] [left]` using tokens per side                                |
| Primary axis alignment: Start         | `justify-content: flex-start`                                                                 |
| Primary axis alignment: Center        | `justify-content: center`                                                                     |
| Primary axis alignment: End           | `justify-content: flex-end`                                                                   |
| Primary axis alignment: Space between | `justify-content: space-between`                                                              |
| Counter axis alignment: Start         | `align-items: flex-start`                                                                     |
| Counter axis alignment: Center        | `align-items: center`                                                                         |
| Counter axis alignment: End           | `align-items: flex-end`                                                                       |
| Counter axis alignment: Stretch       | `align-items: stretch`                                                                        |
| Child sizing: Fill                    | `flex: 1` (horizontal) or `flex: 1; width: 100%` (vertical)                                   |
| Child sizing: Hug                     | default, or `width: fit-content` if needed                                                    |
| Child sizing: Fixed (e.g., 200px)     | explicit `width: 200px` or token                                                              |
| Min/Max width or height               | `min-width` / `max-width` / `min-height` / `max-height`                                       |
| Clip content: on                      | `overflow: hidden`                                                                            |
| Clip content: off                     | `overflow: visible` (or omit)                                                                 |
| Absolute positioned child             | Child: `position: absolute; top/left/right/bottom: [value]`. Parent: add `position: relative` |
| Wrap                                  | `flex-wrap: wrap`                                                                             |


Every Auto Layout frame becomes a flex container. Preserve every child's sizing mode.

### Text behavior


| Figma text property             | CSS                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------ |
| Auto width (hug)                | Default (no special CSS)                                                                         |
| Auto height (fill width, wrap)  | `width: 100%` (or flex fill) — text wraps naturally                                              |
| Fixed size, truncate            | `overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`                                |
| Fixed size, multi-line truncate | `overflow: hidden; display: -webkit-box; -webkit-line-clamp: [N]; -webkit-box-orient: vertical;` |


### Nested components = composition

Each Figma component becomes its own React component file. Nested components are imported, never inlined:

- Instance swap properties → props accepting `React.ReactNode`
- Exposed nested properties in Figma → pass-through props to the child
- The parent never re-implements the child — it renders it as a prop or child element
- Boolean visibility properties → boolean props controlling conditional rendering
- Figma variant properties on the parent → string union props controlling CSS class

### Icon components

Each Figma icon component becomes a React SVG component:

- Use `fill="currentColor"` to inherit color from parent
- Default `width`/`height` match the Figma icon frame dimensions
- Accept `React.SVGProps<SVGSVGElement>` and spread `...props`
- Extract SVG path data from Figma MCP or export from Figma
- Barrel-export all icons from `icons/index.ts`

---

## 7. Storybook configuration

### .storybook/preview.ts

```typescript
import type { Preview, Renderer } from '@storybook/react-vite';
import { withThemeByDataAttribute } from '@storybook/addon-themes';

// Import ALL mode CSS files generated by Style Dictionary
import '../src/build/css/variables.light.css';
import '../src/build/css/variables.dark.css';
// Add more imports here if more modes exist

import '../src/styles/global.css';

const preview: Preview = {
  tags: ['autodocs'],
  decorators: [
    withThemeByDataAttribute<Renderer>({
      themes: {
        // Keys = toolbar labels, values = data-theme attribute values
        // Must match the mode names used in Style Dictionary selectors
        Light: 'light',
        Dark: 'dark',
      },
      defaultTheme: 'Light',
      attributeName: 'data-theme',
    }),
  ],
  parameters: {
    layout: 'centered',
    options: {
      storySort: {
        order: [
          'Documentation', ['Introduction', 'Tokens', 'Getting Started'],
          'Primitives',
          'Elements',
          'Patterns',
          'Compositions',
          '*',
        ],
      },
    },
  },
};
export default preview;
```

Adapt the `storySort` order to match how the Figma file organizes its components. If it uses different groupings, match those. The key requirement: documentation pages first, then components from simplest to most composed.

### .storybook/main.ts

```typescript
import type { StorybookConfig } from '@storybook/react-vite';

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.@(ts|tsx)', '../src/**/*.mdx'],
  addons: [
    '@storybook/addon-themes',
    '@storybook/addon-a11y',
    // Uncomment if @storybook/addon-designs is installed and compatible:
    // '@storybook/addon-designs',
  ],
};
export default config;
```

---

## 8. Story format (CSF3)

### Template

Every component story file follows this structure:

```typescript
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ComponentName } from './ComponentName';

const meta = {
  component: ComponentName,
  title: 'Elements/ComponentName', // Match storySort categories
  tags: ['autodocs'],
  argTypes: {
    // One entry per prop. Include `description` linking to the Figma property.
    // Use `control: 'select'` for string unions, `control: 'boolean'` for booleans.
    // Use `control: false` for ReactNode props (icons, actions).
  },
  args: {
    // Shared defaults. Must include defaults for all required props.
    // Use fn() for every callback prop (onClick, onChange, etc.)
  },
  parameters: {
    design: {
      type: 'figma',
      url: 'https://www.figma.com/design/[FILE_KEY]/[FILE_NAME]?node-id=[NODE_ID]',
    },
  },
} satisfies Meta<typeof ComponentName>;

export default meta;
type Story = StoryObj<typeof meta>;

// 1. Default — uses all meta defaults, always an empty object
export const Default: Story = {};

// 2. One story per variant value
export const VariantA: Story = { args: { variant: 'a' } };
export const VariantB: Story = { args: { variant: 'b' } };

// 3. Boolean toggle stories
export const WithOptionalElement: Story = { args: { showElement: true } };
export const WithoutOptionalElement: Story = { args: { showElement: false } };

// 4. Disabled state (if applicable)
export const Disabled: Story = { args: { disabled: true } };

// 5. Interaction test (at least one per interactive component)
export const InteractionTest: Story = {
  args: { onClick: fn() },
  play: async ({ args, canvas }) => {
    const element = canvas.getByRole('button'); // Adapt role to component
    await userEvent.click(element);
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};

// 6. Playground — all controls available for manual exploration
export const Playground: Story = {
  args: {
    // Provide interesting defaults for every prop
  },
};
```

### Story rules

1. `**satisfies Meta<typeof Component>**` — never `as Meta`. This preserves literal types for downstream inference.
2. `**type Story = StoryObj<typeof meta>**` — defined after the default export, uses `typeof meta` not `typeof Component`.
3. **Shared args in `meta.args`** — individual stories only override what they change.
4. `**Default` is always `{}**` — it renders with all meta defaults.
5. **One story per meaningful Figma state** — each variant value, each boolean toggle, disabled, error.
6. **Include a `Playground` story** — all controls, for manual exploration.
7. `**argTypes` documents Figma origins** — every prop's `description` says which Figma property it maps to.
8. `**parameters.design.url`** — points to the exact Figma component node. Leave as placeholder if URL is unknown.
9. **Never use `render`** unless the component requires a wrapper element (e.g., a tooltip needing a trigger context).
10. **PascalCase story exports** — `Primary`, `SmallWithIcon`, `Disabled`.
11. **Real child components in nested stories** — never mock or stub children.
12. **At least one `play` function** per interactive component — test the primary interaction (click, type, toggle).
13. `**fn()` for all callbacks** in `meta.args` — enables action logging and assertions.
14. **Import test utilities from `storybook/test`** — not `@storybook/test` (Storybook 10+ path).
15. **Title matches `storySort` categories** — e.g., `'Elements/Button'`, `'Patterns/Card'`.

### Stories for composed components

When a component nests other components (e.g., a card containing a button), render real instances in story args:

```typescript
import { ChildComponent } from '../ChildComponent';

const meta = {
  // ...
  args: {
    action: <ChildComponent variant="secondary">Label</ChildComponent>,
  },
} satisfies Meta<typeof ParentComponent>;
```

Create stories that test composition: different child variants, missing children (if optional), theme switching affecting both parent and child.

---

## 9. Theme switching

The mechanism is identical to Figma's variable mode switching:

- **Figma**: Select frame → Appearance → Apply variable mode → [Collection] → [Mode]
- **Code**: Set `data-theme="[mode]"` on a parent element → all `var()` references resolve to that mode's values

Style Dictionary generates CSS files with `[data-theme="[mode]"]` selectors. Storybook's `withThemeByDataAttribute` decorator toggles this attribute in the toolbar.

**Verification**: toggle every theme in the Storybook toolbar. Every colored surface, text, border, and shadow should change. Any element that stays the same across themes has a hardcoded value — trace it in the CSS module and replace with a semantic token.

---

## 10. Responsive behavior

If the Figma file defines responsive modes (e.g., Desktop, Tablet, Mobile as variable modes or as separate frames):

- Create separate token files per responsive mode (e.g., `semantic.desktop.json`, `semantic.mobile.json`)
- Generate CSS with `@media` query selectors instead of `data-theme` selectors
- Or use container queries (`@container`) if the design uses intrinsic (component-level) responsiveness

If the Figma file has no explicit responsive modes, apply these defaults:

- Components with `Fill container` children should work at any width — test by resizing the Storybook canvas
- Use `min-width` / `max-width` from Figma constraints if present
- Add viewport-specific stories using `parameters.viewport`:

```typescript
export const Mobile: Story = {
  parameters: {
    viewport: { defaultViewport: 'mobile1' },
    layout: 'fullscreen',
  },
};
```

---

## 11. Accessibility requirements

Every component must pass axe-core checks in the Storybook a11y addon panel. Specifically:

- Interactive elements have accessible names (via visible text, `aria-label`, or `aria-labelledby`)
- Color contrast meets WCAG AA: 4.5:1 for normal text, 3:1 for large text (18px+ bold or 24px+ regular)
- `:focus-visible` produces a visible indicator on every interactive element
- Disabled elements use the `disabled` HTML attribute (not just visual styling)
- Images and icons have `alt` text or `aria-hidden="true"` if decorative
- Form inputs have associated `<label>` elements

---

## 12. Definition of done

### Per-component completion

A component is done when ALL of the following are true:

- Component renders without console errors in Storybook
- `npx tsc --noEmit` passes with zero errors
- Theme switching works — every visual property changes per mode
- Every Figma property is mapped to a React prop
- Every Figma variant has a corresponding story
- At least one interaction test exists (for interactive components)
- Accessibility panel shows zero violations on every story
- Layout matches Figma: padding, gap, radius, font size, color, shadow all align
- Nested child components render and theme correctly inside the parent
- No raw hex colors or pixel values in the CSS module (except documented exceptions)

### Project completion

The entire implementation is done when:

- `npm run build:tokens` succeeds
- `npm run build` (Storybook production build) succeeds with zero errors
- `npx tsc --noEmit` passes
- Every component in the Figma file has a corresponding component directory
- Every component passes all per-component checks above
- Story sidebar navigation matches the intended organizational structure
- Theme toggle works globally — switching theme affects every visible component

---

## 13. Automated testing suite

This section defines an exhaustive automated testing suite that replaces manual self-checks. Every check runs in CI. Tests use Vitest 4 with Playwright browser mode (Chromium headless), `@storybook/addon-vitest` for story-based testing, and `@storybook/addon-a11y` for axe-core integration.

### 13.1 Prerequisites and setup

#### Test dependencies

The project should already have these from the Storybook init. Verify they exist in `devDependencies`; install any that are missing:

```bash
npm install -D vitest @vitest/browser-playwright @vitest/coverage-v8 playwright @storybook/addon-vitest @storybook/addon-a11y
```

No additional packages are required. Do not install `@testing-library/react`, `jsdom`, `pixelmatch`, or `jest-image-snapshot` separately — the Vitest browser mode with Playwright provides all rendering, DOM querying (locators), screenshot comparison (`toMatchScreenshot` with built-in pixelmatch), and DOM assertions natively.

#### Dual-project Vitest configuration

The `vite.config.ts` must define two test projects:

```typescript
test: {
  projects: [
    {
      // Project 1: Storybook story tests (browser mode)
      // Runs: a11y, interaction, theme, visual regression, layout, composition
      extends: true,
      plugins: [storybookTest({ configDir: path.join(dirname, '.storybook') })],
      test: {
        name: 'storybook',
        browser: {
          enabled: true,
          headless: true,
          provider: playwright({}),
          instances: [{ browser: 'chromium' }],
        },
        setupFiles: ['.storybook/vitest.setup.ts'],
      },
    },
    {
      // Project 2: Node-side unit tests (no browser needed)
      // Runs: token integrity, CSS module scanning, structure completeness
      test: {
        name: 'unit',
        include: ['src/__tests__/**/*.test.ts'],
        environment: 'node',
      },
    },
  ],
}
```

The `storybook` project runs story-based tests in a real browser. The `unit` project runs file-system analysis tests in Node without a browser.

#### Enable a11y test failures

In `.storybook/preview.ts`, set the a11y test mode to `'error'` so axe violations fail tests in CI:

```typescript
a11y: {
  test: 'error',
},
```

When set to `'error'`, every story that has axe-core violations will fail as a Vitest test automatically through the addon integration. No manual `play` function is needed for basic a11y checks.

#### vitest.setup.ts

Ensure `.storybook/vitest.setup.ts` imports both a11y addon annotations and project annotations:

```typescript
import * as a11yAddonAnnotations from '@storybook/addon-a11y/preview';
import { setProjectAnnotations } from '@storybook/react-vite';
import * as projectAnnotations from './preview';

setProjectAnnotations([a11yAddonAnnotations, projectAnnotations]);
```

---

### 13.2 Figma data snapshot

Tests cannot call Figma MCP tools at runtime. Before writing tests, extract all Figma design data into a static JSON fixture file. Tests compare the codebase against this fixture.

#### Extraction workflow

Use `figma_execute` to run this script (adapt to the actual file):

```javascript
const collections = await figma.variables.getLocalVariableCollectionsAsync();
const snapshot = { variables: [], components: [], icons: [] };

// 1. Variables with resolved values
for (const c of collections) {
  const modes = c.modes.map(m => ({ id: m.modeId, name: m.name }));
  for (const id of c.variableIds) {
    const v = await figma.variables.getVariableByIdAsync(id);
    const valuesByMode = {};
    for (const mode of modes) {
      const val = v.valuesByMode[mode.id];
      if (val && typeof val === 'object' && val.type === 'VARIABLE_ALIAS') {
        const aliased = await figma.variables.getVariableByIdAsync(val.id);
        valuesByMode[mode.name] = {
          alias: aliased?.name,
          resolvedValue: aliased?.valuesByMode[Object.keys(aliased.valuesByMode)[0]],
        };
      } else {
        valuesByMode[mode.name] = { rawValue: val };
      }
    }
    snapshot.variables.push({
      name: v.name, collection: c.name, resolvedType: v.resolvedType, valuesByMode,
    });
  }
}

// 2. Component sets with variant properties and layout
const componentSets = figma.root.findAll(n => n.type === 'COMPONENT_SET');
for (const cs of componentSets) {
  const variants = [];
  for (const child of cs.children) {
    if (child.type !== 'COMPONENT') continue;
    const props = {};
    for (const [key, val] of Object.entries(child.variantProperties || {})) props[key] = val;
    const boundVars = {};
    if (child.boundVariables) {
      for (const [prop, binding] of Object.entries(child.boundVariables)) {
        if (binding?.id) {
          const bv = await figma.variables.getVariableByIdAsync(binding.id);
          boundVars[prop] = bv?.name;
        }
      }
    }
    variants.push({
      variantProperties: props,
      layout: {
        layoutMode: child.layoutMode,
        paddingTop: child.paddingTop, paddingRight: child.paddingRight,
        paddingBottom: child.paddingBottom, paddingLeft: child.paddingLeft,
        itemSpacing: child.itemSpacing, cornerRadius: child.cornerRadius,
        width: child.width, height: child.height,
      },
      boundVariables: boundVars,
    });
  }
  const propertyDefs = {};
  if (cs.componentPropertyDefinitions) {
    for (const [key, def] of Object.entries(cs.componentPropertyDefinitions)) {
      propertyDefs[key] = {
        type: def.type, defaultValue: def.defaultValue,
        variantOptions: def.variantOptions || undefined,
      };
    }
  }
  snapshot.components.push({ name: cs.name, nodeId: cs.id, propertyDefinitions: propertyDefs, variants });
}

// 3. Standalone components (icons)
const standalones = figma.root.findAll(n => n.type === 'COMPONENT' && n.parent?.type !== 'COMPONENT_SET');
for (const comp of standalones) {
  snapshot.icons.push({
    name: comp.name, nodeId: comp.id,
    layout: { width: comp.width, height: comp.height },
  });
}

return snapshot;
```

If the script is too large for a single `figma_execute` call, split it into three calls (variables, component sets, standalone components) and merge the results.

#### Save the fixture

Write the extracted data to `src/__fixtures__/figma-snapshot.json`. This file is committed to the repository and serves as the single source of truth for all design-fidelity tests.

#### When to regenerate

Re-extract and overwrite the fixture whenever:

- Variable collections change (new tokens, renamed tokens, changed values)
- Component property definitions change (new variants, renamed properties)
- Component layout changes (padding, gap, sizing)
- A new component or icon is added

After regeneration, run `npm test` — any test failure indicates the code is out of sync with the updated Figma source.

---

### 13.3 Test file organization

```
src/
├── __fixtures__/
│   └── figma-snapshot.json          # Figma design data snapshot
├── __tests__/
│   ├── token-integrity.test.ts      # 13.4 Token integrity
│   ├── component-structure.test.ts  # 13.5 Component structure completeness
│   ├── css-token-coverage.test.ts   # 13.6 CSS module token coverage
│   └── helpers/
│       ├── fixture-loader.ts        # Typed loader for figma-snapshot.json
│       ├── css-scanner.ts           # CSS module hardcoded value scanner
│       └── token-resolver.ts        # CSS variable file parser
├── components/
│   └── [ComponentName]/
│       ├── [ComponentName].stories.tsx   # Contains: interaction, theme, visual, layout, composition play tests
```

- **Node-side tests** (`src/__tests__/*.test.ts`): run in the `unit` Vitest project — token integrity, CSS scanning, structure completeness
- **Story-based tests** (`*.stories.tsx` `play` functions): run in the `storybook` Vitest project — a11y (automatic), interaction, theme, visual, layout, composition

---

### 13.4 Token integrity tests

**File:** `src/__tests__/token-integrity.test.ts` | **Project:** `unit`

#### What to test

1. **Completeness — Figma → CSS.** For every variable in `figma-snapshot.json`, assert that a matching `--ds-*` custom property exists in the generated CSS files under `src/build/css/`. Variable name `color/bg/surface` must produce `--ds-color-bg-surface`.

2. **Value correctness.** For primitive (single-mode) variables: parse the CSS file and assert the declared value matches the Figma raw value. Normalize colors to lowercase hex before comparing. Ensure dimensions include `px` where Figma provides unitless numbers.

3. **Alias resolution.** For semantic variables that alias primitives: the CSS value should contain a `var(--ds-[primitive-name])` reference, not a raw value.

4. **Mode coverage.** For every mode in the semantic collection, verify a corresponding CSS file exists. For each semantic variable, assert it has a declaration in every mode's file.

5. **No orphan tokens.** Collect every `--ds-*` property from all CSS files. Any property not matching a Figma variable is an orphan — warn but do not fail (component-level code-side tokens are expected additions).

6. **No duplicate declarations.** Within a single CSS file, no `--ds-*` property should appear more than once.

#### Figma color normalization helper

Figma stores colors as `{ r, g, b, a }` with values 0–1. Convert to hex:

```typescript
function figmaColorToHex(c: { r: number; g: number; b: number; a?: number }): string {
  const toHex = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  const hex = `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`;
  return (c.a !== undefined && c.a < 1) ? `${hex}${toHex(c.a)}` : hex;
}
```

#### Implementation pattern

```typescript
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import snapshot from '../__fixtures__/figma-snapshot.json';

function parseCSSVariables(filePath: string): Map<string, string> { /* ... */ }
function figmaNameToCSS(name: string): string {
  return `--ds-${name.replace(/\//g, '-').toLowerCase()}`;
}

describe('Token integrity', () => {
  it('every Figma variable has a CSS custom property', () => { /* ... */ });
  it('primitive values match Figma raw values', () => { /* ... */ });
  it('semantic aliases use var() references', () => { /* ... */ });
  it('every mode has a CSS file', () => { /* ... */ });
  it('no duplicate declarations in any CSS file', () => { /* ... */ });
});
```

---

### 13.5 Component structure completeness tests

**File:** `src/__tests__/component-structure.test.ts` | **Project:** `unit`

#### What to test

1. **Component file existence.** For every component in the snapshot, assert `src/components/[ComponentName]/` contains `[ComponentName].tsx`, `[ComponentName].module.css`, `[ComponentName].stories.tsx`, and `index.ts`.

2. **Icon file existence.** For every icon in the snapshot, assert `src/icons/[IconName].tsx` exists.

3. **Variant story coverage.** For every component set, read its `propertyDefinitions` to determine all variant values. Read the `.stories.tsx` file and assert each variant value appears in at least one story export's `args`.

4. **Prop type coverage.** For every Figma property definition, assert the `.tsx` file contains a matching typed prop:
   - Variant property `"Type"` with `["Primary", "Secondary"]` → prop with union `'primary' | 'secondary'`
   - Boolean property `"Show Icon"` → boolean prop like `showIcon`
   - Text property `"Label"` → string or ReactNode prop

5. **Barrel export check.** Assert `src/icons/index.ts` exists and re-exports all icon components.

Use `existsSync` for file checks. For story and prop coverage, read files as strings and use regex patterns — do not import or execute component files. This is static analysis only.

---

### 13.6 CSS module token coverage tests

**File:** `src/__tests__/css-token-coverage.test.ts` | **Project:** `unit`

#### What to test

1. **No hardcoded colors.** Scan for hex colors (`#[0-9a-fA-F]{3,8}`), `rgb()`, `rgba()`, `hsl()`, `hsla()` outside of:
   - `var()` fallback position (e.g., `var(--ds-color-x, #fff)` is OK)
   - Comments
   - Allowlist: `transparent`, `currentColor`, `inherit`

2. **No hardcoded spacing/radius/font-size.** Scan for pixel values (`[0-9]+px`) in: `padding`, `margin`, `gap`, `border-radius`, `font-size`, `line-height`, `width`, `height`, `top`, `right`, `bottom`, `left`. Exclude:
   - Values inside `var()` fallbacks
   - Allowlisted literals: `0`, `0px`, `1px` (border-width), `2px` (outline-offset), `100%`, `50%`
   - Comments

3. **Report format.** For each violation, report: file path, line number, property, hardcoded value. Fail if any violations exist.

#### Implementation pattern

Build a CSS scanner helper (`src/__tests__/helpers/css-scanner.ts`) that reads a `.module.css` file, strips comments, parses declarations, checks values against violation patterns, and returns an array of `{ file, line, property, value, suggestion }` objects. The suggestion recommends the likely token name based on the value.

```typescript
describe('CSS token coverage', () => {
  const cssFiles = globSync('src/components/**/*.module.css');
  it.each(cssFiles)('%s has no hardcoded colors', (file) => { /* ... */ });
  it.each(cssFiles)('%s has no hardcoded spacing values', (file) => { /* ... */ });
});
```

---

### 13.7 Theme switching tests

**Location:** Inside each component's `.stories.tsx` | **Project:** `storybook`

#### What to test

For every component, create a `ThemeSwitching` story with a `play` function that:

1. Reads computed CSS property values from the rendered element
2. Switches `data-theme` on the document root
3. Re-reads the same properties
4. Asserts the values differ

```typescript
export const ThemeSwitching: Story = {
  play: async ({ canvasElement }) => {
    const root = canvasElement.ownerDocument.documentElement;
    const element = canvasElement.querySelector('[class*="root"]')!;
    const getComputed = (prop: string) => getComputedStyle(element).getPropertyValue(prop);

    root.setAttribute('data-theme', 'light');
    await new Promise(resolve => setTimeout(resolve, 50));
    const lightBg = getComputed('background-color');

    root.setAttribute('data-theme', 'dark');
    await new Promise(resolve => setTimeout(resolve, 50));
    const darkBg = getComputed('background-color');

    expect(lightBg).not.toBe(darkBg);
    root.setAttribute('data-theme', 'light'); // Restore
  },
};
```

#### Rules

- Test at least `background-color` and `color` on every component. Add `border-color` and `box-shadow` if the component uses those tokens.
- If a property does not change between themes, it means the CSS uses a primitive token instead of a semantic one — this is a bug.
- Always restore the original theme at the end to avoid polluting other tests.
- Use `getComputedStyle` (not `element.style`) to read resolved values.

---

### 13.8 Accessibility tests

**Location:** Automatic via addon + manual `play` functions | **Project:** `storybook`

#### Automatic axe-core

With `a11y.test: 'error'` in preview.ts and the addon wired in vitest.setup.ts, every story automatically runs axe-core when executed as a Vitest test. No additional code needed — violations fail the test.

To disable for a specific story: `parameters: { a11y: { test: 'off' } }`.
To configure rules: `parameters: { a11y: { config: { rules: [{ id: 'rule-id', enabled: false }] } } }`.

#### Focus-visible tests

Automatic axe checks do not verify visual focus indicators. Add explicit tests for every interactive component:

```typescript
export const FocusVisible: Story = {
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button');
    await userEvent.tab();
    await expect.element(button).toHaveFocus();
    const el = button.element();
    const outlineWidth = parseFloat(getComputedStyle(el).outlineWidth);
    expect(outlineWidth).toBeGreaterThan(0);
    expect(getComputedStyle(el).outlineStyle).not.toBe('none');
  },
};
```

#### Disabled state

```typescript
export const DisabledAccessibility: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button');
    await expect.element(button).toBeDisabled();
  },
};
```

---

### 13.9 Visual regression tests

**Location:** Inside each component's `.stories.tsx` | **Project:** `storybook`

Visual regression tests use Vitest browser mode's built-in `toMatchScreenshot()` matcher (pixelmatch under the hood). Screenshots are stored in `__screenshots__/` directories alongside test files.

#### Per-variant, per-theme screenshots

Create one visual regression story per variant to pinpoint exactly which variant regressed:

```typescript
export const PrimaryMediumVisual: Story = {
  args: { variant: 'primary', size: 'medium' },
  play: async ({ canvas, canvasElement }) => {
    const root = canvasElement.ownerDocument.documentElement;
    const component = canvas.getByRole('button');

    for (const theme of ['light', 'dark']) {
      root.setAttribute('data-theme', theme);
      await new Promise(resolve => setTimeout(resolve, 100));
      await expect.element(component).toMatchScreenshot(`primary-medium-${theme}`);
    }
    root.setAttribute('data-theme', 'light');
  },
};
```

#### Pixelmatch threshold

```typescript
await expect.element(component).toMatchScreenshot('name', {
  comparatorName: 'pixelmatch',
  comparatorOptions: {
    threshold: 0.1,                    // Color sensitivity (0=strict, 1=lenient)
    allowedMismatchedPixelRatio: 0.01, // Allow up to 1% pixel difference
  },
});
```

Start with `0.01` / `0.1`. If flaky from font rendering, increase to `0.02` / `0.2`. Document the chosen values.

#### Updating baselines

```bash
npm run test:update-snapshots
```

Review diffs in version control before committing.

#### Figma-to-Storybook visual comparison workflow

This is a two-phase process — tests cannot call Figma MCP at runtime. Claude Code performs the comparison during development, not during CI.

**Phase 1 — Capture Figma reference (Claude Code, pre-test):**

1. For each component variant, use `figma_execute` to get the variant's node ID from the component set.
2. Call `figma_capture_screenshot` with each variant's node ID. Save the returned image.

**Phase 2 — Compare against Storybook render (Claude Code, iterative):**

1. Run `npm test` to generate Storybook screenshots in `__screenshots__/`.
2. Visually compare the Figma screenshot against the Storybook output.
3. If they do not match:
   a. Identify the CSS property causing drift (padding, color, radius, gap, font-size, shadow).
   b. Trace the property in the CSS module.
   c. Fix the value (should be a token reference mismatch or wrong token).
   d. Re-run the test.
   e. Repeat until the Storybook render matches the Figma reference.
4. When satisfied, the Storybook screenshot becomes the committed baseline for CI.

**This loop must execute for every variant of every component under every theme.** It is the most time-consuming step.

---

### 13.10 Layout fidelity tests

**Location:** Inside each component's `.stories.tsx` | **Project:** `storybook`

Layout fidelity tests compare computed CSS properties against the Figma snapshot values. They catch drift that visual regression might miss (e.g., correct look but wrong token).

#### What to compare

| CSS property | Figma snapshot field | Tolerance |
|---|---|---|
| `padding-top/right/bottom/left` | `paddingTop/Right/Bottom/Left` | exact (px) |
| `gap` | `itemSpacing` | exact (px) |
| `border-radius` | `cornerRadius` | exact (px) |
| `font-size` | bound font-size variable | exact (px) |
| `line-height` | bound line-height variable | exact (px) |
| `box-shadow` | effect style values | parsed comparison |
| `flex-direction` | `layoutMode` | `HORIZONTAL` → `row`, `VERTICAL` → `column` |

#### Implementation pattern

```typescript
import figmaSnapshot from '../../__fixtures__/figma-snapshot.json';

export const LayoutFidelity: Story = {
  play: async ({ canvas }) => {
    const element = canvas.getByRole('button').element();
    const computed = getComputedStyle(element);

    const componentData = figmaSnapshot.components.find(c => c.name === 'Button');
    const variant = componentData?.variants.find(
      v => v.variantProperties.Type === 'Primary' && v.variantProperties.Size === 'Medium'
    );

    expect(computed.paddingTop).toBe(`${variant.layout.paddingTop}px`);
    expect(computed.paddingRight).toBe(`${variant.layout.paddingRight}px`);
    expect(computed.paddingBottom).toBe(`${variant.layout.paddingBottom}px`);
    expect(computed.paddingLeft).toBe(`${variant.layout.paddingLeft}px`);
    expect(computed.gap).toBe(`${variant.layout.itemSpacing}px`);
    expect(computed.borderRadius).toBe(`${variant.layout.cornerRadius}px`);
  },
};
```

Normalize zero values: `getComputedStyle` may return `'0px'` or `'normal'`. Figma stores `0`. Compare as numbers when needed.

---

### 13.11 Composition tests

**Location:** Inside composed component story files | **Project:** `storybook`

#### What to test

1. **Default child renders.** Render the parent with default children. Assert both parent and child elements are in the document.

```typescript
export const DefaultComposition: Story = {
  play: async ({ canvas }) => {
    const card = canvas.getByRole('article');
    await expect.element(card).toBeInTheDocument();
    const button = canvas.getByRole('button');
    await expect.element(button).toBeInTheDocument();
  },
};
```

2. **Child variant swap.** Pass a different child variant via props. Assert the child renders with the correct content.

```typescript
export const SecondaryButtonInCard: Story = {
  args: { action: <Button variant="secondary">Cancel</Button> },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Cancel' });
    await expect.element(button).toBeInTheDocument();
  },
};
```

3. **Optional child omitted.** Render the parent without an optional child. Assert no errors and the parent layout holds.

4. **Theme propagation.** Switch theme and verify both parent and child change computed colors.

```typescript
export const ThemePropagation: Story = {
  play: async ({ canvas, canvasElement }) => {
    const root = canvasElement.ownerDocument.documentElement;
    const card = canvasElement.querySelector('[class*="root"]')!;
    const button = canvas.getByRole('button').element();

    root.setAttribute('data-theme', 'light');
    await new Promise(resolve => setTimeout(resolve, 50));
    const lightCardBg = getComputedStyle(card).backgroundColor;
    const lightBtnBg = getComputedStyle(button).backgroundColor;

    root.setAttribute('data-theme', 'dark');
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(getComputedStyle(card).backgroundColor).not.toBe(lightCardBg);
    expect(getComputedStyle(button).backgroundColor).not.toBe(lightBtnBg);

    root.setAttribute('data-theme', 'light');
  },
};
```

---

### 13.12 CI integration

#### GitHub Actions workflow

Create `.github/workflows/test.yml`:

```yaml
name: Test

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm

      - run: npm ci

      - name: Install Playwright browsers
        run: npx playwright install --with-deps chromium

      - name: Build tokens
        run: npm run build:tokens

      - name: Type check
        run: npx tsc --noEmit

      - name: Run tests
        run: npm test

      - name: Upload screenshot diffs
        if: failure()
        uses: actions/upload-artifact@v4
        with:
          name: screenshot-diffs
          path: |
            **/__screenshots__/**/*-diff.png
            **/__screenshots__/**/*-actual.png
```

#### Key CI notes

- **Playwright install is required.** `npx playwright install --with-deps chromium` installs the Chromium binary and system dependencies on Ubuntu. Without this, browser tests fail.
- **Build tokens before tests.** Token CSS files must exist before story tests render components.
- **Upload screenshot diffs on failure.** The `__screenshots__` directory contains `-diff.png` and `-actual.png` files showing what changed. Upload as artifacts for debugging.
- **Node 22+** for Storybook 10.x ESM support.

#### Relationship to deploy workflow

The existing `deploy-storybook.yml` builds and deploys to GitHub Pages. Add a `needs: test` dependency so Storybook is only deployed if tests pass. Do not block deploy on screenshot diffs during initial setup — visual regression baselines may not exist yet.

---

### 13.13 Test execution summary

```bash
# Run all tests
npm run build:tokens && npm test

# Run only node-side tests (tokens, CSS scanning, structure)
npx vitest run --project unit

# Run only story-based tests (a11y, interaction, visual, theme, layout, composition)
npx vitest run --project storybook

# Run with coverage
npm run test:coverage

# Update visual regression baselines
npm run test:update-snapshots
```

#### Expected test count per component

For a component with V variants and T themes:

| Test category | Count formula | Example (2 variants, 2 themes) |
|---|---|---|
| A11y (automatic) | V + extra stories | ~4–6 |
| Visual regression | V × T | 4 |
| Theme switching | 1 | 1 |
| Layout fidelity | V | 2 |
| Interaction | 1+ per interactive | 1–2 |
| Focus-visible | 1 per interactive | 1 |
| Composition | 2–4 per composed | 3 |

Total per component: approximately `(3 × V × T) + 5`. For a system with 5 components, 3 variants each, 2 themes: ~100 tests.

#### Diagnostic order when tests fail

1. **Token integrity** → Fixture out of date or token JSON alias wrong. Regenerate fixture or fix JSON.
2. **Component structure** → Missing file. Create it.
3. **CSS coverage** → Hardcoded value in CSS module. Replace with `var(--ds-...)`.
4. **A11y** → axe-core violation. Fix HTML (add aria-label, fix contrast, add alt text).
5. **Theme switching** → Primitive token used instead of semantic. Replace the token.
6. **Visual regression** → Render changed. If intentional, update baselines. If not, trace the CSS diff.
7. **Layout fidelity** → Computed property drifted from Figma. Check token and its resolved value.
8. **Composition** → Child issue surfacing in parent. Fix the child first.

---

## 14. Error recovery

When something fails, diagnose in this order. Each step assumes the previous ones pass.

### `build:tokens` fails

1. **"Reference token not found"** — An alias `{path.to.token}` doesn't resolve. Check: does the referenced token exist? Is it in a file included in `source`? Do separators match (dots in aliases vs. slashes in Figma names)?
2. **"Token collisions"** — Two files define the same token path. The semantic file should alias the primitive, not redefine it. Remove the duplicate.
3. **JSON syntax error** — Validate all token JSON files with a linter. Common issue: trailing commas or missing quotes.

### `tsc --noEmit` fails

1. **Prop type mismatch** — Check the component interface against how stories and parent components use it. Ensure variant string unions match exactly.
2. **Missing module** — A CSS module import or component import path is wrong. Check file names and casing.
3. **Storybook type errors** — Ensure you use `satisfies Meta<typeof Component>` (not `as Meta`) and `type Story = StoryObj<typeof meta>`.

### Storybook fails to start

1. **Unresolved `@import`** — Token CSS files don't exist. Run `npm run build:tokens` first.
2. **Addon not found** — An addon in `.storybook/main.ts` isn't installed. Check `node_modules` or remove the addon.
3. **ESM/CJS mismatch** — Storybook 10+ is ESM-only. Ensure `"type": "module"` in `package.json` or use `.mjs` extensions.

### Component renders incorrectly

1. **Variant class not applying** — CSS class name doesn't match the prop value string. Both must be lowercase.
2. **Theme doesn't switch** — The CSS uses a primitive token (no modes) instead of a semantic token. Replace with the semantic equivalent.
3. **Layout broken** — Compare auto-layout properties from Figma against the CSS. Most common issue: using fixed width where Figma uses "Fill container" (`flex: 1`).

### Figma MCP not responding

1. **`figma_get_status` shows no connection** — Open the Desktop Bridge plugin in Figma Desktop.
2. **REST API returns 403** — `FIGMA_ACCESS_TOKEN` is missing or invalid. Fall back to `figma_execute` via the Desktop Bridge.
3. **`figma_execute` times out** — The query is too expensive. Narrow the scope (query specific nodes, not the entire file).

---

## 15. Common mistakes and fixes


| Symptom                                          | Cause                                          | Fix                                                                    |
| ------------------------------------------------ | ---------------------------------------------- | ---------------------------------------------------------------------- |
| Colors don't change on theme switch              | Using primitive token instead of semantic      | Replace `--ds-[primitive]` with `--ds-color-[semantic]`                |
| Shadow doesn't render                            | Wrong CSS custom property format               | Shadow tokens must resolve to full shorthand: `0 4px 12px 0 rgba(...)` |
| Line height looks too tight or too loose         | Figma line height is px, CSS expecting ratio   | Use the px value directly, or convert: `lineHeight / fontSize`         |
| Hover state has no effect                        | Missing `:not(:disabled)` guard                | Add `:hover:not(:disabled)`                                            |
| Focus ring not visible                           | Using `:focus` instead of `:focus-visible`     | Replace with `:focus-visible`                                          |
| Component breaks at narrow widths                | Child has fixed width where Figma uses Fill    | Change to `flex: 1` or `width: 100%`                                   |
| Variant class not applying                       | CSS class name doesn't match prop value        | Ensure lowercase match: prop `'medium'` → class `.medium`              |
| Nested component doesn't theme                   | Child hardcodes colors instead of using tokens | Fix the child component first, then re-test in parent                  |
| TypeScript error on story args                   | Using `as Meta` instead of `satisfies Meta`    | Switch to `satisfies` pattern                                          |
| Build fails: "Cannot find module storybook/test" | Old import path                                | Use `storybook/test`, not `@storybook/test`                            |
| Style Dictionary "Reference not found"           | Alias path doesn't match source                | Check `{path}` matches actual token path in source files               |


