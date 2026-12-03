export type DesktopOs = 'darwin' | 'win32';

export function desktopOsOf(platform: string): DesktopOs {
    if (platform === 'darwin' || platform === 'win32') {
        return platform;
    }

    throw new Error(`No desktop build is defined for ${platform}`);
}
