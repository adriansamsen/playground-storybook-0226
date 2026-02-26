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
    "check:tokens": "node scripts/check-tokens.js"
  }
}
```

**Build order matters.** Always run `build:tokens` before Storybook. Token CSS files must exist before Storybook imports them. If token CSS files are missing, Storybook will fail with unresolved `@import` errors.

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

## 13. Self-checks

Run these after implementing each component. Run them in this order — later checks depend on earlier ones passing.

### Check 1: Build

```bash
npm run build:tokens && npx tsc --noEmit && npm run build
```

If this fails, fix it before anything else. Common causes:

- Token JSON has invalid alias paths → check `{path}` references
- TypeScript prop type mismatch → check interface against usage
- Missing CSS import → verify `build/css/` files exist

### Check 2: Render

Open every story in the Storybook dev server. Open the browser console. There must be zero errors and zero warnings that reference your component.

### Check 3: Token coverage

Open the component's `.module.css` file. Visually scan for:

- Hex colors (`#...`) outside of `var()` fallbacks
- Pixel values for spacing, radius, font-size outside of `var()` fallbacks
- Any `rgb()`, `rgba()`, `hsl()` color function not inside a token's fallback

Each one found must be replaced with a `var(--ds-...)` reference, or documented as a deliberate exception with a comment explaining why.

### Check 4: Theme switch

In Storybook, toggle between every available theme for every story of this component. For each toggle:

- Does the background color change? (if it should)
- Does the text color change? (if it should)
- Do borders and shadows adapt?
- Do interactive state colors (hover, focus) adapt?

If something doesn't change: open the CSS module, find the property, check whether it uses a semantic token. If it uses a primitive token directly, that's the bug — primitives don't have modes. Replace with the semantic equivalent.

### Check 5: Variant completeness

Compare the component's Figma properties (from `get_design_context` or the spec) against:

1. The TypeScript interface — every Figma property has a prop
2. The CSS module — every variant value has a CSS class
3. The story file — every variant value has a story

Missing any of the three means the implementation is incomplete.

### Check 6: Accessibility

Click the "Accessibility" tab in the Storybook addon panel for every story:

- Zero violations
- Tab to the component — is the focus ring visible?
- If it's a button: does it have `role="button"` and an accessible name?
- If it's an input: is there a visible or aria label?

### Check 7: Layout fidelity

Compare the Storybook render against the Figma screenshot (from `get_screenshot`). Check these specifically — they are the most common sources of drift:

- Padding (inner spacing)
- Gap (between children)
- Border radius
- Font size and weight
- Line height (often wrong due to Figma's px-based line height)
- Shadow blur and offset
- Icon size relative to text

If you cannot visually compare (headless environment), verify each CSS property value against the values returned by `get_design_context`. The token names in CSS should match the variable names reported by the MCP server.

### Check 8: Composition

For components that contain other components:

- Render the parent with the default child → correct?
- Swap the child variant (e.g., primary → secondary) → does the parent layout hold?
- Remove the child (if optional) → does the parent render without errors?
- Switch theme → do both parent AND child adapt?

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


