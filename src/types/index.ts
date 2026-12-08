export interface User {
  id: number;
  name: string;
  username?: string | null;
  email: string;
  role: 'admin' | 'user';
  is_active: number;
  email_verified?: number;
  avatar_url: string | null;
  bio: string | null;
  has_password?: boolean;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  parent_id?: number | null;
  parent_name?: string | null;
  parent_slug?: string | null;
  sort_order: number;
  presentation_count?: number;
  total_presentation_count?: number;
  subcategory_count?: number;
}

export interface TagItem {
  id: number;
  name: string;
  slug: string;
  usage_count?: number;
}

export interface SlideItem {
  index: number;
  title: string;
  body: string[];
  notes?: string;
}

export interface Presentation {
  id: number;
  user_id: number;
  category_id: number;
  title: string;
  slug: string;
  description: string;
  source_type?: 'upload' | 'google_slides';
  external_url?: string | null;
  embed_url?: string | null;
  file_name: string;
  file_size: number;
  mime_type?: string;
  thumbnail_path: string | null;
  pdf_preview_path?: string | null;
  slide_count: number;
  slides?: SlideItem[];
  visibility: 'public' | 'private';
  moderation_status: 'approved' | 'pending' | 'rejected';
  is_featured: number;
  view_count: number;
  download_count: number;
  created_at: string;
  updated_at: string;
  author_name: string;
  author_email?: string | null;
  author_bio?: string | null;
  category_name: string;
  category_slug: string;
  parent_category_name?: string | null;
  parent_category_slug?: string | null;
  tags: TagItem[];
  is_favorited: boolean;
}

export interface DynamicMenu {
  id: number;
  key: string;
  label: string;
  href: string;
  icon: string;
  sort_order: number;
  is_active: number;
  visibility_role: 'guest' | 'user' | 'both';
  is_external: number;
  is_system: number;
}

export interface SiteSettings {
  id: number;
  site_name: string;
  site_logo: string | null;
  site_description: string;
  max_upload_mb: number;
  allowed_formats: string;
  require_moderation: number;
  theme_preset: string;
  theme_mode: 'light' | 'dark';
  color_primary: string;
  color_secondary: string;
  color_accent: string;
  color_background: string;
  color_text: string;
  updated_at: string;
}

export interface PublicStats {
  totalPresentations: number;
  totalDownloads: number;
  totalCategories: number;
}

export interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}
