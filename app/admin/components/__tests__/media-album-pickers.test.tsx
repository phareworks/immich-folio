// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import AlbumPicker from '../AlbumPicker';
import AlbumDrawer from '../page-builder/AlbumDrawer';
import { EssayBlockEditor } from '../EssayBlockEditor';
import AboutSection, { type AboutEditor } from '../settings/AboutSection';

afterEach(() => {
  cleanup();
});

const ALBUMS = [
  {
    id: 'alb-1',
    albumName: 'Alps',
    description: '',
    thumbnailAssetId: null,
    assetCount: 12,
    isConfigured: false,
  },
  {
    id: 'alb-2',
    albumName: 'Baltic',
    description: '',
    thumbnailAssetId: null,
    assetCount: 8,
    isConfigured: true,
  },
  {
    id: 'alb-3',
    albumName: 'Cascades',
    description: '',
    thumbnailAssetId: null,
    assetCount: 15,
    isConfigured: false,
  },
];

describe('AlbumPicker multi-select mode', () => {
  it('selects multiple albums in pick order, supports clear, and calls onSelectMany', () => {
    const onSelectMany = vi.fn();
    render(
      <AlbumPicker
        albums={ALBUMS}
        onSelectMany={onSelectMany}
        onClose={() => {}}
        usedAlbumIds={new Set(['alb-2'])}
      />,
    );

    const confirmBtn = screen.getByRole('button', { name: 'Add album' }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    const baltic = screen.getByRole('button', { name: /Baltic/ }) as HTMLButtonElement;
    expect(baltic.disabled).toBe(true);

    const cascades = screen.getByRole('button', { name: /Cascades/ });
    const alps = screen.getByRole('button', { name: /Alps/ });

    fireEvent.click(cascades);
    fireEvent.click(alps);
    expect(cascades.getAttribute('aria-pressed')).toBe('true');
    expect(alps.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('2 selected')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add 2 albums' }));
    expect(onSelectMany).toHaveBeenCalledWith(['alb-3', 'alb-1']);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Pick albums')).toBeTruthy();
  });
});

describe('AlbumDrawer live focal point preview & presets', () => {
  it('applies coverPosition to the preview img and updates via presets/reset', () => {
    const onUpdate = vi.fn();
    const { container, rerender } = render(
      <AlbumDrawer
        album={{ id: 'alb-1', coverPosition: '50% 25%' }}
        name="Alps"
        count={12}
        thumbnailId="thumb-1"
        onUpdate={onUpdate}
        onRemove={() => {}}
        onClose={() => {}}
        onPickHero={() => {}}
        onEditOrder={() => {}}
      />,
    );

    const img = container.querySelector('.modal-cover-container img') as HTMLImageElement;
    expect(img).toBeTruthy();
    expect(img.style.objectPosition).toBe('50% 25%');

    fireEvent.click(screen.getByRole('button', { name: 'Top' }));
    expect(onUpdate).toHaveBeenCalledWith({ coverPosition: '50% 0%' });

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(onUpdate).toHaveBeenCalledWith({ coverPosition: undefined });

    rerender(
      <AlbumDrawer
        album={{ id: 'alb-1' }}
        name="Alps"
        count={12}
        thumbnailId="thumb-1"
        onUpdate={onUpdate}
        onRemove={() => {}}
        onClose={() => {}}
        onPickHero={() => {}}
        onEditOrder={() => {}}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
  });
});

describe('EssayBlockEditor album picker integration', () => {
  it('invokes onSelectAlbum and renders resolved album name', () => {
    const onChange = vi.fn();
    const onSelectAlbum = vi.fn((cb: (id: string) => void) => cb('alb-3'));

    render(
      <EssayBlockEditor
        markdown={'::album alb-1'}
        onChange={onChange}
        onSelectAlbum={onSelectAlbum}
        getAlbumName={(id) => (id === 'alb-1' ? 'Alps' : id)}
      />,
    );

    expect(screen.getByText('Immich album: Alps')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Change album/ }));
    expect(onSelectAlbum).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith('::album alb-3');
  });
});

describe('AboutSection portrait picker & thumbnail', () => {
  it('shows portrait thumbnail and opens AssetPicker via Pick photo', async () => {
    const updateMeta = vi.fn();
    const about: AboutEditor = {
      meta: { portrait: '11111111-1111-4111-8111-111111111111' },
      body: '',
      gearText: '',
      loading: false,
      saving: false,
      dirty: false,
      status: null,
      draftStatus: 'none',
      updateMeta,
      setBody: vi.fn(),
      setGearText: vi.fn(),
      save: vi.fn(async () => {}),
      discardDraft: vi.fn(),
      restoreDraft: vi.fn(),
      dismissDraft: vi.fn(),
    };

    const { container } = render(<AboutSection about={about} />);
    const thumb = container.querySelector('.v3-about-avatar img') as HTMLImageElement;
    expect(thumb).toBeTruthy();
    expect(thumb.getAttribute('src')).toBe(
      '/api/admin/thumbnail/11111111-1111-4111-8111-111111111111',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(updateMeta).toHaveBeenCalledWith('portrait', '');

    fireEvent.click(screen.getByRole('button', { name: /Change photo/ }));
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeTruthy();
    });
  });
});
