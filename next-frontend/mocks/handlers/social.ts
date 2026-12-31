import { http, HttpResponse } from "msw";

import type {
  Comment,
  ReactionSummary,
  SubscriptionList,
  SubscriptionStatus,
  VideoCommentList,
  VideoList,
} from "@/lib/api/contracts";
import { env } from "@/lib/env";
import { videoFixture } from "./catalog";

export const reactionFixture: ReactionSummary = {
  likes: 3,
  dislikes: 0,
  my_reaction: null,
};

export const commentFixture: Comment = {
  id: "7b0d3c1e-6f2a-4d53-9a1f-0c4d2e8b5a10",
  parent_id: null,
  body: "A comment of the fixtures.",
  author: { nickname: "joao", name: "Joao Lima" },
  own: false,
  reply_count: 0,
  likes: 0,
  dislikes: 0,
  my_reaction: null,
  created_at: "2026-02-02T00:00:00.000Z",
};

export const subscriptionFixture: SubscriptionStatus = {
  subscribers: 2,
  subscribed: false,
  own: false,
};

const comments: VideoCommentList = {
  items: [commentFixture],
  total: 1,
  comment_count: 1,
  page: 1,
  limit: 12,
};

const channels: SubscriptionList = {
  items: [{ nickname: "maria", name: "Maria Souza" }],
  total: 1,
  page: 1,
  limit: 10,
};

const videos: VideoList = {
  items: [{ ...videoFixture, title: "Liked fixture video" }],
  total: 1,
  page: 1,
  limit: 12,
};

export const handlers = [
  http.get(`${env.API_URL}/videos/:publicId/reaction`, () =>
    HttpResponse.json(reactionFixture)
  ),
  http.get(`${env.API_URL}/videos/:publicId/comments`, () =>
    HttpResponse.json(comments)
  ),
  http.get(`${env.API_URL}/channels/:nickname/subscription`, () =>
    HttpResponse.json(subscriptionFixture)
  ),
  http.get(`${env.API_URL}/subscriptions`, () => HttpResponse.json(channels)),
  http.get(`${env.API_URL}/subscriptions/videos`, () =>
    HttpResponse.json(videos)
  ),
  http.get(`${env.API_URL}/liked-videos`, () => HttpResponse.json(videos)),
];
