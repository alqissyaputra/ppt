import {
  BookOpen,
  Briefcase,
  FileText,
  FolderKanban,
  Globe,
  Heart,
  Home,
  Info,
  Layers,
  LayoutGrid,
  Link as LinkIcon,
  Shield,
  Star,
  UploadCloud,
  User,
} from 'lucide-react';

export const AVAILABLE_MENU_ICONS = [
  'Home',
  'LayoutGrid',
  'UploadCloud',
  'FolderKanban',
  'Heart',
  'Layers',
  'User',
  'Info',
  'Link',
  'BookOpen',
  'Briefcase',
  'Star',
  'Globe',
  'FileText',
  'Shield',
] as const;

export function DynamicIcon({ name, className = 'w-4 h-4' }: { name: string; className?: string }) {
  switch (name) {
    case 'Home':
      return <Home className={className} />;
    case 'LayoutGrid':
      return <LayoutGrid className={className} />;
    case 'UploadCloud':
      return <UploadCloud className={className} />;
    case 'FolderKanban':
      return <FolderKanban className={className} />;
    case 'Heart':
      return <Heart className={className} />;
    case 'Layers':
      return <Layers className={className} />;
    case 'User':
      return <User className={className} />;
    case 'Info':
      return <Info className={className} />;
    case 'BookOpen':
      return <BookOpen className={className} />;
    case 'Briefcase':
      return <Briefcase className={className} />;
    case 'Star':
      return <Star className={className} />;
    case 'Globe':
      return <Globe className={className} />;
    case 'Shield':
      return <Shield className={className} />;
    case 'Link':
      return <LinkIcon className={className} />;
    default:
      return <FileText className={className} />;
  }
}
