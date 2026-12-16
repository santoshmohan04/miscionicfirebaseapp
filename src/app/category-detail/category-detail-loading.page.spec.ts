import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { FilesystemService } from '../core/services/filesystem.service';
import { registerIcons } from '../icons';
import { CategoryDetailPage } from './category-detail.page';

describe('CategoryDetailPage loading states', () => {
  let fixture: ComponentFixture<CategoryDetailPage>;
  let page: CategoryDetailPage;
  let filesystem: jasmine.SpyObj<FilesystemService>;

  beforeEach(async () => {
    registerIcons();
    filesystem = jasmine.createSpyObj<FilesystemService>('FilesystemService', ['getFilesByCategory']);
    spyOn(CategoryDetailPage.prototype, 'ngOnInit').and.stub();
    await TestBed.configureTestingModule({
      imports: [CategoryDetailPage],
      providers: [
        provideRouter([]),
        provideIonicAngular(),
        { provide: ActivatedRoute, useValue: {} },
        { provide: FilesystemService, useValue: filesystem },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CategoryDetailPage);
    page = fixture.componentInstance;
    page.categoryType.set('images');
    page.categoryName.set('Images');
    page.categoryIcon.set('image-outline');
    page.hasPermission.set(true);
  });

  it('shows a retryable query error instead of an empty result, then shows empty after a successful retry', async () => {
    filesystem.getFilesByCategory.and.rejectWith(new Error('Query failed'));
    await page.loadFiles();
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('.query-error-state')?.textContent).toContain('Failed to load files: Query failed');
    expect(element.querySelector('.empty-state')).toBeNull();
    expect(element.querySelector('.header-stats')).toBeNull();

    let finish!: (files: []) => void;
    filesystem.getFilesByCategory.and.returnValue(new Promise<[]>((resolve) => { finish = resolve; }));
    (element.querySelector('.query-error-state ion-button') as HTMLElement).click();
    fixture.detectChanges();
    expect(element.querySelector('.loading-state')).not.toBeNull();
    expect(element.querySelector('.query-error-state')).toBeNull();
    expect(element.querySelector('.empty-state')).toBeNull();

    finish([]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(filesystem.getFilesByCategory).toHaveBeenCalledTimes(2);
    expect(element.querySelector('.query-error-state')).toBeNull();
    expect(element.querySelector('.empty-state')?.textContent).toContain('No Images');
  });

  it('shows files when a retry succeeds with results', async () => {
    filesystem.getFilesByCategory.and.rejectWith(new Error('Query failed'));
    await page.loadFiles();
    fixture.detectChanges();
    filesystem.getFilesByCategory.and.resolveTo([
      { id: '1', uri: 'content://1', name: 'one.jpg', path: '/one.jpg', size: 1, mimeType: 'image/jpeg', dateModified: 1 },
    ]);

    const element: HTMLElement = fixture.nativeElement;
    (element.querySelector('.query-error-state ion-button') as HTMLElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(element.querySelector('.query-error-state')).toBeNull();
    expect(element.querySelector('.empty-state')).toBeNull();
    expect(element.querySelector('.file-list')?.textContent).toContain('one.jpg');
  });

  it('displays failures that are not Error objects', async () => {
    filesystem.getFilesByCategory.and.returnValue(Promise.reject('Native query failed'));
    await page.loadFiles();
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('.query-error-state')?.textContent).toContain('Native query failed');
    expect(element.querySelector('.empty-state')).toBeNull();
  });

  it('keeps the permission state separate from query errors', () => {
    page.loading.set(false);
    page.hasPermission.set(false);
    page.errorMessage.set('Storage permission required to view files');
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('.error-state')?.textContent).toContain('Storage Access Required');
    expect(element.querySelector('.query-error-state')).toBeNull();
    expect(element.querySelector('.empty-state')).toBeNull();
  });
});
