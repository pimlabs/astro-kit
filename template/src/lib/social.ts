// The one list of social platforms: the admin's select options, the settings
// reader and the footer icons all read it. It imports nothing on purpose, so
// the Keystatic admin bundle can import it without pulling in the site.
//
// `as const` keeps `value` a union of literals, which is what gives
// `SocialPlatform` in site-settings.ts and the admin select their exact type.
// Every icon name was checked against @iconify-json/simple-icons; a name that
// is missing there renders an empty box with no build error.
export const SOCIAL_PLATFORMS = [
  { value: 'instagram', label: 'Instagram', icon: 'simple-icons:instagram' },
  { value: 'facebook', label: 'Facebook', icon: 'simple-icons:facebook' },
  { value: 'x', label: 'X', icon: 'simple-icons:x' },
  { value: 'linkedin', label: 'LinkedIn', icon: 'simple-icons:linkedin' },
  { value: 'youtube', label: 'YouTube', icon: 'simple-icons:youtube' },
  { value: 'tiktok', label: 'TikTok', icon: 'simple-icons:tiktok' },
  { value: 'threads', label: 'Threads', icon: 'simple-icons:threads' },
  { value: 'whatsapp', label: 'WhatsApp', icon: 'simple-icons:whatsapp' },
  { value: 'github', label: 'GitHub', icon: 'simple-icons:github' },
] as const satisfies readonly { value: string; label: string; icon: string | null }[];
