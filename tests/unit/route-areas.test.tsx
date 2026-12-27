import { describe, expect, it } from 'vitest';
import { router } from '../../src/app/routes';

/**
 * One screen, one tab bar.
 *
 * An area is a layout route: it draws the tab bar and the screen below it renders inside. Two areas nested one inside
 * the other draw two bars, and the outer one names a different part of the product — the person opening the library
 * was told they were in the fees plans. The screens still worked and every gate passed; only the picture showed it.
 *
 * So the rule is structural and it is checked here, not by eye: no area may sit inside another area.
 */
type Node = {
  element?: unknown;
  children?: Node[];
  path?: string;
};

function areaName(node: Node): string | null {
  const element = node.element as { type?: { name?: string } } | undefined;
  const name = element?.type?.name;
  return name && name.endsWith('Area') ? name : null;
}

function walk(nodes: Node[], insideArea: string | null, found: string[]) {
  for (const node of nodes) {
    const name = areaName(node);
    if (name && insideArea) found.push(`${name} inside ${insideArea}`);
    if (name && node.children) walk(node.children, name, found);
    else if (node.children) walk(node.children, insideArea, found);
  }
}

describe('route areas', () => {
  it('never nests one area inside another', () => {
    const found: string[] = [];
    walk(router.routes as unknown as Node[], null, found);
    expect(found).toEqual([]);
  });

  it('every area route has children, so the area is a bar over screens and not a screen itself', () => {
    const areas: string[] = [];
    const collect = (nodes: Node[]) => {
      for (const node of nodes) {
        const name = areaName(node);
        if (name) areas.push(`${name}:${node.children?.length ?? 0}`);
        if (node.children) collect(node.children);
      }
    };
    collect(router.routes as unknown as Node[]);
    expect(areas.length).toBeGreaterThan(3);
    for (const area of areas) expect(Number(area.split(':')[1])).toBeGreaterThan(0);
  });
});
