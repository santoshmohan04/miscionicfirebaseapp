import { InjectionToken } from '@angular/core';
import { Filesystem, FilesystemPlugin } from '@capacitor/filesystem';
import { SafFileOps, SafFileOpsPlugin } from 'saf-file-ops';
import StorageStats, { StorageStatsPlugin } from 'src/app/plugins/storage-stats';

/** Injection token for the Capacitor Filesystem plugin to enable test doubles. */
export const FILESYSTEM_PLUGIN = new InjectionToken<FilesystemPlugin>('FILESYSTEM_PLUGIN', {
  providedIn: 'root',
  factory: () => Filesystem,
});

/** Injection token for the StorageStats Capacitor plugin to enable test doubles. */
export const STORAGE_STATS_PLUGIN = new InjectionToken<StorageStatsPlugin>('STORAGE_STATS_PLUGIN', {
  providedIn: 'root',
  factory: () => StorageStats,
});

/** Injection token for the SafFileOps Capacitor plugin to enable test doubles. */
export const SAF_FILE_OPS_PLUGIN = new InjectionToken<SafFileOpsPlugin>('SAF_FILE_OPS_PLUGIN', {
  providedIn: 'root',
  factory: () => SafFileOps,
});
