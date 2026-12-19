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
// AI / smart features: a chip, never sparkles or stars.
export const CpuIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <rect x="6" y="6" width="12" height="12" rx="2.5" /><rect x="9.5" y="9.5" width="5" height="5" rx="1" />
    <path d="M9.5 2.5V6M14.5 2.5V6M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5" />
  </svg>
);
export const InfoIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" />
  </svg>
);
export const EyeIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" />
  </svg>
);
export const GaugeIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M4.5 17a8.5 8.5 0 1 1 15 0" /><path d="m12 13 4-4.5" /><circle cx="12" cy="13" r="1.2" fill="currentColor" />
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

export const ShareIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M12 3v12m0-12 4 4m-4-4L8 7" />
    <path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
  </svg>
);
export const TrashIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </svg>
);
export const RefreshIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M20 11a8 8 0 0 0-14.9-3.5M4 4v4h4M4 13a8 8 0 0 0 14.9 3.5M20 20v-4h-4" />
  </svg>
);
export const StopIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </svg>
);
export const CalendarIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <rect x="4" y="5" width="16" height="15" rx="2" />
    <path d="M4 10h16M9 3v4M15 3v4" />
  </svg>
);
export const ExternalIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
  </svg>
);
export const LayersIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="m12 3 9 5-9 5-9-5 9-5Z" />
    <path d="m3 13 9 5 9-5" />
  </svg>
);
export const UserIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </svg>
);
export const CopyIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </svg>
);
export const ArrowUpIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M12 19V5M5 12l7-7 7 7" />
  </svg>
);
export const TrendIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M3 17l6-6 4 4 8-8" />
    <path d="M15 7h6v6" />
  </svg>
);
