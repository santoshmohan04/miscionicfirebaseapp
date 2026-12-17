import { Inject, Injectable, Optional } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Filesystem, FilesystemPlugin } from '@capacitor/filesystem';
import { FILESYSTEM_PLUGIN } from '../tokens/native-plugins';

@Injectable({ providedIn: 'root' })
export class StoragePermissionService {
  constructor(
    @Optional() @Inject(FILESYSTEM_PLUGIN)
    private readonly filesystem: Pick<FilesystemPlugin, 'checkPermissions' | 'requestPermissions'> = Filesystem,
  ) {}

  async check(): Promise<boolean> {
    if (Capacitor.getPlatform() !== 'android') return true;

    if (!Capacitor.isPluginAvailable('Filesystem')) {
      return false;
    }

    try {
      const status = await this.filesystem.checkPermissions();
      return status.publicStorage === 'granted';
    } catch (error) {
      console.warn('Filesystem permission check failed:', error);
      return false;
    }
  }

  async request(): Promise<boolean> {
    if (Capacitor.getPlatform() !== 'android') return true;

    if (!Capacitor.isPluginAvailable('Filesystem')) {
      return false;
    }

    try {
      const status = await this.filesystem.requestPermissions();
      return status.publicStorage === 'granted';
    } catch (error) {
      console.warn('Filesystem permission request failed:', error);
      return false;
    }
  }
}