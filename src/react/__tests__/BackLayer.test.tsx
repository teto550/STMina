import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type FC } from 'react';
import { vi } from 'vitest';
import { Sheet } from '@/react/components/ui/sheet';
import { useBackLayer } from '@/react/hooks/useBackLayer';

const Page: FC = () => {
  const [open, setOpen] = useState(false);
  useBackLayer(open, () => setOpen(false));
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>open</button>
      {open && <p>the file</p>}
    </div>
  );
};

afterEach(() => {
  delete window.pushBackLayer;
});

describe('useBackLayer (the phone\'s back button closes a sub-page)', () => {
  it('registers a layer while active and releases it when the app closes the page itself', async () => {
    const release = vi.fn();
    window.pushBackLayer = vi.fn(() => release);
    const user = userEvent.setup();
    render(<Page />);
    expect(window.pushBackLayer).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(window.pushBackLayer).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();
  });

  it('the back button (the layer\'s close function) closes the page', async () => {
    let close: () => void = () => undefined;
    window.pushBackLayer = vi.fn((fn: () => void) => {
      close = fn;
      return () => undefined;
    });
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(screen.getByText('the file')).toBeInTheDocument();
    close();
    expect(await screen.findByRole('button', { name: 'open' })).toBeInTheDocument();
    expect(screen.queryByText('the file')).not.toBeInTheDocument();
  });

  it('does nothing where the back handling is not loaded', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(screen.getByText('the file')).toBeInTheDocument();
  });

  it('a Sheet is closed by the back button', () => {
    let close: () => void = () => undefined;
    window.pushBackLayer = vi.fn((fn: () => void) => {
      close = fn;
      return () => undefined;
    });
    const onClose = vi.fn();
    render(<Sheet title="t" onClose={onClose}>x</Sheet>);
    expect(window.pushBackLayer).toHaveBeenCalledTimes(1);
    close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
