// Fotos en una carpeta del servidor (máquina propia). Solo para Node.js.
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { FileStore } from './store.js';

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export function diskStore(dir: string): FileStore {
  const root = resolve(dir);
  const pathFor = (key: string) => {
    const p = resolve(join(root, key));
    // Las claves las genera el servidor; esto evita salir de la carpeta igualmente.
    if (!p.startsWith(root + sep)) throw new Error('Clave de archivo inválida');
    return p;
  };
  return {
    async put(key, data) {
      const p = pathFor(key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, data);
    },
    async get(key) {
      try {
        const data = await readFile(pathFor(key));
        return { body: new Uint8Array(data), contentType: TYPES[key.split('.').pop() ?? ''] };
      } catch {
        return null;
      }
    },
    async delete(key) {
      await unlink(pathFor(key)).catch(() => undefined);
    },
  };
}
