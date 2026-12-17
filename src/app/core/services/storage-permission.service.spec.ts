import { Capacitor } from '@capacitor/core';
import { FilesystemPlugin } from '@capacitor/filesystem';
import { StoragePermissionService } from './storage-permission.service';

describe('StoragePermissionService', () => {
  let service: StoragePermissionService;
  let filesystemSpy: jasmine.SpyObj<Pick<FilesystemPlugin, 'checkPermissions' | 'requestPermissions'>>;

  beforeEach(() => {
    filesystemSpy = jasmine.createSpyObj<Pick<FilesystemPlugin, 'checkPermissions' | 'requestPermissions'>>(
      'Filesystem',
      ['checkPermissions', 'requestPermissions'],
    );
    service = new StoragePermissionService(filesystemSpy);
  });

  it('does not report access when the Android Filesystem plugin is unavailable', async () => {
    spyOn(Capacitor, 'getPlatform').and.returnValue('android');
    spyOn(Capacitor, 'isPluginAvailable').and.returnValue(false);

    await expectAsync(service.check()).toBeResolvedTo(false);
    await expectAsync(service.request()).toBeResolvedTo(false);
  });

  it('fails closed when a permission check throws', async () => {
    spyOn(Capacitor, 'getPlatform').and.returnValue('android');
    spyOn(Capacitor, 'isPluginAvailable').and.returnValue(true);
    filesystemSpy.checkPermissions.and.rejectWith(new Error('Permission API failed'));

    await expectAsync(service.check()).toBeResolvedTo(false);
  });

  it('fails closed when a permission request throws', async () => {
    spyOn(Capacitor, 'getPlatform').and.returnValue('android');
    spyOn(Capacitor, 'isPluginAvailable').and.returnValue(true);
    filesystemSpy.requestPermissions.and.rejectWith(new Error('Permission API failed'));

    await expectAsync(service.request()).toBeResolvedTo(false);
  });
});
