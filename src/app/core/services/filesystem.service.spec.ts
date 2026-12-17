import { StorageStatsPlugin } from 'src/app/plugins/storage-stats';
import { FilesystemService, StorageAccessError } from './filesystem.service';

describe('FilesystemService', () => {
  let service: FilesystemService;
  let storageStatsSpy: jasmine.SpyObj<Pick<StorageStatsPlugin, 'checkStoragePermission' | 'getFilesByCategory'>>;

  beforeEach(() => {
    storageStatsSpy = jasmine.createSpyObj<Pick<StorageStatsPlugin, 'checkStoragePermission' | 'getFilesByCategory'>>(
      'StorageStats',
      ['checkStoragePermission', 'getFilesByCategory'],
    );
    service = new FilesystemService(storageStatsSpy);
  });

  it('returns an empty list when the native query has no files', async () => {
    storageStatsSpy.checkStoragePermission.and.resolveTo({ granted: true });
    storageStatsSpy.getFilesByCategory.and.resolveTo({ files: [] });

    await expectAsync(service.getFilesByCategory('images')).toBeResolvedTo([]);
  });

  it('reports denied storage access without querying files', async () => {
    storageStatsSpy.checkStoragePermission.and.resolveTo({ granted: false });

    await expectAsync(service.getFilesByCategory('images'))
      .toBeRejectedWith(jasmine.objectContaining({
        code: 'permission-denied',
      }));
    expect(storageStatsSpy.getFilesByCategory).not.toHaveBeenCalled();
  });

  it('reports native query failures instead of returning mock files', async () => {
    storageStatsSpy.checkStoragePermission.and.resolveTo({ granted: true });
    storageStatsSpy.getFilesByCategory.and.rejectWith(new Error('Native query failed'));

    let error: StorageAccessError | undefined;
    try {
      await service.getFilesByCategory('images');
    } catch (caught) {
      error = caught as StorageAccessError;
    }

    expect(error).toEqual(jasmine.any(StorageAccessError));
    expect(error?.code).toBe('query-failed');
  });
});
