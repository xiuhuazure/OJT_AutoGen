import type { Plugin } from 'vite';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import * as n from './nodeFs';

/**
 * Development bridge: exposes the workspace filesystem commands to the browser
 * at /__bridge/<command>. Bound to the Vite dev server only (localhost); it is
 * not part of the production build. Lets the UI and Playwright E2E tests write
 * real files without the Tauri runtime.
 */
export function devBridge(): Plugin {
  const dataDir = path.resolve(process.env.OJT_DEVBRIDGE_DATA ?? '.devbridge-data');
  return {
    name: 'ojt-dev-bridge',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__bridge', async (req, res) => {
        const cmd = (req.url ?? '').replace(/^\//, '').split('?')[0];
        const args = JSON.parse(decodeURIComponent(String(req.headers['x-args'] ?? '%7B%7D'))) as Record<string, any>;
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const body = new Uint8Array(Buffer.concat(chunks));
        const sendJson = (v: unknown) => {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(v ?? null));
        };
        const sendBytes = (b: Uint8Array | null) => {
          if (b == null) {
            res.statusCode = 204;
            res.end();
            return;
          }
          res.setHeader('content-type', 'application/octet-stream');
          res.end(Buffer.from(b));
        };
        try {
          switch (cmd) {
            case 'app_data_dir': return sendJson(dataDir);
            case 'app_data_read': return sendBytes(await n.appDataRead(dataDir, args.name));
            case 'app_data_write': await n.appDataWrite(dataDir, args.name, body); return sendJson(true);
            case 'ws_check': return sendJson(await n.checkRoot(args.root));
            case 'ws_create_root': return sendJson(await n.createRoot(args.parent, args.name));
            case 'ws_ensure_dir': await n.ensureDir(args.root, args.rel); return sendJson(true);
            case 'ws_write': return sendJson(await n.writeAtomic(args.root, args.rel, body, !!args.overwrite));
            case 'ws_read': return sendBytes(await n.readFile(args.root, args.rel));
            case 'ws_stat': return sendJson(await n.stat(args.root, args.rel));
            case 'ws_list': return sendJson(await n.list(args.root, args.rel ?? '', !!args.recursive));
            case 'ws_rename': await n.rename(args.root, args.from, args.to); return sendJson(true);
            case 'ws_sha256': return sendJson(await n.hashFile(args.root, args.rel));
            case 'ws_cleanup_temp': return sendJson(await n.removeTempFiles(args.root));
            case 'read_external_file': {
              if (!path.isAbsolute(args.path)) throw new Error('Absolute path required.');
              return sendBytes(new Uint8Array(await fs.readFile(args.path)));
            }
            case 'open_path':
            case 'reveal_path': {
              const target = cmd === 'reveal_path' ? path.dirname(args.path) : args.path;
              const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
              try {
                spawn(opener, [target], { detached: true, stdio: 'ignore' }).unref();
              } catch {
                /* no desktop session (CI) */
              }
              return sendJson(true);
            }
            default:
              res.statusCode = 404;
              return res.end(`Unknown bridge command ${cmd}`);
          }
        } catch (e) {
          res.statusCode = 500;
          res.end((e as Error).message);
        }
      });
    },
  };
}
