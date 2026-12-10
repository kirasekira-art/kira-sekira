import { Component, inject, signal, input, effect } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import { DirectusService, MarkdownPipe } from 'shared';
import { Page } from '../../layout/page/page';
import { PictureList } from '../../features/gallery/picture-list/picture-list';

@Component({
  selector: 'app-project',
  imports: [Page, PictureList, MarkdownPipe],
  templateUrl: './project.html',
  styleUrl: './project.scss',
})
export class Project {
  slug = input.required<string>();
  private studio = inject(DirectusService);
  private titleService = inject(Title);
  private meta = inject(Meta);

  gallery = signal<any>(null);
  loading = signal(true);
  error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const slug = this.slug();
      if (slug) {
        this.loading.set(true);
        this.studio
          .getGalleryBySlug(slug)
          .then((data: any) => {
            // Omit the two photos removed from this public album by the photographer.
            if (data && slug === 'korporativ-beaver-group-2024') {
              const excludedImageIds = new Set([
                'c54762d0-79a5-4ad1-a08d-b79cbf81e88d', // DSC_2702.webp
                '0eacfb73-fa3d-4524-9866-6c58aad90dc1', // DSC_2293.webp
              ]);
              data = {
                ...data,
                images: (data.images || []).filter(
                  (image: any) => !excludedImageIds.has(image.image?.id),
                ),
              };
            }
            this.gallery.set(data);
            this.setSeo(
              data?.title ? `${data.title} — Kira Schmidt` : 'Kira Schmidt',
              data?.description || 'Фотогалерея Kira Schmidt.',
              data?.cover_url || '',
            );
            this.loading.set(false);
          })
          .catch((err) => {
            console.error('Failed to load gallery', err);
            this.error.set('Ошибка загрузки галереи');
            this.loading.set(false);
          });
      }
    });
  }

  private setSeo(title: string, description: string, image?: string) {
    this.titleService.setTitle(title);
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ name: 'twitter:title', content: title });
    this.meta.updateTag({ name: 'twitter:description', content: description });
    if (image) {
      this.meta.updateTag({ property: 'og:image', content: image });
      this.meta.updateTag({ name: 'twitter:image', content: image });
    }
  }
}
