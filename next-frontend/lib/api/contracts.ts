/**
 * BFF ↔ Components contracts barrel.
 *
 * This file is the **only** module in the project authorized to import `paths`
 * from `./types.gen`. Every Route Handler and every Component consumes BFF
 * shapes via named aliases exported from here — never by indexing `paths`
 * directly elsewhere.
 *
 * Two alias forms by convention:
 *
 * 1. **Pass-through alias** — BFF returns the upstream NestJS shape as-is.
 *    The alias indexes `paths` for the route's success-content type:
 *
 *      export type Video =
 *        paths["/videos/{publicId}"]["get"]["responses"][200]["content"]["application/json"];
 *
 * 2. **Reshape alias** — BFF projects a subset or composed shape. The alias
 *    name is named-only (does NOT index `paths`), making reshapes greppable
 *    against the wire shape:
 *
 *      export type VideoCard = Pick<Video, "public_id" | "title" | "thumbnail_url">;
 *
 * Feature SIs append aliases here as endpoints are wired through the BFF.
 * The barrel starts empty by design.
 */
import type { paths } from "./types.gen";

// ─── Auth ─────────────────────────────────────────────────────────────────────

// Request bodies (fields are empty in the current openapi.json — will expand as the upstream spec grows)
export type RegisterDto =
  paths["/auth/register"]["post"]["requestBody"]["content"]["application/json"];

export type LoginDto =
  paths["/auth/login"]["post"]["requestBody"]["content"]["application/json"];

export type ForgotPasswordDto =
  paths["/auth/forgot-password"]["post"]["requestBody"]["content"]["application/json"];

export type RefreshTokenDto =
  paths["/auth/refresh"]["post"]["requestBody"]["content"]["application/json"];

// Upstream success response bodies
export type RegisterResponse =
  paths["/auth/register"]["post"]["responses"][201]["content"]["application/json"];

// LoginTokenPair: upstream 200 body — BFF reads it to seal into the iron-session cookie;
// tokens never cross to the browser (per phase-02-auth-frontend/TD-02).
export type LoginTokenPair =
  paths["/auth/login"]["post"]["responses"][200]["content"]["application/json"];

export type RefreshTokenPair =
  paths["/auth/refresh"]["post"]["responses"][200]["content"]["application/json"];

// Shared error envelope (all auth 4xx responses)
export type ApiErrorEnvelope =
  paths["/auth/register"]["post"]["responses"][400]["content"]["application/json"];

// ─── Videos and channels ──────────────────────────────────────────────────────

export type Video =
  paths["/videos/{publicId}"]["get"]["responses"][200]["content"]["application/json"];

export type VideoList =
  paths["/videos"]["get"]["responses"][200]["content"]["application/json"];

export type VideoCategory = NonNullable<Video["category"]>;
export type VideoVisibility = Video["visibility"];

export type VideoChanges =
  paths["/videos/{publicId}"]["patch"]["requestBody"]["content"]["application/json"];

export type NewVideo =
  paths["/videos"]["post"]["responses"][201]["content"]["application/json"];

export type Upload =
  paths["/videos/{publicId}/upload"]["get"]["responses"][200]["content"]["application/json"];

export type Channel =
  paths["/channels/me"]["get"]["responses"][200]["content"]["application/json"];

export type ChannelChanges =
  paths["/channels/me"]["patch"]["requestBody"]["content"]["application/json"];

// ─── Likes, comments and subscriptions ────────────────────────────────────────

export type ReactionSummary =
  paths["/videos/{publicId}/reaction"]["get"]["responses"][200]["content"]["application/json"];

export type ReactionType = NonNullable<ReactionSummary["my_reaction"]>;

export type VideoCommentList =
  paths["/videos/{publicId}/comments"]["get"]["responses"][200]["content"]["application/json"];

export type CommentList =
  paths["/comments/{commentId}/replies"]["get"]["responses"][200]["content"]["application/json"];

export type Comment = CommentList["items"][number];

export type SubscriptionStatus =
  paths["/channels/{nickname}/subscription"]["get"]["responses"][200]["content"]["application/json"];

export type SubscriptionList =
  paths["/subscriptions"]["get"]["responses"][200]["content"]["application/json"];
