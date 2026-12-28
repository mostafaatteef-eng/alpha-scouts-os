import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ScreenBoundary, ShellBoundary } from '../../src/app/ScreenBoundary';

/**
 * The boundary, verified against a deliberate throw.
 *
 * The claim is narrow and testable: a screen that throws during render shows a visible card carrying the error's own
 * message and a retry, instead of leaving the content area empty. Before this existed, the throw took out the content and
 * left the shell standing, which reads as an empty system rather than a broken one.
 */
function Exploding(): JSX.Element {
  throw new Error('boom-from-a-screen');
}

beforeAll(async () => {
  await initI18n('ar');
});

describe('a screen that throws', () => {
  it('shows a visible message with the error and a retry, and does not render nothing', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <MemoryRouter initialEntries={['/member']}>
        <ScreenBoundary>
          <Exploding />
        </ScreenBoundary>
      </MemoryRouter>,
    );
    const card = screen.getByTestId('screen-failed');
    expect(card).toBeTruthy();
    expect(card.getAttribute('role')).toBe('alert');
    // The error's own text is on the screen: a person can quote it, and support can search for it.
    expect(card.textContent).toContain('boom-from-a-screen');
    expect(screen.getByRole('button').textContent).toBeTruthy();
    quiet.mockRestore();
  });

  it('renders its children when nothing throws', () => {
    render(
      <MemoryRouter initialEntries={['/member']}>
        <ScreenBoundary>
          <p>content-is-here</p>
        </ScreenBoundary>
      </MemoryRouter>,
    );
    expect(screen.getByText('content-is-here')).toBeTruthy();
    expect(screen.queryByTestId('screen-failed')).toBeNull();
  });
});

describe('the shell boundary', () => {
  it('catches a throw from the layout itself, where the screen boundary cannot reach', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    function BrokenShell(): JSX.Element {
      throw new Error('boom-from-the-shell');
    }
    render(
      <MemoryRouter initialEntries={['/']}>
        <ShellBoundary>
          <BrokenShell />
        </ShellBoundary>
      </MemoryRouter>,
    );
    const card = screen.getByTestId('screen-failed');
    expect(card.getAttribute('role')).toBe('alert');
    expect(card.textContent).toContain('boom-from-the-shell');
    quiet.mockRestore();
  });
});
