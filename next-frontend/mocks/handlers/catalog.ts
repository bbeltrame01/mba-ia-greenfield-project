import { http, HttpResponse } from "msw";

import type { Channel, Video, VideoList } from "@/lib/api/contracts";
import { env } from "@/lib/env";

export const channelFixture: Channel = {
  nickname: "maria",
  name: "Maria Souza",
  description: "Videos about code.",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-02T00:00:00.000Z",
};

export const videoFixture: Video = {
  public_id: "abcdefghijk",
  url: `${env.API_URL}/videos/abcdefghijk`,
  title: "Fixture video",
  channel: { nickname: "maria", name: "Maria Souza" },
  description: "A video that only exists in the tests.",
  category: "programming",
  visibility: "public",
  published_at: "2026-02-01T00:00:00.000Z",
  views: 1200,
  original_filename: "fixture.mp4",
  status: "ready",
  content_type: "video/mp4",
  size_bytes: 1024,
  duration_seconds: 125,
  metadata: null,
  thumbnail_url: null,
  error_code: null,
  created_at: "2026-02-01T00:00:00.000Z",
};

const list: VideoList = { items: [videoFixture], total: 1, page: 1, limit: 12 };

export const handlers = [
  http.get(`${env.API_URL}/channels/me`, () => HttpResponse.json(channelFixture)),
  http.get(`${env.API_URL}/channels/:nickname`, ({ params }) =>
    params.nickname === channelFixture.nickname
      ? HttpResponse.json(channelFixture)
      : new HttpResponse(null, { status: 404 })
  ),
  http.get(`${env.API_URL}/videos`, () => HttpResponse.json(list)),
  http.get(`${env.API_URL}/videos/mine`, () => HttpResponse.json(list)),
  http.get(`${env.API_URL}/videos/:publicId`, ({ params }) =>
    params.publicId === videoFixture.public_id
      ? HttpResponse.json(videoFixture)
      : new HttpResponse(null, { status: 404 })
  ),
];
