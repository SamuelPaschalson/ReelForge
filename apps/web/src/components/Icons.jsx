// Inline, stroke-based icons (no icon library dependency).
const base = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  viewBox: "0 0 24 24",
};

export const UploadIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M12 16V4m0 0 4 4m-4-4L8 8" />
    <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
  </svg>
);
export const LinkIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M9 15 15 9" />
    <path d="M11 6.5 12.6 5a4 4 0 0 1 5.7 5.7L16.7 12" />
    <path d="M13 17.5 11.4 19a4 4 0 0 1-5.7-5.7L7.3 12" />
  </svg>
);
export const PlayIcon = (p) => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20" {...p}>
    <path d="M8 5.5v13a1 1 0 0 0 1.5.87l11-6.5a1 1 0 0 0 0-1.73l-11-6.5A1 1 0 0 0 8 5.5Z" />
  </svg>
);
export const DownloadIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M12 4v10m0 0 4-4m-4 4-4-4" />
    <path d="M5 19h14" />
  </svg>
);
export const CheckIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="m5 12.5 4 4 10-10" />
  </svg>
);
export const ArrowRight = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M5 12h14m0 0-6-6m6 6-6 6" />
  </svg>
);
export const SparkIcon = (p) => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20" {...p}>
    <path d="M12 2c.4 3.9 2.1 5.6 6 6-3.9.4-5.6 2.1-6 6-.4-3.9-2.1-5.6-6-6 3.9-.4 5.6-2.1 6-6Z" />
  </svg>
);
export const ClockIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
export const XIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const FilmIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M3 9h18M3 15h18M8 4v16M16 4v16" />
  </svg>
);
export const Spinner = (p) => (
  <svg viewBox="0 0 24 24" fill="none" width="20" height="20" className="animate-spin" {...p}>
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
  </svg>
);
export const PlusIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const WaveIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M4 12h2m3-5v10m3-14v18m3-12v6m3-3h2" />
  </svg>
);
export const CropIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M7 3v14h14M3 7h14v14" />
  </svg>
);
export const CaptionsIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="M7 11h4m-4 3h7m2 0h1m-3-3h3" />
  </svg>
);
export const LockIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);
export const BoltIcon = (p) => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20" {...p}>
    <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
  </svg>
);
export const TargetIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.6" fill="currentColor" />
  </svg>
);
export const ChevronDown = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);
export const ArrowLeft = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M19 12H5m0 0 6-6m-6 6 6 6" />
  </svg>
);
export const HomeIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M4 11.5 12 4l8 7.5" /><path d="M6 10v9a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-9" /><path d="M10 20v-6h4v6" />
  </svg>
);
export const UsersIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <circle cx="9" cy="8" r="3.2" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M16 5.2a3 3 0 0 1 0 5.6" /><path d="M17.5 13.3A5.5 5.5 0 0 1 20.5 18.5" />
  </svg>
);
export const SendIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M21 3 10.5 13.5M21 3l-6.5 18-4-8-8-4L21 3Z" />
  </svg>
);
export const TrashIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m2 0v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V7m4 4v6m4-6v6" />
  </svg>
);
export const GridIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" />
    <rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" />
  </svg>
);
export const GoogleIcon = (p) => (
  <svg viewBox="0 0 24 24" width="18" height="18" {...p}>
    <path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.6Z" />
    <path fill="#34A853" d="M12 24c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.8H1.8v3C3.7 21.4 7.6 24 12 24Z" />
    <path fill="#FBBC05" d="M5.6 14.6a7.2 7.2 0 0 1 0-4.6v-3H1.8a12 12 0 0 0 0 10.6l3.8-3Z" />
    <path fill="#EA4335" d="M12 4.8c1.7 0 3.2.6 4.4 1.7l3.3-3.3C17.7 1.2 15.1 0 12 0 7.6 0 3.7 2.6 1.8 6.4l3.8 3C6.5 6.7 9 4.8 12 4.8Z" />
  </svg>
);

