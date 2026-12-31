import type { VideoCategory } from "@/lib/api/contracts";

export const CATEGORY_LABELS: Record<VideoCategory, string> = {
  gaming: "Gaming",
  music: "Music",
  programming: "Programming",
  podcasts: "Podcasts",
  news: "News",
  sports: "Sports",
  science_technology: "Science & Technology",
  education: "Education",
};

export function isCategory(value: unknown): value is VideoCategory {
  return typeof value === "string" && Object.hasOwn(CATEGORY_LABELS, value);
}

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatViews(views: number): string {
  return `${compact.format(views)} ${views === 1 ? "view" : "views"}`;
}

const UNITS = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
] as const;

export function formatAge(date: string, now = Date.now()): string {
  const seconds = (now - new Date(date).getTime()) / 1000;
  for (const [unit, size] of UNITS) {
    const amount = Math.floor(seconds / size);
    if (amount >= 1) return `${amount} ${unit}${amount > 1 ? "s" : ""} ago`;
  }
  return "just now";
}

export function formatDate(date: string): string {
  return new Date(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  if (!hours) return `${minutes}:${rest}`;
  return `${hours}:${String(minutes).padStart(2, "0")}:${rest}`;
}
