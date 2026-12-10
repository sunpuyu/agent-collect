---
name: xing-video
description: Generate, poll, and download videos with Xing-Video2.0 (submit model Xing-Video2.1) through the installed "Xing video studio" DSH plugin. Use when the user asks for a text-to-video, first-frame, or first/last-frame video, wants to check a video task, or needs the generated MP4 saved locally.
whenToUse: The user asks to create or animate a video, references Xing-Video2.0 / 星辰视频 / 天翼视频, provides prompt plus first/last frame images, or asks about an existing video task.
---

# Xing-Video2.0 video studio

The `xing-video` plugin exposes five tools and a Web panel. The API key is stored in DSH credentials; never ask the user to paste it into the conversation.

## Before generating

- Confirm the API key is configured. If `xing_video_create` fails with a "尚未配置 API Key" message, tell the user to open the **视频工坊 / Video studio** panel from the left sidebar and save the key under **设置 / Settings**. Do not ask for the key in chat.
- Prompt: Chinese or English, up to 5000 non-CJK characters. Describe subject, action, camera, lighting, style. Keep it concrete; `prompt_extend` is on by default and helps short prompts.
- Images: first and last frames must be public HTTP(S) URLs, one each. A local file path will not work — upload it or ask the user for a URL.
- Duration 5–15 seconds, resolution `720P` or `480P`, ratio one of `16:9` `4:3` `1:1` `3:4` `9:16` `21:9` (ratio only applies without images).

## Workflow

1. `xing_video_create` with the prompt and optional media URLs. It returns a `task_id` immediately.
2. Prefer `xing_video_wait` with the `task_id` when the user wants the finished video. It polls every few seconds until success/failure, then downloads the MP4 and returns a local path. Use `timeoutSec` up to 1800 for long clips.
3. For non-blocking flows, call `xing_video_status` once and report the state; call `xing_video_wait` later.
4. `xing_video_download` re-downloads a successful task safely (existing files are reused); `xing_video_list` lists locally recorded tasks.

## Rules and failure handling

- **Never resubmit a timed-out task.** The job is still running upstream and a second submit costs money. Call `xing_video_wait` again with the same `task_id`.
- A `FAILED` task needs a prompt/media fix, not an automatic retry. Report the returned `message` verbatim.
- **Known service issue (verified 2026-12-09):** first-frame generation succeeds, but requests with `last_frame` (alone or with a first frame) fail with `InternalError` / `算法回调数据处理异常` at every resolution and duration, on both documented routes. Warn the user before submitting a last-frame/first+last task and suggest first-frame mode; do not retry the same shape repeatedly.
- The returned `video_url` is a temporary signed link. Always download through the tool so it is stored under the studio data directory; if the user needs a link, give the local file path instead.
- One first frame and one last frame maximum; more images are rejected.
- Generation is asynchronous and usually takes tens of seconds; tell the user it is running rather than blocking silently.
- Report the final local file path (and duration/resolution from usage when present). Do not invent a video URL.

## Panel

The sidebar button **视频工坊** opens the panel with three tabs: **生成** (create), **任务** (status, preview, download, delete), **设置** (API key). Task state is shared with the tools, so a task created by the agent appears in the panel and vice versa.
