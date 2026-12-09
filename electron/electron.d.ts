declare module 'electron' {
  export interface Rectangle {
    x: number;
    y: number;
    width: number;
    height: number;
  }

  export interface Size {
    width: number;
    height: number;
  }

  export interface Display {
    id: number;
    label?: string;
    bounds: Rectangle;
    workArea: Rectangle;
    workAreaSize: Size;
    scaleFactor: number;
  }

  export interface NativeImage {
    isEmpty(): boolean;
  }

  export const nativeImage: {
    createEmpty(): NativeImage;
    createFromDataURL(dataURL: string): NativeImage;
  };

  export const screen: {
    getPrimaryDisplay(): Display;
    getAllDisplays(): Display[];
    getDisplayMatching(rect: Rectangle): Display;
  };

  export const globalShortcut: {
    register(accelerator: string, callback: () => void): boolean;
    unregister(accelerator: string): void;
    unregisterAll(): void;
  };

  export class BrowserWindow {
    constructor(options?: Record<string, unknown>);
    webContents: {
      send(channel: string, ...args: unknown[]): void;
      openDevTools(options?: Record<string, unknown>): void;
    };
    loadURL(url: string): Promise<void>;
    on(event: string, listener: (...args: any[]) => void): this;
    show(): void;
    hide(): void;
    focus(): void;
    minimize(): void;
    restore(): void;
    isMinimized(): boolean;
    isVisible(): boolean;
    close(): void;
    setPosition(x: number, y: number, animate?: boolean): void;
    getPosition(): [number, number];
    setSize(width: number, height: number, animate?: boolean): void;
    getSize(): [number, number];
    setAlwaysOnTop(flag: boolean, level?: string): void;
    setIgnoreMouseEvents(ignore: boolean, options?: { forward?: boolean }): void;
    setMovable(movable: boolean): void;
    setResizable(resizable: boolean): void;
  }

  export interface MenuItemConstructorOptions {
    label?: string;
    type?: 'normal' | 'separator' | 'submenu' | 'checkbox' | 'radio';
    click?: () => void;
    enabled?: boolean;
  }

  export class Menu {
    static buildFromTemplate(template: MenuItemConstructorOptions[]): Menu;
  }

  export class Tray {
    constructor(image: NativeImage | string);
    setToolTip(toolTip: string): void;
    setContextMenu(menu: Menu | null): void;
    on(event: string, listener: (...args: any[]) => void): this;
    destroy(): void;
  }

  export const ipcMain: {
    handle(
      channel: string,
      listener: (event: unknown, ...args: any[]) => unknown | Promise<unknown>,
    ): void;
  };

  export const ipcRenderer: {
    on(channel: string, listener: (event: unknown, ...args: any[]) => void): void;
    removeListener(channel: string, listener: (event: unknown, ...args: any[]) => void): void;
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  };

  export const contextBridge: {
    exposeInMainWorld(apiKey: string, api: Record<string, unknown>): void;
  };

  export const app: {
    isPackaged?: boolean;
    getPath(name: string): string;
    whenReady(): Promise<void>;
    on(event: string, listener: (...args: any[]) => void): void;
    quit(): void;
    setLoginItemSettings(settings: {
      openAtLogin: boolean;
      path?: string;
      args?: string[];
    }): void;
  };
}
