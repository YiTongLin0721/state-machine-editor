import { describe, expect, it, vi } from 'vitest';
import { LocalStoragePersistence } from '../src/persistence/local-storage';

function createStorage(): Storage {
  const data = new Map<string, string>();

  return {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, String(value));
    }),
    removeItem: vi.fn((key: string) => {
      data.delete(key);
    }),
    clear: vi.fn(() => {
      data.clear();
    }),
    key: vi.fn((index: number) => {
      return [...data.keys()][index] ?? null;
    }),
    get length() {
      return data.size;
    },
  } as Storage;
}

describe('LocalStoragePersistence', () => {
  it('returns null when a diagram does not exist', async () => {
    const storage = createStorage();
    const persistence = new LocalStoragePersistence(storage);

    await expect(persistence.load('diagram-1')).resolves.toBeNull();
    expect(storage.getItem).toHaveBeenCalledWith(
      'state-machine-editor:diagram-1',
    );
  });

  it('loads stored diagram JSON', async () => {
    const storage = createStorage();
    storage.setItem('state-machine-editor:diagram-1', '{"id":"diagram-1"}');

    const persistence = new LocalStoragePersistence(storage);

    await expect(persistence.load('diagram-1')).resolves.toBe(
      '{"id":"diagram-1"}',
    );
  });

  it('saves diagram JSON', async () => {
    const storage = createStorage();
    const persistence = new LocalStoragePersistence(storage);

    await persistence.save('diagram-1', '{"id":"diagram-1"}');

    expect(storage.getItem('state-machine-editor:diagram-1')).toBe(
      '{"id":"diagram-1"}',
    );
  });

  it('keeps different diagrams in separate storage entries', async () => {
    const storage = createStorage();
    const persistence = new LocalStoragePersistence(storage);

    await persistence.save('diagram-1', '{"id":"diagram-1"}');
    await persistence.save('diagram-2', '{"id":"diagram-2"}');

    await expect(persistence.load('diagram-1')).resolves.toBe(
      '{"id":"diagram-1"}',
    );
    await expect(persistence.load('diagram-2')).resolves.toBe(
      '{"id":"diagram-2"}',
    );
  });

  it('propagates storage errors when loading', async () => {
    const error = new Error('Storage unavailable');
    const storage = {
      getItem: vi.fn(() => {
        throw error;
      }),
      setItem: vi.fn(),
    } as unknown as Storage;

    const persistence = new LocalStoragePersistence(storage);

    await expect(persistence.load('diagram-1')).rejects.toThrow(
      'Storage unavailable',
    );
  });

  it('propagates storage errors when saving', async () => {
    const error = new Error('Storage quota exceeded');
    const storage = {
      getItem: vi.fn(),
      setItem: vi.fn(() => {
        throw error;
      }),
    } as unknown as Storage;

    const persistence = new LocalStoragePersistence(storage);

    await expect(
      persistence.save('diagram-1', '{"id":"diagram-1"}'),
    ).rejects.toThrow('Storage quota exceeded');
  });
});
