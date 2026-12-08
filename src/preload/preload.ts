import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('lanterne', {
  call: (method: string, params?: unknown) => ipcRenderer.invoke('api', method, params),
  on: (channel: string, cb: (payload: unknown) => void) => {
    const allowed = ['sync:status', 'catalog:changed', 'user:changed', 'game:enriched', 'alerts:changed', 'update:status', 'open'];
    if (!allowed.includes(channel)) return () => undefined;
    const fn = (_e: unknown, payload: unknown) => cb(payload);
    ipcRenderer.on(channel, fn);
    return () => ipcRenderer.removeListener(channel, fn);
  },
});
