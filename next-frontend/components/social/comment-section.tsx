"use client"

import * as React from "react"
import Link from "next/link"

import { Avatar } from "@/components/layout/avatar"
import { ReactionButtons } from "@/components/social/reaction-buttons"
import { useSignIn } from "@/components/social/use-sign-in"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { api, read } from "@/lib/api/browser"
import type {
  Comment,
  CommentList,
  VideoCommentList,
} from "@/lib/api/contracts"
import { formatAge } from "@/lib/videos/format"

const PAGE_SIZE = 12

/** Page that follows the entries already held; overlaps are dropped later. */
const nextPage = (held: number) => Math.floor(held / PAGE_SIZE) + 1

/** Entries of both, each once. */
function merge(current: Comment[], more: Comment[]): Comment[] {
  const known = new Set(current.map((comment) => comment.id))
  return [...current, ...more.filter((comment) => !known.has(comment.id))]
}

function CommentForm({
  label,
  onSubmit,
  onCancel,
}: {
  label: string
  onSubmit: (body: string) => Promise<void>
  onCancel?: () => void
}) {
  const [body, setBody] = React.useState("")
  const [sending, setSending] = React.useState(false)
  const [error, setError] = React.useState<string>()

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSending(true)
    setError(undefined)
    try {
      await onSubmit(body.trim())
      setBody("")
    } catch (cause) {
      // The text stays, to be sent again.
      setError((cause as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <Textarea
        aria-label={label}
        placeholder={label}
        className="min-h-16 text-body-md"
        maxLength={2000}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={sending || !body.trim()}>
          {onCancel ? "Reply" : "Comment"}
        </Button>
      </div>
    </form>
  )
}

function CommentItem({
  comment,
  onDeleted,
  children,
}: {
  comment: Comment
  onDeleted: () => void
  children?: React.ReactNode
}) {
  const [reactions, setReactions] = React.useState({
    likes: comment.likes,
    dislikes: comment.dislikes,
    my_reaction: comment.my_reaction,
  })
  const [error, setError] = React.useState<string>()

  async function remove() {
    if (!window.confirm("Delete this comment?")) return
    try {
      await api(`/api/comments/${comment.id}`, "DELETE")
      onDeleted()
    } catch (cause) {
      setError((cause as Error).message)
    }
  }

  return (
    <li className="flex gap-3">
      <Avatar name={comment.author.name} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-caption text-muted-foreground">
          <Link
            href={`/channel/${comment.author.nickname}`}
            className="text-label-md text-foreground"
          >
            {comment.author.name}
          </Link>{" "}
          • {formatAge(comment.created_at)}
        </p>
        <p className="break-words whitespace-pre-line">{comment.body}</p>
        <div className="flex flex-wrap items-center gap-2">
          <ReactionButtons
            path={`/api/comments/${comment.id}/reaction`}
            summary={reactions}
            onChange={setReactions}
            subject="comment"
          />
          {comment.own && (
            <Button variant="ghost" className="min-w-0" onClick={remove}>
              Delete
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-caption text-destructive">
            {error}
          </p>
        )}
        {children}
      </div>
    </li>
  )
}

/** A comment of the video with its replies, which take no replies. */
function CommentThread({
  publicId,
  comment,
  onCount,
  onDeleted,
}: {
  publicId: string
  comment: Comment
  /** Replies added or removed, for the number of the video. */
  onCount: (change: number) => void
  onDeleted: () => void
}) {
  const { isLoggedIn, signIn } = useSignIn()
  const [replying, setReplying] = React.useState(false)
  const [open, setOpen] = React.useState(false)
  // Kept apart: only what was loaded tells which page comes next.
  const [loaded, setLoaded] = React.useState<Comment[]>([])
  const [written, setWritten] = React.useState<Comment[]>([])
  const [count, setCount] = React.useState(comment.reply_count)
  const [error, setError] = React.useState<string>()
  const replies = merge(loaded, written).sort((a, b) =>
    a.created_at.localeCompare(b.created_at)
  )

  async function load() {
    setOpen(true)
    setError(undefined)
    try {
      const list = await read<CommentList>(
        `/api/comments/${comment.id}/replies?limit=${PAGE_SIZE}&page=${nextPage(loaded.length)}`
      )
      setLoaded((current) => merge(current, list.items))
      setCount(list.total)
    } catch (cause) {
      setError((cause as Error).message)
    }
  }

  async function reply(body: string) {
    const created = await api<Comment>(
      `/api/videos/${publicId}/comments`,
      "POST",
      { body, parent_id: comment.id }
    )
    setWritten((current) => [...current, created])
    setCount((current) => current + 1)
    setReplying(false)
    onCount(1)
    if (!open && comment.reply_count) await load()
    else setOpen(true)
  }

  function replyDeleted(id: string) {
    setLoaded((current) => current.filter((item) => item.id !== id))
    setWritten((current) => current.filter((item) => item.id !== id))
    setCount((current) => current - 1)
    onCount(-1)
  }

  return (
    <CommentItem
      comment={comment}
      onDeleted={() => {
        onCount(-(count + 1))
        onDeleted()
      }}
    >
      <div>
        <Button
          variant="ghost"
          className="min-w-0"
          onClick={() => (isLoggedIn ? setReplying(true) : signIn())}
        >
          Reply
        </Button>
        {count > 0 && (
          <Button
            variant="link"
            aria-expanded={open}
            onClick={() => (open ? setOpen(false) : load())}
          >
            {open ? "Hide" : "View"} {count} {count === 1 ? "reply" : "replies"}
          </Button>
        )}
      </div>
      {replying && (
        <CommentForm
          label="Add a reply"
          onSubmit={reply}
          onCancel={() => setReplying(false)}
        />
      )}
      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
      {open && (
        <>
          <ul className="flex flex-col gap-4">
            {replies.map((item) => (
              <CommentItem
                key={item.id}
                comment={item}
                onDeleted={() => replyDeleted(item.id)}
              />
            ))}
          </ul>
          {replies.length < count && (
            <Button variant="link" className="self-start" onClick={load}>
              Show more replies
            </Button>
          )}
        </>
      )}
    </CommentItem>
  )
}

function CommentSection({ publicId }: { publicId: string }) {
  const { isLoggedIn, href } = useSignIn()
  const [items, setItems] = React.useState<Comment[]>([])
  const [totals, setTotals] = React.useState<{
    threads: number
    comments: number
  }>()
  const [error, setError] = React.useState<string>()
  const path = `/api/videos/${publicId}/comments`

  const fetchPage = React.useCallback(
    (held: number) =>
      read<VideoCommentList>(
        `${path}?limit=${PAGE_SIZE}&page=${nextPage(held)}`
      ),
    [path]
  )

  const show = React.useCallback((list: VideoCommentList) => {
    setItems((current) => merge(current, list.items))
    setTotals({ threads: list.total, comments: list.comment_count })
    setError(undefined)
  }, [])

  const fail = React.useCallback(
    (cause: Error) => setError(cause.message),
    []
  )

  React.useEffect(() => {
    let active = true
    fetchPage(0).then(
      (list) => active && show(list),
      (cause: Error) => active && fail(cause)
    )
    return () => {
      active = false
    }
  }, [fetchPage, show, fail])

  const change = (threads: number, comments: number) =>
    setTotals(
      (current) =>
        current && {
          threads: current.threads + threads,
          comments: current.comments + comments,
        }
    )

  async function comment(body: string) {
    const created = await api<Comment>(path, "POST", { body })
    setItems((current) => [created, ...current])
    change(1, 1)
  }

  return (
    <section aria-label="Comments" className="flex flex-col gap-4">
      <h2 className="text-h3">
        {totals ? `${totals.comments} ` : ""}
        {totals?.comments === 1 ? "Comment" : "Comments"}
      </h2>
      {isLoggedIn ? (
        <CommentForm label="Add a comment" onSubmit={comment} />
      ) : (
        <p>
          <Link href={href} className="text-link">
            Sign in
          </Link>{" "}
          to comment.
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!totals && !error && <p className="text-muted-foreground">Loading…</p>}
      <ul className="flex flex-col gap-5">
        {items.map((item) => (
          <CommentThread
            key={item.id}
            publicId={publicId}
            comment={item}
            onCount={(amount) => change(0, amount)}
            onDeleted={() => {
              setItems((current) =>
                current.filter((other) => other.id !== item.id)
              )
              change(-1, 0)
            }}
          />
        ))}
      </ul>
      {totals && items.length < totals.threads && (
        <Button
          variant="secondary"
          className="self-start"
          onClick={() => fetchPage(items.length).then(show, fail)}
        >
          Show more comments
        </Button>
      )}
    </section>
  )
}

export { CommentSection }
