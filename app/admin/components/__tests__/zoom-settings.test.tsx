// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import GeneralSection from '../settings/GeneralSection';
import ZoomOverrideField from '../fields/ZoomOverrideField';

/**
 * The admin switches for the lightbox zoom (#467): one site-wide toggle in
 * Settings › General, and an inherit / on / off choice per page and album.
 * The YAML they produce is covered by the page builder round-trip tests.
 */

afterEach(cleanup);

describe('Settings › General › Photo zoom', () => {
  const renderWith = (settings: Record<string, unknown>) => {
    const update = vi.fn();
    render(<GeneralSection settings={settings} update={update} updateMany={vi.fn()} />);
    return { update, row: screen.getByRole('button', { name: /Photo zoom/ }) };
  };

  it('is shown off when settings.yaml says nothing, and switches it on', () => {
    const { update, row } = renderWith({});
    expect(row.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(row);
    expect(update).toHaveBeenCalledWith('zoom', true);
  });

  it('switches it off again', () => {
    const { update, row } = renderWith({ zoom: true });
    expect(row.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(row);
    expect(update).toHaveBeenCalledWith('zoom', false);
  });
});

describe('Settings › General › Map tile provider', () => {
  it('selects a runtime provider and shows the CARTO API key field when needed', () => {
    const update = vi.fn();
    render(<GeneralSection settings={{}} update={update} updateMany={vi.fn()} />);

    const provider = screen.getByLabelText('Map tile provider') as HTMLSelectElement;
    expect(provider.value).toBe('osm');
    expect(screen.queryByLabelText('CARTO API key')).toBeNull();
    fireEvent.change(provider, { target: { value: 'carto-dark-matter' } });
    expect(update).toHaveBeenCalledWith('mapTiles.provider', 'carto-dark-matter');

    cleanup();
    render(
      <GeneralSection
        settings={{ mapTiles: { provider: 'carto-voyager' } }}
        update={update}
        updateMany={vi.fn()}
      />,
    );
    const keyInput = screen.getByLabelText('CARTO API key') as HTMLInputElement;
    expect(keyInput.type).toBe('password');
    expect(keyInput.disabled).toBe(false);
    fireEvent.change(keyInput, { target: { value: 'test-key' } });
    expect(update).toHaveBeenLastCalledWith('mapTiles.apiKey', 'test-key');
  });

  it('locks the CARTO API key field when CARTO_API_KEY is set in the environment', () => {
    render(
      <GeneralSection
        settings={{ mapTiles: { provider: 'carto-positron' } }}
        update={vi.fn()}
        updateMany={vi.fn()}
        envLocks={{ 'mapTiles.apiKey': 'CARTO_API_KEY' }}
      />,
    );
    const keyInput = screen.getByLabelText('CARTO API key') as HTMLInputElement;
    expect(keyInput.disabled).toBe(true);
    expect(document.getElementById('general-map-api-key-lock')?.textContent).toContain(
      'CARTO_API_KEY',
    );
  });

  it('supports renderer OptionGrid, custom tile fields, validation errors, and collapsing (#947)', () => {
    const update = vi.fn();
    render(
      <GeneralSection
        settings={{
          map: false,
          mapTiles: { provider: 'custom', tileUrl: 'http://bad', renderer: 'leaflet' },
        }}
        fieldErrors={{
          'mapTiles.tileUrl': 'Must be an https:// tile URL containing {z}, {x}, and {y}.',
        }}
        update={update}
        updateMany={vi.fn()}
      />,
    );

    expect(screen.getByText(/journal map blocks still use/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /3D Globe/i }));
    expect(update).toHaveBeenCalledWith('mapTiles.renderer', 'globe');

    expect(screen.getByLabelText('Tile URL template')).toBeTruthy();
    expect(screen.getByLabelText('Attribution text')).toBeTruthy();
    expect(
      screen.getByText('Must be an https:// tile URL containing {z}, {x}, and {y}.'),
    ).toBeTruthy();

    const toggle = screen.getByRole('button', { name: /Map renderer & tile server/i });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(screen.queryByLabelText('Map tile provider')).toBeNull();
  });

  it('warns on silent OpenStreetMap fallback when CARTO has no key and hides warning when env-locked', () => {
    render(
      <GeneralSection
        settings={{ mapTiles: { provider: 'carto-voyager' } }}
        update={vi.fn()}
        updateMany={vi.fn()}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain('falls back to OpenStreetMap');

    cleanup();
    render(
      <GeneralSection
        settings={{ mapTiles: { provider: 'carto-voyager' } }}
        update={vi.fn()}
        updateMany={vi.fn()}
        envLocks={{ 'mapTiles.apiKey': 'CARTO_API_KEY' }}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('defers empty custom tile URL error until the field is edited or blurred', () => {
    const update = vi.fn();
    const { rerender } = render(
      <GeneralSection
        settings={{ mapTiles: { provider: 'osm' } }}
        update={update}
        updateMany={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText('Map tile provider'), { target: { value: 'custom' } });
    expect(update).toHaveBeenCalledWith('mapTiles.provider', 'custom');

    rerender(
      <GeneralSection
        settings={{ mapTiles: { provider: 'custom', tileUrl: '' } }}
        fieldErrors={{
          'mapTiles.tileUrl': 'Must be an https:// tile URL containing {z}, {x}, and {y}.',
        }}
        update={update}
        updateMany={vi.fn()}
      />,
    );
    expect(
      screen.queryByText('Must be an https:// tile URL containing {z}, {x}, and {y}.'),
    ).toBeNull();

    fireEvent.blur(screen.getByLabelText('Tile URL template'));
    expect(
      screen.getByText('Must be an https:// tile URL containing {z}, {x}, and {y}.'),
    ).toBeTruthy();
  });
});

describe('ZoomOverrideField', () => {
  const renderField = (value: boolean | undefined) => {
    const onChange = vi.fn();
    render(
      <ZoomOverrideField
        id="z"
        value={value}
        onChange={onChange}
        inheritLabel="Inherit"
        hint="hint"
      />,
    );
    return { onChange, select: screen.getByLabelText('Photo zoom') as HTMLSelectElement };
  };

  it('shows the three states', () => {
    expect(renderField(undefined).select.value).toBe('');
    cleanup();
    expect(renderField(true).select.value).toBe('on');
    cleanup();
    expect(renderField(false).select.value).toBe('off');
  });

  it('reports true, false, and undefined for inherit', () => {
    const { onChange, select } = renderField(undefined);
    fireEvent.change(select, { target: { value: 'on' } });
    fireEvent.change(select, { target: { value: 'off' } });
    fireEvent.change(select, { target: { value: '' } });
    expect(onChange.mock.calls).toEqual([[true], [false], [undefined]]);
  });
});
