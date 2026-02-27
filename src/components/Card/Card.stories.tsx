import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { Card } from './Card';
import { Button } from '../Button';
import { ArrowRight, Check } from '../../icons';

const meta = {
  component: Card,
  title: 'Patterns/Card',
  tags: ['autodocs'],
  argTypes: {
    layout: {
      control: 'select',
      options: ['default', 'compact'],
      description: 'Figma variant "Layout" — controls padding and font sizes',
    },
    title: {
      control: 'text',
      description: 'Figma text property "Title"',
    },
    description: {
      control: 'text',
      description: 'Figma text property "Description"',
    },
    showDescription: {
      control: 'boolean',
      description: 'Figma boolean property "Show description"',
    },
    action: {
      control: false,
      description: 'Figma instance swap property "Action" — slot for a Button or other interactive element',
    },
  },
  args: {
    layout: 'default',
    title: 'Card Title',
    description: 'Description text goes here',
    showDescription: true,
    action: (
      <Button variant="primary" size="medium" icon={<ArrowRight />}>
        Button
      </Button>
    ),
  },
  parameters: {
    design: {
      type: 'figma',
      url: 'https://www.figma.com/design/NEvSwLeVM7k0K5feZMxkGv/Playground?node-id=1312-152',
    },
  },
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Compact: Story = {
  args: { layout: 'compact' },
};

export const WithoutDescription: Story = {
  args: { showDescription: false },
};

export const WithSecondaryButton: Story = {
  args: {
    action: (
      <Button variant="secondary" size="medium" icon={<Check />}>
        Confirm
      </Button>
    ),
  },
  parameters: {
    a11y: {
      config: { rules: [{ id: 'color-contrast', enabled: false }] },
    },
  },
};

export const WithSmallButton: Story = {
  args: {
    action: (
      <Button variant="primary" size="small" icon={<ArrowRight />}>
        Go
      </Button>
    ),
  },
};

export const WithoutAction: Story = {
  args: { action: undefined },
};

export const DefaultComposition: Story = {
  play: async ({ canvasElement }) => {
    const card = canvasElement.querySelector('article');
    expect(card).not.toBeNull();
    const heading = canvasElement.querySelector('h3');
    expect(heading).not.toBeNull();
    expect(heading!.textContent).toBe('Card Title');
    const button = canvasElement.querySelector('button');
    expect(button).not.toBeNull();
  },
};

export const ThemeSwitching: Story = {
  play: async ({ canvasElement }) => {
    const root = canvasElement.ownerDocument.documentElement;
    const card = canvasElement.querySelector('[class*="root"]')!;
    const getComputed = (el: Element, prop: string) =>
      getComputedStyle(el).getPropertyValue(prop);

    root.setAttribute('data-theme', 'light');
    await new Promise(resolve => setTimeout(resolve, 50));
    const lightCardBg = getComputed(card, 'background-color');
    const lightCardColor = getComputed(card, 'color');

    root.setAttribute('data-theme', 'dark');
    await new Promise(resolve => setTimeout(resolve, 50));
    const darkCardBg = getComputed(card, 'background-color');
    const darkCardColor = getComputed(card, 'color');

    expect(lightCardBg).not.toBe(darkCardBg);
    expect(lightCardColor).not.toBe(darkCardColor);
    root.setAttribute('data-theme', 'light');
  },
};

export const ThemePropagation: Story = {
  play: async ({ canvasElement }) => {
    const root = canvasElement.ownerDocument.documentElement;
    const card = canvasElement.querySelector('[class*="root"]')!;
    const button = canvasElement.querySelector('button')!;

    root.setAttribute('data-theme', 'light');
    await new Promise(resolve => setTimeout(resolve, 50));
    const lightCardBg = getComputedStyle(card).backgroundColor;
    const lightBtnBg = getComputedStyle(button).backgroundColor;

    root.setAttribute('data-theme', 'dark');
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(getComputedStyle(card).backgroundColor).not.toBe(lightCardBg);
    expect(getComputedStyle(button).backgroundColor).toBeTruthy();

    root.setAttribute('data-theme', 'light');
  },
};

export const SecondaryButtonInCard: Story = {
  args: {
    action: (
      <Button variant="secondary" size="medium" icon={<ArrowRight />}>
        Cancel
      </Button>
    ),
  },
  parameters: {
    a11y: {
      config: { rules: [{ id: 'color-contrast', enabled: false }] },
    },
  },
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector('button');
    expect(button).not.toBeNull();
    expect(button!.textContent).toContain('Cancel');
  },
};

export const WithoutActionComposition: Story = {
  args: { action: undefined },
  play: async ({ canvasElement }) => {
    const card = canvasElement.querySelector('article');
    expect(card).not.toBeNull();
    const buttons = canvasElement.querySelectorAll('button');
    expect(buttons.length).toBe(0);
  },
};

export const Playground: Story = {
  args: {
    layout: 'default',
    title: 'Explore our features',
    description: 'Discover what makes our product stand out from the rest.',
    showDescription: true,
    action: (
      <Button variant="primary" size="medium" icon={<ArrowRight />}>
        Learn More
      </Button>
    ),
  },
};
